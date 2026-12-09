import type { WorkspaceId } from "@lcode/contracts";
import { buildExecutionStateEntry, readRuntimeExecutionState } from "../execution-state.js";
import { SessionEventType, createSessionEvent, traceContextToLogContext } from "../deps.js";
import type { SessionEvent, TraceContext } from "../deps.js";
import { titleFromInput, slugify, projectIdFromDirectory } from "../helpers/index.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { recordToolUsageFromEvent } from "./usage-observability.js";
import { persistSessionShellEnvironmentSnapshot } from "./session-shell-environment.js";
import { persistRuntimeModelSelection } from "./turn-model.js";
import { persistDurableSessionEvent } from "./events-durable.js";
const SESSION_EVENT_APPEND_SUMMARY_FLUSH_COUNT = 100;
const SUMMARY_SESSION_EVENT_TYPES = new Set<SessionEventType>([
    SessionEventType.ModelStreaming,
    SessionEventType.ModelNetworkStatus,
    SessionEventType.StreamingToolLedgerUpdated,
    SessionEventType.ToolCallProgress,
]);
const LIFECYCLE_SESSION_EVENT_TYPES = new Set<SessionEventType>([
    SessionEventType.SessionTitleUpdated,
    SessionEventType.TurnStarted,
    SessionEventType.ModelRequest,
    SessionEventType.ModelComplete,
    SessionEventType.TurnComplete,
    SessionEventType.TurnError,
]);
interface SessionEventAppendAggregate {
    eventCount: number;
    eventType: SessionEventType;
    firstEventId: string;
    firstSessionEventSequenceNumber: number;
    lastEventId: string;
    lastSessionEventSequenceNumber: number;
    payloadBytes: number;
    payloadKinds: Record<string, number>;
}
const sessionEventAppendAggregates = new WeakMap<AgentRuntimeInternal, Map<string, SessionEventAppendAggregate>>();
export function createEvent(this: AgentRuntimeInternal, type: SessionEventType, payload: unknown, traceContext: TraceContext): SessionEvent {
    return createSessionEvent(type, this.sessionId, payload, { turnId: traceContext.turnId, traceId: traceContext.traceId, });
}
export async function appendEvent(this: AgentRuntimeInternal, event: SessionEvent, traceContext: TraceContext): Promise<void> {
    const shouldLogLifecycle = LIFECYCLE_SESSION_EVENT_TYPES.has(event.type);
    const startedAt = Date.now();
    if (shouldLogLifecycle) {
        this.logger?.info("Session event persistence started", {
            ...traceContextToLogContext(traceContext),
            event: "session.event.persistence.started",
            module: "core.runtime",
            sessionEventType: event.type,
            status: "started",
        });
    }
    let phase = "event_store.append";
    try {
        const storedEvent = await this.eventStore.append(event);
        phase = "session_event.persist_durable";
        await persistDurableSessionEvent.call(this, storedEvent, traceContext);
        phase = "session_event.record_usage";
        await recordToolUsageFromEvent(this, storedEvent, traceContext);
        phase = "session_event.notify_sinks";
        await this.notifyEventSinks(storedEvent, traceContext);
        if (shouldLogLifecycle) {
            this.logger?.info("Session event persistence completed", {
                ...traceContextToLogContext(traceContext),
                durationMs: Date.now() - startedAt,
                event: "session.event.persistence.completed",
                module: "core.runtime",
                sessionEventSequenceNumber: storedEvent.sequenceNumber,
                sessionEventType: storedEvent.type,
                status: "completed",
            });
        }
        if (recordSessionEventAppendAggregate.call(this, storedEvent, traceContext)) {
            return;
        }
        flushSessionEventAppendAggregates.call(this, traceContext, "low_frequency_event");
        this.logger?.debug("Session event appended", {
            ...traceContextToLogContext(traceContext),
            event: "event_store.appended",
            module: "core.runtime",
            sessionEventSequenceNumber: storedEvent.sequenceNumber,
            sessionEventType: storedEvent.type,
        });
    }
    catch (error) {
        if (shouldLogLifecycle) {
            this.logger?.warn("Session event persistence failed", {
                ...traceContextToLogContext(traceContext),
                durationMs: Date.now() - startedAt,
                errorMessage: error instanceof Error ? error.message : String(error),
                event: "session.event.persistence.failed",
                module: "core.runtime",
                phase,
                sessionEventType: event.type,
                status: "failed",
            });
        }
        throw error;
    }
}
function recordSessionEventAppendAggregate(this: AgentRuntimeInternal, event: SessionEvent, traceContext: TraceContext): boolean {
    if (!SUMMARY_SESSION_EVENT_TYPES.has(event.type)) {
        return false;
    }
    const aggregateKey = `${traceContext.turnId ?? "session"}:${event.type}`;
    const aggregateMap = getSessionEventAppendAggregateMap(this);
    const payloadKind = getPayloadKind(event.payload);
    const existing = aggregateMap.get(aggregateKey);
    if (existing) {
        existing.eventCount += 1;
        existing.lastEventId = String(event.id);
        existing.lastSessionEventSequenceNumber = event.sequenceNumber;
        existing.payloadBytes += measureJsonBytes(event.payload);
        existing.payloadKinds[payloadKind] = (existing.payloadKinds[payloadKind] ?? 0) + 1;
        if (existing.eventCount >= SESSION_EVENT_APPEND_SUMMARY_FLUSH_COUNT) {
            flushSessionEventAppendAggregate.call(this, aggregateKey, existing, traceContext, "count_threshold");
        }
        return true;
    }
    aggregateMap.set(aggregateKey, {
        eventCount: 1,
        eventType: event.type,
        firstEventId: String(event.id),
        firstSessionEventSequenceNumber: event.sequenceNumber,
        lastEventId: String(event.id),
        lastSessionEventSequenceNumber: event.sequenceNumber,
        payloadBytes: measureJsonBytes(event.payload),
        payloadKinds: { [payloadKind]: 1 },
    });
    return true;
}
function flushSessionEventAppendAggregates(this: AgentRuntimeInternal, traceContext: TraceContext, reason: "count_threshold" | "low_frequency_event"): void {
    const aggregateMap = sessionEventAppendAggregates.get(this);
    if (!aggregateMap || aggregateMap.size === 0) {
        return;
    }
    for (const [aggregateKey, aggregate] of aggregateMap) {
        flushSessionEventAppendAggregate.call(this, aggregateKey, aggregate, traceContext, reason);
    }
}
function flushSessionEventAppendAggregate(this: AgentRuntimeInternal, aggregateKey: string, aggregate: SessionEventAppendAggregate, traceContext: TraceContext, reason: "count_threshold" | "low_frequency_event"): void {
    const aggregateMap = sessionEventAppendAggregates.get(this);
    aggregateMap?.delete(aggregateKey);
    this.logger?.debug("Session event append summary", {
        ...traceContextToLogContext(traceContext),
        event: "event_store.appended.summary",
        eventCount: aggregate.eventCount,
        firstEventId: aggregate.firstEventId,
        firstSessionEventSequenceNumber: aggregate.firstSessionEventSequenceNumber,
        flushReason: reason,
        lastEventId: aggregate.lastEventId,
        lastSessionEventSequenceNumber: aggregate.lastSessionEventSequenceNumber,
        module: "core.runtime",
        payloadBytes: aggregate.payloadBytes,
        payloadKinds: aggregate.payloadKinds,
        sessionEventType: aggregate.eventType,
    });
}
function getSessionEventAppendAggregateMap(runtime: AgentRuntimeInternal): Map<string, SessionEventAppendAggregate> {
    let aggregateMap = sessionEventAppendAggregates.get(runtime);
    if (!aggregateMap) {
        aggregateMap = new Map();
        sessionEventAppendAggregates.set(runtime, aggregateMap);
    }
    return aggregateMap;
}
function getPayloadKind(payload: unknown): string {
    if (payload && typeof payload === "object" && !Array.isArray(payload)) {
        const kind = (payload as Record<string, unknown>).kind;
        if (typeof kind === "string" && kind.length > 0) {
            return kind;
        }
    }
    return "<missing>";
}
function measureJsonBytes(value: unknown): number {
    try {
        return Buffer.byteLength(JSON.stringify(value) ?? "null", "utf8");
    }
    catch {
        return 0;
    }
}
export async function notifyEventSinks(this: AgentRuntimeInternal, event: SessionEvent, traceContext: TraceContext): Promise<void> {
    for (const sink of this.eventSinks) {
        try {
            await sink.onSessionEvent(event);
        }
        catch (error) {
            this.logger?.warn("Session event sink failed", {
                ...traceContextToLogContext(traceContext),
                errorMessage: error instanceof Error ? error.message : String(error),
                event: "session_event_sink.failed",
                module: "core.runtime",
                sessionEventType: event.type,
                status: "failed",
            });
        }
    }
}
export function isSessionPersisted(this: AgentRuntimeInternal): boolean {
    return this.sessionPersisted;
}
export async function ensureSessionPersisted(this: AgentRuntimeInternal, input: string, traceContext: TraceContext): Promise<void> {
    if (!this.sessionStore || this.sessionPersisted)
        return;
    const startedAt = Date.now();
    let phase = "session_store.create";
    this.logger?.info("Session persistence started", {
        ...traceContextToLogContext(traceContext),
        event: "session.persistence.started",
        module: "core.runtime",
        sessionId: this.sessionId,
        status: "started",
    });
    try {
        const directory = this.workingDirectory;
        const persistedWorkspacePath = this.config.workspacePath ?? directory;
        const title = titleFromInput(input);
        const workspaceIdentity = this.config.memory?.workspaceIdentity?.trim();
        await this.sessionStore.createSession({
            id: this.sessionId,
            projectID: projectIdFromDirectory(directory),
            workspaceID: this.config.workspaceIdentity ?? (workspaceIdentity as WorkspaceId | undefined),
            parentID: this.config.parentSessionId,
            traceID: traceContext.traceId,
            taskType: this.config.taskType,
            slug: slugify(this.sessionId),
            directory: persistedWorkspacePath,
            path: persistedWorkspacePath,
            title,
            titleSource: "first_input",
            version: this.appVersion,
            permission: { mode: this.config.mode ?? "build", },
            ...(this.config.workspaceBinding
                ? {
                    initialEntries: [
                        {
                            id: `${this.sessionId}:worktree-binding`,
                            sessionID: this.sessionId,
                            type: "runtime/worktree_binding",
                            touchSession: false,
                            time: { created: Date.now(), updated: Date.now() },
                            data: this.config.workspaceBinding,
                        },
                    ],
                }
                : {}),
        });
        phase = "session_model_selection";
        const initialSelection = this.getSessionModelSelection();
        if (initialSelection)
            await persistRuntimeModelSelection(this, initialSelection);
        phase = "session_shell_snapshot";
        await persistSessionShellEnvironmentSnapshot(this, traceContext);
        phase = "session_execution_state";
        await this.sessionStore.saveSessionEntry?.(buildExecutionStateEntry(this.sessionId, readRuntimeExecutionState(this)));
        this.sessionPersisted = true;
        this.logger?.debug("Session persisted", {
            ...traceContextToLogContext(traceContext),
            event: "session.persisted",
            module: "core.runtime",
            status: "completed",
        });
        phase = "session_title_event";
        await this.appendEvent(this.createEvent(SessionEventType.SessionTitleUpdated, { previousTitle: "", source: "first_input", title, }, traceContext), traceContext);
        this.logger?.info("Session persistence completed", {
            ...traceContextToLogContext(traceContext),
            durationMs: Date.now() - startedAt,
            event: "session.persistence.completed",
            module: "core.runtime",
            sessionId: this.sessionId,
            status: "completed",
        });
    }
    catch (error) {
        this.logger?.warn("Session persistence failed", {
            ...traceContextToLogContext(traceContext),
            durationMs: Date.now() - startedAt,
            errorMessage: error instanceof Error ? error.message : String(error),
            event: "session.persistence.failed",
            module: "core.runtime",
            phase,
            sessionId: this.sessionId,
            status: "failed",
        });
        throw error;
    }
}
