import type { ProductProjectionState } from "./product-projection-state.js";
import type { SessionEvent, TurnSteerDrainedPayload, TurnInputIntentMetadata } from "@lcode/contracts";
import type { ConversationDelta } from "@lcode/shared/lcode-protocol-v4";
import { splitProductTurn, openGuidedWorkSegment } from "./product-projection-turns.js";
import { turnIdOf, rowBase, registerCanonicalUserRowTarget } from "./product-projection-rows.js";
import { removeQueueItems } from "./product-projection-queue.js";
type TurnSteerDrainedHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "nextRowId" | "messageIdByRowId" | "entityIdByRowId" | "editTargetByEntityId" | "turnHeaderRowIdByTurnId" | "productTurnIdByRuntimeTurnId" | "runtimeTurnIdByProductTurnId" | "productTurnSplitOrdinalByRuntimeTurnId" | "currentProductTurnStartedAtMs" | "deliveryByPendingInputId" | "currentTurnId">;
export function onTurnSteerDrained(host: TurnSteerDrainedHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as TurnSteerDrainedPayload;
    const runtimeTurnId = String(payload.targetTurnId ?? event.turnId ?? host.currentTurnId ?? "turn-unknown");
    const items = payload.drainedInputs ??
        payload.pendingInputIds.flatMap((pendingInputId, index) => {
            const queueItem = host.snapshot.queue.items.find((candidate) => candidate.queueItemId === pendingInputId);
            if (!queueItem)
                return [];
            const intent: TurnInputIntentMetadata = {
                sourceCommandId: queueItem.sourceCommandId,
                queueItemId: queueItem.queueItemId,
                clientId: queueItem.clientId,
                kind: queueItem.kind,
                text: queueItem.text,
                ...(queueItem.modelSelection ? { modelSelection: queueItem.modelSelection } : {}),
                ...(queueItem.mode ? { mode: queueItem.mode } : {}),
                ...(queueItem.planEnabled !== undefined ? { planEnabled: queueItem.planEnabled } : {}),
                admissionSeq: queueItem.order.admissionSeq,
                admittedAt: queueItem.admittedAt,
                requestedDelivery: queueItem.delivery.requested,
                admittedDelivery: queueItem.delivery.admitted,
                queuePosition: queueItem.order.queuePosition,
                ...(queueItem.delivery.fallbackReasonCode
                    ? { fallbackReasonCode: queueItem.delivery.fallbackReasonCode }
                    : {}),
                attachmentRefs: queueItem.attachments,
            };
            return [
                {
                    pendingInputId,
                    messageId: payload.injectedMessageIds?.[index],
                    text: queueItem.text,
                    delivery: host.deliveryByPendingInputId.get(pendingInputId),
                    intent,
                },
            ];
        });
    const deltas: ConversationDelta[] = [];
    for (const item of items) {
        const delivery = item.delivery ?? host.deliveryByPendingInputId.get(item.pendingInputId) ?? "queue";
        if (delivery === "queue") {
            deltas.push(...splitProductTurn(host, event, runtimeTurnId, item.messageId ? String(item.messageId) : undefined));
        }
        const messageId = item.messageId ? String(item.messageId) : null;
        const entityId = messageId ?? item.pendingInputId;
        const productTurnId = turnIdOf(host, event);
        const rootSourceCommandId = item.intent?.provenance?.sourceCommandId ?? item.intent?.sourceCommandId;
        const row = {
            ...rowBase(host, event, productTurnId, entityId),
            kind: "userInput" as const,
            text: item.text,
            origin: "realUser" as const,
            ...(delivery === "guide" ? { guided: true as const } : {}),
            ...(item.intent?.sourceCommandId ? { sourceCommandId: item.intent.sourceCommandId } : {}),
            ...(rootSourceCommandId ? { rootSourceCommandId } : {}),
            ...(item.intent?.clientId ? { clientId: item.intent.clientId } : {}),
            ...(item.intent?.attachmentRefs?.length ? { attachments: item.intent.attachmentRefs } : {}),
        };
        registerCanonicalUserRowTarget(host, row.rowId, entityId, messageId && item.intent?.kind !== "compact"
            ? {
                entityId,
                productTurnId,
                transcriptMessageId: messageId,
                coveredByStableCompact: false,
                intent: {
                    kind: item.intent?.kind === "sendGoalCommand" ? "sendGoalCommand" : "sendText",
                    text: item.intent?.text ?? item.text,
                    ...(item.intent?.sourceCommandId
                        ? { sourceCommandId: item.intent.sourceCommandId }
                        : {}),
                    ...(item.intent?.clientId ? { clientId: item.intent.clientId } : {}),
                    ...(item.intent?.attachmentRefs ? { attachments: item.intent.attachmentRefs } : {}),
                    ...(item.intent?.queueItemId ? { queueItemId: item.intent.queueItemId } : {}),
                    ...(item.intent?.admissionSeq !== undefined
                        ? { admissionSeq: item.intent.admissionSeq }
                        : {}),
                    ...(item.intent?.admittedAt !== undefined
                        ? { admittedAt: item.intent.admittedAt }
                        : {}),
                    ...(item.intent?.requestedDelivery
                        ? { requestedDelivery: item.intent.requestedDelivery }
                        : {}),
                    ...(item.intent?.admittedDelivery
                        ? { admittedDelivery: item.intent.admittedDelivery }
                        : {}),
                    ...(item.intent?.fallbackReasonCode
                        ? { fallbackReasonCode: item.intent.fallbackReasonCode }
                        : {}),
                    ...(item.intent?.modelSelection
                        ? { modelSelection: item.intent.modelSelection }
                        : {}),
                    ...(item.intent?.mode ? { mode: item.intent.mode } : {}),
                    ...(item.intent?.planEnabled !== undefined
                        ? { planEnabled: item.intent.planEnabled }
                        : {}),
                    ...(item.intent?.provenance ? { provenance: item.intent.provenance } : {}),
                },
            }
            : undefined);
        if (delivery === "guide") {
            deltas.push(...openGuidedWorkSegment(host, event, row.entityId ?? item.pendingInputId));
        }
        deltas.push({ op: "row.appended", row });
        host.deliveryByPendingInputId.delete(item.pendingInputId);
    }
    return [...deltas, ...removeQueueItems(host, payload.pendingInputIds)];
}
