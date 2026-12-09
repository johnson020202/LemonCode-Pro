import { ModelErrorCode, ModelProtocolError, ModelRetryReason, type ModelRetryBudget } from "@lcode/contracts";
import type { ClassifiedModelFailure } from "./failure-classifier.js";
import { classifyModelFailure, inspectProviderFailure } from "./failure-classifier.js";
import { getResponseHeaders, unwrapRetryError } from "./failure-inspection.js";
import { offPeakTicketExpiredMessage, resolveOffPeakFailureDecision } from "./offpeak-retry.js";
import { repairReasoningHistoryAfterSignatureRejection } from "./reasoning-history-normalization.js";
import { type AttemptAdmission } from "./request-admission.js";
import { retryBudgetAllows, retryBudgetMaxAttempts } from "./retry-budget.js";
import { recordGenerateTextDebug } from "./runner-debug.js";
import { createDeferredRetryYieldGate, RetryYieldBeforeInvocationError } from "./runner-failover-yield.js";
import { sanitizeModelNetworkHeaders } from "./runner-network-headers.js";
import { calculateRetryDelay, logRetryDelayDecision, sleep, toAdapterError } from "./runner-retry.js";
import { RuntimeHeadersRefreshError } from "./runner-runtime-headers.js";
import { publishModelStatus } from "./runner-status.js";
import { modelFailureStatusFields } from "./runner-telemetry.js";
import { retryAllowedByFailurePolicy } from "./workflow-model-failure-policy.js";
import { publishRetryScheduledStatus, statusPublishOptions } from "./runner-attempt-status.js";
import type { GenerateAttemptState } from "./runner-generate-state.js";
import type { ModelRunnerInput, ModelRunnerRetryState } from "./runner-request-state.js";
export async function handleGenerateFailure(input: ModelRunnerInput, retryState: Pick<ModelRunnerRetryState, "signatureRepairAttempted" | "requestMessages" | "pendingRetryYield">, attemptState: GenerateAttemptState, admission: AttemptAdmission, error: unknown, debug: { recordModelIO: boolean; isDev: boolean; }, retryBudget: ModelRetryBudget | undefined): Promise<boolean> {
    if (error instanceof RetryYieldBeforeInvocationError) {
        throw error.adapterError;
    }
    if (error instanceof ModelProtocolError && error.code === ModelErrorCode.ModelRequestAuthMissing)
        throw error;
    const completedAt = Date.now();
    const classified = classifyModelFailure(error, input.request.abortSignal);
    if (error instanceof RuntimeHeadersRefreshError) {
        classified.message = error.message;
        classified.retryable = false;
    }
    const offPeak = resolveOffPeakFailureDecision({ offPeak: attemptState.resolved.accountAccess?.mode === "off-peak", failure: classified, error: unwrapRetryError(error), });
    const failure: ClassifiedModelFailure = offPeak?.kind === "ticketExpired"
        ? { ...classified, retryable: false, message: offPeakTicketExpiredMessage(classified.message), }
        : offPeak?.kind === "queued"
            ? { ...classified, retryable: true, retryReason: ModelRetryReason.OffpeakQueued }
            : classified;
    const responseHeaders = sanitizeModelNetworkHeaders(getResponseHeaders(unwrapRetryError(error)));
    const repairedMessages = !retryState.signatureRepairAttempted && attemptState.resolved.providerKind === "anthropic"
        ? repairReasoningHistoryAfterSignatureRejection(retryState.requestMessages, error)
        : undefined;
    const retryWithRepairedHistory = repairedMessages !== undefined;
    if (repairedMessages) {
        retryState.signatureRepairAttempted = true;
        retryState.requestMessages = repairedMessages;
        attemptState.statusContext = { ...attemptState.statusContext, maxAttempts: retryBudgetMaxAttempts(retryBudget, input.retry.maxAttempts + 1), };
    }
    const canRetryWithFailurePolicy = offPeak?.kind === "queued"
        ? true
        : retryBudgetAllows(retryBudget, attemptState.retryBudgetAttempt, input.retry.maxAttempts) &&
            retryAllowedByFailurePolicy(failure, retryBudget, inspectProviderFailure(error).providerErrorCode);
    const canRetry = retryWithRepairedHistory || canRetryWithFailurePolicy;
    if (attemptState.options) {
        recordGenerateTextDebug({
            modelIoFullRetentionEnabled: input.modelIoFullRetentionEnabled,
            attempt: attemptState.attempt,
            debugDir: input.debugDir,
            error,
            isDev: debug.isDev,
            normalizedToolCalls: undefined,
            options: attemptState.options,
            recordModelIO: debug.recordModelIO,
            request: attemptState.attemptRequest,
            requestId: attemptState.statusContext.requestId,
            resolved: attemptState.resolved,
            startedAt: attemptState.startedAt,
        });
    }
    await publishModelStatus({
        ...attemptState.statusContext,
        attempt: attemptState.attempt,
        durationMs: completedAt - attemptState.startedAt,
        message: failure.message,
        reason: failure.reason,
        requestHeaderCount: attemptState.requestHeaderCount,
        requestHeaders: attemptState.requestHeaders,
        responseHeaderCount: Object.keys(responseHeaders).length,
        responseHeaders,
        retryable: canRetry,
        statusCode: failure.statusCode,
        ...modelFailureStatusFields(error, failure, attemptState.options ? "response" : "prepare"),
        timestamp: new Date(completedAt).toISOString(),
        type: "model_request_failed",
    }, { ...statusPublishOptions(input, admission), failureError: unwrapRetryError(error), });
    if (!canRetry) {
        logRetryDelayDecision({
            attempt: attemptState.attempt,
            canRetry: false,
            failure,
            logger: input.logger,
            responseHeaders,
            statusContext: attemptState.statusContext,
        });
        throw toAdapterError(error, failure, attemptState.statusContext, attemptState.attempt, { errorPhase: attemptState.requestInvocationCompleted ? "response" : "prepare", });
    }
    if (retryWithRepairedHistory) {
        input.logger?.warn("Retrying model request after thinking signature rejection", {
            attempt: attemptState.attempt,
            event: "model.reasoning_signature_repair.retry",
            maxAttempts: attemptState.statusContext.maxAttempts,
            nextAttempt: attemptState.attempt + 1,
            requestId: attemptState.statusContext.requestId,
            status: "waiting",
        });
        await publishRetryScheduledStatus(input, attemptState.statusContext, attemptState.attempt, 0, { ...failure, retryReason: ModelRetryReason.ReasoningSignatureRepair, }, attemptState.requestHeaders, responseHeaders, admission);
        return false;
    }
    const delayMs = offPeak?.kind === "queued"
        ? offPeak.delayMs
        : calculateRetryDelay(input.retry, attemptState.retryBudgetAttempt, failure.retryAfterMs);
    logRetryDelayDecision({
        attempt: attemptState.attempt,
        canRetry,
        delayMs,
        failure,
        logger: input.logger,
        responseHeaders,
        statusContext: attemptState.statusContext,
    });
    await publishRetryScheduledStatus(input, attemptState.statusContext, attemptState.attempt, delayMs, failure, attemptState.requestHeaders, responseHeaders, admission);
    admission.release();
    try {
        await sleep(delayMs, input.request.abortSignal);
    }
    catch (sleepError) {
        const sleepFailure = classifyModelFailure(sleepError, input.request.abortSignal);
        const sleepResponseHeaders = sanitizeModelNetworkHeaders(getResponseHeaders(unwrapRetryError(sleepError)));
        await publishModelStatus({
            ...attemptState.statusContext,
            attempt: attemptState.attempt,
            message: sleepFailure.message,
            reason: sleepFailure.reason,
            requestHeaderCount: attemptState.requestHeaderCount,
            requestHeaders: attemptState.requestHeaders,
            responseHeaderCount: Object.keys(sleepResponseHeaders).length,
            responseHeaders: sleepResponseHeaders,
            retryable: false,
            statusCode: sleepFailure.statusCode,
            ...modelFailureStatusFields(sleepError, sleepFailure, "connect"),
            timestamp: new Date().toISOString(),
            type: "model_request_failed",
        }, { ...statusPublishOptions(input), failureError: unwrapRetryError(sleepError), });
        throw toAdapterError(sleepError, sleepFailure, attemptState.statusContext, attemptState.attempt, { errorPhase: "connect", });
    }
    const finalRetryYieldGate = createDeferredRetryYieldGate({
        attempt: attemptState.attempt,
        canRetry,
        consumedRetryAttempts: offPeak?.kind === "queued"
            ? Math.max(0, attemptState.retryBudgetAttempt - 1)
            : attemptState.retryBudgetAttempt,
        failure,
        logger: input.logger,
        request: input.request,
        resolved: attemptState.resolved,
    }, toAdapterError(error, failure, attemptState.statusContext, attemptState.attempt, { errorPhase: attemptState.requestInvocationCompleted ? "response" : "prepare", retryYieldedToFailover: true, }));
    if (await finalRetryYieldGate.shouldYield()) {
        throw finalRetryYieldGate.adapterError;
    }
    retryState.pendingRetryYield = finalRetryYieldGate;
    return offPeak?.kind === "queued";
}
