import { beginLocalTurnPreparation } from "@lcode/contracts";
import { runWithModelInvocationContext, traceContextToLogContext } from "../deps.js";
import { logModelRequestMediaSummary, logMediaBudgetProjection, logMediaCapabilityProjection, normalizeModelToolCallsForRuntime, projectMessagesWithMediaAttachmentPaths, projectMessagesForInputFormat, projectMessagesForMediaBudget } from "../helpers/index.js";
import type { RunModelTextRequestOptions, RuntimeModelTextResult } from "../types.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { modelRequestTokenLimitLogContext } from "./model-token-limits.js";
import { createRefreshRuntimeHeadersBeforeModelAttempt } from "./model-runtime-headers.js";
import { resolveModelRequestSessionTypeFromTaskType } from "./model-request-session-type.js";
import { consumeModelTextStream } from "./model-stream.js";
export async function runModelTextRequest(this: AgentRuntimeInternal, options: RunModelTextRequestOptions): Promise<RuntimeModelTextResult> {
    const finishAssembly = beginLocalTurnPreparation(options.traceContext, "request_assembly");
    const model = options.model;
    const executionModelSelection = { providerId: model.providerId, modelId: model.modelId, };
    const mediaPathMessages = await projectMessagesWithMediaAttachmentPaths(options.messages, this.artifactStore);
    const capabilityProjection = projectMessagesForInputFormat(mediaPathMessages, model.properties.inputFormat);
    logMediaCapabilityProjection(this.logger, options.traceContext, capabilityProjection, {
        event: "model.request.media_capability_projection",
        message: "Model request media capability projection",
        model: `${model.providerId}/${model.modelId}`,
    });
    const mediaProjection = projectMessagesForMediaBudget(capabilityProjection.messages, { latestRealUserMessageIndex: options.latestRealUserMessageIndex, });
    logMediaBudgetProjection(this.logger, options.traceContext, mediaProjection, { event: "model.request.media_projection", message: "Model request media budget projection", });
    const projectedOptions = mediaProjection.messages === options.messages
        ? options
        : { ...options, messages: mediaProjection.messages };
    logModelRequestMediaSummary(this.logger, projectedOptions.traceContext, { incomingMessages: options.messages, mediaProjection, providerMessages: projectedOptions.messages, });
    const modelInvocationContext = {
        metadata: traceContextToLogContext(projectedOptions.traceContext),
        modelRequestSessionType: resolveModelRequestSessionTypeFromTaskType(this.config.taskType),
        modelCall: {
            actorKind: this.agentTelemetry.actorKind,
            operation: "agent_step" as const,
            operationId: projectedOptions.traceContext.spanId,
            ...(projectedOptions.streamRecovery
                ? {
                    callCause: "recovery" as const,
                    attributes: { streamRecoveryNumber: projectedOptions.streamRecovery.retryNumber, },
                }
                : {}),
        },
        statusSink: this.createModelStatusSink(projectedOptions.traceContext, projectedOptions.events, {
            ...(projectedOptions.onModelNetworkStatus
                ? { onStatus: projectedOptions.onModelNetworkStatus }
                : {}),
            ...(projectedOptions.streamRecovery
                ? { streamRecovery: projectedOptions.streamRecovery }
                : {}),
        }),
        traceContext: projectedOptions.traceContext,
        refreshRuntimeHeadersBeforeAttempt: createRefreshRuntimeHeadersBeforeModelAttempt(this, { abortSignal: projectedOptions.abortSignal, model, traceContext: projectedOptions.traceContext, }),
        shouldYieldRetryToFailover: projectedOptions.shouldYieldRetryToFailover,
        retryAttemptOffset: projectedOptions.retryAttemptOffset,
        streamIdleTimeoutRetryNumber: projectedOptions.streamRecovery?.retryNumber,
        streamRecovery: projectedOptions.streamRecovery,
    };
    const modelRequest = {
        messages: projectedOptions.messages,
        tools: projectedOptions.tools,
        abortSignal: projectedOptions.abortSignal,
        ...(projectedOptions.maxOutputTokens !== undefined
            ? { options: { maxOutputTokens: projectedOptions.maxOutputTokens } }
            : {}),
    };
    this.logger?.debug("Model request token limits", modelRequestTokenLimitLogContext({
        contextWindow: model.properties.contextWindow,
        maxOutputTokens: projectedOptions.maxOutputTokens,
        modelContextBudgetStrategy: this.config.modelContextBudgetStrategy,
        traceContext: projectedOptions.traceContext,
    }));
    const contextUsageSnapshot = this.buildContextUsageSnapshot(projectedOptions);
    const contextUsageBreakdown = this.buildContextUsageBreakdownFromSnapshot(contextUsageSnapshot);
    this.logContextUsageSnapshot(projectedOptions, contextUsageSnapshot);
    if (!this.shouldStreamModelText()) {
        const result = await runWithModelInvocationContext(modelInvocationContext, () => model.generateText(modelRequest));
        const normalizedToolCalls = normalizeModelToolCallsForRuntime(result.toolCalls, {
            logger: this.logger,
            model: executionModelSelection,
            source: "generateText",
            traceContext: projectedOptions.traceContext,
        });
        return {
            ...result,
            ...(contextUsageBreakdown.length > 0 ? { contextUsageBreakdown } : {}),
            toolCalls: normalizedToolCalls,
        };
    }
    return await consumeModelTextStream.call(this, options, {
        contextUsageBreakdown,
        executionModelSelection,
        finishAssembly,
        model,
        modelInvocationContext,
        modelRequest,
    });
}
