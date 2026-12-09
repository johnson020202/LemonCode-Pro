import type { CommandEnvelope, ConversationRowTarget, ConversationSnapshot, ConversationTopicFrame, DeliveryProfile, DeliveryProfileName, QueueItem, ToolCallRow, V4ConversationPlansResult, V4ConversationRowsRangeResult } from "@lcode/shared/lcode-protocol-v4";
import { DELIVERY_PROFILES, PROTOCOL_V4_LIMITS, filterConversationRowsForProfile } from "@lcode/shared/lcode-protocol-v4";
import { conversationJsonByteLength } from "./conversation-topic-workflow-bytes.js";
import { type StableForkCandidateResolution, type ConversationRowTargetAction, type ConversationRowTargetResolution, type SessionConfigSeed, type SessionSubagentsSeed, type SessionUsageSeed } from "./product-projection.js";
import { type ConversationTopicState } from "./conversation-topic-state.js";
const TERMINAL_PLAN_STATUSES: ReadonlySet<ToolCallRow["status"]> = new Set([ "success", "error", "cancelled", ]);
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function hasPlanMarkdown(row: ToolCallRow): boolean {
    if (isRecord(row.input)) {
        const plan = row.input.plan;
        if (typeof plan === "string" && plan.trim().length > 0)
            return true;
    }
    if (!row.inputText.trim())
        return false;
    try {
        const parsed: unknown = JSON.parse(row.inputText);
        return isRecord(parsed) && typeof parsed.plan === "string" && parsed.plan.trim().length > 0;
    }
    catch {
        return false;
    }
}
export function getSnapshot(state: Pick<ConversationTopicState, "projection">): ConversationSnapshot {
    return state.projection.getSnapshot();
}
export function getWireSnapshotLogicalBytes(state: Pick<ConversationTopicState, "logEpoch" | "projection" | "topic">): number {
    return measureWireSnapshotBytes(state, getWireSnapshot(state));
}
export function resolveStableForkCandidate(state: Pick<ConversationTopicState, "projection">, rowId: number): StableForkCandidateResolution {
    return state.projection.resolveStableForkCandidate(rowId);
}
export function seedConfig(state: Pick<ConversationTopicState, "logEpoch" | "projection" | "topic" | "wireSnapshotBytesUpperBound">, seed: SessionConfigSeed): void {
    state.projection.seedConfig(seed);
    state.wireSnapshotBytesUpperBound = measureWireSnapshotBytes(state, getWireSnapshot(state));
}
export function seedSharedContextImport(state: Pick<ConversationTopicState, "logEpoch" | "projection" | "topic" | "wireSnapshotBytesUpperBound">, source: ConversationSnapshot["sharedContextImport"] | null | undefined): void {
    state.projection.seedSharedContextImport(source);
    state.wireSnapshotBytesUpperBound = measureWireSnapshotBytes(state, getWireSnapshot(state));
}
export function seedUsage(state: Pick<ConversationTopicState, "logEpoch" | "projection" | "topic" | "wireSnapshotBytesUpperBound">, seed: SessionUsageSeed): void {
    state.projection.seedUsage(seed);
    state.wireSnapshotBytesUpperBound = measureWireSnapshotBytes(state, getWireSnapshot(state));
}
export function seedSubagents(state: Pick<ConversationTopicState, "logEpoch" | "projection" | "topic" | "wireSnapshotBytesUpperBound">, seed: SessionSubagentsSeed): void {
    state.projection.seedSubagents(seed);
    state.wireSnapshotBytesUpperBound = measureWireSnapshotBytes(state, getWireSnapshot(state));
}
export function getWireSnapshot(state: Pick<ConversationTopicState, "projection">, snapshot = state.projection.getSnapshot()): ConversationSnapshot {
    return getWireSnapshotForProfile(state, DELIVERY_PROFILES.continuous, snapshot);
}
export function getWireSnapshotForProfile(state: Pick<ConversationTopicState, "projection">, profile: DeliveryProfile, snapshot = state.projection.getSnapshot()): ConversationSnapshot {
    const visibleRows = filterConversationRowsForProfile(snapshot.rows.window, profile);
    const visibleSnapshot: ConversationSnapshot = {
        ...snapshot,
        rows: {
            ...snapshot.rows,
            window: visibleRows,
            totalCount: visibleRows.length,
            firstRowId: visibleRows[0]?.rowId ?? null,
        },
    };
    const limit = PROTOCOL_V4_LIMITS.snapshotTailWindowRows;
    if (visibleRows.length <= limit)
        return visibleSnapshot;
    return { ...visibleSnapshot, rows: { ...visibleSnapshot.rows, window: visibleRows.slice(-limit) }, };
}
export function measureInputAdmissionProjectionBytes(state: Pick<ConversationTopicState, "logEpoch" | "projection" | "topic">, envelope: CommandEnvelope, admission: { admissionSeq: number; admittedAt: number; queueItemId: string; }): number | null {
    const raw = envelope.payload as {
        text?: string;
        displayText?: string;
        attachments?: QueueItem["attachments"];
        firstInput?: { text: string; attachments?: QueueItem["attachments"]; };
    };
    const input = envelope.type === "createSession" ? raw.firstInput : raw;
    if (!input ||
        (envelope.type !== "createSession" &&
            envelope.type !== "sendText" &&
            envelope.type !== "sendGoalCommand" &&
            envelope.type !== "compact")) {
        return null;
    }
    const snapshot = state.projection.getSnapshot();
    const queueItem: QueueItem = {
        sourceCommandId: envelope.commandId,
        queueItemId: admission.queueItemId,
        clientId: envelope.clientId || "cli",
        kind: envelope.type === "compact"
            ? "compact"
            : envelope.type === "sendGoalCommand"
                ? "sendGoalCommand"
                : "sendText",
        text: envelope.type === "compact"
            ? "/compact"
            : envelope.type === "sendGoalCommand"
                ? raw.displayText?.trim() || `/goal ${(input.text ?? "").trim()}`
                : (input.text ?? ""),
        attachments: input.attachments ?? [],
        delivery: { requested: "queue", admitted: "queue" },
        order: { admissionSeq: admission.admissionSeq, queuePosition: snapshot.queue.items.length, },
        steer: { state: "notRequested" },
        dispatch: { state: "queued" },
        admittedAt: admission.admittedAt,
    };
    const candidate: ConversationSnapshot = { ...snapshot, queue: { ...snapshot.queue, items: [...snapshot.queue.items, queueItem] }, };
    return measureWireSnapshotBytes(state, getWireSnapshot(state, candidate));
}
export function measureWireSnapshotBytes(state: Pick<ConversationTopicState, "logEpoch" | "topic">, snapshot: ConversationSnapshot): number {
    const frame: ConversationTopicFrame = {
        topic: state.topic,
        subscriptionId: `sub-${state.logEpoch}-${Number.MAX_SAFE_INTEGER}`,
        fromSeq: 0,
        toSeq: snapshot.seq,
        sentAt: Number.MAX_SAFE_INTEGER,
        payload: { kind: "snapshot", snapshot },
    };
    return conversationJsonByteLength(frame);
}
export function getRowsRange(state: Pick<ConversationTopicState, "logEpoch" | "projection">, params: { beforeRowId?: number; limit: number; }, deliveryProfile: DeliveryProfileName = "replayable"): V4ConversationRowsRangeResult {
    const snapshot = state.projection.getSnapshot();
    const limit = Math.max(1, Math.min(params.limit, PROTOCOL_V4_LIMITS.rowsRangeMaxLimit));
    const visibleRows = filterConversationRowsForProfile(snapshot.rows.window, DELIVERY_PROFILES[deliveryProfile]);
    const eligible = params.beforeRowId === undefined
        ? visibleRows
        : visibleRows.filter((row) => row.rowId < (params.beforeRowId as number));
    const rows = eligible.slice(-limit);
    return {
        rows,
        atSeq: snapshot.seq,
        atRevision: snapshot.revision,
        atLogEpoch: state.logEpoch,
        hasMore: eligible.length > rows.length,
    };
}
export function getPlans(state: Pick<ConversationTopicState, "logEpoch" | "projection">): V4ConversationPlansResult {
    const snapshot = state.projection.getSnapshot();
    const plans = snapshot.rows.window
        .filter((row): row is ToolCallRow => row.kind === "toolCall" &&
        row.toolName === "ExitPlanMode" &&
        TERMINAL_PLAN_STATUSES.has(row.status) &&
        hasPlanMarkdown(row))
        .toSorted((left, right) => right.rowId - left.rowId);
    return { plans, atSeq: snapshot.seq, atLogEpoch: state.logEpoch, };
}
export function getMessageIdForRow(state: Pick<ConversationTopicState, "projection">, rowId: number): string | null {
    return state.projection.getMessageIdForRow(rowId);
}
export function resolveRowActionTarget(state: Pick<ConversationTopicState, "projection">, target: ConversationRowTarget, action: ConversationRowTargetAction): ConversationRowTargetResolution {
    return state.projection.resolveRowActionTarget(target, action);
}
export function getMessageIdsForTurnRow(state: Pick<ConversationTopicState, "projection">, rowId: number): string[] {
    return state.projection.getMessageIdsForTurnRow(rowId);
}
export function isLatestAssistantSegmentRow(state: Pick<ConversationTopicState, "projection">, rowId: number): boolean {
    return state.projection.isLatestAssistantSegmentRow(rowId);
}
export function isLatestRetryAssistantRow(state: Pick<ConversationTopicState, "projection">, rowId: number): boolean {
    return state.projection.isLatestRetryAssistantRow(rowId);
}
export function isLatestEditableUserRow(state: Pick<ConversationTopicState, "projection">, rowId: number): boolean {
    return state.projection.isLatestEditableUserRow(rowId);
}
export function getTurnIdForRow(state: Pick<ConversationTopicState, "projection">, rowId: number): string | null {
    return state.projection.getTurnIdForRow(rowId);
}
export function getDroppedContentStreamEventCount(state: Pick<ConversationTopicState, "projection">): number {
    return state.projection.getDroppedContentStreamEventCount();
}
export function getTurnRewindAnchor(state: Pick<ConversationTopicState, "projection">, rowId: number): string | null {
    return state.projection.getTurnRewindAnchor(rowId);
}
