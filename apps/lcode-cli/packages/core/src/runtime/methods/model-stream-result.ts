import { traceContextToLogContext } from "../deps.js";
import type { ModelToolCall, ModelUsage } from "../deps.js";
import { buildSuspiciousEmptyDiagnostics, finalizeSuspiciousEmptyModelResult, isContextExceededFinishReason, isSuspiciousEmptyModelResult, readRawFinishReason } from "../helpers/index.js";
import type { RunModelTextRequestOptions } from "../types.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { isOutputTokenLimitFinishReason } from "./turn-output-token-continuation.js";
import type { Model } from "../deps.js";
export function validateModelStreamResult(this: AgentRuntimeInternal, options: RunModelTextRequestOptions, result: {
    executionModelSelection: { providerId: Model["providerId"]; modelId: Model["modelId"]; };
    finishReason: string;
    providerMetadata: Record<string, unknown> | undefined;
    text: string;
    toolCalls: ModelToolCall[];
    usage: ModelUsage;
}): void {
    const { executionModelSelection, finishReason, providerMetadata, text, toolCalls, usage } = result;
    const rawFinishReason = readRawFinishReason(providerMetadata);
    const outputTokenLimit = isOutputTokenLimitFinishReason(finishReason, rawFinishReason);
    const contextExceeded = toolCalls.length === 0 &&
        !outputTokenLimit &&
        isContextExceededFinishReason(finishReason, rawFinishReason);
    if (contextExceeded) {
        this.logger?.warn("Model stream ended with provider context overflow", {
            ...traceContextToLogContext(options.traceContext),
            event: "model.runtime.stream.context_exceeded",
            finishReason,
            module: "core.runtime",
            modelProviderId: executionModelSelection.providerId,
            modelId: executionModelSelection.modelId,
            rawFinishReason,
            textLength: text.length,
            toolCallCount: toolCalls.length,
        });
    }
    if (!contextExceeded &&
        !outputTokenLimit &&
        isSuspiciousEmptyModelResult(finishReason, text.length, toolCalls.length, usage)) {
        this.logger?.warn("Model stream ended with suspicious empty completion", {
            ...traceContextToLogContext(options.traceContext),
            event: "model.runtime.stream.suspicious_empty",
            module: "core.runtime",
            modelProviderId: executionModelSelection.providerId,
            modelId: executionModelSelection.modelId,
            textLength: text.length,
            toolCallCount: toolCalls.length,
            ...buildSuspiciousEmptyDiagnostics({ finishReason, providerMetadata, rawFinishReason, }),
        });
        finalizeSuspiciousEmptyModelResult({ finishReason, model: executionModelSelection, providerMetadata, rawFinishReason, });
    }
}
