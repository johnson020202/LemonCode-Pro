import { beginLocalTurnPreparation } from "@lcode/contracts";
import { CompactPhase, CompactReason, CoreErrorType, createCoreError, createMessageId, traceContextToLogContext, TurnMachineImpl } from "../deps.js";
import { buildRuntimeModeReminderBody, buildPlanModeExitReminderBody, buildRuntimeOutputStyleReminderBody, buildTodoReminderBody, buildRuntimeProviderRequestMessages, createCompactRapidRefillError, throwIfTurnAborted, shouldBuildTodoReminder } from "../helpers/index.js";
import { systemReminderAttachmentEntry, todoReminderRuntimeMetadata } from "../../agent/message-history.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { runModelBackedTurnStep } from "./turn-model-step.js";
import { AUTOMATION_MUTATION_TOOL_NAMES, evaluateRapidRefill, filterTurnRecallOverlayEntries, isAutomationMutationRestrictedTurn, isOffPeakCreateRestrictedTurn, MAX_CONSECUTIVE_RAPID_REFILLS, OFF_PEAK_MUTATION_TOOL_NAMES, RAPID_REFILL_TOOL_TURN_THRESHOLD, recordCompactHistoryRound, recordCompactSuccess, withTurnRecallOverlaysDetached } from "./turn-loop-state.js";
import type { RegularTurnLoopState } from "./turn-loop-state.js";
import { appendTurnRequestEntries, commitTurnRequestEntries, filterOutputTokenContinuationEntries } from "./turn-output-token-continuation.js";
import { activateExecutionFailoverAtSafeBoundary } from "./model-failover-router.js";
import { ProjectMemoryRecallIndex } from "../../memory/recall/index.js";
import { appendSessionHistoryRecallForTurn } from "./turn-session-history-recall.js";
export async function runRegularTurnLoop(this: AgentRuntimeInternal, state: RegularTurnLoopState): Promise<void> {
    while (true) {
        throwIfTurnAborted(state.turnAbortSignal);
        const failoverActivation = await activateExecutionFailoverAtSafeBoundary(this, state);
        if (failoverActivation === "blocked") {
            const target = this.executionFailoverPolicyPort.resolve(this.executionFailoverScope ?? { foregroundExecutionId: this.activeForegroundExecution?.foregroundExecutionId, });
            throw createCoreError(CoreErrorType.ModelError, "Requested model switch could not be activated", {
                context: {
                    code: "execution_failover_target_blocked",
                    ...(target
                        ? {
                            modelId: target.modelSelection.modelId,
                            providerId: target.modelSelection.providerId,
                        }
                        : {}),
                },
                recoverable: true,
            });
        }
        throwIfTurnAborted(state.turnAbortSignal);
        const outputTokenRecoveryActive = state.turnRequestState.outputTokenContinuationCount > 0;
        const drainedSteerForNextRequest = state.drainedSteerForNextRequest;
        state.drainedSteerForNextRequest = undefined;
        if (state.modelStepCount > 0 && !outputTokenRecoveryActive) {
            const drainedRuntimeCommands = await this.drainPendingRuntimeCommandsForActiveLoop();
            state.backgroundSubagentResultConsumed ||=
                drainedRuntimeCommands.backgroundSubagentResultConsumed;
            state.workflowResultConsumed ||= drainedRuntimeCommands.workflowResultConsumed;
            appendTurnRequestEntries(state.turnRequestState, drainedRuntimeCommands.runtimeEntries);
            if (drainedRuntimeCommands.drained > 0) {
                state.repeatedToolCallSignature = undefined;
                state.repeatedToolCallStreakCount = 0;
            }
        }
        await compactTurnRequestBeforeModelStep(this, state);
        throwIfTurnAborted(state.turnAbortSignal);
        await appendProjectMemoryRecallForTurn(this, state);
        throwIfTurnAborted(state.turnAbortSignal);
        await appendSessionHistoryRecallForTurn(this, state);
        throwIfTurnAborted(state.turnAbortSignal);
        const finishMcp = beginLocalTurnPreparation(state.turnTraceContext, "mcp");
        await this.initializeMcp(state.turnTraceContext);
        finishMcp();
        throwIfTurnAborted(state.turnAbortSignal);
        const finishTools = beginLocalTurnPreparation(state.turnTraceContext, "tools");
        const turnDisallowedTools = buildTurnDisallowedTools(state);
        const tools = state.automationCreateLimitReached
            ? []
            : turnDisallowedTools
                ? this.getTools(state.model).filter((tool) => !turnDisallowedTools.has(tool.name))
                : this.getTools(state.model);
        finishTools();
        if (!outputTokenRecoveryActive && this.needsPlanModeExitReminder) {
            this.needsPlanModeExitReminder = false;
            commitTurnRequestEntries(this, state.turnRequestState, [ systemReminderAttachmentEntry("plan_mode_exit", buildPlanModeExitReminderBody()), ]);
        }
        const runtimeModeReminderBody = outputTokenRecoveryActive
            ? null
            : buildRuntimeModeReminderBody(state.turnRequestState.entries, this.getMode(), this.getPlanEnabled());
        if (runtimeModeReminderBody) {
            commitTurnRequestEntries(this, state.turnRequestState, [ systemReminderAttachmentEntry("runtime_mode", runtimeModeReminderBody), ]);
        }
        if (!outputTokenRecoveryActive &&
            tools.some((tool) => tool.name === "TodoWrite") &&
            shouldBuildTodoReminder(state.turnRequestState.entries)) {
            const currentTodos = await this.readSessionTodosForContext(state.turnTraceContext);
            const reminderBody = buildTodoReminderBody(currentTodos);
            commitTurnRequestEntries(this, state.turnRequestState, [ systemReminderAttachmentEntry("todo_reminder", reminderBody), ]);
            await this.persistSyntheticUserNoticeForSession({
                messageID: createMessageId(),
                metadata: { runtimeMessage: todoReminderRuntimeMetadata() },
                sessionId: this.sessionId,
                source: "todo_reminder",
                text: reminderBody,
                traceContext: state.turnTraceContext,
            });
        }
        const outputStyleReminderBody = state.modelStepCount === 0
            ? buildRuntimeOutputStyleReminderBody(state.turnOutputStyle)
            : null;
        if (outputStyleReminderBody) {
            commitTurnRequestEntries(this, state.turnRequestState, [ systemReminderAttachmentEntry("output_style", outputStyleReminderBody), ]);
        }
        const { latestRealUserMessageIndex, messages, recordedMessages, requestEntries, sourceEntries, } = beginTurnModelRequest(this, state);
        this.logger?.info("Model request started", {
            ...traceContextToLogContext(state.turnTraceContext),
            event: "model.request.started",
            module: "core.runtime",
            status: "started",
            messageCount: messages.length,
            iteration: state.toolCallCount === 0 ? 0 : Math.ceil(state.toolCallCount / 10),
        });
        const result = await runModelBackedTurnStep.call(this, state, {
            drainedSteerForNextRequest,
            latestRealUserMessageIndex,
            messages,
            sourceEntries,
            requestEntries,
            recordedMessages,
            tools,
        });
        if (result === "break") {
            break;
        }
    }
}
export async function compactTurnRequestBeforeModelStep(runtime: AgentRuntimeInternal, state: RegularTurnLoopState): Promise<void> {
    const compactPhase = state.modelStepCount === 0 ? CompactPhase.PreRequest : CompactPhase.MidTurn;
    await withTurnRecallOverlaysDetached(state.turnRequestState, async () => {
        await runtime.microcompactIfNeeded(state.turnTraceContext, state.events, state.turnAbortSignal, {
            model: state.model,
            modelStepIndex: state.modelStepCount,
            phase: compactPhase,
            turnRequestState: state.turnRequestState,
        });
        throwIfTurnAborted(state.turnAbortSignal);
        const rapidRefill = evaluateRapidRefill(state.compactTracking);
        const autoCompactOutcome = await runtime.autoCompactIfNeeded(state.turnTraceContext, state.events, state.turnAbortSignal, {
            compactReason: CompactReason.ContextLimit,
            modelStepIndex: state.modelStepCount,
            phase: compactPhase,
            rapidRefill,
            model: state.model,
            turnRequestState: state.turnRequestState,
        });
        if (autoCompactOutcome === "rapid_refill_blocked") {
            throw createCompactRapidRefillError({
                consecutiveRapidRefills: rapidRefill.consecutiveRapidRefills,
                maxConsecutiveRapidRefills: MAX_CONSECUTIVE_RAPID_REFILLS,
                toolTurnThreshold: RAPID_REFILL_TOOL_TURN_THRESHOLD,
                toolTurnsSinceCompact: rapidRefill.toolTurnsSinceCompact,
            });
        }
        if (autoCompactOutcome === "compacted") {
            recordCompactSuccess(state, rapidRefill);
            recordCompactHistoryRound(state);
        }
    });
}
export function beginTurnModelRequest(runtime: AgentRuntimeInternal, state: RegularTurnLoopState) {
    const requestEntries = [...state.turnRequestState.entries];
    const providerProjection = buildRuntimeProviderRequestMessages(runtime, { entries: requestEntries, applyCacheControl: true, model: state.model, });
    const recordableEntries = filterTurnRecallOverlayEntries(filterOutputTokenContinuationEntries(requestEntries));
    const recordableProjection = recordableEntries === requestEntries
        ? providerProjection
        : buildRuntimeProviderRequestMessages(runtime, { entries: recordableEntries, applyCacheControl: true, model: state.model, });
    state.turnMachine = new TurnMachineImpl(state.turnMachine.startModelRequest(`${state.model.providerId}/${state.model.modelId}`, recordableProjection.messages));
    return {
        latestRealUserMessageIndex: providerProjection.diagnostics.latestRealUserMessageIndex,
        messages: providerProjection.messages,
        recordedMessages: recordableProjection.messages,
        requestEntries,
        sourceEntries: providerProjection.sourceEntries,
    };
}
export async function appendProjectMemoryRecallForTurn(runtime: AgentRuntimeInternal, state: RegularTurnLoopState): Promise<void> {
    if (state.memoryRecallAttempted ||
        state.modelStepCount !== 0 ||
        state.turnRequestState.outputTokenContinuationCount > 0) {
        return;
    }
    state.memoryRecallAttempted = true;
    const query = state.turnRecallQuery?.trim();
    if (!query || !runtime.memoryRoot || !runtime.fileSystemPort)
        return;
    const startedAt = Date.now();
    runtime.projectMemoryRecallIndex ??= new ProjectMemoryRecallIndex();
    try {
        const outcome = await runtime.projectMemoryRecallIndex.recall({
            fileSystem: runtime.fileSystemPort,
            query,
            rootDir: runtime.memoryRoot,
            signal: state.turnAbortSignal,
            traceContext: state.turnTraceContext,
        });
        if (outcome.attachment) {
            appendTurnRequestEntries(state.turnRequestState, [ systemReminderAttachmentEntry("memory_recall", outcome.attachment), ]);
        }
        if ((outcome.scan?.failedDirectories ?? 0) > 0 || (outcome.health?.failedFileCount ?? 0) > 0) {
            runtime.logger?.warn("Project memory recall was incomplete", {
                ...traceContextToLogContext(state.turnTraceContext),
                event: "memory.recall.incomplete",
                failedDirectories: outcome.scan?.failedDirectories ?? 0,
                failedFileCount: outcome.health?.failedFileCount ?? 0,
                module: "core.runtime",
            });
        }
        runtime.logger?.debug("Project memory recall completed", {
            ...traceContextToLogContext(state.turnTraceContext),
            candidateCount: outcome.candidateCount,
            durationMs: Date.now() - startedAt,
            event: "memory.recall.completed",
            indexedCount: outcome.indexedCount,
            matchCount: outcome.matchCount,
            module: "core.runtime",
            outputCharacterCount: outcome.attachment?.length ?? 0,
        });
    }
    catch (error) {
        if (state.turnAbortSignal.aborted)
            return;
        runtime.logger?.warn("Project memory recall failed", {
            ...traceContextToLogContext(state.turnTraceContext),
            durationMs: Date.now() - startedAt,
            errorName: error instanceof Error ? error.name : "UnknownError",
            event: "memory.recall.failed",
            module: "core.runtime",
        });
    }
}
function buildTurnDisallowedTools(state: RegularTurnLoopState): Set<string> | null {
    const tools = new Set(state.toolDisallowlist ?? []);
    if (isAutomationMutationRestrictedTurn(state)) {
        for (const toolName of AUTOMATION_MUTATION_TOOL_NAMES) {
            tools.add(toolName);
        }
    }
    if (isOffPeakCreateRestrictedTurn(state)) {
        for (const toolName of OFF_PEAK_MUTATION_TOOL_NAMES) {
            tools.add(toolName);
        }
    }
    return tools.size > 0 ? tools : null;
}
