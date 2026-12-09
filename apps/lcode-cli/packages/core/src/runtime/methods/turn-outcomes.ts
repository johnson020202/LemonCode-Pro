import { CoreErrorType, SessionEventType, createModelUsageSummaryFromEvents, TurnMachineImpl } from "../deps.js";
import type { HookRunResult, MessageId, SessionEvent, SessionGoal } from "../deps.js";
import { createTurnFailureError, appendTurnOutcomeEvent } from "../helpers/index.js";
import type { ActiveTurnSteeringState, ExecuteTurnOptions, TurnResult } from "../types.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { type RegularTurnLoopState } from "./turn-loop-state.js";
import { recordTurnUsageFact } from "./usage-observability.js";
import { cleanupTurnBackgroundBash } from "./background.js";
import type { TraceContext, TraceId, TurnId } from "../deps.js";
export async function failRegularTurn(this: AgentRuntimeInternal, error: unknown, context: {
    activeTurn: ActiveTurnSteeringState | undefined;
    events: SessionEvent[];
    loopState: RegularTurnLoopState | undefined;
    options: ExecuteTurnOptions | undefined;
    startedTarget: SessionGoal | null;
    targetRunInputID: string;
    turnAbortSignal: AbortSignal;
    turnId: TurnId;
    turnMachine: TurnMachineImpl;
    turnStartedAtMs: number;
    turnTraceContext: TraceContext;
    userMessageId: MessageId | undefined;
}, updateStartedTarget: (target: SessionGoal | null) => void): Promise<never> {
    const { activeTurn, events, loopState, options, startedTarget, targetRunInputID, turnAbortSignal, turnId, turnMachine, turnStartedAtMs, turnTraceContext, userMessageId, } = context;
    await cleanupTurnBackgroundBash(this, turnId, turnTraceContext);
    const coreError = createTurnFailureError(error, turnAbortSignal, "Turn execution failed");
    const preserveQueueAutoDrainOnCancel = coreError.type === CoreErrorType.TurnCancelled &&
        this.activeForegroundExecution?.preserveQueueAutoDrainOnCancel === true;
    const finishedTarget = await this.finishTargetTurnAccounting({
        endedAtMs: Date.now(),
        inputID: targetRunInputID,
        startedTarget,
        status: coreError.type === CoreErrorType.TurnCancelled ? "paused" : undefined,
        traceContext: turnTraceContext,
    });
    if (finishedTarget?.targetID === startedTarget?.targetID) {
        updateStartedTarget(finishedTarget);
    }
    if (coreError.type === CoreErrorType.TurnCancelled) {
        await this.pauseActiveTargetForCancellation(turnTraceContext);
        if (activeTurn) {
            await this.fallbackPendingGuidesToQueue({
                activeTurn,
                events,
                reasonCode: "guide.turnInterrupted",
                traceContext: turnTraceContext,
            });
        }
    }
    if (activeTurn && coreError.type !== CoreErrorType.TurnCancelled) {
        const pendingInputs = (await this.rebuildProjection()).pendingSteerInputs;
        if (pendingInputs.length > 0) {
            this.queueAutoDrain = false;
            this.queueExternalDrainActive = false;
        }
    }
    else if (activeTurn &&
        coreError.type === CoreErrorType.TurnCancelled &&
        !preserveQueueAutoDrainOnCancel &&
        activeTurn.pendingInputs.length > 0) {
        this.queueAutoDrain = false;
        this.queueExternalDrainActive = false;
    }
    const backgroundSubagentResultConsumed = options?.backgroundSubagentResultConsumed === true ||
        loopState?.backgroundSubagentResultConsumed === true;
    const workflowResultConsumed = options?.workflowResultConsumed === true || loopState?.workflowResultConsumed === true;
    await appendTurnOutcomeEvent(this, {
        coreError,
        events,
        durationMs: Date.now() - turnMachine.state.startedAt.getTime(),
        turnPhase: turnMachine.state.phase,
        inputId: options?.inputId,
        traceContext: turnTraceContext,
        fallbackMessage: "Turn execution failed",
        logEvent: "turn.failed",
        logLabel: "Turn",
        preserveQueueAutoDrainOnCancel,
        backgroundSubagentResultConsumed,
        workflowResultConsumed,
        historyRoundCount: loopState?.historyRoundCount,
    });
    await recordTurnUsageFact(this, {
        completedAt: Date.now(),
        error: coreError,
        events,
        startedAt: turnStartedAtMs,
        status: coreError.type === CoreErrorType.TurnCancelled ? "cancelled" : "error",
        traceContext: turnTraceContext,
        turnId,
        userMessageId,
    });
    throw coreError;
}
export async function completeHookBlockedTurn(this: AgentRuntimeInternal, context: {
    activeTurn: ActiveTurnSteeringState;
    events: SessionEvent[];
    options: ExecuteTurnOptions | undefined;
    startedTarget: SessionGoal | null;
    targetRunInputID: string;
    traceId: TraceId;
    turnId: TurnId;
    turnMachine: TurnMachineImpl;
    turnStartedAtMs: number;
    turnTraceContext: TraceContext;
    userPromptHookResult: HookRunResult;
}, updateTurnMachine: (machine: TurnMachineImpl) => void): Promise<TurnResult> {
    const { activeTurn, events, options, startedTarget, targetRunInputID, traceId, turnId, turnStartedAtMs, turnTraceContext, userPromptHookResult, } = context;
    const response = userPromptHookResult.stopReason ?? "Prompt blocked by UserPromptSubmit hook.";
    if (activeTurn)
        activeTurn.steerable = false;
    const turnMachine = new TurnMachineImpl(context.turnMachine.complete(response, "success"));
    updateTurnMachine(turnMachine);
    const turnUsage = createModelUsageSummaryFromEvents(events);
    const completeEvent = this.createEvent(SessionEventType.TurnComplete, {
        response,
        tokenCount: 0,
        usage: turnUsage,
        toolCallCount: 0,
        duration: Date.now() - turnMachine.state.startedAt.getTime(),
        resultType: "success",
        cacheStats: this.messageHistory.getCacheStats(),
        inputId: options?.inputId,
    }, turnTraceContext);
    await this.appendEvent(completeEvent, turnTraceContext);
    events.push(completeEvent);
    await recordTurnUsageFact(this, {
        completedAt: Date.now(),
        events,
        startedAt: turnStartedAtMs,
        status: "completed",
        traceContext: turnTraceContext,
        turnId,
    });
    this.turnNumber++;
    const projection = await this.rebuildProjection();
    await this.accountTargetTurnCompletion({
        inputID: targetRunInputID,
        startedAtMs: turnStartedAtMs,
        startedTarget,
        traceContext: turnTraceContext,
        usage: turnUsage,
    });
    return { response, turnId, traceId, usage: turnUsage, events, projection, };
}
