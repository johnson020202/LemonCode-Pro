import type { ConversationDelta } from "@lcode/shared/lcode-protocol-v4";
import { PROTOCOL_V4_LIMITS, coalesceConversationDeltas } from "@lcode/shared/lcode-protocol-v4";
import { conversationJsonByteLength } from "./conversation-topic-workflow-bytes.js";
import { type ConversationSubscriberBufferLimits, type ConversationSubscriberBufferResult } from "./conversation-topic-state.js";
export class ProjectionPayloadTooLargeError extends Error {
    readonly reasonCode = "proto.payloadTooLarge";
    constructor(readonly logicalBytes: number) {
        super(`conversation projection exceeds ${PROTOCOL_V4_LIMITS.logicalFrameAssemblyMaxBytes} bytes`);
        this.name = "ProjectionPayloadTooLargeError";
    }
}
export const PROJECTION_TERMINAL_RESERVE_BYTES = 64 * 1024;
export function nonNegativeHardBound(value: number | undefined, maximum: number, name: string): number {
    const resolved = value ?? maximum;
    if (!Number.isFinite(resolved) || resolved < 0) {
        throw new RangeError(`${name} must be a non-negative finite number`);
    }
    return Math.min(Math.floor(resolved), maximum);
}
export function appendConversationSubscriberBuffer(current: readonly ConversationDelta[], incoming: readonly ConversationDelta[], limits: ConversationSubscriberBufferLimits = {}): ConversationSubscriberBufferResult {
    const maxOps = nonNegativeHardBound(limits.maxOps, PROTOCOL_V4_LIMITS.subscriberBufferMaxOps, "maxOps");
    const maxBytes = nonNegativeHardBound(limits.maxBytes, PROTOCOL_V4_LIMITS.subscriberBufferMaxBytes, "maxBytes");
    const deltas = coalesceConversationDeltas([...current, ...incoming]);
    if (deltas.length > maxOps)
        return { kind: "overflow" };
    const encodedBytes = conversationJsonByteLength({ kind: "deltas", deltas });
    if (encodedBytes > maxBytes)
        return { kind: "overflow" };
    return { kind: "buffered", deltas, encodedBytes };
}
