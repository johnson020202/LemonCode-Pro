import type { ProductProjectionState } from "./product-projection-state.js";
import type { SessionEvent, ModelNetworkStatusPayload, StreamRecoveryStartedPayload, StreamRecoveryRetryStartedPayload } from "@lcode/contracts";
import type { ConversationDelta, ApiRetryState } from "@lcode/shared/lcode-protocol-v4";
import { positiveInteger } from "./product-projection-model-config.js";
import { ms } from "./product-projection-rows.js";
import { closeStreamingRows } from "./product-projection-model-stream.js";
import { closeOpenToolRows } from "./product-projection-tool-lifecycle.js";
import { controlPatch, isRunning } from "./product-projection-session.js";
type ModelNetworkStatusHost = Pick<ProductProjectionState, "snapshot" | "currentTurnId">;
type StreamRecoveryTailDiscardedHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "streamingTextRowId" | "streamingReasoningRowId" | "toolRowIdByCallId" | "openForegroundToolCallIds" | "fileToolInputPreviewByCallId" | "currentTurnId">;
type SetApiRetryHost = Pick<ProductProjectionState, "snapshot">;
export function onModelNetworkStatus(host: ModelNetworkStatusHost, event: SessionEvent): ConversationDelta[] {
    if (!acceptsActiveModelEvent(host, event))
        return [];
    const payload = event.payload as ModelNetworkStatusPayload;
    switch (payload.type) {
        case "model_retry_scheduled": {
            const attempt = positiveInteger(payload.attempt, 1);
            const maxAttempts = Math.max(positiveInteger(payload.maxAttempts, attempt + 1), attempt + 1);
            return setApiRetry(host, {
                attempt,
                maxAttempts,
                nextRetryAt: ms(event) + nonNegativeInteger(payload.delayMs, 0),
                reasonCode: modelRetryReasonCode(payload.reason),
            });
        }
        case "model_request_started":
            if (payload.streamRecovery) {
                return setApiRetry(host, streamRecoveryApiRetry(payload.streamRecovery.retryNumber, payload.streamRecovery.maxRetries, ms(event), host.snapshot.control.apiRetry?.reasonCode ?? "fault.network.sseDisconnected"));
            }
            return positiveInteger(payload.attempt, 1) <= 1 ? setApiRetry(host, null) : [];
        case "model_request_completed":
            return setApiRetry(host, null);
        case "model_request_failed":
            return payload.retryable ? [] : setApiRetry(host, null);
        case "model_stream_stalled":
        case "model_first_provider_event":
        case "model_first_content":
        case "model_first_text":
        case "model_request_queued":
        case "model_request_admitted":
            return [];
    }
}
export function onStreamRecoveryStarted(host: ModelNetworkStatusHost, event: SessionEvent): ConversationDelta[] {
    if (!acceptsActiveModelEvent(host, event))
        return [];
    const payload = event.payload as StreamRecoveryStartedPayload;
    return setApiRetry(host, streamRecoveryApiRetry(payload.retryNumber, payload.maxRetries, ms(event), streamRecoveryReasonCode(payload.failureKind)));
}
export function onStreamRecoveryTailDiscarded(host: StreamRecoveryTailDiscardedHost, event: SessionEvent): ConversationDelta[] {
    if (!acceptsActiveModelEvent(host, event))
        return [];
    return [ ...closeStreamingRows(host, "interrupted"), ...closeOpenToolRows(host, event, "cancelled", (row) => row.status === "inputStreaming"), ];
}
export function onStreamRecoveryRetryStarted(host: ModelNetworkStatusHost, event: SessionEvent): ConversationDelta[] {
    if (!acceptsActiveModelEvent(host, event))
        return [];
    const payload = event.payload as StreamRecoveryRetryStartedPayload;
    return setApiRetry(host, streamRecoveryApiRetry(payload.retryNumber, payload.maxRetries, ms(event), host.snapshot.control.apiRetry?.reasonCode ?? "fault.network.sseDisconnected"));
}
function streamRecoveryApiRetry(retryNumber: number, maxRetriesValue: number, nextRetryAt: number, reasonCode: string): ApiRetryState {
    const attempt = positiveInteger(retryNumber, 1);
    const maxRetries = Math.max(positiveInteger(maxRetriesValue, attempt), attempt);
    return { attempt, maxAttempts: maxRetries + 1, nextRetryAt, reasonCode, };
}
export function setApiRetry(host: SetApiRetryHost, apiRetry: ApiRetryState | null): ConversationDelta[] {
    const current = host.snapshot.control.apiRetry;
    if (current === apiRetry ||
        (current !== null &&
            apiRetry !== null &&
            current.attempt === apiRetry.attempt &&
            current.maxAttempts === apiRetry.maxAttempts &&
            current.nextRetryAt === apiRetry.nextRetryAt &&
            current.reasonCode === apiRetry.reasonCode)) {
        return [];
    }
    return [ { op: "state.updated", patch: controlPatch(host, { apiRetry }), }, ];
}
export function acceptsActiveModelEvent(host: ModelNetworkStatusHost, event: SessionEvent): boolean {
    if (!isRunning(host))
        return false;
    return (host.currentTurnId === null ||
        event.turnId === undefined ||
        String(event.turnId) === host.currentTurnId);
}
function modelRetryReasonCode(reason: Extract<ModelNetworkStatusPayload, { type: "model_retry_scheduled"; }>["reason"]): string {
    switch (reason) {
        case "rate_limited":
            return "fault.provider.rateLimited";
        case "offpeak_queued":
            return "fault.provider.rateLimited";
        case "provider_overloaded":
        case "server_error":
            return "fault.provider.serverError";
        case "timeout":
            return "fault.network.timeout";
        case "stream_idle_timeout":
            return "fault.network.sseStalled";
        case "stale_connection":
            return "fault.network.sseDisconnected";
        case "network_error":
            return "fault.network.unreachable";
        case "auth_refresh":
        case "reasoning_signature_repair":
            return "fault.provider.requestFailed";
    }
}
function streamRecoveryReasonCode(failureKind: StreamRecoveryStartedPayload["failureKind"]): string {
    switch (failureKind) {
        case "provider_timeout":
            return "fault.network.timeout";
        case "provider_network_error":
            return "fault.network.unreachable";
        case "provider_stream_error":
            return "fault.network.sseDisconnected";
        case "provider_turn_failed":
        case "unknown":
            return "fault.provider.requestFailed";
    }
}
function nonNegativeInteger(value: number, fallback: number): number {
    return Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}
