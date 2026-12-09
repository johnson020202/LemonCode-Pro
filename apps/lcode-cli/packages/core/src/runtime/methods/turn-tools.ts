import { createPartId, TurnMachineImpl } from "../deps.js";
import type { MessageId, ModelToolCall, ToolCallId, TraceContext, ToolCall, ToolExecutionResult } from "../deps.js";
import { emitStreamingToolLedgerUpdate, modelContentForToolResult, stringifyToolResultOutput, toRecordInput } from "../helpers/index.js";
import type { RuntimeModelTextResult, StreamedToolExecutionResult } from "../types.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { emitSyntheticStreamedToolError } from "./streaming-tool-synthetic-result.js";
import { persistPendingToolPart, projectToolNameForNonEmptyBoundary } from "./tool-part-persistence.js";
import { persistToolModelStepFinish } from "./turn-step-finish.js";
import { mcpToolPartMetadata } from "./tool-part-metadata.js";
import { drainInlineGuideForNextRequest } from "./turn-guide-drain.js";
import { handleToolCallAnomalyWarnings } from "./turn-tool-warnings.js";
import { emitNestedModelUsageEvents } from "./turn-nested-model-usage.js";
import type { RegularTurnLoopState } from "./turn-loop-state.js";
import { isAutomationMutationRestrictedTurn, isOffPeakCreateRestrictedTurn, recordCompletedToolBatch } from "./turn-loop-state.js";
import { recordBrowserTurnToolResult } from "../../repl/browser-turn-state.js";
import { persistModelStepToolResults, type ModelStepToolPart } from "./turn-tool-result-persistence.js";
export async function executeToolCallsForModelStep(this: AgentRuntimeInternal, state: RegularTurnLoopState, options: {
    assistantCreatedAt: number;
    assistantMessageId: MessageId;
    modelTraceContext: TraceContext;
    result: RuntimeModelTextResult;
    streamedToolResults?: StreamedToolExecutionResult[];
    toolCalls: ModelToolCall[];
}): Promise<"continue" | "break"> {
    const model = state.model;
    if (!model) {
        throw new Error("Model-backed tool execution requires the loop Model");
    }
    const coreToolCalls: ToolCall[] = options.toolCalls.map((tc) => ({
        ...(tc.inputError === undefined ? {} : { inputError: tc.inputError }),
        id: tc.id as ToolCallId,
        name: tc.name,
        input: tc.input,
    }));
    const streamedResultsById = new Map((options.streamedToolResults ?? []).map((entry) => [entry.toolCallId, entry]));
    const toolCallById = new Map(coreToolCalls.map((toolCall) => [toolCall.id, toolCall]));
    const toolParts = new Map<string, ModelStepToolPart>();
    for (const [declarationIndex, toolCall] of coreToolCalls.entries()) {
        const streamed = streamedResultsById.get(toolCall.id as ToolCallId);
        if (streamed) {
            toolParts.set(toolCall.id, {
                declarationIndex,
                partID: streamed.partID,
                input: streamed.input,
                startedAt: streamed.result.startedAt.getTime(),
            });
            if (streamed.ledgerRecorded === false) {
                await persistPendingToolPart(this, {
                    assistantMessageId: options.assistantMessageId,
                    declarationIndex,
                    input: streamed.input,
                    partID: streamed.partID,
                    toolCall,
                    traceContext: options.modelTraceContext,
                    model,
                    metadata: mcpToolPartMetadata(this.registry.getMetadata(toolCall.name)?.mcpPresentation),
                });
                await emitStreamingToolLedgerUpdate(this, state.events, options.modelTraceContext, {
                    assistantMessageId: options.assistantMessageId,
                    toolCall,
                    status: "tool_call_closed",
                    executionTiming: "during_stream",
                    input: streamed.input,
                });
                await emitSyntheticStreamedToolError(this, state.events, options.modelTraceContext, streamed.result);
            }
            continue;
        }
        const partID = createPartId();
        const normalizedInput = toRecordInput(toolCall.input);
        toolParts.set(toolCall.id, { declarationIndex, partID, input: normalizedInput, startedAt: Date.now(), });
        await persistPendingToolPart(this, {
            assistantMessageId: options.assistantMessageId,
            declarationIndex,
            input: normalizedInput,
            partID,
            toolCall,
            traceContext: options.modelTraceContext,
            model,
            metadata: mcpToolPartMetadata(this.registry.getMetadata(toolCall.name)?.mcpPresentation),
        });
        await emitStreamingToolLedgerUpdate(this, state.events, options.modelTraceContext, {
            assistantMessageId: options.assistantMessageId,
            toolCall,
            status: "tool_call_closed",
            input: normalizedInput,
        });
    }
    const schedule = await this.scheduleTools(coreToolCalls);
    state.turnMachine = new TurnMachineImpl(state.turnMachine.scheduleTools(coreToolCalls, this.toScheduleState(schedule)));
    const pendingToolCalls = coreToolCalls.filter((toolCall) => !streamedResultsById.has(toolCall.id as ToolCallId));
    let pendingExecutionResults: ToolExecutionResult[] = [];
    state.turnMachine = new TurnMachineImpl(state.turnMachine.startToolExecution());
    if (pendingToolCalls.length > 0) {
        const pendingSchedule = pendingToolCalls.length === coreToolCalls.length
            ? schedule
            : await this.scheduleTools(pendingToolCalls);
        const scheduledEvents = await this.emitToolScheduledEvents(pendingToolCalls, pendingSchedule, options.assistantMessageId, options.modelTraceContext);
        state.events.push(...scheduledEvents);
        for (const toolCall of pendingToolCalls) {
            await emitStreamingToolLedgerUpdate(this, state.events, options.modelTraceContext, {
                assistantMessageId: options.assistantMessageId,
                toolCall,
                status: "tool_queued",
                input: toolParts.get(toolCall.id)?.input,
            });
        }
        this.logger?.debug("Executing tools", {
            streamedToolCallCount: streamedResultsById.size,
            toolCallCount: pendingToolCalls.length,
            tools: pendingToolCalls.map((tc) => tc.name),
        });
        const execution = await this.executeTools(pendingToolCalls, pendingSchedule, {
            automationTurn: isAutomationMutationRestrictedTurn(state),
            offPeakTurn: isOffPeakCreateRestrictedTurn(state),
            signal: state.turnAbortSignal,
            traceContext: options.modelTraceContext,
            subagentModelOverride: state.subagentModelOverride,
            model: state.model,
            onBatchStart: async (toolCallIds) => {
                if (state.turnAbortSignal?.aborted)
                    return;
                for (const toolCallId of toolCallIds) {
                    const toolCall = toolCallById.get(toolCallId as ToolCallId);
                    if (!toolCall)
                        continue;
                    const persisted = toolParts.get(toolCall.id);
                    if (!persisted)
                        continue;
                    persisted.startedAt = Date.now();
                    const projectedToolName = projectToolNameForNonEmptyBoundary(toolCall.name);
                    await this.persistPart({
                        id: persisted.partID,
                        sessionID: this.sessionId,
                        messageID: options.assistantMessageId,
                        type: "tool",
                        callID: toolCall.id,
                        declarationIndex: persisted.declarationIndex,
                        tool: projectedToolName.toolName,
                        metadata: projectedToolName.metadata,
                        state: {
                            status: "running",
                            input: persisted.input,
                            title: projectedToolName.toolName,
                            metadata: mcpToolPartMetadata(this.registry.getMetadata(toolCall.name)?.mcpPresentation) ??
                                {},
                            time: { start: persisted.startedAt, },
                        },
                    }, options.modelTraceContext);
                    await emitStreamingToolLedgerUpdate(this, state.events, options.modelTraceContext, {
                        assistantMessageId: options.assistantMessageId,
                        toolCall,
                        status: "tool_started",
                        input: persisted.input,
                        startedAt: new Date(persisted.startedAt),
                    });
                }
            },
        });
        pendingExecutionResults = execution.results;
        state.events.push(...execution.events);
    }
    const resultById = new Map<string, ToolExecutionResult>();
    for (const streamed of streamedResultsById.values()) {
        resultById.set(streamed.result.toolCallId, streamed.result);
    }
    for (const pending of pendingExecutionResults) {
        resultById.set(pending.toolCallId, pending);
    }
    const results = coreToolCalls
        .map((toolCall) => resultById.get(toolCall.id))
        .filter((result): result is ToolExecutionResult => result !== undefined);
    for (const result of results) {
        recordBrowserTurnToolResult({ output: result.output, sessionId: this.sessionId, toolName: result.toolName, turnId: state.turnId, });
    }
    await emitNestedModelUsageEvents(this, { events: state.events, results, traceContext: options.modelTraceContext, });
    for (const toolResult of results) {
        const resultContent = toolResult.success
            ? modelContentForToolResult(toolResult)
            : (toolResult.error?.message ?? stringifyToolResultOutput(toolResult));
        state.turnMachine = new TurnMachineImpl(state.turnMachine.completeTool(toolResult.toolCallId as ToolCallId, { success: toolResult.success, content: resultContent, }));
    }
    state.turnMachine = new TurnMachineImpl(state.turnMachine.aggregateResults());
    this.logger?.debug("Tools executed", {
        resultCount: results.length,
        results: results.map((r) => ({
            toolName: r.toolName,
            success: r.success,
            output: typeof r.output === "string" ? r.output.substring(0, 50) : "[object]",
        })),
    });
    await persistModelStepToolResults.call(this, state, options, { results, toolParts, toolCallById, streamedResultsById, });
    const stopTurnResult = results.find((result) => result.turnControl?.stopTurnAfterResult === true);
    if (stopTurnResult) {
        await persistToolModelStepFinish(this, state, options);
        if (stopTurnResult.turnControl?.reason === "automation_create_limit") {
            state.automationCreateLimitReached = true;
            recordCompletedToolBatch(state);
            this.logger?.info("Automation create limit switched turn to text-only response", {
                event: "automation.create_limit.text_only_continuation",
                module: "core.runtime",
                reason: stopTurnResult.turnControl.reason,
                status: "completed",
                toolCallId: stopTurnResult.toolCallId,
                toolName: stopTurnResult.toolName,
            });
            return "continue";
        }
        if (state.activeTurn) {
            await this.fallbackPendingGuidesToQueue({
                activeTurn: state.activeTurn,
                events: state.events,
                reasonCode: "guide.noToolBoundary",
                traceContext: state.turnTraceContext,
            });
        }
        this.logger?.info("Tool result requested turn stop", {
            event: "tool.turn_control.stop",
            module: "core.runtime",
            reason: stopTurnResult.turnControl?.reason,
            status: "completed",
            toolCallId: stopTurnResult.toolCallId,
            toolName: stopTurnResult.toolName,
        });
        if (state.activeTurn)
            state.activeTurn.steerable = false;
        state.turnMachine = new TurnMachineImpl(state.turnMachine.complete(state.modelResponse, "success"));
        return "break";
    }
    await handleToolCallAnomalyWarnings(this, state, { modelTraceContext: options.modelTraceContext, toolCalls: options.toolCalls, });
    await persistToolModelStepFinish(this, state, options);
    await drainInlineGuideForNextRequest(this, state);
    recordCompletedToolBatch(state);
    this.logger?.debug("After inject, message count", {
        compactToolTurnsSinceLastCompact: state.compactTracking?.toolTurnsSinceCompact,
        count: this.messageHistory.getMessageCount(),
        reactiveCompactAttemptedInCurrentModelStep: state.reactiveCompactAttemptedInCurrentModelStep,
    });
    return "continue";
}
