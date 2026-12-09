import { Buffer } from "node:buffer";
import { type SessionEvent } from "@lcode/contracts";
import { PROTOCOL_V4_LIMITS } from "@lcode/shared/lcode-protocol-v4";
import { getWireSnapshot, measureWireSnapshotBytes } from "./conversation-topic-queries.js";
import { ingest, projectionLimitForEvent } from "./conversation-topic-ingest.js";
import { type ConversationTopicState, createConversationTopicState } from "./conversation-topic-state.js";
import { ProjectionPayloadTooLargeError } from "./conversation-topic-buffer.js";
function coldHydrationJsonByteLength(value: unknown): number {
    const json = JSON.stringify(value);
    return json === undefined ? 0 : Buffer.byteLength(json, "utf8");
}
const HYDRATION_ACTION_BYTES_PER_WIRE_ROW = 128;
const HYDRATION_EVENT_WIRE_OVERHEAD_BYTES = 64;
const HYDRATION_SEQUENCE_NUMBER_OCCURRENCES = 2;
function hydrationSequenceNumberBytes(sequenceNumber: number): number {
    return String(sequenceNumber).length * HYDRATION_SEQUENCE_NUMBER_OCCURRENCES;
}
export function rehydrate(state: Pick<ConversationTopicState, "floorSeq" | "log" | "logEpoch" | "now" | "projection" | "retention" | "sessionId" | "subscriberBufferMaxBytes" | "subscriberBufferMaxOps" | "subscriptions" | "wireSnapshotBytesUpperBound">, events: readonly SessionEvent[], options: { onPayloadTooLarge?: (error: ProjectionPayloadTooLargeError) => void; } = {}): void {
    let candidate = createConversationTopicState(state.sessionId, state.logEpoch, {
        now: state.now,
        retention: state.retention,
        subscriberBufferMaxOps: state.subscriberBufferMaxOps,
        subscriberBufferMaxBytes: state.subscriberBufferMaxBytes,
    });
    const usedBatchHydration = tryBatchHydration(candidate, events);
    if (!usedBatchHydration) {
        candidate = createConversationTopicState(state.sessionId, state.logEpoch, {
            now: state.now,
            retention: state.retention,
            subscriberBufferMaxOps: state.subscriberBufferMaxOps,
            subscriberBufferMaxBytes: state.subscriberBufferMaxBytes,
        });
        for (const event of events) {
            try {
                ingest(candidate, event);
            }
            catch (error) {
                if (!(error instanceof ProjectionPayloadTooLargeError))
                    throw error;
                if (!options.onPayloadTooLarge)
                    throw error;
                options.onPayloadTooLarge(error);
            }
        }
    }
    state.projection = candidate.projection;
    if (usedBatchHydration) {
        state.log.splice(0, state.log.length);
        state.floorSeq = candidate.projection.getSnapshot().seq;
    }
    else {
        state.log.splice(0, state.log.length, ...candidate.log);
        state.floorSeq = candidate.floorSeq;
    }
    state.wireSnapshotBytesUpperBound = candidate.wireSnapshotBytesUpperBound;
    for (const subscription of state.subscriptions.values()) {
        subscription.buffer = [];
        subscription.bufferBytes = 0;
        subscription.resyncRequired = true;
        subscription.sentSeq = 0;
        subscription.inFlight = null;
    }
}
export function tryBatchHydration(state: Pick<ConversationTopicState, "logEpoch" | "projection" | "topic" | "wireSnapshotBytesUpperBound">, events: readonly SessionEvent[]): boolean {
    state.projection.beginHydrationReplay();
    let measuredBytes = state.wireSnapshotBytesUpperBound;
    let measuredSequenceNumberBytes = hydrationSequenceNumberBytes(state.projection.getSnapshot().seq);
    let encodedGrowthSinceMeasurement = 0;
    for (let index = 0; index < events.length; index += 1) {
        const event = events[index]!;
        const deltas = state.projection.applyHydrationEvent(event);
        const finalEvent = index === events.length - 1;
        const projectionLimit = projectionLimitForEvent(event);
        const mustMeasureSnapshot = finalEvent || deltas.some((delta) => delta.op === "row.removed");
        if (finalEvent)
            state.projection.completeHydrationReplay();
        const snapshot = state.projection.getSnapshot();
        if (!mustMeasureSnapshot && deltas.length > 0) {
            let wireRowIds: Set<number> | undefined;
            const wireDeltas = deltas.filter((delta) => {
                if (delta.op === "state.updated" || delta.op === "row.appended")
                    return true;
                if (delta.op === "row.removed")
                    return false;
                wireRowIds ??= new Set(snapshot.rows.window
                    .slice(-PROTOCOL_V4_LIMITS.snapshotTailWindowRows)
                    .map((row) => row.rowId));
                const rowId = delta.op === "row.upserted" ? delta.row.rowId : delta.rowId;
                return wireRowIds.has(rowId);
            });
            if (wireDeltas.length > 0) {
                encodedGrowthSinceMeasurement +=
                    coldHydrationJsonByteLength({ kind: "deltas", deltas: wireDeltas }) +
                        HYDRATION_EVENT_WIRE_OVERHEAD_BYTES;
            }
        }
        const actionBytesUpperBound = finalEvent
            ? 0
            : Math.min(snapshot.rows.window.length, PROTOCOL_V4_LIMITS.snapshotTailWindowRows) *
                HYDRATION_ACTION_BYTES_PER_WIRE_ROW;
        const currentSequenceNumberBytes = hydrationSequenceNumberBytes(snapshot.seq);
        const sequenceNumberGrowth = Math.max(0, currentSequenceNumberBytes - measuredSequenceNumberBytes);
        let upperBound = measuredBytes + encodedGrowthSinceMeasurement + sequenceNumberGrowth + actionBytesUpperBound;
        if (mustMeasureSnapshot || upperBound > projectionLimit) {
            measuredBytes = measureWireSnapshotBytes(state, getWireSnapshot(state));
            measuredSequenceNumberBytes = currentSequenceNumberBytes;
            encodedGrowthSinceMeasurement = 0;
            upperBound = measuredBytes + actionBytesUpperBound;
        }
        if (upperBound > projectionLimit)
            return false;
    }
    if (events.length === 0) {
        state.projection.completeHydrationReplay();
        measuredBytes = measureWireSnapshotBytes(state, getWireSnapshot(state));
    }
    state.wireSnapshotBytesUpperBound = measuredBytes;
    return true;
}
