import type { ConversationTopicFrame } from "@lcode/shared/lcode-protocol-v4";
import { DELIVERY_PROFILES, parseConversationTopic, parseSessionsIndexTopic, parseWorkspaceConfigTopic, v4ConversationSubscribeParamsSchema, v4ConversationUnsubscribeParamsSchema } from "@lcode/shared/lcode-protocol-v4";
import { type V4SubscribeDispatchResult } from "./v4-gateway-contract.js";
import { type V4GatewayState } from "./v4-gateway-state.js";
import { hasLiveConversation } from "./v4-gateway-publishers.js";
import { ensureColdReadyPublisher, hydratePublisher } from "./v4-gateway-hydration.js";
import { scheduleFlush, subscribeDispatch, subscriptionRouteKey } from "./v4-gateway-delivery.js";
export async function subscribe(gateway: Pick<V4GatewayState, "coldResume" | "controlReservations" | "createLogEpoch" | "detachedLiveSessions" | "disposed" | "flushStates" | "host" | "hydratedSessions" | "hydrationBuffers" | "hydrationInFlight" | "indexPublishers" | "localTtft" | "now" | "pausedConnections" | "projectionEventCommitWaiters" | "publishers" | "rawSequenceStates" | "readyFlights">, rawParams: unknown): Promise<V4SubscribeDispatchResult<ConversationTopicFrame>> {
    const dispatch = await subscribeReserved(gateway, rawParams);
    dispatch.commit();
    return dispatch;
}
export async function subscribeReserved(gateway: Pick<V4GatewayState, "coldResume" | "controlReservations" | "createLogEpoch" | "detachedLiveSessions" | "disposed" | "flushStates" | "host" | "hydratedSessions" | "hydrationBuffers" | "hydrationInFlight" | "indexPublishers" | "localTtft" | "now" | "pausedConnections" | "projectionEventCommitWaiters" | "publishers" | "rawSequenceStates" | "readyFlights">, rawParams: unknown): Promise<V4SubscribeDispatchResult<ConversationTopicFrame>> {
    const params = v4ConversationSubscribeParamsSchema.parse(rawParams);
    const sessionId = parseConversationTopic(params.topic);
    if (sessionId === null) {
        throw new Error(`Unsupported topic: ${params.topic}`);
    }
    const isLiveConversation = hasLiveConversation(gateway, sessionId);
    gateway.host.onDebug?.(`subscribe conversation session=${sessionId} coldResume=${String(!isLiveConversation)}`);
    const restoreStartedAt = performance.now();
    const existingReady = gateway.readyFlights.get(sessionId);
    const publisher = existingReady
        ? await existingReady
        : !isLiveConversation
            ? await ensureColdReadyPublisher(gateway, sessionId, params.resumeThoughtLevel, params.workspace)
            : await hydratePublisher(gateway, sessionId);
    const cliSessionRestoreMs = !isLiveConversation
        ? Math.max(0, Math.round(performance.now() - restoreStartedAt))
        : undefined;
    const profileName = params.clientMode === "desktop-continuous" ? "continuous" : "replayable";
    const initialFrameEncodeStartedAt = performance.now();
    const result = publisher.subscribeReserved({ connectionId: params.connectionId, base: params.base, deliveryProfile: profileName, });
    const routeKey = subscriptionRouteKey(params.topic, result.ack.subscriptionId, params.connectionId);
    let dispatch: V4SubscribeDispatchResult<ConversationTopicFrame>;
    try {
        dispatch = subscribeDispatch(gateway, result.ack, result.reservation, () => {
            const state = gateway.flushStates.get(routeKey);
            if (state)
                scheduleFlush(gateway, routeKey, state, publisher);
        });
        dispatch.ack = {
            ...dispatch.ack,
            openTiming: {
                version: 1,
                ...(cliSessionRestoreMs !== undefined ? { cliSessionRestoreMs } : {}),
                initialFrameEncodeMs: Math.max(0, Math.round(performance.now() - initialFrameEncodeStartedAt)),
                sessionRuntimeState: isLiveConversation ? "warm" : "cold",
                snapshotRowCount: publisher.getSnapshot().rows.window.length,
            },
        };
    }
    catch (error) {
        result.rollback();
        throw error;
    }
    for (const [staleRouteKey, staleState] of gateway.flushStates) {
        if (staleState.sessionId !== sessionId)
            continue;
        if (publisher.hasSubscription(staleState.subscriptionId, staleState.connectionId)) {
            continue;
        }
        if (staleState.timer)
            clearTimeout(staleState.timer);
        gateway.flushStates.delete(staleRouteKey);
    }
    gateway.flushStates.set(routeKey, {
        sessionId,
        topic: params.topic,
        subscriptionId: result.ack.subscriptionId,
        connectionId: params.connectionId,
        deliveryProfile: profileName,
        flushWindowMs: DELIVERY_PROFILES[profileName].flushWindowMs,
        timer: null,
    });
    return dispatch;
}
export function unsubscribe(gateway: Pick<V4GatewayState, "configPublishers" | "flushStates" | "indexPublishers" | "publishers">, rawParams: unknown): void {
    const params = v4ConversationUnsubscribeParamsSchema.parse(rawParams);
    const sessionId = parseConversationTopic(params.topic);
    if (sessionId === null) {
        const workspaceId = parseSessionsIndexTopic(params.topic);
        if (workspaceId !== null) {
            gateway.indexPublishers
                .get(workspaceId)
                ?.unsubscribe(params.subscriptionId, params.connectionId);
            return;
        }
        const configWorkspaceId = parseWorkspaceConfigTopic(params.topic);
        if (configWorkspaceId !== null) {
            gateway.configPublishers
                .get(configWorkspaceId)
                ?.unsubscribe(params.subscriptionId, params.connectionId);
        }
        return;
    }
    const routeKey = subscriptionRouteKey(params.topic, params.subscriptionId, params.connectionId);
    const state = gateway.flushStates.get(routeKey);
    if (!state)
        return;
    if (state?.timer)
        clearTimeout(state.timer);
    gateway.flushStates.delete(routeKey);
    gateway.publishers.get(sessionId)?.unsubscribe(params.subscriptionId, params.connectionId);
}
