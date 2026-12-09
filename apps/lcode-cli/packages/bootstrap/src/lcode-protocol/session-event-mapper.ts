import { lcodeApiRetryFromModelNetworkStatusPayload, lcodeApiRetryFromStreamRecoveryPayload, type LCodeDeliveryKind, type LCodeSessionEvent } from "@lcode/shared";
import { SessionEventType, type SessionEvent } from "@lcode/contracts";
import { asRecord, stringValue } from "./session-mapper-values.js";
import { mapPermissionRequestedPayload } from "./session-permission-mapper.js";
export function mapSessionEvent(event: SessionEvent, deliveryKind?: LCodeDeliveryKind, options: { seq?: number; } = {}): LCodeSessionEvent {
    return {
        deliveryKind,
        eventId: String(event.id),
        payload: mapSessionEventPayload(event),
        seq: options.seq ?? event.sequenceNumber,
        sessionId: String(event.sessionId),
        timestamp: event.timestamp.getTime(),
        traceId: String(event.traceId),
        turnId: event.turnId ? String(event.turnId) : undefined,
        type: mapSessionEventType(event.type),
    };
}
export function mapSessionEventForProtocol(event: SessionEvent, deliveryKind?: LCodeDeliveryKind, options: { seq?: number; } = {}): LCodeSessionEvent | null {
    if (!shouldExposeSessionEventToProtocol(event)) {
        return null;
    }
    return mapSessionEvent(event, deliveryKind, options);
}
export function mapSessionEvents(events: readonly SessionEvent[], deliveryKind?: LCodeDeliveryKind): LCodeSessionEvent[] {
    return events
        .map((event) => mapSessionEventForProtocol(event, deliveryKind))
        .filter((event): event is LCodeSessionEvent => event !== null);
}
export function shouldExposeSessionEventToProtocol(event: SessionEvent): boolean {
    if (event.type === SessionEventType.StreamingToolLedgerUpdated) {
        return false;
    }
    if (event.type === SessionEventType.DynamicWorkflowRunProgress) {
        return false;
    }
    if (event.type !== SessionEventType.ModelStreaming) {
        return true;
    }
    const payload = asRecord(event.payload);
    const kind = stringValue(payload.kind);
    const delta = stringValue(payload.delta);
    if (kind === "text_delta" || kind === "reasoning_delta") {
        return Boolean(delta);
    }
    return (kind === "tool_input_start" ||
        kind === "tool_input_delta" ||
        kind === "tool_input_end" ||
        kind === "tool_call");
}
function mapSessionEventPayload(event: SessionEvent): unknown {
    const payload = event.payload;
    switch (event.type) {
        case SessionEventType.ModelRequest:
            return mapModelRequestPayload(payload);
        case SessionEventType.ModelNetworkStatus:
            return mapModelNetworkStatusPayload(payload);
        case SessionEventType.StreamRecoveryAnchorCreated:
        case SessionEventType.StreamRecoveryStarted:
        case SessionEventType.StreamRecoveryAnchorSelected:
        case SessionEventType.StreamRecoveryRetryStarted:
        case SessionEventType.StreamRecoveryTailDiscarded:
        case SessionEventType.StreamRecoveryBlocked:
            return mapStreamRecoveryPayload(payload);
        case SessionEventType.ToolCallScheduled:
            return { ...(payload as Record<string, unknown>), kind: "scheduled" };
        case SessionEventType.ToolCallStarted:
            return mapToolCallStartedPayload(payload, event.timestamp);
        case SessionEventType.ToolCallProgress:
            return { ...(payload as Record<string, unknown>), kind: "progress" };
        case SessionEventType.ToolCallResult:
            return { ...(payload as Record<string, unknown>), kind: "result" };
        case SessionEventType.ToolCallError:
            return { ...(payload as Record<string, unknown>), kind: "error" };
        case SessionEventType.ToolBatchComplete:
            return { ...(payload as Record<string, unknown>), kind: "batch" };
        case SessionEventType.PermissionRequested:
            return mapPermissionRequestedPayload(payload);
        case SessionEventType.PermissionDenied:
            return mapPermissionDeniedPayload(payload);
        default:
            return payload;
    }
}
function mapPermissionDeniedPayload(payload: unknown): Record<string, unknown> {
    const record = asRecord(payload);
    return { ...record, decision: "deny", };
}
function mapToolCallStartedPayload(payload: unknown, eventTimestamp: Date): Record<string, unknown> {
    const record = asRecord(payload);
    return { ...record, startedAt: protocolInstantValue(record.startedAt) ?? eventTimestamp.getTime(), kind: "started", };
}
function protocolInstantValue(value: unknown): number | string | undefined {
    if (value instanceof Date) {
        const time = value.getTime();
        return Number.isFinite(time) ? time : undefined;
    }
    if (typeof value === "number" && Number.isFinite(value)) {
        return value;
    }
    if (typeof value === "string" && value.trim().length > 0) {
        return value;
    }
    return undefined;
}
function mapModelRequestPayload(payload: unknown): Record<string, unknown> {
    const record = asRecord(payload);
    const messages = Array.isArray(record.messages) ? record.messages : [];
    const result: Record<string, unknown> = { messageCount: messages.length, };
    for (const key of [ "providerId", "modelId", "temperature", "maxTokens", "toolCount", "iteration", ]) {
        if (record[key] !== undefined) {
            result[key] = record[key];
        }
    }
    return result;
}
function mapModelNetworkStatusPayload(payload: unknown): Record<string, unknown> {
    const record = asRecord(payload);
    const apiRetry = lcodeApiRetryFromModelNetworkStatusPayload(record);
    if (apiRetry === undefined) {
        return record;
    }
    const meta = asRecord(record._meta);
    const lcodeMeta = asRecord(meta.lcode);
    return {
        ...record,
        _meta: { ...meta, lcode: { ...lcodeMeta, apiRetry, }, },
    };
}
function mapStreamRecoveryPayload(payload: unknown): Record<string, unknown> {
    const record = asRecord(payload);
    const apiRetry = lcodeApiRetryFromStreamRecoveryPayload(record);
    if (apiRetry === undefined) {
        return record;
    }
    const meta = asRecord(record._meta);
    const lcodeMeta = asRecord(meta.lcode);
    return {
        ...record,
        _meta: { ...meta, lcode: { ...lcodeMeta, apiRetry, }, },
    };
}
function mapSessionEventType(type: SessionEvent["type"]): LCodeSessionEvent["type"] {
    switch (type) {
        case SessionEventType.SessionCreated:
            return "session.created";
        case SessionEventType.SessionResumed:
            return "session.resumed";
        case SessionEventType.SessionTitleUpdated:
            return "session.titleUpdated";
        case SessionEventType.SessionEnded:
            return "session.closed";
        case SessionEventType.TurnStarted:
            return "turn.started";
        case SessionEventType.TurnSteerQueued:
            return "turn.steerQueued";
        case SessionEventType.TurnSteerDrained:
            return "turn.steerDrained";
        case SessionEventType.TurnComplete:
            return "turn.completed";
        case SessionEventType.TurnError:
            return "turn.failed";
        case SessionEventType.UserMessage:
        case SessionEventType.AssistantMessage:
        case SessionEventType.SystemMessage:
            return "message.upserted";
        case SessionEventType.ModelStreaming:
            return "model.streaming";
        case SessionEventType.ToolCallScheduled:
        case SessionEventType.ToolCallStarted:
        case SessionEventType.ToolCallProgress:
        case SessionEventType.ToolCallResult:
        case SessionEventType.ToolCallError:
        case SessionEventType.ToolBatchComplete:
            return "tool.updated";
        case SessionEventType.PermissionRequested:
            return "permission.requested";
        case SessionEventType.PermissionResolved:
        case SessionEventType.PermissionDenied:
            return "permission.resolved";
        case SessionEventType.CheckpointCreated:
            return "checkpoint.created";
        case SessionEventType.RewindTriggered:
            return "rewind.triggered";
        case SessionEventType.StreamRecoveryAnchorCreated:
        case SessionEventType.StreamRecoveryStarted:
        case SessionEventType.StreamRecoveryAnchorSelected:
        case SessionEventType.StreamRecoveryRetryStarted:
        case SessionEventType.StreamRecoveryTailDiscarded:
        case SessionEventType.StreamRecoveryBlocked:
            return "streamRecovery.updated";
        default:
            return "session.updated";
    }
}
