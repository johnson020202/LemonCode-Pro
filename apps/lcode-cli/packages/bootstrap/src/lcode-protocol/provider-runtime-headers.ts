import { randomUUID } from "node:crypto";
import { ModelErrorCode, ModelFailureReason, ModelProtocolError } from "@lcode/contracts";
import { lcodeProtocolMethods, lcodeProtocolNotifications, lcodeProviderRuntimeHeadersResponseSchema, type LCodeWorkspaceRef } from "@lcode/shared";
import type { LCodeAppOptions } from "../app/types.js";
import { ProtocolRequestError, protocolTraceFromTraceContext, type LCodeProtocolAgentServerContext } from "./server-types.js";
const PROVIDER_RUNTIME_HEADERS_TIMEOUT_MS = 180000;
const CLIENT_REQUEST_TIMEOUT_CODE = -32022;
export function createProviderRuntimeHeadersPort(context: LCodeProtocolAgentServerContext, workspace: LCodeWorkspaceRef): NonNullable<LCodeAppOptions["providerRuntimeHeadersPort"]> {
    return {
        shouldRefreshBeforeModelRequest() {
            return true;
        },
        async refreshBeforeModelRequest(input) {
            const requestId = `${input.sessionId}:provider-runtime-headers:${randomUUID()}`;
            let result;
            try {
                result = await context.requestClient(lcodeProtocolMethods.interactionRequestProviderRuntimeHeaders, {
                    requestId,
                    sessionId: input.sessionId,
                    turnId: input.turnId,
                    workspace,
                    modelSelection: { providerId: input.providerId, modelId: input.modelId },
                    providerId: input.providerId,
                    ...(input.accountAccess ? { accountAccess: input.accountAccess } : {}),
                    reason: input.reason,
                }, lcodeProviderRuntimeHeadersResponseSchema, {
                    signal: input.abortSignal,
                    trace: protocolTraceFromTraceContext(input.traceContext),
                    timeoutMs: PROVIDER_RUNTIME_HEADERS_TIMEOUT_MS,
                });
            }
            catch (error) {
                const timedOut = error instanceof ProtocolRequestError && error.code === CLIENT_REQUEST_TIMEOUT_CODE;
                if (input.abortSignal?.aborted || timedOut) {
                    context.notify({
                        method: lcodeProtocolNotifications.providerRuntimeHeadersCancelled,
                        trace: protocolTraceFromTraceContext(input.traceContext),
                        params: { workspace, sessionId: input.sessionId, requestId },
                    });
                }
                if (timedOut) {
                    const timeoutError = new ProtocolRequestError(CLIENT_REQUEST_TIMEOUT_CODE, "Provider runtime headers request timed out. Please send your message again.", error.data);
                    timeoutError.cause = error;
                    throw timeoutError;
                }
                if (!input.abortSignal?.aborted && isStructuredRequestAuthFailure(error)) {
                    if (error instanceof ModelProtocolError)
                        throw error;
                    throw createRequestAuthMissingError(errorMessage(error), input, workspace, error);
                }
                throw error;
            }
            if (!result.headersApplied) {
                throw createRequestAuthMissingError(result.errorMessage ??
                    "Provider runtime headers were not applied before model request attempt.", input, workspace);
            }
            return result;
        },
    };
}
function createRequestAuthMissingError(message: string, input: { modelId: string; providerId: string; }, workspace: LCodeWorkspaceRef, cause?: unknown): ModelProtocolError {
    const error = new ModelProtocolError(ModelErrorCode.ModelRequestAuthMissing, message, {
        modelId: input.modelId,
        providerId: input.providerId,
        reason: ModelFailureReason.AuthFailed,
        retryable: false,
        workspaceKey: workspace.workspaceKey,
    });
    if (cause !== undefined)
        error.cause = cause;
    return error;
}
function isStructuredRequestAuthFailure(error: unknown): boolean {
    if (error instanceof ModelProtocolError) {
        return (error.code === ModelErrorCode.ModelRequestAuthMissing ||
            error.context?.reason === ModelFailureReason.AuthFailed);
    }
    if (!(error instanceof ProtocolRequestError))
        return false;
    const data = asRecord(error.data);
    return (data?.code === ModelErrorCode.ModelRequestAuthMissing ||
        data?.reason === ModelFailureReason.AuthFailed);
}
function asRecord(value: unknown): Record<string, unknown> | undefined {
    return value !== null && typeof value === "object"
        ? (value as Record<string, unknown>)
        : undefined;
}
function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
