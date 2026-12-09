import type { ConversationRowTarget, QueueItem } from "@lcode/shared/lcode-protocol-v4";
import type { ConversationRowTargetAction } from "./product-projection.js";
import { type V4GatewayState } from "./v4-gateway-state.js";
export function getQueueItem(gateway: Pick<V4GatewayState, "publishers">, sessionId: string, queueItemId: string): QueueItem | null {
    const snapshot = gateway.publishers.get(sessionId)?.getSnapshot();
    const item = snapshot?.queue.items.find((candidate) => candidate.queueItemId === queueItemId);
    return item ?? null;
}
export function hasQueueItemKind(gateway: Pick<V4GatewayState, "publishers">, sessionId: string, kind: QueueItem["kind"]): boolean {
    return Boolean(gateway.publishers
        .get(sessionId)
        ?.getSnapshot()
        .queue.items.some((candidate) => candidate.kind === kind));
}
export function hasQueuedDelivery(gateway: Pick<V4GatewayState, "publishers">, sessionId: string, delivery: "guide" | "queue"): boolean {
    return Boolean(gateway.publishers
        .get(sessionId)
        ?.getSnapshot()
        .queue.items.some((candidate) => candidate.delivery.admitted === delivery));
}
export function getQueueLength(gateway: Pick<V4GatewayState, "publishers">, sessionId: string): number {
    return gateway.publishers.get(sessionId)?.getSnapshot().queue.items.length ?? 0;
}
export function hasResidencyBlockingCommands(gateway: Pick<V4GatewayState, "inbox" | "publishers">, sessionId: string): boolean {
    return getQueueLength(gateway, sessionId) > 0 || gateway.inbox.hasPinnedSessionState(sessionId);
}
export function getQueueHead(gateway: Pick<V4GatewayState, "publishers">, sessionId: string): { autoDrain: boolean; dispatchState: QueueItem["dispatch"]["state"]; kind: QueueItem["kind"]; queueItemId: string; text: string; } | null {
    const snapshot = gateway.publishers.get(sessionId)?.getSnapshot();
    const item = snapshot?.queue.items[0];
    if (!snapshot || !item)
        return null;
    return {
        autoDrain: snapshot.queue.autoDrain,
        dispatchState: item.dispatch.state,
        kind: item.kind,
        queueItemId: item.queueItemId,
        text: item.text,
    };
}
export function getInputRoutingMode(gateway: Pick<V4GatewayState, "publishers">, sessionId: string): "startNow" | "enqueue" | "guide" | "reject" | "choice" | null {
    return gateway.publishers.get(sessionId)?.getSnapshot().inputRouting.mode ?? null;
}
export function getSessionFollowupMode(gateway: Pick<V4GatewayState, "publishers">, sessionId: string): "queue" | "guide" | null {
    return gateway.publishers.get(sessionId)?.getSnapshot().config.followupMode ?? null;
}
export function getMessageIdForRow(gateway: Pick<V4GatewayState, "publishers">, sessionId: string, rowId: number): string | null {
    return gateway.publishers.get(sessionId)?.getMessageIdForRow(rowId) ?? null;
}
export function resolveRowActionTarget(gateway: Pick<V4GatewayState, "publishers">, sessionId: string, target: ConversationRowTarget, action: ConversationRowTargetAction) {
    return gateway.publishers.get(sessionId)?.resolveRowActionTarget(target, action) ?? null;
}
export function getMessageIdsForTurnRow(gateway: Pick<V4GatewayState, "publishers">, sessionId: string, rowId: number): string[] {
    return gateway.publishers.get(sessionId)?.getMessageIdsForTurnRow(rowId) ?? [];
}
export function isLatestAssistantSegmentRow(gateway: Pick<V4GatewayState, "publishers">, sessionId: string, rowId: number): boolean | null {
    return gateway.publishers.get(sessionId)?.isLatestAssistantSegmentRow(rowId) ?? null;
}
export function resolveStableForkCandidate(gateway: Pick<V4GatewayState, "publishers">, sessionId: string, rowId: number) {
    return gateway.publishers.get(sessionId)?.resolveStableForkCandidate(rowId) ?? null;
}
export function isLatestRetryAssistantRow(gateway: Pick<V4GatewayState, "publishers">, sessionId: string, rowId: number): boolean | null {
    return gateway.publishers.get(sessionId)?.isLatestRetryAssistantRow(rowId) ?? null;
}
export function isLatestEditableUserRow(gateway: Pick<V4GatewayState, "publishers">, sessionId: string, rowId: number): boolean | null {
    return gateway.publishers.get(sessionId)?.isLatestEditableUserRow(rowId) ?? null;
}
export function getTurnIdForRow(gateway: Pick<V4GatewayState, "publishers">, sessionId: string, rowId: number): string | null {
    return gateway.publishers.get(sessionId)?.getTurnIdForRow(rowId) ?? null;
}
export function getTurnRewindAnchor(gateway: Pick<V4GatewayState, "publishers">, sessionId: string, rowId: number): string | null {
    return gateway.publishers.get(sessionId)?.getTurnRewindAnchor(rowId) ?? null;
}
