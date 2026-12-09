import type { SessionEvent } from "@lcode/contracts";
import { SessionEventType } from "@lcode/contracts";
import { type V4GatewayState } from "./v4-gateway-state.js";
import { ProjectionEventCommitWaitError } from "./v4-gateway-errors.js";
import { ingest } from "./v4-gateway-ingest.js";
import { flushIndex } from "./v4-gateway-sessions-index.js";
import { deleteBinaryReadCacheEntry } from "./v4-gateway-binary-cache.js";
import { rejectProjectionEventWaiters } from "./v4-gateway-sequence.js";
export const DETACHED_CHILD_PUBLISHER_GRACE_MS = 120000;
type SessionRuntimeCleanupState = Pick<V4GatewayState, "attachmentUploads" | "binaryReadCache" | "binaryReadCacheBytes" | "controlReservations" | "detachedChildParent" | "detachedChildrenByParent" | "detachedLiveSessions" | "detachedTerminalAt" | "flushStates" | "host" | "hydratedSessions" | "hydrationBuffers" | "hydrationInFlight" | "inbox" | "indexPublishers" | "localTtft" | "pausedConnections" | "projectionEventCommitWaiters" | "projectionFaultedSessions" | "publishers" | "rawSequenceStates" | "readyFlights" | "telemetryNormalizer">;
export function ingestDetachedLiveSession(gateway: Pick<V4GatewayState, "controlReservations" | "createLogEpoch" | "cuaPermissionNormalizer" | "detachedChildParent" | "detachedChildrenByParent" | "detachedLiveSessions" | "detachedTerminalAt" | "disposed" | "flushStates" | "host" | "hydratedSessions" | "hydrationBuffers" | "inbox" | "indexPublishers" | "localTtft" | "now" | "pausedConnections" | "projectionEventCommitWaiters" | "projectionFaultedSessions" | "publishers" | "rawSequenceStates" | "telemetryEventIds" | "telemetryNormalizer">, sessionId: string, event: SessionEvent, parentSessionId?: string): void {
    if (!gateway.detachedLiveSessions.has(sessionId)) {
        gateway.host.onDebug?.(`register detached live child publisher session=${sessionId}`);
    }
    gateway.detachedLiveSessions.add(sessionId);
    if (parentSessionId && parentSessionId !== sessionId) {
        gateway.detachedChildParent.set(sessionId, parentSessionId);
        let children = gateway.detachedChildrenByParent.get(parentSessionId);
        if (!children) {
            children = new Set();
            gateway.detachedChildrenByParent.set(parentSessionId, children);
        }
        children.add(sessionId);
    }
    if (event.type === SessionEventType.TurnComplete || event.type === SessionEventType.TurnError) {
        gateway.detachedTerminalAt.set(sessionId, Date.now());
    }
    else if (event.type === SessionEventType.TurnStarted) {
        gateway.detachedTerminalAt.delete(sessionId);
    }
    ingest(gateway, sessionId, event);
}
export function pruneDetachedChildPublishers(gateway: SessionRuntimeCleanupState, nowMs: number = Date.now(), graceMs: number = DETACHED_CHILD_PUBLISHER_GRACE_MS): number {
    let released = 0;
    for (const [childId, terminalAt] of Array.from(gateway.detachedTerminalAt)) {
        if (nowMs - terminalAt < graceMs)
            continue;
        if (gateway.host.sessionExists(childId))
            continue;
        if (gateway.publishers.get(childId)?.hasSubscribers())
            continue;
        releaseDetachedChild(gateway, childId);
        released += 1;
    }
    return released;
}
export function releaseDetachedChild(gateway: SessionRuntimeCleanupState, childId: string): void {
    gateway.host.onDebug?.(`release detached live child publisher session=${childId}`);
    cleanupSessionRuntime(gateway, childId, { clearCommandInbox: false, notifyIndexRemoved: false });
}
export function disposeSession(gateway: SessionRuntimeCleanupState, sessionId: string): void {
    cleanupSessionRuntime(gateway, sessionId, { clearCommandInbox: false, notifyIndexRemoved: true, });
}
export function deactivateSession(gateway: SessionRuntimeCleanupState, sessionId: string): void {
    cleanupSessionRuntime(gateway, sessionId, { clearCommandInbox: true, notifyIndexRemoved: false, });
}
export function assertSessionRuntimeDeactivatable(gateway: Pick<V4GatewayState, "inbox">, sessionId: string): void {
    if (!gateway.inbox.hasPinnedSessionState(sessionId))
        return;
    throw new Error(`Session command inbox is still pinned: ${sessionId}`);
}
export function hasConversationSubscribers(gateway: Pick<V4GatewayState, "publishers">, sessionId: string): boolean {
    return gateway.publishers.get(sessionId)?.hasSubscribers() ?? false;
}
export function collectMemoryDiagnostics(gateway: Pick<V4GatewayState, "detachedLiveSessions" | "detachedTerminalAt" | "publishers" | "rawSequenceStates">): Record<string, number> {
    return {
        publishers: gateway.publishers.size,
        detachedLive: gateway.detachedLiveSessions.size,
        detachedTerminal: gateway.detachedTerminalAt.size,
        rawSeqStates: gateway.rawSequenceStates.size,
    };
}
export function cleanupSessionRuntime(gateway: SessionRuntimeCleanupState, sessionId: string, options: { clearCommandInbox: boolean; notifyIndexRemoved: boolean; }): void {
    if (options.clearCommandInbox) {
        assertSessionRuntimeDeactivatable(gateway, sessionId);
    }
    rejectProjectionEventWaiters(gateway, sessionId, new ProjectionEventCommitWaitError("fault.projectionEventCommit.disposed", `conversation session disposed while waiting for projection event commit: ${sessionId}`));
    gateway.attachmentUploads.clearSession(sessionId);
    for (const [key, entry] of gateway.binaryReadCache) {
        if (entry.sessionId === sessionId)
            deleteBinaryReadCacheEntry(gateway, key);
    }
    if (options.notifyIndexRemoved) {
        try {
            const workspaceId = gateway.host.getSessionWorkspaceId?.(sessionId) ?? null;
            if (workspaceId !== null) {
                const indexPublisher = gateway.indexPublishers.get(workspaceId);
                if (indexPublisher?.removeSession(sessionId)) {
                    flushIndex(gateway, workspaceId);
                }
            }
        }
        catch (error) {
            gateway.host.onError?.("v4.sessionsIndex.remove", error);
        }
    }
    for (const [routeKey, state] of gateway.flushStates) {
        if (state.sessionId !== sessionId)
            continue;
        if (state.timer)
            clearTimeout(state.timer);
        gateway.flushStates.delete(routeKey);
    }
    gateway.publishers.delete(sessionId);
    gateway.hydratedSessions.delete(sessionId);
    const hydrationBuffer = gateway.hydrationBuffers.get(sessionId);
    if (hydrationBuffer)
        hydrationBuffer.cancelled = true;
    gateway.hydrationBuffers.delete(sessionId);
    gateway.hydrationInFlight.delete(sessionId);
    gateway.readyFlights.delete(sessionId);
    gateway.rawSequenceStates.delete(sessionId);
    if (options.clearCommandInbox)
        gateway.inbox.clearSession(sessionId);
    gateway.telemetryNormalizer.clearSession(sessionId);
    gateway.detachedLiveSessions.delete(sessionId);
    gateway.projectionFaultedSessions.delete(sessionId);
    gateway.detachedTerminalAt.delete(sessionId);
    const parentId = gateway.detachedChildParent.get(sessionId);
    if (parentId !== undefined) {
        gateway.detachedChildParent.delete(sessionId);
        const siblings = gateway.detachedChildrenByParent.get(parentId);
        siblings?.delete(sessionId);
        if (siblings && siblings.size === 0)
            gateway.detachedChildrenByParent.delete(parentId);
    }
    const children = gateway.detachedChildrenByParent.get(sessionId);
    if (children) {
        gateway.detachedChildrenByParent.delete(sessionId);
        for (const childId of children) {
            gateway.detachedChildParent.delete(childId);
            if (gateway.host.sessionExists(childId))
                continue;
            releaseDetachedChild(gateway, childId);
        }
    }
}
export function dispose(gateway: Pick<V4GatewayState, "attachmentPruneTimer" | "attachmentUploads" | "binaryReadCache" | "binaryReadCacheBytes" | "coldResume" | "configPublishers" | "detachedChildParent" | "detachedChildrenByParent" | "detachedLiveSessions" | "detachedTerminalAt" | "disposed" | "flushStates" | "hydratedSessions" | "hydrationBuffers" | "hydrationInFlight" | "indexPublishers" | "localTtft" | "pausedConnections" | "projectionEventCommitWaiters" | "projectionFaultedSessions" | "publishers" | "rawSequenceStates" | "readyFlights" | "telemetryEventIds">): void {
    gateway.disposed = true;
    gateway.localTtft.clear();
    for (const sessionId of gateway.projectionEventCommitWaiters.keys()) {
        rejectProjectionEventWaiters(gateway, sessionId, new ProjectionEventCommitWaitError("fault.projectionEventCommit.gatewayDisposed", "conversation gateway disposed while waiting for projection event commit"));
    }
    clearInterval(gateway.attachmentPruneTimer);
    gateway.attachmentUploads.clear();
    gateway.binaryReadCache.clear();
    gateway.binaryReadCacheBytes = 0;
    for (const state of gateway.flushStates.values()) {
        if (state.timer)
            clearTimeout(state.timer);
    }
    gateway.flushStates.clear();
    gateway.publishers.clear();
    gateway.hydratedSessions.clear();
    for (const buffer of gateway.hydrationBuffers.values())
        buffer.cancelled = true;
    gateway.hydrationBuffers.clear();
    gateway.hydrationInFlight.clear();
    gateway.readyFlights.clear();
    gateway.rawSequenceStates.clear();
    gateway.telemetryEventIds.clear();
    gateway.detachedLiveSessions.clear();
    gateway.detachedChildParent.clear();
    gateway.detachedChildrenByParent.clear();
    gateway.detachedTerminalAt.clear();
    gateway.projectionFaultedSessions.clear();
    gateway.coldResume.clear();
    gateway.indexPublishers.dispose();
    gateway.configPublishers.clear();
    gateway.pausedConnections.clear();
}
