import type { SessionEvent } from "@lcode/contracts";
import { SessionEventType } from "@lcode/contracts";
import { PROTOCOL_V4_LIMITS } from "@lcode/shared/lcode-protocol-v4";
import { type RawSequenceState, type V4GatewayState } from "./v4-gateway-state.js";
export function normalizeRuntimeEventSequence(gateway: Pick<V4GatewayState, "projectionEventCommitWaiters" | "rawSequenceStates">, sessionId: string, event: SessionEvent): SessionEvent[] {
    const state = getOrCreateRawSequenceState(gateway, sessionId);
    const eventId = String(event.id);
    if (state.seenEventIds.has(eventId))
        return [];
    const rawSeq = event.sequenceNumber;
    state.recentRawEventsById.set(eventId, event);
    while (state.recentRawEventsById.size > PROTOCOL_V4_LIMITS.eventRetentionPerSession) {
        const oldestEventId = state.recentRawEventsById.keys().next().value;
        if (oldestEventId === undefined)
            break;
        state.recentRawEventsById.delete(oldestEventId);
    }
    if (rawSeq <= 0) {
        state.seenEventIds.add(eventId);
        state.lastTransportSeq += 1;
        return [{ ...event, sequenceNumber: state.lastTransportSeq }];
    }
    if (event.type === SessionEventType.SessionResumed) {
        for (const pendingSeq of state.pendingByRawSeq.keys()) {
            if (pendingSeq <= rawSeq)
                state.pendingByRawSeq.delete(pendingSeq);
        }
        state.sourceEventSeq = rawSeq - 1;
        state.offset = state.lastTransportSeq - state.sourceEventSeq;
    }
    if (rawSeq <= state.sourceEventSeq) {
        state.seenEventIds.add(eventId);
        resolveProjectionEventCommit(gateway, sessionId, eventId);
        return [];
    }
    state.seenEventIds.add(eventId);
    if (!state.pendingByRawSeq.has(rawSeq))
        state.pendingByRawSeq.set(rawSeq, event);
    const ready: SessionEvent[] = [];
    for (;;) {
        const nextRawSeq = state.sourceEventSeq + 1;
        const next = state.pendingByRawSeq.get(nextRawSeq);
        if (!next)
            break;
        state.pendingByRawSeq.delete(nextRawSeq);
        let transportSeq = nextRawSeq + state.offset;
        if (transportSeq <= state.lastTransportSeq) {
            transportSeq = state.lastTransportSeq + 1;
            state.offset = transportSeq - nextRawSeq;
        }
        state.sourceEventSeq = nextRawSeq;
        state.lastTransportSeq = transportSeq;
        if (state.failedEventById.has(String(next.id))) {
            continue;
        }
        ready.push(transportSeq === next.sequenceNumber ? next : { ...next, sequenceNumber: transportSeq });
    }
    return ready;
}
export function getOrCreateRawSequenceState(gateway: Pick<V4GatewayState, "rawSequenceStates">, sessionId: string): RawSequenceState {
    const existing = gateway.rawSequenceStates.get(sessionId);
    if (existing)
        return existing;
    const created: RawSequenceState = {
        sourceEventSeq: 0,
        offset: 0,
        lastTransportSeq: 0,
        seenEventIds: new Set(),
        appliedEventIds: new Set(),
        failedEventById: new Map(),
        pendingByRawSeq: new Map(),
        recentRawEventsById: new Map(),
    };
    gateway.rawSequenceStates.set(sessionId, created);
    return created;
}
export function resolveProjectionEventCommit(gateway: Pick<V4GatewayState, "projectionEventCommitWaiters" | "rawSequenceStates">, sessionId: string, eventId: string): void {
    const state = getOrCreateRawSequenceState(gateway, sessionId);
    state.failedEventById.delete(eventId);
    state.appliedEventIds.add(eventId);
    const waiters = gateway.projectionEventCommitWaiters.get(sessionId)?.get(eventId);
    if (!waiters)
        return;
    for (const waiter of Array.from(waiters))
        waiter.resolve();
}
export function rejectProjectionEventCommit(gateway: Pick<V4GatewayState, "projectionEventCommitWaiters" | "rawSequenceStates">, sessionId: string, eventId: string, error: Error): void {
    const state = getOrCreateRawSequenceState(gateway, sessionId);
    state.failedEventById.set(eventId, error);
    const waiters = gateway.projectionEventCommitWaiters.get(sessionId)?.get(eventId);
    if (!waiters)
        return;
    for (const waiter of Array.from(waiters))
        waiter.reject(error);
}
export function rejectProjectionEventWaiters(gateway: Pick<V4GatewayState, "projectionEventCommitWaiters">, sessionId: string, error: Error): void {
    const byEvent = gateway.projectionEventCommitWaiters.get(sessionId);
    if (!byEvent)
        return;
    for (const waiters of byEvent.values()) {
        for (const waiter of Array.from(waiters))
            waiter.reject(error);
    }
    gateway.projectionEventCommitWaiters.delete(sessionId);
}
