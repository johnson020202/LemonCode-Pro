import type { SessionEventStorePort, SessionEventStoreStats } from "../interfaces/session.port.js";
import type { SessionId } from "../interfaces/shared.js";
import type { SessionEvent } from "./session.events.js";
import { createSessionEventRetentionPolicy, isTransientSessionEvent, SEALED_TURN_TRANSIENT_GRACE_MS, type SessionEventRetentionMode, type SessionEventRetentionPolicy } from "./session-event-retention.js";
export interface InMemorySessionEventStoreOptions {
    retention?: SessionEventRetentionMode | (() => SessionEventRetentionPolicy);
    now?: () => number;
}
interface SessionEventState {
    events: SessionEvent[];
    latestSequenceNumber: number;
    policy: SessionEventRetentionPolicy;
    evictedEvents: number;
}
export class InMemorySessionEventStore implements SessionEventStorePort {
    private readonly sessions = new Map<SessionId, SessionEventState>();
    private readonly createPolicy: () => SessionEventRetentionPolicy;
    private readonly now: () => number;
    constructor(options: InMemorySessionEventStoreOptions = {}) {
        const retention = options.retention ?? "turn-window";
        this.createPolicy =
            typeof retention === "function"
                ? retention
                : () => createSessionEventRetentionPolicy(retention);
        this.now = options.now ?? (() => Date.now());
    }
    private stateFor(sessionId: SessionId): SessionEventState {
        let state = this.sessions.get(sessionId);
        if (!state) {
            state = {
                events: [],
                latestSequenceNumber: 0,
                policy: this.createPolicy(),
                evictedEvents: 0,
            };
            this.sessions.set(sessionId, state);
        }
        return state;
    }
    async append(event: SessionEvent): Promise<SessionEvent> {
        const state = this.stateFor(event.sessionId);
        const sequenceNumber = event.sequenceNumber > 0 ? event.sequenceNumber : state.latestSequenceNumber + 1;
        state.latestSequenceNumber = Math.max(state.latestSequenceNumber, sequenceNumber);
        const storedEvent = { ...event, sequenceNumber };
        state.events.push(storedEvent);
        const evictTurnIds = state.policy.onAppend(storedEvent, this.now());
        if (evictTurnIds.length > 0) {
            this.evictTransientEvents(state, new Set(evictTurnIds));
        }
        return storedEvent;
    }
    pruneTransientEvents(nowMs: number = this.now(), graceMs: number = SEALED_TURN_TRANSIENT_GRACE_MS): number {
        let evicted = 0;
        for (const state of this.sessions.values()) {
            const expired = state.policy.collectExpired(nowMs, graceMs);
            if (expired.length === 0) {
                continue;
            }
            const before = state.evictedEvents;
            this.evictTransientEvents(state, new Set(expired));
            evicted += state.evictedEvents - before;
        }
        return evicted;
    }
    private evictTransientEvents(state: SessionEventState, turnIds: ReadonlySet<string>): void {
        const retained: SessionEvent[] = [];
        for (const event of state.events) {
            if (isTransientSessionEvent(event) && event.turnId && turnIds.has(event.turnId)) {
                state.evictedEvents += 1;
                continue;
            }
            retained.push(event);
        }
        state.events = retained;
    }
    async getEvents(sessionId: SessionId): Promise<SessionEvent[]> {
        return [...(this.sessions.get(sessionId)?.events ?? [])];
    }
    async getEventsAfter(sessionId: SessionId, sequenceNumber: number): Promise<SessionEvent[]> {
        return (this.sessions.get(sessionId)?.events ?? []).filter((event) => event.sequenceNumber > sequenceNumber);
    }
    async getLatestSequenceNumber(sessionId: SessionId): Promise<number> {
        return this.sessions.get(sessionId)?.latestSequenceNumber ?? 0;
    }
    async deleteSession(sessionId: SessionId): Promise<void> {
        this.sessions.delete(sessionId);
    }
    getStats(): SessionEventStoreStats {
        let events = 0;
        let evictedEvents = 0;
        let retainedTransient = 0;
        for (const state of this.sessions.values()) {
            events += state.events.length;
            evictedEvents += state.evictedEvents;
            for (const event of state.events) {
                if (isTransientSessionEvent(event)) {
                    retainedTransient += 1;
                }
            }
        }
        return { sessions: this.sessions.size, events, evictedEvents, retainedTransient };
    }
}
export function createInMemorySessionEventStore(options?: InMemorySessionEventStoreOptions): InMemorySessionEventStore {
    return new InMemorySessionEventStore(options);
}
