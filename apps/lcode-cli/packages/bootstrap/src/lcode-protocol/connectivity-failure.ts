import { isProviderBusinessError } from "@lcode/adapters/model";
import { CoreErrorType, ModelErrorCode, ModelProtocolError, isCoreError } from "@lcode/contracts";
import type { ModelConnectivityResult } from "@lcode/shared";
const MODEL_REJECTION_CODES = new Set(["model_not_found", "invalid_model"]);
const MODEL_REJECTION_HTTP_STATUSES = new Set([400, 404, 422]);
const NON_MODEL_FAILURE_CODES = new Set<string>([
    ModelErrorCode.ProviderNotConfigured,
    ModelErrorCode.ModelRequestAuthMissing,
    ModelErrorCode.ModelRequestCancelled,
    ModelErrorCode.ModelRequestTimeout,
    ModelErrorCode.ModelRateLimited,
]);
const MAX_CAUSE_DEPTH = 16;
const MAX_RESPONSE_BODY_CHARS = 64000;
const AI_SDK_API_CALL_ERROR = Symbol.for("vercel.ai.error.AI_APICallError");
export function classifyModelConnectivityFailure(error: unknown, abortSignal?: AbortSignal): Extract<ModelConnectivityResult, { success: false; }> {
    const confirmed = !abortSignal?.aborted && hasConfirmedModelRejection(error);
    const inconclusive = !confirmed && isCancellation(error, abortSignal);
    return {
        success: false,
        error: {
            message: error instanceof Error
                ? error.message
                : typeof error === "string"
                    ? error
                    : "Model connectivity test failed.",
            ...(confirmed
                ? { code: "model-not-found" as const }
                : inconclusive
                    ? { code: "inconclusive" as const }
                    : {}),
        },
    };
}
function isCancellation(error: unknown, abortSignal?: AbortSignal): boolean {
    if (abortSignal?.aborted)
        return true;
    const record = error !== null && typeof error === "object" ? (error as Record<string, unknown>) : undefined;
    const name = typeof record?.name === "string" ? record.name : "";
    const code = typeof record?.code === "string" ? record.code : "";
    return (name === "AbortError" ||
        name === "TimeoutError" ||
        code === "ABORT_ERR" ||
        code === ModelErrorCode.ModelRequestCancelled ||
        code === ModelErrorCode.ModelRequestTimeout ||
        code === "LCODE_PROTOCOL_REQUEST_TIMEOUT");
}
function hasConfirmedModelRejection(error: unknown): boolean {
    const seen = new Set<object>();
    let current: unknown = error;
    let confirmed = false;
    for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth += 1) {
        const record = asRecord(current);
        if (!record)
            return confirmed;
        if (seen.has(record))
            return false;
        seen.add(record);
        const context = asRecord(record.context);
        if (current instanceof ModelProtocolError ||
            (isCoreError(current) && current.type !== CoreErrorType.ModelError) ||
            record.name === "AbortError" ||
            record.name === "TimeoutError" ||
            (typeof record.code === "string" && NON_MODEL_FAILURE_CODES.has(record.code)) ||
            context?.source === "runtime" ||
            context?.source === "network")
            return false;
        if (isProviderBusinessError(current)) {
            if (!MODEL_REJECTION_HTTP_STATUSES.has(current.responseStatus ?? 0))
                return false;
            confirmed ||=
                (current.providerKind === "openai" || current.providerKind === "openai-compatible") &&
                    typeof current.providerCode === "string" &&
                    MODEL_REJECTION_CODES.has(current.providerCode);
        }
        else if (Reflect.get(record, AI_SDK_API_CALL_ERROR) === true) {
            if (typeof record.statusCode !== "number" ||
                !MODEL_REJECTION_HTTP_STATUSES.has(record.statusCode))
                return false;
            const payload = asRecord(record.data) ?? parseResponseBody(record.responseBody);
            const code = asRecord(payload?.error)?.code;
            confirmed ||= typeof code === "string" && MODEL_REJECTION_CODES.has(code);
        }
        current = record.cause;
    }
    return false;
}
function asRecord(value: unknown): Record<string, unknown> | undefined {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : undefined;
}
function parseResponseBody(value: unknown): Record<string, unknown> | undefined {
    if (typeof value !== "string" || value.length > MAX_RESPONSE_BODY_CHARS)
        return undefined;
    try {
        return asRecord(JSON.parse(value));
    }
    catch {
        return undefined;
    }
}
