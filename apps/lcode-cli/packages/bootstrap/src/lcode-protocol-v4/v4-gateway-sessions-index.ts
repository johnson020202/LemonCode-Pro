import type { SessionEvent } from "@lcode/contracts";
import { SessionEventType } from "@lcode/contracts";
import type { SessionsIndexTopicFrame } from "@lcode/shared/lcode-protocol-v4";
import { parseSessionsIndexTopic, v4ConversationSubscribeParamsSchema } from "@lcode/shared/lcode-protocol-v4";
import { SessionsIndexPublisher } from "./sessions-index-publisher.js";
import { type V4SubscribeDispatchResult } from "./v4-gateway-contract.js";
import { type V4GatewayState } from "./v4-gateway-state.js";
import { emitReservation, subscribeDispatch } from "./v4-gateway-delivery.js";
export function fanOutToIndex(gateway: Pick<V4GatewayState, "controlReservations" | "flushStates" | "host" | "indexPublishers" | "localTtft" | "now" | "pausedConnections" | "publishers">, sessionId: string, event: SessionEvent): void {
    if (event.type === SessionEventType.ModelStreaming)
        return;
    publishCurrentSummaryToIndex(gateway, sessionId);
}
export function publishCurrentSummaryToIndex(gateway: Pick<V4GatewayState, "controlReservations" | "flushStates" | "host" | "indexPublishers" | "localTtft" | "now" | "pausedConnections" | "publishers">, sessionId: string): void {
    const getWorkspaceId = gateway.host.getSessionWorkspaceId;
    if (!getWorkspaceId)
        return;
    try {
        const workspaceId = getWorkspaceId.call(gateway.host, sessionId);
        if (!workspaceId)
            return;
        if (gateway.host.isDraftSession?.(sessionId))
            return;
        const indexPublisher = gateway.indexPublishers.get(workspaceId);
        if (!indexPublisher)
            return;
        const conversationPublisher = gateway.publishers.get(sessionId);
        if (!conversationPublisher)
            return;
        const changed = indexPublisher.ingestConversation(conversationPublisher.getSnapshot(), resolveIndexMeta(gateway, sessionId));
        if (changed)
            flushIndex(gateway, workspaceId);
    }
    catch (error) {
        gateway.host.onError?.("v4.sessionsIndex.ingest", error);
    }
}
export function resolveIndexMeta(gateway: Pick<V4GatewayState, "host" | "now">, sessionId: string): { createdAt: number; lastActivityAt: number; parentSessionId?: string; executionBindingId?: string; } {
    const meta = gateway.host.getSessionIndexMeta?.(sessionId);
    return {
        createdAt: meta?.createdAt ?? 0,
        lastActivityAt: meta?.lastActivityAt ?? gateway.now(),
        ...(meta?.parentSessionId ? { parentSessionId: meta.parentSessionId } : {}),
        ...(meta?.executionBindingId ? { executionBindingId: meta.executionBindingId } : {}),
    };
}
export function flushIndex(gateway: Pick<V4GatewayState, "controlReservations" | "flushStates" | "host" | "indexPublishers" | "localTtft" | "pausedConnections" | "publishers">, workspaceId: string, onlyConnectionId?: string): void {
    const publisher = gateway.indexPublishers.get(workspaceId);
    if (!publisher)
        return;
    for (const subscriptionId of publisher.subscriptionIds()) {
        const connectionId = publisher.connectionIdForSubscription(subscriptionId);
        if (connectionId === null ||
            gateway.pausedConnections.has(connectionId) ||
            (onlyConnectionId !== undefined && connectionId !== onlyConnectionId)) {
            continue;
        }
        const reservation = publisher.reserveFlush(subscriptionId);
        if (!reservation)
            continue;
        try {
            emitReservation(gateway, reservation);
        }
        catch (error) {
            gateway.host.onError?.("v4.sessionsIndex.emit", error);
        }
    }
}
export async function subscribeSessionsIndex(gateway: Pick<V4GatewayState, "controlReservations" | "createLogEpoch" | "flushStates" | "host" | "indexPublishers" | "localTtft" | "now" | "pausedConnections" | "publishers">, rawParams: unknown): Promise<V4SubscribeDispatchResult<SessionsIndexTopicFrame>> {
    const dispatch = await subscribeSessionsIndexReserved(gateway, rawParams);
    dispatch.commit();
    return dispatch;
}
export async function subscribeSessionsIndexReserved(gateway: Pick<V4GatewayState, "controlReservations" | "createLogEpoch" | "flushStates" | "host" | "indexPublishers" | "localTtft" | "now" | "pausedConnections" | "publishers">, rawParams: unknown): Promise<V4SubscribeDispatchResult<SessionsIndexTopicFrame>> {
    const params = v4ConversationSubscribeParamsSchema.parse(rawParams);
    const workspaceId = parseSessionsIndexTopic(params.topic);
    if (workspaceId === null) {
        throw new Error(`Not a sessions-index topic: ${params.topic}`);
    }
    const publisher = await ensureIndexPublisher(gateway, workspaceId, params.legacyTaskIds);
    gateway.indexPublishers.ensureActive();
    const result = publisher.subscribeReserved(params.connectionId, params.base);
    try {
        return subscribeDispatch(gateway, { subscriptionId: result.subscriptionId, mode: result.mode, logEpoch: publisher.logEpoch, }, result.reservation, () => flushIndex(gateway, workspaceId));
    }
    catch (error) {
        result.rollback();
        throw error;
    }
}
export async function ensureIndexPublisher(gateway: Pick<V4GatewayState, "controlReservations" | "createLogEpoch" | "flushStates" | "host" | "indexPublishers" | "localTtft" | "now" | "pausedConnections" | "publishers">, workspaceId: string, legacyTaskIds?: readonly string[]): Promise<SessionsIndexPublisher> {
    const existing = gateway.indexPublishers.get(workspaceId);
    const shouldRefreshLegacy = Boolean(legacyTaskIds?.length) && Boolean(gateway.host.refreshLegacySessionSummaries);
    if (existing && !shouldRefreshLegacy)
        return existing;
    return gateway.indexPublishers.runExclusive(workspaceId, () => ensureIndexPublisherExclusive(gateway, workspaceId, legacyTaskIds));
}
export async function ensureIndexPublisherExclusive(gateway: Pick<V4GatewayState, "controlReservations" | "createLogEpoch" | "flushStates" | "host" | "indexPublishers" | "localTtft" | "now" | "pausedConnections" | "publishers">, workspaceId: string, legacyTaskIds?: readonly string[]): Promise<SessionsIndexPublisher> {
    const refreshed = legacyTaskIds && legacyTaskIds.length > 0
        ? ((await gateway.host.refreshLegacySessionSummaries?.(workspaceId, legacyTaskIds)) ?? null)
        : null;
    const existing = gateway.indexPublishers.get(workspaceId);
    if (existing) {
        if (refreshed && existing.mergeMissingStoredSummaries(refreshed)) {
            flushIndex(gateway, workspaceId);
        }
        return existing;
    }
    const publisher = new SessionsIndexPublisher(workspaceId, gateway.createLogEpoch(`sessions-index/${workspaceId}`), gateway.now);
    const stored = refreshed ?? (await gateway.host.getStoredSessionSummaries?.(workspaceId)) ?? [];
    for (const summary of stored)
        publisher.seed(summary);
    const liveIds = gateway.host.listWorkspaceSessionIds?.(workspaceId) ?? [ ...gateway.publishers.keys(), ];
    for (const sessionId of liveIds) {
        const conversationPublisher = gateway.publishers.get(sessionId);
        if (!conversationPublisher)
            continue;
        if (gateway.host.isDraftSession?.(sessionId))
            continue;
        publisher.ingestConversation(conversationPublisher.getSnapshot(), resolveIndexMeta(gateway, sessionId));
    }
    gateway.indexPublishers.set(workspaceId, publisher);
    return publisher;
}
