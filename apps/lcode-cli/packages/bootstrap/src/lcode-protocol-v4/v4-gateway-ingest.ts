import type { SessionEvent, TargetChangedPayload } from "@lcode/contracts";
import type { ConversationSnapshot } from "@lcode/shared/lcode-protocol-v4";
import { SessionEventType } from "@lcode/contracts";
import { ProjectionPayloadTooLargeError } from "./conversation-topic-publisher.js";
import { type V4GatewayState } from "./v4-gateway-state.js";
import { ProjectionEventCommitWaitError } from "./v4-gateway-errors.js";
import { ensurePublisher } from "./v4-gateway-publishers.js";
import { fanOutToIndex } from "./v4-gateway-sessions-index.js";
import { normalizeRuntimeEventSequence, resolveProjectionEventCommit, rejectProjectionEventCommit } from "./v4-gateway-sequence.js";
import { scheduleFlush } from "./v4-gateway-delivery.js";
const MAX_TELEMETRY_EVENT_IDS = 2000;
export function updateSharedContextImport(gateway: Pick<V4GatewayState, "controlReservations" | "flushStates" | "host" | "localTtft" | "pausedConnections" | "publishers">, sessionId: string, source: ConversationSnapshot["sharedContextImport"]): void {
    const publisher = gateway.publishers.get(sessionId);
    if (!publisher)
        return;
    publisher.seedSharedContextImport(source);
    for (const [routeKey, state] of gateway.flushStates) {
        if (state.sessionId === sessionId)
            scheduleFlush(gateway, routeKey, state, publisher);
    }
}
export function ingest(gateway: Pick<V4GatewayState, "controlReservations" | "createLogEpoch" | "cuaPermissionNormalizer" | "disposed" | "flushStates" | "host" | "hydratedSessions" | "hydrationBuffers" | "inbox" | "indexPublishers" | "localTtft" | "now" | "pausedConnections" | "projectionEventCommitWaiters" | "projectionFaultedSessions" | "publishers" | "rawSequenceStates" | "telemetryEventIds" | "telemetryNormalizer">, sessionId: string, event: SessionEvent): void {
    if (gateway.disposed)
        return;
    const hydrationBuffer = gateway.hydrationBuffers.get(sessionId);
    if (hydrationBuffer) {
        const eventId = String(event.id);
        if (hydrationBuffer.eventIds.has(eventId))
            return;
        hydrationBuffer.eventIds.add(eventId);
        hydrationBuffer.rawEvents.push(event);
    }
    emitLiveTelemetryFact(gateway, sessionId, event);
    for (const normalizedEvent of normalizeRuntimeEventSequence(gateway, sessionId, event)) {
        try {
            gateway.localTtft.event(sessionId, normalizedEvent);
        }
        catch (error) {
            try {
                gateway.host.onError?.("v4.localTtft.observe", error);
            }
            catch {
            }
        }
        ingestNormalizedEvent(gateway, sessionId, normalizedEvent);
    }
}
export function emitLiveTelemetryFact(gateway: Pick<V4GatewayState, "cuaPermissionNormalizer" | "host" | "publishers" | "telemetryEventIds" | "telemetryNormalizer">, sessionId: string, event: SessionEvent): void {
    const eventId = String(event.id);
    const telemetryEventKey = `${sessionId}\0${eventId}`;
    if (gateway.telemetryEventIds.has(telemetryEventKey))
        return;
    gateway.telemetryEventIds.add(telemetryEventKey);
    if (gateway.telemetryEventIds.size > MAX_TELEMETRY_EVENT_IDS) {
        const oldest = gateway.telemetryEventIds.values().next().value;
        if (typeof oldest === "string")
            gateway.telemetryEventIds.delete(oldest);
    }
    try {
        const config = gateway.publishers.get(sessionId)?.getSnapshot().config ??
            gateway.host.getSessionConfigSeed?.(sessionId) ??
            undefined;
        const fact = gateway.telemetryNormalizer.normalize(sessionId, event, {
            memoryEnabled: gateway.host.getSessionMemoryEnabled?.(sessionId),
            modelName: config?.model,
            modelProvider: config?.provider,
        });
        if (fact) {
            gateway.host.emitConversationTelemetryFact?.(fact);
        }
    }
    catch (error) {
        gateway.host.onError?.("v4.telemetry.normalize", error);
    }
    try {
        const observation = gateway.cuaPermissionNormalizer.normalize(sessionId, event);
        if (observation)
            gateway.host.emitCuaPermissionObservation?.(observation);
    }
    catch (error) {
        gateway.host.onError?.("v4.cuaPermissionObservation.normalize", error);
    }
}
export function ingestNormalizedEvent(gateway: Pick<V4GatewayState, "controlReservations" | "createLogEpoch" | "flushStates" | "host" | "hydratedSessions" | "inbox" | "indexPublishers" | "localTtft" | "now" | "pausedConnections" | "projectionEventCommitWaiters" | "projectionFaultedSessions" | "publishers" | "rawSequenceStates">, sessionId: string, event: SessionEvent): void {
    const publisher = ensurePublisher(gateway, sessionId);
    const promotedQueueRemoval = event.type === SessionEventType.TurnSteerDiscarded &&
        (event.payload as { reason?: string; }).reason === "promoted";
    const removedQueueItems = event.type === SessionEventType.TurnSteerDrained ||
        event.type === SessionEventType.TurnSteerDiscarded
        ? ((event.payload as { pendingInputIds?: string[]; }).pendingInputIds ?? []).flatMap((queueItemId) => {
            const item = publisher
                .getSnapshot()
                .queue.items.find((candidate) => candidate.queueItemId === queueItemId);
            return item ? [item] : [];
        })
        : [];
    try {
        publisher.ingest(event);
    }
    catch (error) {
        const commitError = error instanceof ProjectionEventCommitWaitError
            ? error
            : new ProjectionEventCommitWaitError("fault.projectionEventCommit.applyFailed", `projection failed to apply event ${String(event.id)}`, { cause: error });
        rejectProjectionEventCommit(gateway, sessionId, String(event.id), commitError);
        if (!(error instanceof ProjectionPayloadTooLargeError))
            throw error;
        gateway.host.onError?.("v4.projection.payloadTooLarge", error);
        if (!gateway.projectionFaultedSessions.has(sessionId)) {
            gateway.projectionFaultedSessions.add(sessionId);
            void Promise.resolve(gateway.host.terminateTurnForProjectionFault?.(sessionId, error.reasonCode)).catch((terminateError) => {
                gateway.host.onError?.("v4.projection.terminate", terminateError);
            });
        }
        return;
    }
    resolveProjectionEventCommit(gateway, sessionId, String(event.id));
    if (event.type === SessionEventType.TargetChanged &&
        (event.payload as TargetChangedPayload).target?.status === "complete") {
        try {
            gateway.host.onTargetCompleted?.(sessionId, event);
        }
        catch (error) {
            gateway.host.onError?.("v4.projection.targetCompleted", error);
        }
    }
    if (event.type === SessionEventType.TurnComplete || event.type === SessionEventType.TurnError) {
        gateway.projectionFaultedSessions.delete(sessionId);
    }
    if (event.type === SessionEventType.TurnSteerQueued) {
        const queueItemId = (event.payload as { pendingInputId?: string; }).pendingInputId;
        const item = queueItemId
            ? publisher
                .getSnapshot()
                .queue.items.find((candidate) => candidate.queueItemId === queueItemId)
            : undefined;
        if (item)
            gateway.inbox.pinLiveInput(sessionId, item);
    }
    if (!promotedQueueRemoval) {
        if (removedQueueItems.length > 0) {
            gateway.host.invalidatePersistentCommandFacts?.(sessionId);
        }
        for (const item of removedQueueItems) {
            gateway.inbox.releaseLiveInput({ sessionId, commandId: item.sourceCommandId, });
        }
    }
    if (event.type === SessionEventType.SessionInputPromoted) {
        const sourceCommandId = (event.payload as { sourceCommandId?: string; }).sourceCommandId;
        if (sourceCommandId) {
            gateway.host.invalidatePersistentCommandFacts?.(sessionId);
            gateway.inbox.releaseLiveInput({ sessionId, commandId: sourceCommandId });
        }
    }
    if (publisher.getDroppedContentStreamEventCount() > 0 &&
        gateway.hydratedSessions.has(sessionId)) {
        gateway.hydratedSessions.delete(sessionId);
        gateway.host.onError?.("v4.assistantConservation", new Error(`projection dropped content stream events for session ${sessionId}; scheduling re-hydration`));
    }
    for (const [routeKey, state] of gateway.flushStates) {
        if (state.sessionId !== sessionId)
            continue;
        scheduleFlush(gateway, routeKey, state, publisher);
    }
    fanOutToIndex(gateway, sessionId, event);
}
