import { traceContextToLogContext } from "../deps.js";
import type { ModelRequestAuth } from "@lcode/contracts";
import { ModelErrorCode, ModelFailureReason, ModelProtocolError } from "@lcode/contracts";
import type { LCodeProviderAccountAccess } from "@lcode/shared";
import type { Model, TraceContext } from "../deps.js";
import type { AgentRuntimeInternal } from "../internal.js";
export function createRefreshRuntimeHeadersBeforeModelAttempt(runtime: AgentRuntimeInternal, input: { abortSignal?: AbortSignal; model: Model; traceContext: TraceContext; }): ((attemptInput: { accountAccess?: LCodeProviderAccountAccess; attempt: number; reason?: "model-request"; abortSignal?: AbortSignal; }) => Promise<{ headersApplied: boolean; requestAuth?: ModelRequestAuth; }>) | undefined {
    const runtimeHeadersPort = runtime.providerRuntimeHeadersPort;
    if (!runtimeHeadersPort ||
        !(runtimeHeadersPort.shouldRefreshBeforeModelRequest?.({ providerId: String(input.model.providerId), modelId: String(input.model.modelId), }) ?? true)) {
        return undefined;
    }
    return async (attemptInput) => {
        const abortSignal = attemptInput.abortSignal ?? input.abortSignal;
        const refreshResult = await runtimeHeadersPort.refreshBeforeModelRequest({
            accountAccess: attemptInput.accountAccess,
            abortSignal,
            modelId: String(input.model.modelId),
            providerId: String(input.model.providerId),
            reason: attemptInput.reason ?? "model-request",
            sessionId: runtime.sessionId,
            traceContext: input.traceContext,
            turnId: input.traceContext.turnId,
        });
        abortSignal?.throwIfAborted();
        if (!refreshResult.headersApplied || !refreshResult.requestAuth) {
            throw new ModelProtocolError(ModelErrorCode.ModelRequestAuthMissing, "Provider runtime headers were not applied before model request attempt.", {
                modelId: String(input.model.modelId),
                providerId: String(input.model.providerId),
                reason: ModelFailureReason.AuthFailed,
                retryable: false,
            });
        }
        runtime.logger?.debug("Provider runtime headers refreshed before model request attempt", {
            ...traceContextToLogContext(input.traceContext),
            attempt: attemptInput.attempt,
            event: "model.request.runtime_headers_refreshed",
            headersApplied: refreshResult.headersApplied,
            module: "core.runtime",
            providerId: String(input.model.providerId),
        });
        return refreshResult;
    };
}
