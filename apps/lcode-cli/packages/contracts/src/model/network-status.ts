import type { QueryId, SessionId, TraceId, TurnId } from "../interfaces/shared.js";
import type { ModelApiErrorPhase, ResolvedModelApiCallObservation } from "../telemetry/index.js";
import type { ModelProviderId, ModelId, ModelErrorCode } from "./protocol-identity.js";
import type { ModelUsage } from "./usage.js";
export const ModelTransportKind = { Http: "http", Sse: "sse", WebSocket: "websocket", } as const;
export type ModelTransportKind = (typeof ModelTransportKind)[keyof typeof ModelTransportKind];
export const ModelRetryReason = {
    RateLimited: "rate_limited",
    ProviderOverloaded: "provider_overloaded",
    ServerError: "server_error",
    NetworkError: "network_error",
    Timeout: "timeout",
    StreamIdleTimeout: "stream_idle_timeout",
    StaleConnection: "stale_connection",
    AuthRefresh: "auth_refresh",
    ReasoningSignatureRepair: "reasoning_signature_repair",
    OffpeakQueued: "offpeak_queued",
} as const;
export type ModelRetryReason = (typeof ModelRetryReason)[keyof typeof ModelRetryReason];
export const ModelFailureReason = {
    ...ModelRetryReason,
    AuthFailed: "auth_failed",
    Cancelled: "cancelled",
    ContextExceeded: "context_exceeded",
    InvalidRequest: "invalid_request",
    ProviderNotConfigured: "provider_not_configured",
    ProxyError: "proxy_error",
    TlsError: "tls_error",
    Unknown: "unknown",
} as const;
export type ModelFailureReason = (typeof ModelFailureReason)[keyof typeof ModelFailureReason];
interface ModelNetworkStatusBase {
    timestamp: string;
    traceId: TraceId;
    queryId?: QueryId;
    sessionId?: SessionId;
    turnId?: TurnId;
    parentSessionId?: SessionId;
    toolCallId?: string;
    spanId?: string;
    parentSpanId?: string;
    querySource?: string;
    requestId: string;
    providerId: ModelProviderId;
    modelId: ModelId;
    baseURL?: string;
    providerKind?: string;
    transport: ModelTransportKind;
    attempt: number;
    maxAttempts: number;
    streamRecovery?: ModelStreamRecoveryStatus;
    requestHeaders?: Record<string, string>;
    responseHeaders?: Record<string, string>;
    requestHeaderCount?: number;
    responseHeaderCount?: number;
    modelCall?: ResolvedModelApiCallObservation;
}
export interface ModelStreamRecoveryStatus {
    attemptId: string;
    retryNumber: number;
    maxRetries: number;
    recoveredFromRequestId?: string;
    anchorId?: string;
}
export interface ModelRequestStartedStatusEvent extends ModelNetworkStatusBase { type: "model_request_started"; }
export interface ModelRequestQueuedStatusEvent extends ModelNetworkStatusBase { type: "model_request_queued"; }
export interface ModelRequestAdmittedStatusEvent extends ModelNetworkStatusBase { type: "model_request_admitted"; queuedMs: number; }
export interface ModelRequestCompletedStatusEvent extends ModelNetworkStatusBase {
    type: "model_request_completed";
    durationMs: number;
    finishReason?: string;
    usage?: ModelUsage;
    providerRequestId?: string;
    timeToFirstProviderEventMs?: number;
    timeToFirstContentMs?: number;
    timeToFirstTextMs?: number;
    streamMaxIdleMs?: number;
    streamStallCount?: number;
    streamOutputCommitted?: boolean;
}
export interface ModelRequestFailedStatusEvent extends ModelNetworkStatusBase {
    type: "model_request_failed";
    durationMs?: number;
    reason: ModelFailureReason;
    retryable: boolean;
    message: string;
    statusCode?: number;
    errorCode?: ModelErrorCode;
    providerErrorCode?: string;
    providerErrorMessage?: string;
    providerRequestId?: string;
    retryAfterMs?: number;
    errorPhase?: ModelApiErrorPhase;
    exceptionType?: string;
    streamOutputCommitted?: boolean;
}
export interface ModelRetryScheduledStatusEvent extends ModelNetworkStatusBase {
    type: "model_retry_scheduled";
    delayMs: number;
    nextAttempt: number;
    reason: ModelRetryReason;
    message: string;
    statusCode?: number;
    errorCode?: ModelErrorCode;
    providerErrorCode?: string;
    providerErrorMessage?: string;
    providerRequestId?: string;
    retryAfterMs?: number;
}
export interface ModelStreamStalledStatusEvent extends ModelNetworkStatusBase {
    type: "model_stream_stalled";
    idleMs: number;
    timeoutMs: number;
    message: string;
}
export interface ModelTelemetryMilestoneStatusEvent extends ModelNetworkStatusBase {
    type: "model_first_provider_event" | "model_first_content" | "model_first_text";
    elapsedMs: number;
}
export type ModelNetworkStatusEvent = ModelRequestQueuedStatusEvent | ModelRequestAdmittedStatusEvent | ModelRequestStartedStatusEvent | ModelRequestCompletedStatusEvent | ModelRequestFailedStatusEvent | ModelRetryScheduledStatusEvent | ModelStreamStalledStatusEvent | ModelTelemetryMilestoneStatusEvent;
export interface ModelStatusSink {
    publish(event: ModelNetworkStatusEvent): void | Promise<void>;
    publishFailure?(event: ModelRequestFailedStatusEvent, error: unknown): void | Promise<void>;
}
