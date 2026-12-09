import type { ConversationDelta, ConversationTopicFrame, DeliveryProfile, DeliveryProfileName, SubscribeAck } from "@lcode/shared/lcode-protocol-v4";
import { PROTOCOL_V4_LIMITS } from "@lcode/shared/lcode-protocol-v4";
import { ProductProjection } from "./product-projection.js";
import type { TopicFrameReservation } from "./topic-frame-reservation.js";
import { getWireSnapshot, measureWireSnapshotBytes } from "./conversation-topic-queries.js";
import { nonNegativeHardBound } from "./conversation-topic-buffer.js";
export interface LogEntry { seq: number; deltas: ConversationDelta[]; }
export interface Subscription {
    subscriptionId: string;
    connectionId: string;
    profile: DeliveryProfile;
    buffer: ConversationDelta[];
    bufferBytes: number;
    resyncRequired: boolean;
    sentSeq: number;
    inFlight: TopicFrameReservation<ConversationTopicFrame> | null;
    nextLogicalFrameOrdinal: number;
}
export interface ConversationSubscribeParams {
    connectionId: string;
    base?: { logEpoch: string; seq: number; };
    deliveryProfile?: DeliveryProfileName;
}
export interface ConversationSubscribeResult {
    ack: SubscribeAck;
    reservation: TopicFrameReservation<ConversationTopicFrame> | null;
    rollback(): boolean;
    readonly frame: ConversationTopicFrame | null;
}
export interface ConversationResyncRequest { base: { logEpoch: string; seq: number; } | null; forceSnapshot?: boolean; }
export interface ConversationTopicPublisherOptions {
    now?: () => number;
    retention?: number;
    subscriberBufferMaxOps?: number;
    subscriberBufferMaxBytes?: number;
}
export interface ConversationSubscriberBufferLimits { maxOps?: number; maxBytes?: number; }
export type ConversationSubscriberBufferResult = { kind: "buffered"; deltas: ConversationDelta[]; encodedBytes: number; } | { kind: "overflow"; };
export interface ConversationTopicState {
    readonly sessionId: string;
    readonly logEpoch: string;
    readonly topic: string;
    projection: ProductProjection;
    readonly now: () => number;
    readonly retention: number;
    readonly subscriberBufferMaxOps: number;
    readonly subscriberBufferMaxBytes: number;
    readonly log: LogEntry[];
    floorSeq: number;
    readonly subscriptions: Map<string, Subscription>;
    readonly subscriptionIdByConnection: Map<string, string>;
    nextSubscriptionSerial: number;
    nextLogicalFrameSerial: number;
    wireSnapshotBytesUpperBound: number;
}
export function createConversationTopicState(sessionId: string, logEpoch: string, options: ConversationTopicPublisherOptions = {}): ConversationTopicState {
    const state: ConversationTopicState = {
        sessionId,
        logEpoch,
        topic: `conversation/${sessionId}`,
        projection: new ProductProjection(sessionId, logEpoch),
        now: options.now ?? Date.now,
        retention: options.retention ?? PROTOCOL_V4_LIMITS.eventRetentionPerSession,
        subscriberBufferMaxOps: nonNegativeHardBound(options.subscriberBufferMaxOps, PROTOCOL_V4_LIMITS.subscriberBufferMaxOps, "subscriberBufferMaxOps"),
        subscriberBufferMaxBytes: nonNegativeHardBound(options.subscriberBufferMaxBytes, PROTOCOL_V4_LIMITS.subscriberBufferMaxBytes, "subscriberBufferMaxBytes"),
        log: [],
        floorSeq: 0,
        subscriptions: new Map(),
        subscriptionIdByConnection: new Map(),
        nextSubscriptionSerial: 1,
        nextLogicalFrameSerial: 1,
        wireSnapshotBytesUpperBound: 0,
    };
    state.wireSnapshotBytesUpperBound = measureWireSnapshotBytes(state, getWireSnapshot(state));
    return state;
}
