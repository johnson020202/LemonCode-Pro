import type { ProductProjectionState } from "./product-projection-state.js";
import type { SessionEvent, TurnSteerQueuedPayload, TurnSteerDispatchChangedPayload, TurnSteerDeliveryChangedPayload, TurnSteerDiscardedPayload, SessionInputPromotedPayload } from "@lcode/contracts";
import type { ConversationDelta, QueueItem } from "@lcode/shared/lcode-protocol-v4";
import { ms } from "./product-projection-rows.js";
import { queuePatch } from "./product-projection-session.js";
type TurnSteerQueuedHost = Pick<ProductProjectionState, "snapshot" | "deliveryByPendingInputId">;
type TurnSteerDispatchChangedHost = Pick<ProductProjectionState, "snapshot">;
export function onTurnSteerQueued(host: TurnSteerQueuedHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as TurnSteerQueuedPayload;
    const queueItemId = payload.intent?.queueItemId ?? payload.pendingInputId;
    const existingIndex = host.snapshot.queue.items.findIndex((item) => item.queueItemId === queueItemId);
    const existing = existingIndex >= 0 ? host.snapshot.queue.items[existingIndex] : undefined;
    const admittedDelivery: "queue" | "guide" = payload.intent?.admittedDelivery === "queue" || payload.intent?.admittedDelivery === "guide"
        ? payload.intent.admittedDelivery
        : (payload.delivery ??
            (existing?.delivery.admitted === "queue" || existing?.delivery.admitted === "guide"
                ? existing.delivery.admitted
                : host.snapshot.config.followupMode === "guide"
                    ? "guide"
                    : "queue"));
    const requestedDelivery = payload.intent?.requestedDelivery ?? existing?.delivery.requested ?? admittedDelivery;
    const fallbackReasonCode = payload.intent?.fallbackReasonCode ?? existing?.delivery.fallbackReasonCode;
    const nextItem: QueueItem = {
        queueItemId,
        kind: payload.intent?.kind === "compact" || payload.commandKind === "compact"
            ? ("compact" as const)
            : payload.intent?.kind === "sendGoalCommand" || payload.commandKind === "sendGoalCommand"
                ? ("sendGoalCommand" as const)
                : (existing?.kind ?? ("sendText" as const)),
        text: payload.input,
        sourceCommandId: payload.intent?.sourceCommandId ??
            existing?.sourceCommandId ??
            payload.inputId ??
            payload.pendingInputId,
        clientId: payload.intent?.clientId ?? existing?.clientId ?? "cli",
        attachments: payload.intent?.attachmentRefs ?? existing?.attachments ?? [],
        modelSelection: payload.intent?.modelSelection ?? existing?.modelSelection,
        mode: payload.intent?.mode ?? existing?.mode,
        planEnabled: payload.intent?.planEnabled ?? existing?.planEnabled,
        sharedContextRefs: payload.intent?.sharedContextRefs ?? existing?.sharedContextRefs,
        provenance: payload.intent?.provenance ?? existing?.provenance,
        delivery: { requested: requestedDelivery, admitted: admittedDelivery, ...(fallbackReasonCode ? { fallbackReasonCode } : {}), },
        order: {
            admissionSeq: payload.intent?.admissionSeq ?? existing?.order.admissionSeq ?? event.sequenceNumber,
            queuePosition: payload.intent?.queuePosition ??
                existing?.order.queuePosition ??
                Math.max(0, (payload.queueLength ?? 1) - 1),
        },
        steer: !payload.intent && !payload.delivery && existing
            ? existing.steer
            : fallbackReasonCode
                ? { state: "fellBack", reasonCode: fallbackReasonCode }
                : admittedDelivery === "guide"
                    ? { state: "steering" }
                    : { state: "notRequested" },
        dispatch: { state: "queued" },
        ...(payload.toolDisallowlist ? { toolDisallowlist: [...payload.toolDisallowlist] } : {}),
        admittedAt: payload.intent?.admittedAt ?? existing?.admittedAt ?? ms(event),
    };
    host.deliveryByPendingInputId.set(payload.pendingInputId, admittedDelivery);
    const items = existingIndex >= 0
        ? host.snapshot.queue.items.map((item, index) => (index === existingIndex ? nextItem : item))
        : [...host.snapshot.queue.items, nextItem];
    return [ { op: "state.updated", patch: queuePatch(host, { ...host.snapshot.queue, items }), }, ];
}
export function onTurnSteerDispatchChanged(host: TurnSteerDispatchChangedHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as TurnSteerDispatchChangedPayload;
    if (!host.snapshot.queue.items.some((candidate) => candidate.queueItemId === payload.pendingInputId)) {
        return [];
    }
    const dispatch = payload.state === "queued"
        ? ({ state: "queued" } as const)
        : ({ state: payload.state, reservationId: payload.reservationId, } as const);
    return [
        {
            op: "state.updated",
            patch: queuePatch(host, {
                ...host.snapshot.queue,
                items: host.snapshot.queue.items.map((candidate) => candidate.queueItemId === payload.pendingInputId ? { ...candidate, dispatch } : candidate),
            }),
        },
    ];
}
export function onTurnSteerDeliveryChanged(host: TurnSteerQueuedHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as TurnSteerDeliveryChangedPayload;
    const queueItemId = payload.intent?.queueItemId ?? payload.pendingInputId;
    if (!host.snapshot.queue.items.some((item) => item.queueItemId === queueItemId)) {
        return [];
    }
    host.deliveryByPendingInputId.set(payload.pendingInputId, payload.admittedDelivery);
    return [
        {
            op: "state.updated",
            patch: queuePatch(host, {
                ...host.snapshot.queue,
                items: host.snapshot.queue.items.map((item) => item.queueItemId === queueItemId
                    ? {
                        ...item,
                        delivery: {
                            requested: payload.requestedDelivery,
                            admitted: payload.admittedDelivery,
                            fallbackReasonCode: payload.fallbackReasonCode,
                        },
                        steer: { state: "fellBack", reasonCode: payload.fallbackReasonCode, },
                    }
                    : item),
            }),
        },
    ];
}
export function onTurnSteerDiscarded(host: TurnSteerQueuedHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as TurnSteerDiscardedPayload;
    return removeQueueItems(host, payload.pendingInputIds);
}
export function onSessionInputPromoted(host: TurnSteerQueuedHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as SessionInputPromotedPayload;
    return removeQueueItems(host, [payload.pendingInputId]);
}
export function onTurnSteerReordered(host: TurnSteerDispatchChangedHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as { orderedPendingInputIds?: string[]; };
    const order = payload.orderedPendingInputIds ?? [];
    const byId = new Map(host.snapshot.queue.items.map((item) => [item.queueItemId, item]));
    const ordered = order
        .map((id) => byId.get(id))
        .filter((item): item is (typeof host.snapshot.queue.items)[number] => item !== undefined);
    const orderedIds = new Set(order);
    const rest = host.snapshot.queue.items.filter((item) => !orderedIds.has(item.queueItemId));
    const reordered = [...ordered, ...rest];
    const items = reordered.map((item, index) => item.order.queuePosition === index
        ? item
        : { ...item, order: { ...item.order, queuePosition: index } });
    if (items.length === host.snapshot.queue.items.length &&
        items.every((item, index) => item === host.snapshot.queue.items[index])) {
        return [];
    }
    return [ { op: "state.updated", patch: queuePatch(host, { ...host.snapshot.queue, items }), }, ];
}
export function onQueueAutoDrainChanged(host: TurnSteerDispatchChangedHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as { autoDrain?: boolean; };
    const autoDrain = payload.autoDrain ?? true;
    if (host.snapshot.queue.autoDrain === autoDrain &&
        (autoDrain || host.snapshot.queue.pauseReason === "manual")) {
        return [];
    }
    const queue = { ...host.snapshot.queue, autoDrain };
    if (autoDrain) {
        delete queue.pauseReason;
    }
    else {
        queue.pauseReason = "manual";
    }
    return [ { op: "state.updated", patch: queuePatch(host, queue), }, ];
}
export function removeQueueItems(host: TurnSteerQueuedHost, ids: readonly string[]): ConversationDelta[] {
    const idSet = new Set(ids);
    for (const id of ids)
        host.deliveryByPendingInputId.delete(id);
    const items = host.snapshot.queue.items
        .filter((item) => !idSet.has(item.queueItemId))
        .map((item, index) => item.order.queuePosition === index
        ? item
        : { ...item, order: { ...item.order, queuePosition: index } });
    if (items.length === host.snapshot.queue.items.length)
        return [];
    return [ { op: "state.updated", patch: queuePatch(host, { ...host.snapshot.queue, items }), }, ];
}
