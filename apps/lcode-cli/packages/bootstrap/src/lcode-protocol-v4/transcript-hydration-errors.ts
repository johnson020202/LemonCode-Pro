import type { AssistantErrorInfo } from "@lcode/contracts";
import { CoreErrorType, ModelErrorCode, STREAM_RECOVERY_DISCARDED_ERROR_NAME } from "@lcode/contracts";
import { errorAttributionSchema, type ErrorAttribution } from "@lcode/shared/lcode-protocol-v4";
const LEGACY_MODEL_REQUEST_CANCELLED_MESSAGE = "Model request was cancelled.";
const LEGACY_PROTOCOL_SESSION_STOPPED_MESSAGE = "LCode Protocol session stopped";
const PERSISTED_CANCELLATION_CODES = new Set<string>([ CoreErrorType.TurnCancelled, ModelErrorCode.ModelRequestCancelled, "MODEL_REQUEST_CANCELLED", "ABORT_ERR", ]);
export function assistantErrorData(error: AssistantErrorInfo): Record<string, unknown> | undefined {
    return error.data && typeof error.data === "object" && !Array.isArray(error.data)
        ? error.data
        : undefined;
}
export function persistedErrorAttribution(data: Record<string, unknown> | undefined): ErrorAttribution | undefined {
    const parsed = errorAttributionSchema.safeParse(data?.attribution);
    return parsed.success ? parsed.data : undefined;
}
export function isPersistedAssistantCancellation(error: AssistantErrorInfo): boolean {
    const data = assistantErrorData(error);
    const code = typeof data?.code === "string" ? data.code : undefined;
    if (data?.turnResult === "cancelled" ||
        data?.resultType === "cancelled" ||
        (code !== undefined && PERSISTED_CANCELLATION_CODES.has(code)) ||
        error.name === "AbortError") {
        return true;
    }
    if (code === undefined &&
        error.name === "Error" &&
        data?.message === LEGACY_PROTOCOL_SESSION_STOPPED_MESSAGE) {
        return true;
    }
    return (code === undefined &&
        error.name === "AiSdkModelAdapterError" &&
        data?.message === LEGACY_MODEL_REQUEST_CANCELLED_MESSAGE);
}
export function isPersistedStreamRecoveryDiscard(error: AssistantErrorInfo): boolean {
    return error.name === STREAM_RECOVERY_DISCARDED_ERROR_NAME;
}
