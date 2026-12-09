import type { MessageWithParts, SessionEvent } from "@lcode/contracts";
import type { LCodeWorkspaceRef } from "@lcode/shared";
import { ConversationTopicPublisher, ProjectionPayloadTooLargeError } from "./conversation-topic-publisher.js";
import { type PersistedEventsLoadResult } from "./v4-gateway-contract.js";
import { type HydrationBuffer, type RawSequenceState, type V4GatewayState } from "./v4-gateway-state.js";
import { ProjectionEventCommitWaitError } from "./v4-gateway-errors.js";
import { ensurePublisher, seedPublisherConfig, seedPublisherUsage } from "./v4-gateway-publishers.js";
import { publishCurrentSummaryToIndex } from "./v4-gateway-sessions-index.js";
import { normalizeRuntimeEventSequence, resolveProjectionEventCommit, rejectProjectionEventCommit, rejectProjectionEventWaiters } from "./v4-gateway-sequence.js";
import { scheduleFlush, emitReservation } from "./v4-gateway-delivery.js";
export function ensureColdReadyPublisher(gateway: Pick<V4GatewayState, "coldResume" | "controlReservations" | "createLogEpoch" | "disposed" | "flushStates" | "host" | "hydratedSessions" | "hydrationBuffers" | "hydrationInFlight" | "indexPublishers" | "localTtft" | "now" | "pausedConnections" | "projectionEventCommitWaiters" | "publishers" | "rawSequenceStates" | "readyFlights">, sessionId: string, resumeThoughtLevel?: string, workspace?: LCodeWorkspaceRef): Promise<ConversationTopicPublisher> {
    const existingFlight = gateway.readyFlights.get(sessionId);
    if (existingFlight)
        return existingFlight;
    const operation = Promise.resolve().then(async () => {
        const persistedMessages = await gateway.coldResume.ensureResumed(sessionId, resumeThoughtLevel, workspace);
        return hydratePublisher(gateway, sessionId, persistedMessages);
    });
    gateway.readyFlights.set(sessionId, operation);
    const clear = () => {
        if (gateway.readyFlights.get(sessionId) === operation)
            gateway.readyFlights.delete(sessionId);
    };
    void operation.then(clear, clear);
    return operation;
}
export function hydratePublisher(gateway: Pick<V4GatewayState, "controlReservations" | "createLogEpoch" | "disposed" | "flushStates" | "host" | "hydratedSessions" | "hydrationBuffers" | "hydrationInFlight" | "indexPublishers" | "localTtft" | "now" | "pausedConnections" | "projectionEventCommitWaiters" | "publishers" | "rawSequenceStates">, sessionId: string, persistedMessages?: MessageWithParts[], forceRebuild = false): Promise<ConversationTopicPublisher> {
    const existing = gateway.publishers.get(sessionId);
    if (existing && gateway.hydratedSessions.has(sessionId))
        return Promise.resolve(existing);
    const inFlight = gateway.hydrationInFlight.get(sessionId);
    if (inFlight)
        return inFlight;
    const buffer: HydrationBuffer = { cancelled: false, eventIds: new Set<string>(), rawEvents: [], };
    gateway.hydrationBuffers.set(sessionId, buffer);
    const hydration = performHydration(gateway, sessionId, buffer, persistedMessages, forceRebuild).finally(() => {
        if (gateway.hydrationBuffers.get(sessionId) === buffer) {
            gateway.hydrationBuffers.delete(sessionId);
        }
        if (gateway.hydrationInFlight.get(sessionId) === hydration) {
            gateway.hydrationInFlight.delete(sessionId);
        }
    });
    gateway.hydrationInFlight.set(sessionId, hydration);
    return hydration;
}
export async function performHydration(gateway: Pick<V4GatewayState, "controlReservations" | "createLogEpoch" | "disposed" | "flushStates" | "host" | "hydratedSessions" | "hydrationBuffers" | "indexPublishers" | "localTtft" | "now" | "pausedConnections" | "projectionEventCommitWaiters" | "publishers" | "rawSequenceStates">, sessionId: string, buffer: HydrationBuffer, persistedMessages?: MessageWithParts[], forceRebuild = false): Promise<ConversationTopicPublisher> {
    const existingAtStart = gateway.publishers.get(sessionId);
    const liveSessionAtStart = gateway.host.sessionExists(sessionId);
    const hydrationStartedAt = performance.now();
    gateway.host.onDebug?.(`v4 hydrate started session=${sessionId} liveSessionAtStart=${String(liveSessionAtStart)} ` +
        `existingPublisherAtStart=${String(existingAtStart !== undefined)} ` +
        `persistedMessages=${String(persistedMessages?.length ?? 0)}`);
    const loaded: PersistedEventsLoadResult = gateway.host.loadPersistedEvents
        ? await gateway.host.loadPersistedEvents(sessionId, persistedMessages).catch((error) => {
            gateway.host.onError?.("v4.hydrate", error, {
                durationMs: Math.max(0, Math.round(performance.now() - hydrationStartedAt)),
                existingPublisherAtStart: existingAtStart !== undefined,
                liveSessionAtStart,
                phase: "loadPersistedEvents",
                persistedMessages: persistedMessages?.length ?? 0,
                sessionId,
            });
            return { events: [] as SessionEvent[], synthesized: false, sourceEventSeq: 0 };
        })
        : { events: [] as SessionEvent[], synthesized: false, sourceEventSeq: 0 };
    gateway.host.onDebug?.(`v4 hydrate loaded session=${sessionId} events=${loaded.events.length} ` +
        `synthesized=${String(loaded.synthesized)} sourceEventSeq=${String(loaded.sourceEventSeq ?? 0)} ` +
        `durationMs=${String(Math.max(0, Math.round(performance.now() - hydrationStartedAt)))}`);
    if (gateway.disposed || buffer.cancelled) {
        throw new Error(`v4 hydration cancelled for session ${sessionId}`);
    }
    const latestPublisher = gateway.publishers.get(sessionId);
    const existingDroppedContent = latestPublisher !== undefined && latestPublisher.getDroppedContentStreamEventCount() > 0;
    if (existingAtStart &&
        latestPublisher === existingAtStart &&
        !loaded.synthesized &&
        !forceRebuild &&
        !existingDroppedContent) {
        gateway.hydrationBuffers.delete(sessionId);
        seedPublisherConfig(gateway, sessionId, latestPublisher);
        if (loaded.sharedContextImport) {
            latestPublisher.seedSharedContextImport(loaded.sharedContextImport);
        }
        await seedPublisherUsage(gateway, sessionId, latestPublisher, persistedMessages, loaded.usageSeed);
        gateway.hydratedSessions.add(sessionId);
        publishCurrentSummaryToIndex(gateway, sessionId);
        return latestPublisher;
    }
    const publisher = latestPublisher ?? existingAtStart ?? ensurePublisher(gateway, sessionId);
    rejectProjectionEventWaiters(gateway, sessionId, new ProjectionEventCommitWaitError("fault.projectionEventCommit.rehydrated", `conversation projection rehydrated while waiting for event commit: ${sessionId}`));
    publisher.rehydrate(loaded.events, {
        onPayloadTooLarge: (error) => gateway.host.onError?.("v4.hydrate.payloadTooLarge", error, { phase: "publisher.rehydrate", sessionId, }),
    });
    if (loaded.sharedContextImport) {
        publisher.seedSharedContextImport(loaded.sharedContextImport);
    }
    if (loaded.subagentsSeed)
        publisher.seedSubagents(loaded.subagentsSeed);
    if (loaded.usageSeed)
        publisher.seedUsage(loaded.usageSeed);
    const sourceEventSeq = Math.max(0, loaded.sourceEventSeq ??
        (loaded.synthesized
            ? 0
            : loaded.events.reduce((maximum, event) => Math.max(maximum, event.sequenceNumber), 0)));
    const previousSequenceState = gateway.rawSequenceStates.get(sessionId);
    const sequenceState: RawSequenceState = {
        sourceEventSeq,
        offset: publisher.getSnapshot().seq - sourceEventSeq,
        lastTransportSeq: publisher.getSnapshot().seq,
        seenEventIds: new Set(loaded.events.map((event) => String(event.id))),
        appliedEventIds: new Set(loaded.events.map((event) => String(event.id))),
        failedEventById: new Map(previousSequenceState?.failedEventById),
        pendingByRawSeq: new Map(),
        recentRawEventsById: new Map(),
    };
    gateway.rawSequenceStates.set(sessionId, sequenceState);
    const replayByEventId = new Map<string, SessionEvent>();
    for (const rawEvent of previousSequenceState?.recentRawEventsById.values() ?? []) {
        if (rawEvent.sequenceNumber <= 0 || rawEvent.sequenceNumber > sourceEventSeq) {
            replayByEventId.set(String(rawEvent.id), rawEvent);
        }
    }
    for (const rawEvent of buffer.rawEvents) {
        if (rawEvent.sequenceNumber <= 0 || rawEvent.sequenceNumber > sourceEventSeq) {
            replayByEventId.set(String(rawEvent.id), rawEvent);
        }
    }
    const replayEvents = [...replayByEventId.values()].sort((left, right) => {
        if (left.sequenceNumber > 0 && right.sequenceNumber > 0) {
            return left.sequenceNumber - right.sequenceNumber;
        }
        if (left.sequenceNumber > 0)
            return -1;
        if (right.sequenceNumber > 0)
            return 1;
        return 0;
    });
    for (const rawEvent of replayEvents) {
        for (const normalized of normalizeRuntimeEventSequence(gateway, sessionId, rawEvent)) {
            try {
                publisher.ingest(normalized);
                resolveProjectionEventCommit(gateway, sessionId, String(normalized.id));
            }
            catch (error) {
                rejectProjectionEventCommit(gateway, sessionId, String(normalized.id), new ProjectionEventCommitWaitError("fault.projectionEventCommit.applyFailed", `projection failed to apply hydrated event ${String(normalized.id)}`, { cause: error }));
                if (!(error instanceof ProjectionPayloadTooLargeError))
                    throw error;
                gateway.host.onError?.("v4.hydrate.payloadTooLarge", error, { phase: "replayBufferedEvents", sessionId, });
            }
        }
    }
    if (gateway.hydrationBuffers.get(sessionId) === buffer) {
        gateway.hydrationBuffers.delete(sessionId);
    }
    seedPublisherConfig(gateway, sessionId, publisher);
    if (loaded.usageSeed === undefined) {
        await seedPublisherUsage(gateway, sessionId, publisher, persistedMessages);
    }
    for (const [routeKey, state] of gateway.flushStates) {
        if (state.sessionId !== sessionId)
            continue;
        if (!publisher.hasSubscription(state.subscriptionId, state.connectionId))
            continue;
        if (state.timer) {
            clearTimeout(state.timer);
            state.timer = null;
        }
        if (gateway.pausedConnections.has(state.connectionId))
            continue;
        const reservation = publisher.reserveFlush(state.subscriptionId);
        if (!reservation)
            continue;
        try {
            emitReservation(gateway, reservation);
        }
        catch (error) {
            gateway.host.onError?.("v4.hydrate.subscriptionResync", error, { phase: "subscriptionResync", sessionId, });
            scheduleFlush(gateway, routeKey, state, publisher);
        }
    }
    gateway.hydratedSessions.add(sessionId);
    publishCurrentSummaryToIndex(gateway, sessionId);
    return publisher;
}
