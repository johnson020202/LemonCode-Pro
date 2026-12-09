import type { MessageWithParts } from "@lcode/contracts";
import { ConversationTopicPublisher } from "./conversation-topic-publisher.js";
import type { SessionUsageSeed } from "./product-projection.js";
import { type V4GatewayState } from "./v4-gateway-state.js";
export function ensurePublisher(gateway: Pick<V4GatewayState, "createLogEpoch" | "host" | "now" | "publishers">, sessionId: string): ConversationTopicPublisher {
    let publisher = gateway.publishers.get(sessionId);
    if (!publisher) {
        publisher = new ConversationTopicPublisher(sessionId, gateway.createLogEpoch(sessionId), { now: gateway.now, });
        gateway.publishers.set(sessionId, publisher);
        seedPublisherConfig(gateway, sessionId, publisher);
    }
    return publisher;
}
export function seedPublisherConfig(gateway: Pick<V4GatewayState, "host">, sessionId: string, publisher: ConversationTopicPublisher): void {
    const getSeed = gateway.host.getSessionConfigSeed;
    if (!getSeed)
        return;
    try {
        const seed = getSeed.call(gateway.host, sessionId);
        if (seed)
            publisher.seedConfig(seed);
    }
    catch (error) {
        gateway.host.onError?.("v4.configSeed", error);
    }
}
export function hasLiveConversation(gateway: Pick<V4GatewayState, "detachedLiveSessions" | "host">, sessionId: string): boolean {
    return gateway.host.sessionExists(sessionId) || gateway.detachedLiveSessions.has(sessionId);
}
export async function seedPublisherUsage(gateway: Pick<V4GatewayState, "host">, sessionId: string, publisher: ConversationTopicPublisher, persistedMessages?: MessageWithParts[], loadedSeed?: SessionUsageSeed | null): Promise<void> {
    if (loadedSeed !== undefined) {
        if (loadedSeed)
            publisher.seedUsage(loadedSeed);
        return;
    }
    const getSeed = gateway.host.getSessionUsageSeed;
    if (!getSeed)
        return;
    try {
        const seed = await getSeed.call(gateway.host, sessionId, persistedMessages);
        if (seed)
            publisher.seedUsage(seed);
    }
    catch (error) {
        gateway.host.onError?.("v4.usageSeed", error);
    }
}
