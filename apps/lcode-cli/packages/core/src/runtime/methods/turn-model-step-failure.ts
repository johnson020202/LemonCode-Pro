import { traceContextToLogContext, TurnMachineImpl } from "../deps.js";
import { createRuntimeAssistantEntry } from "../../agent/message-history.js";
import { projectExecutionErrorPayload, throwIfTurnAborted, isModelContextExceededError, isTurnCancellationError } from "../helpers/index.js";
import type { RuntimeModelStreamSnapshot } from "../types.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { persistCancelledStreamSnapshot } from "./cancelled-stream-persistence.js";
import { beginStartPlanBusyAdmissionRetryAttempt, createStartPlanBusyAutoRetryExhaustedError, emitStreamRecoveryRetryEvents, emitStreamRecoveryStarted, getStartPlanBusyAdmissionRetryDelayMs, isStartPlanBusyStreamRecoveryFailure } from "./streaming-recovery.js";
import type { RegularTurnLoopState } from "./turn-loop-state.js";
import { recordModelHistoryRound } from "./turn-loop-state.js";
import { recordMainTurnModelUsage } from "./turn-model-step-usage.js";
import { commitTurnRequestEntries, completeOutputTokenRecovery, hasAssistantReasoningContent } from "./turn-output-token-continuation.js";
import { activateExecutionFailoverAtSafeBoundary, canActivateExecutionFailoverAtSafeBoundary, classifyExecutionFailoverFailure, hasExecutionFailoverTarget, isExecutionFailoverRetryYieldClaimCurrent, markExecutionFailoverUnsafe, readExecutionFailoverRetryYieldClaim } from "./model-failover-router.js";
import type { ModelStepExecution, ModelStepOptions, ModelStepResult } from "./turn-model-step-types.js";
import { closeFailedModelStepAndActivateFailover, closeRetryYieldRecoveryStepIfNeeded, retainRetryYieldContinuation } from "./turn-model-step-failover.js";
import { recoverModelStepAfterContextExceeded } from "./turn-model-step-compact.js";
export async function recoverFailedModelStep(this: AgentRuntimeInternal, state: RegularTurnLoopState, options: ModelStepOptions, execution: ModelStepExecution, failure: { error: unknown; latestStreamSnapshot: RuntimeModelStreamSnapshot; failedRequestId: string | undefined; userRequestedSwitch?: boolean; }): Promise<ModelStepResult> {
    const { assistantCreatedAt, assistantMessageId, executionModelSelection, getRetryRequestIdentity, model, modelStartedAt, modelStepIndex, modelTraceContext, networkEventStartIndex, streamingToolCoordinator, } = execution;
    const { error, latestStreamSnapshot, failedRequestId } = failure;
    const userRequestedSwitch = failure.userRequestedSwitch === true && !state.turnAbortSignal.aborted;
    let finalError = error;
    await recordMainTurnModelUsage(this, state, {
        assistantMessageId,
        error: finalError,
        model,
        modelTraceContext,
        networkEventStartIndex,
        startedAt: modelStartedAt,
        status: state.turnAbortSignal.aborted || userRequestedSwitch ? "cancelled" : "error",
    });
    const failoverReason = userRequestedSwitch
        ? "userRequested"
        : classifyExecutionFailoverFailure(error, state.turnAbortSignal);
    const retryYieldClaim = readExecutionFailoverRetryYieldClaim(error);
    const retryYieldClaimWasCurrent = retryYieldClaim
        ? isExecutionFailoverRetryYieldClaimCurrent(this, retryYieldClaim)
        : false;
    const eligibleFailureFailover = failoverReason !== undefined &&
        failoverReason !== "provider.context_capacity" &&
        hasExecutionFailoverTarget(this, state) &&
        canActivateExecutionFailoverAtSafeBoundary(this, state, failoverReason);
    const shouldAttemptFailureFailover = eligibleFailureFailover || retryYieldClaim !== undefined || userRequestedSwitch;
    const toolCallCountBeforeStreamRecovery = state.toolCallCount;
    const streamRecovery = await streamingToolCoordinator.recoverFromModelFailure(error, assistantCreatedAt, { ...(failedRequestId ? { failedRequestId } : {}), ...(shouldAttemptFailureFailover ? { allowProviderFailover: true } : {}), });
    if (!streamRecovery.failoverSafe)
        markExecutionFailoverUnsafe(this, state);
    if (streamRecovery.recovered) {
        if (state.toolCallCount > toolCallCountBeforeStreamRecovery) {
            completeOutputTokenRecovery(state.turnRequestState);
        }
        if (shouldAttemptFailureFailover && streamRecovery.failoverSafe && failoverReason) {
            const activation = await activateExecutionFailoverAtSafeBoundary(this, state, { reasonCode: failoverReason, traceContext: modelTraceContext, });
            if (activation !== "activated" && retryYieldClaim) {
                retainRetryYieldContinuation(state, retryYieldClaim, model, getRetryRequestIdentity());
            }
            if (activation !== "activated" &&
                streamRecovery.providerFailoverOverrideUsed &&
                retryYieldClaim === undefined &&
                !userRequestedSwitch) {
                throw finalError;
            }
        }
        return "continue";
    }
    if (shouldAttemptFailureFailover && streamRecovery.failoverSafe && failoverReason) {
        await streamingToolCoordinator.abandon("model_failed");
        const failover = await closeFailedModelStepAndActivateFailover.call(this, state, {
            assistantCreatedAt,
            assistantMessageId,
            model,
            modelTraceContext,
            reasonCode: failoverReason,
        });
        if (failover.activated) {
            return "continue";
        }
        if (userRequestedSwitch) {
            await closeRetryYieldRecoveryStepIfNeeded.call(this, state, {
                assistantCreatedAt,
                assistantMessageId,
                failedStepClosed: failover.failedStepClosed,
                model,
                modelTraceContext,
                finish: "user_model_switch_recovered",
            });
            return "continue";
        }
        if (retryYieldClaim) {
            const claimStillCurrent = isExecutionFailoverRetryYieldClaimCurrent(this, retryYieldClaim);
            this.logger?.info("Recovering original model after a retry-yield claim could not activate", {
                claimStillCurrent,
                claimWasCurrent: retryYieldClaimWasCurrent,
                event: "model.failover.retry_yield_recovered",
                module: "core.runtime",
                policyRevision: retryYieldClaim.policyRevision,
                sourceCommandId: retryYieldClaim.sourceCommandId,
            });
            retainRetryYieldContinuation(state, retryYieldClaim, model, getRetryRequestIdentity());
            await closeRetryYieldRecoveryStepIfNeeded.call(this, state, {
                assistantCreatedAt,
                assistantMessageId,
                failedStepClosed: failover.failedStepClosed,
                model,
                modelTraceContext,
            });
            return "continue";
        }
    }
    const admissionRetryDelayMs = getStartPlanBusyAdmissionRetryDelayMs({ error: finalError, providerId: executionModelSelection.providerId, state, turnNumber: this.turnNumber, });
    if (!state.turnAbortSignal.aborted && admissionRetryDelayMs !== undefined) {
        const recoveryAttempt = beginStartPlanBusyAdmissionRetryAttempt(state);
        this.logger?.warn("Main turn retrying after Start Plan admission busy", {
            ...traceContextToLogContext(modelTraceContext),
            event: "model.main_turn.retry_start_plan_admission_busy",
            module: "core.runtime",
            retryDelayMs: admissionRetryDelayMs,
            retryNumber: recoveryAttempt.retryNumber,
            maxRetries: recoveryAttempt.maxRetries,
            status: "waiting",
        });
        await emitStreamRecoveryStarted(this, state, { assistantMessageId, ...(failedRequestId ? { failedRequestId } : {}), traceContext: modelTraceContext, }, finalError, recoveryAttempt);
        await this.persistAssistantMessage(assistantMessageId, state.userMessageId, assistantCreatedAt, { completed: Date.now(), finish: "start_plan_admission_retry_discarded", }, modelTraceContext, model);
        state.modelResponse = "";
        state.modelStepCount += 1;
        recordModelHistoryRound(state);
        state.turnMachine = new TurnMachineImpl(state.turnMachine.receiveModelResponse(""));
        state.turnMachine = new TurnMachineImpl(state.turnMachine.aggregateResults());
        await emitStreamRecoveryRetryEvents(this, state, { assistantMessageId, ...(failedRequestId ? { failedRequestId } : {}), traceContext: modelTraceContext, }, {
            ...recoveryAttempt,
            discardedReasoningBytes: 0,
            discardedTextBytes: 0,
            reason: "no_tool_committed",
            toolCallIds: [],
        });
        await streamingToolCoordinator.abandon("model_failed");
        await new Promise((resolve) => setTimeout(resolve, admissionRetryDelayMs));
        throwIfTurnAborted(state.turnAbortSignal);
        return "continue";
    }
    if (state.streamRecoveryRetryCount > 0 &&
        !state.turnAbortSignal.aborted &&
        isStartPlanBusyStreamRecoveryFailure(finalError)) {
        finalError = createStartPlanBusyAutoRetryExhaustedError(finalError);
    }
    await streamingToolCoordinator.abandon(state.turnAbortSignal.aborted ? "cancelled" : "model_failed");
    if (state.turnAbortSignal.aborted && isTurnCancellationError(finalError, state.turnAbortSignal)) {
        await persistCancelledStreamSnapshot(this, {
            assistantCreatedAt,
            assistantMessageId,
            snapshot: latestStreamSnapshot,
            traceContext: modelTraceContext,
        });
        const reasoning = latestStreamSnapshot.reasoning.filter(hasAssistantReasoningContent);
        if (latestStreamSnapshot.text.length > 0 || reasoning.length > 0) {
            commitTurnRequestEntries(this, state.turnRequestState, [
                createRuntimeAssistantEntry(latestStreamSnapshot.text, undefined, reasoning, state.model
                    ? { providerId: state.model.providerId, modelId: state.model.modelId }
                    : undefined),
            ]);
            recordModelHistoryRound(state);
        }
    }
    const finalErrorRecord = finalError && typeof finalError === "object"
        ? (finalError as Record<string, unknown>)
        : undefined;
    const persistedErrorCode = typeof finalErrorRecord?.code === "string" ? finalErrorRecord.code : undefined;
    const persistedErrorProjection = projectExecutionErrorPayload(finalError);
    const persistedTurnResult = isTurnCancellationError(finalError, state.turnAbortSignal)
        ? "cancelled"
        : undefined;
    await this.persistAssistantMessage(assistantMessageId, state.userMessageId, assistantCreatedAt, {
        completed: Date.now(),
        error: {
            name: finalError instanceof Error ? finalError.name : "UnknownError",
            data: {
                message: finalError instanceof Error ? finalError.message : String(finalError),
                ...(persistedErrorCode ? { code: persistedErrorCode } : {}),
                ...(persistedErrorProjection.attribution
                    ? { attribution: persistedErrorProjection.attribution }
                    : {}),
                ...(persistedTurnResult ? { turnResult: persistedTurnResult } : {}),
            },
        },
    }, modelTraceContext, model);
    if (isModelContextExceededError(finalError)) {
        if (await recoverModelStepAfterContextExceeded.call(this, state, finalError, modelStepIndex, options.requestEntries)) {
            return "continue";
        }
        if (streamRecovery.failoverSafe &&
            hasExecutionFailoverTarget(this, state) &&
            (await closeFailedModelStepAndActivateFailover.call(this, state, {
                assistantCreatedAt,
                assistantMessageId,
                model,
                modelTraceContext,
                reasonCode: "provider.context_capacity",
            })).activated) {
            return "continue";
        }
    }
    throw finalError;
}
