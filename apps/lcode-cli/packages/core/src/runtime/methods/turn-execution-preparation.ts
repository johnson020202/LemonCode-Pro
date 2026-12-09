import { beginLocalTurnPreparation, type LocalTtftDetail } from "@lcode/contracts";
import { HookEventName, SessionEventType, traceContextToLogContext } from "../deps.js";
import type { MessageId, QueryId, SessionEvent, TurnState } from "../deps.js";
import { throwIfTurnAborted, createTurnFailureError, appendTurnOutcomeEvent, summarizeTurnAttachmentsForEvent } from "../helpers/index.js";
import type { ExecuteTurnOptions } from "../types.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { createTurnModel } from "./turn-model.js";
import { rebuildContextPrefix } from "./context-refresh.js";
import { refreshProjectMemoryIndex } from "../helpers/project-memory-index-refresh.js";
import { blockExecutionFailoverTargetForModelCreationFailure, modelSelectionFromModel } from "./model-failover-router.js";
import type { Model, ModelSelection, TraceContext } from "../deps.js";
import type { ParsedRewindCommand } from "../types.js";
export interface TurnPhaseTracker { start(phase: string): number; complete(phase: string, startedAt: number): void; readonly phase: string; }
export function createTurnPhaseTracker(runtime: Pick<AgentRuntimeInternal, "logger">, turnTraceContext: TraceContext): TurnPhaseTracker {
    let turnPhase = "queued";
    let finishPreparation: () => void = () => { };
    const preparationStages: Record<string, LocalTtftDetail["stage"]> = {
        context_initialization: "context",
        session_start_hooks: "hooks",
        user_prompt_hooks: "hooks",
        session_persistence: "persistence",
        turn_started_event: "persistence",
        target_accounting: "persistence",
    };
    const startTurnPhase = (phase: string): number => {
        const stage = preparationStages[phase];
        finishPreparation =
            stage && stage !== "attempt" && stage !== "retry_wait" && stage !== "user_confirmation"
                ? beginLocalTurnPreparation(turnTraceContext, stage)
                : () => { };
        turnPhase = phase;
        const startedAt = Date.now();
        runtime.logger?.info("Turn phase started", {
            ...traceContextToLogContext(turnTraceContext),
            event: "turn.phase.started",
            module: "core.runtime",
            phase,
            status: "started",
        });
        return startedAt;
    };
    const completeTurnPhase = (phase: string, startedAt: number): void => {
        finishPreparation();
        runtime.logger?.info("Turn phase completed", {
            ...traceContextToLogContext(turnTraceContext),
            durationMs: Date.now() - startedAt,
            event: "turn.phase.completed",
            module: "core.runtime",
            phase,
            status: "completed",
        });
    };
    return { start: startTurnPhase, complete: completeTurnPhase, get phase() { return turnPhase; }, };
}
export async function prepareTurnExecutionModel(this: AgentRuntimeInternal, preparation: {
    admittedModelSelection: ModelSelection | undefined;
    events: SessionEvent[];
    options: ExecuteTurnOptions | undefined;
    rewindCommand: ParsedRewindCommand | null;
    turnAbortSignal: AbortSignal;
    turnStartedAtMs: number;
    turnTraceContext: TraceContext;
}, phases: TurnPhaseTracker, onModelCreationFailure: () => void): Promise<Model | undefined> {
    const { admittedModelSelection, events, options, rewindCommand, turnAbortSignal, turnStartedAtMs, turnTraceContext, } = preparation;
    const { start: startTurnPhase, complete: completeTurnPhase } = phases;
    if (this.executionFailoverScope?.backgroundWorkId) {
        if (this.executionFailoverScopeLifetime === "turn" || !this.executionFailoverScopeRetained) {
            await this.executionFailoverPolicyPort.retain({
                ...(admittedModelSelection ? { currentSelection: admittedModelSelection } : {}),
                lifetime: this.executionFailoverScopeLifetime,
                scope: this.executionFailoverScope,
                traceContext: turnTraceContext,
            });
            this.executionFailoverScopeRetained = true;
        }
    }
    let admittedModel;
    try {
        admittedModel =
            rewindCommand === null
                ? createTurnModel(this, {
                    requestDependencies: options?.modelExecution?.requestDependencies,
                    selection: admittedModelSelection,
                })
                : undefined;
    }
    catch (error) {
        if (admittedModelSelection) {
            try {
                await blockExecutionFailoverTargetForModelCreationFailure(this, admittedModelSelection, turnTraceContext);
            }
            catch (policyError) {
                this.logger?.warn("Execution failover target could not be marked blocked", {
                    errorMessage: policyError instanceof Error ? policyError.message : String(policyError),
                    event: "model.failover.target_block_persist_failed",
                    module: "core.runtime",
                });
            }
        }
        onModelCreationFailure();
        const coreError = createTurnFailureError(error, turnAbortSignal, "Model creation failed");
        await appendTurnOutcomeEvent(this, {
            coreError,
            events,
            durationMs: Date.now() - turnStartedAtMs,
            turnPhase: "model_creation",
            inputId: options?.inputId,
            traceContext: turnTraceContext,
            fallbackMessage: "Model creation failed",
            logEvent: "turn.failed",
            logLabel: "Turn",
        });
        throw coreError;
    }
    if (this.executionFailoverScope?.backgroundWorkId && admittedModel) {
        await this.executionFailoverPolicyPort.retain({
            currentSelection: modelSelectionFromModel(admittedModel),
            lifetime: this.executionFailoverScopeLifetime,
            scope: this.executionFailoverScope,
            traceContext: turnTraceContext,
        });
    }
    let phaseStartedAt = startTurnPhase("context_initialization");
    if (this.contextInitialized) {
        await refreshProjectMemoryIndex(this, turnAbortSignal);
        rebuildContextPrefix(this, { model: admittedModel });
    }
    else {
        await this.ensureContextInitialized(turnTraceContext, admittedModel);
    }
    completeTurnPhase("context_initialization", phaseStartedAt);
    throwIfTurnAborted(turnAbortSignal);
    phaseStartedAt = startTurnPhase("session_start_hooks");
    const sessionStartHookResult = await this.runSessionStartHooks("startup", turnTraceContext, turnAbortSignal, admittedModel);
    completeTurnPhase("session_start_hooks", phaseStartedAt);
    this.injectHookAdditionalContextIntoMessageHistory(HookEventName.SessionStart, sessionStartHookResult.additionalContexts);
    return admittedModel;
}
export async function persistTurnStartedEvent(this: AgentRuntimeInternal, input: {
    attachments: TurnState["attachments"];
    displayInput: string;
    events: SessionEvent[];
    executionStartedAt: number;
    options: ExecuteTurnOptions | undefined;
    queryId: QueryId;
    turnTraceContext: TraceContext;
    userMessageId: MessageId;
}, phases: TurnPhaseTracker): Promise<void> {
    const { attachments, displayInput, events, executionStartedAt, options, queryId, turnTraceContext, userMessageId, } = input;
    const { start: startTurnPhase, complete: completeTurnPhase } = phases;
    const attachmentMetas = summarizeTurnAttachmentsForEvent(attachments);
    const turnStartedEvent = this.createEvent(SessionEventType.TurnStarted, {
        executionStartedAt,
        turnNumber: this.turnNumber,
        input: displayInput,
        messageId: userMessageId,
        inputId: options?.inputId,
        ...(options?.automationId
            ? { automationId: options.automationId }
            : options?.offPeakTaskId
                ? {
                    offPeakTaskId: options.offPeakTaskId,
                    ...(options.offPeakRunType ? { offPeakRunType: options.offPeakRunType } : {}),
                }
                : {}),
        foregroundExecutionId: this.activeForegroundExecution?.foregroundExecutionId,
        queryId,
        inputSource: options?.inputSource,
        inputVisibility: options?.inputVisibility,
        originMeta: options?.originMeta,
        ...(options?.epilogueStart === undefined ? {} : { epilogueStart: options.epilogueStart }),
        ...(options?.backgroundSource ? { backgroundSource: options.backgroundSource } : {}),
        targetId: options?.targetId,
        ...(options?.intent ? { intent: options.intent } : {}),
        ...(attachmentMetas ? { attachments: attachmentMetas } : {}),
    }, turnTraceContext);
    const phaseStartedAt = startTurnPhase("turn_started_event");
    await this.appendEvent(turnStartedEvent, turnTraceContext);
    completeTurnPhase("turn_started_event", phaseStartedAt);
    events.push(turnStartedEvent);
}
