import { CoreErrorType, SessionEventType, createCoreError, createPartId, getModelUsageTotalTokens, traceContextToLogContext, TurnMachineImpl } from "../deps.js";
import { createModelContextExceededFinishError, objectKeys, projectExecutionErrorPayload, finalizeSuspiciousEmptyModelResult, isContextExceededFinishReason, isSuspiciousEmptyModelResult, readRawFinishReason, throwIfTurnAborted, buildTurnFileChangeSummary } from "../helpers/index.js";
import type { RuntimeModelTextResult } from "../types.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { executeToolCallsForModelStep } from "./turn-tools.js";
import { finishModelStepWithoutToolCalls, persistCompletedAssistantStep, persistOutputTokenLimitErrorCarrier } from "./turn-stop.js";
import type { RegularTurnLoopState } from "./turn-loop-state.js";
import { recordModelHistoryRound } from "./turn-loop-state.js";
import { recordMainTurnCacheHitUsage, recordMainTurnModelUsage } from "./turn-model-step-usage.js";
import { appendOutputTokenContinuation, classifyOutputTokenContinuation, commitAssistantToTurnRequest, completeOutputTokenRecovery, hasAssistantReasoningContent, OUTPUT_TOKEN_LIMIT_ERROR_MESSAGE } from "./turn-output-token-continuation.js";
import { hasExecutionFailoverTarget } from "./model-failover-router.js";
import type { ModelStepExecution, ModelStepOptions, ModelStepResult } from "./turn-model-step-types.js";
import { closeFailedModelStepAndActivateFailover } from "./turn-model-step-failover.js";
import { recoverModelStepAfterContextExceeded } from "./turn-model-step-compact.js";
export async function commitModelStepResult(this: AgentRuntimeInternal, state: RegularTurnLoopState, options: ModelStepOptions, execution: ModelStepExecution, result: RuntimeModelTextResult): Promise<ModelStepResult> {
    const { assistantCreatedAt, assistantMessageId, assistantPersistenceAnchor, executionContextWindow, executionModelSelection, model, modelStartedAt, modelStepIndex, modelTraceContext, networkEventStartIndex, querySource, streamingToolCoordinator, } = execution;
    state.modelResponse = result.text;
    state.modelStepCount += 1;
    state.tokenCount += getModelUsageTotalTokens(result.usage);
    if (result.usage.cacheReadTokens && result.usage.cacheReadTokens > 0) {
        this.messageHistory.setCacheHit(result.usage.cacheReadTokens);
    }
    let toolCalls = this.extractToolCallsFromResult(result);
    const providerToolCallCount = toolCalls.length;
    const localTerminalResponse = state.automationCreateLimitReached === true;
    if (state.automationCreateLimitReached && toolCalls.length > 0) {
        this.logger?.warn("Ignored tool calls after automation create limit was reached", {
            event: "automation.create_limit.tool_calls_ignored",
            module: "core.runtime",
            status: "completed",
            toolCallCount: toolCalls.length,
        });
        toolCalls = [];
        state.modelResponse = buildAutomationCreateLimitFallback(state.input);
    }
    else if (state.automationCreateLimitReached && state.modelResponse.trim().length === 0) {
        state.modelResponse = buildAutomationCreateLimitFallback(state.input);
    }
    const usage = result.usage ?? {};
    const responseLength = state.modelResponse.length;
    const rawFinishReason = readRawFinishReason(result.providerMetadata);
    const outputTokenContinuation = localTerminalResponse
        ? "none"
        : classifyOutputTokenContinuation({
            continuationCount: state.turnRequestState.outputTokenContinuationCount,
            finishReason: result.finishReason,
            rawFinishReason,
            toolCallCount: providerToolCallCount,
        });
    this.logger?.info("Model response diagnostics", {
        ...traceContextToLogContext(modelTraceContext),
        event: "model.response.diagnostics",
        finishReason: result.finishReason,
        module: "core.runtime",
        providerMetadataKeys: objectKeys(result.providerMetadata),
        rawFinishReason,
        responseEmpty: responseLength === 0,
        responseLength,
        status: "completed",
        toolCallCount: toolCalls.length,
        usageCacheReadTokens: usage.cacheReadTokens,
        usageCacheWriteTokens: usage.cacheWriteTokens,
        usageInputTokens: usage.inputTokens,
        usageOutputTokens: usage.outputTokens,
        usageReasoningTokens: usage.reasoningTokens,
        usageTotalTokens: usage.totalTokens,
    });
    if (!localTerminalResponse &&
        outputTokenContinuation === "none" &&
        toolCalls.length === 0 &&
        isContextExceededFinishReason(result.finishReason, rawFinishReason)) {
        const contextError = createModelContextExceededFinishError({ finishReason: result.finishReason, rawFinishReason, });
        if (await recoverModelStepAfterContextExceeded.call(this, state, contextError, modelStepIndex, options.requestEntries)) {
            return "continue";
        }
        if (hasExecutionFailoverTarget(this, state) &&
            (await closeFailedModelStepAndActivateFailover.call(this, state, {
                assistantCreatedAt,
                assistantMessageId,
                model,
                modelTraceContext,
                reasonCode: "provider.context_capacity",
            })).activated) {
            return "continue";
        }
        throw contextError;
    }
    if (!localTerminalResponse &&
        outputTokenContinuation === "none" &&
        isSuspiciousEmptyModelResult(result.finishReason, responseLength, toolCalls.length, usage)) {
        this.logger?.warn("Model returned an empty non-stop result", {
            ...traceContextToLogContext(modelTraceContext),
            event: "model.response.suspicious_empty",
            finishReason: result.finishReason,
            module: "core.runtime",
            rawFinishReason,
            responseLength,
            status: "completed",
            toolCallCount: toolCalls.length,
            usageTotalTokens: usage.totalTokens,
        });
        finalizeSuspiciousEmptyModelResult({
            finishReason: result.finishReason,
            model: executionModelSelection,
            providerMetadata: result.providerMetadata,
            rawFinishReason,
        });
    }
    if (outputTokenContinuation !== "none")
        result.finishReason = "length";
    for (const reasoning of result.reasoning ?? []) {
        if (!hasAssistantReasoningContent(reasoning))
            continue;
        await this.persistPart({
            id: createPartId(),
            sessionID: this.sessionId,
            messageID: assistantMessageId,
            type: "reasoning",
            text: reasoning.text,
            metadata: reasoning.providerOptions,
            time: { start: modelStartedAt, end: Date.now(), },
        }, modelTraceContext);
    }
    if (state.modelResponse.length > 0) {
        await this.persistPart({
            id: createPartId(),
            sessionID: this.sessionId,
            messageID: assistantMessageId,
            type: "text",
            text: state.modelResponse,
            time: { start: modelStartedAt, end: Date.now(), },
        }, modelTraceContext);
    }
    const cacheHit = querySource === "main_turn" ? recordMainTurnCacheHitUsage(this, result.usage) : undefined;
    const supportsTurnFileChanges = querySource === "main_turn" || querySource === "subagent";
    const fileChanges = supportsTurnFileChanges && toolCalls.length === 0
        ? buildTurnFileChangeSummary(this.currentTurnFileChanges)
        : undefined;
    const modelCompleteEvent = this.createEvent(SessionEventType.ModelComplete, {
        content: state.modelResponse,
        ...(querySource === "main_turn" && executionContextWindow !== undefined
            ? { contextWindow: executionContextWindow }
            : {}),
        querySource,
        stopReason: result.finishReason,
        usage: result.usage,
        ...(cacheHit ? { cacheHit } : {}),
        ...(fileChanges ? { fileChanges } : {}),
        ...(querySource === "main_turn" && result.contextUsageBreakdown
            ? { contextUsageBreakdown: result.contextUsageBreakdown }
            : {}),
        toolCallCount: toolCalls.length,
    }, modelTraceContext);
    await this.appendEvent(modelCompleteEvent, modelTraceContext);
    state.events.push(modelCompleteEvent);
    this.lastAssistantCompletedAtMs = Date.now();
    await recordMainTurnModelUsage(this, state, {
        assistantMessageId,
        model,
        modelTraceContext,
        networkEventStartIndex,
        result,
        startedAt: modelStartedAt,
        status: "completed",
        toolCallCount: toolCalls.length,
    });
    state.turnMachine = new TurnMachineImpl(state.turnMachine.receiveModelResponse(state.modelResponse));
    throwIfTurnAborted(state.turnAbortSignal);
    this.logger?.info("Model request completed", {
        ...traceContextToLogContext(modelTraceContext),
        durationMs: Date.now() - modelStartedAt,
        event: "model.request.completed",
        module: "core.runtime",
        status: "completed",
        totalTokens: state.tokenCount,
        toolCallCount: toolCalls.length,
    });
    const executableToolCalls = toolCalls.filter((toolCall) => !toolCall.providerExecuted);
    const streamedToolResults = await streamingToolCoordinator.drain(executableToolCalls);
    if (outputTokenContinuation !== "none") {
        state.turnRequestState.entries = options.requestEntries;
        const assistantCommitted = await persistCompletedAssistantStep(this, state, {
            assistantPersistenceAnchor,
            assistantCreatedAt,
            assistantMessageId,
            includeEmptyAssistant: false,
            modelTraceContext,
            result,
        });
        if (assistantCommitted)
            recordModelHistoryRound(state);
        if (outputTokenContinuation === "continue") {
            appendOutputTokenContinuation(state.turnRequestState);
            state.reactiveCompactAttemptedInCurrentModelStep = false;
            state.turnMachine = new TurnMachineImpl(state.turnMachine.aggregateResults());
            return "output_continuation";
        }
        const exhaustedError = createCoreError(CoreErrorType.ModelError, OUTPUT_TOKEN_LIMIT_ERROR_MESSAGE, {
            context: {
                providerCode: "model_output_limit_exceeded",
                reason: "model_output_limit_exceeded",
                source: "provider",
            },
            recoverable: true,
        });
        const exhaustedErrorProjection = projectExecutionErrorPayload(exhaustedError, OUTPUT_TOKEN_LIMIT_ERROR_MESSAGE);
        completeOutputTokenRecovery(state.turnRequestState);
        await persistOutputTokenLimitErrorCarrier(this, state, {
            error: {
                name: exhaustedErrorProjection.code ?? exhaustedError.type,
                data: {
                    ...(exhaustedErrorProjection.code ? { code: exhaustedErrorProjection.code } : {}),
                    message: exhaustedErrorProjection.message,
                    retryable: exhaustedError.recoverable,
                    ...(exhaustedErrorProjection.attribution
                        ? { attribution: exhaustedErrorProjection.attribution }
                        : {}),
                },
            },
            finishReason: result.finishReason,
            model,
            modelTraceContext,
        });
        if (state.activeTurn)
            state.activeTurn.steerable = false;
        throw exhaustedError;
    }
    completeOutputTokenRecovery(state.turnRequestState);
    if (executableToolCalls.length === 0) {
        return await finishModelStepWithoutToolCalls.call(this, state, {
            assistantPersistenceAnchor,
            assistantCreatedAt,
            assistantMessageId,
            modelTraceContext,
            result,
        });
    }
    state.toolCallCount += executableToolCalls.length;
    if (commitAssistantToTurnRequest(this, state, result, executableToolCalls)) {
        recordModelHistoryRound(state);
    }
    const toolStepResult = await executeToolCallsForModelStep.call(this, state, {
        assistantCreatedAt,
        assistantMessageId,
        modelTraceContext,
        result,
        toolCalls: executableToolCalls,
        streamedToolResults,
    });
    return toolStepResult;
}
function buildAutomationCreateLimitFallback(input: string): string {
    if (/\p{Script=Han}/u.test(input)) {
        return "\u5B9A\u65F6\u4EFB\u52A1\u5DF2\u8FBE\u5230 20 \u4E2A\u4E0A\u9650\uFF0C\u672C\u6B21\u672A\u521B\u5EFA\u3002\u8BF7\u524D\u5F80\u201C\u81EA\u52A8\u5316\u201D\u624B\u52A8\u5220\u9664\u4E00\u4E2A\u5DF2\u6709\u4EFB\u52A1\u540E\u91CD\u8BD5\u3002";
    }
    return "The limit of 20 scheduled tasks has been reached, so no task was created. Manually delete an existing task on the Automations page, then try again.";
}
