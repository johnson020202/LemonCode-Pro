import type { ProductProjectionState, ConversationEditTarget, ConversationRowTargetAction, ConversationRowTargetResolution, StableForkCandidateResolution } from "./product-projection-state.js";
import type { ConversationRowTarget } from "@lcode/shared/lcode-protocol-v4";
import { findRow, rewindAnchorForRows } from "./product-projection-rows.js";
type ResolveEditTargetHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "messageIdByRowId" | "entityIdByRowId" | "editTargetByEntityId" | "currentEditableEntityId">;
type ResolveEditTargetByEntityIdHost = Pick<ProductProjectionState, "editTargetByEntityId" | "currentEditableEntityId">;
type ResolveRowActionTargetHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "messageIdByRowId" | "outputContinuationRowIdByMessageId" | "entityIdByRowId" | "editTargetByEntityId" | "currentEditableEntityId" | "runtimeTurnIdByProductTurnId">;
type GetMessageIdsForTurnRowHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "messageIdByRowId" | "outputContinuationRowIdByMessageId" | "runtimeTurnIdByProductTurnId">;
type IsLatestAssistantSegmentRowHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById">;
type ResolveStableForkCandidateHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "messageIdByRowId" | "turnHeaderRowIdByTurnId" | "runtimeTurnIdByProductTurnId">;
type IsLatestRetryAssistantRowHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "messageIdByRowId">;
type GetTurnRewindAnchorHost = Pick<ProductProjectionState, "snapshot" | "messageIdByRowId">;
export function resolveEditTarget(host: ResolveEditTargetHost, rowId: number): ConversationEditTarget | null {
    if (!isLatestEditableUserRow(host, rowId))
        return null;
    const entityId = host.entityIdByRowId.get(rowId);
    return entityId ? resolveEditTargetByEntityId(host, entityId) : null;
}
export function resolveEditTargetByEntityId(host: ResolveEditTargetByEntityIdHost, entityId: string): ConversationEditTarget | null {
    if (entityId !== host.currentEditableEntityId)
        return null;
    const target = host.editTargetByEntityId.get(entityId);
    return target ? { ...target, intent: { ...target.intent } } : null;
}
export function resolveRowActionTarget(host: ResolveRowActionTargetHost, target: ConversationRowTarget, action: ConversationRowTargetAction): ConversationRowTargetResolution {
    const row = findRow(host, target.rowId);
    if (!row || host.entityIdByRowId.get(target.rowId) !== target.entityId) {
        return { ok: false, status: "stale", reasonCode: "proto.staleTarget" };
    }
    if (action === "editUserQuery") {
        const editTarget = resolveEditTargetByEntityId(host, target.entityId);
        if (row.actions?.canEdit !== true || !row.actions.editDisposition || !editTarget) {
            return { ok: false, status: "rejected", reasonCode: "guard.actionUnavailable", };
        }
        return { ok: true, action, row, editTarget };
    }
    if (action === "retryTurn") {
        const messageId = host.messageIdByRowId.get(row.rowId);
        const userRow = host.snapshot.rows.window.find((candidate) => candidate.turnId === row.turnId &&
            candidate.kind === "userInput" &&
            candidate.origin === "realUser");
        const userEntityId = userRow ? host.entityIdByRowId.get(userRow.rowId) : undefined;
        const editTarget = userEntityId ? host.editTargetByEntityId.get(userEntityId) : undefined;
        if (row.actions?.canRetry !== true || !messageId || !editTarget) {
            return { ok: false, status: "rejected", reasonCode: "guard.actionUnavailable", };
        }
        return { ok: true, action, row, messageId, editTarget };
    }
    if (action === "forkAssistant") {
        const messageId = host.messageIdByRowId.get(row.rowId);
        if (row.actions?.canFork !== true || !messageId) {
            return { ok: false, status: "rejected", reasonCode: "guard.actionUnavailable", };
        }
        return { ok: true, action, row, messageId };
    }
    if (action === "setAssistantFeedback") {
        const messageId = host.messageIdByRowId.get(row.rowId);
        if (row.kind !== "assistantText" || !messageId) {
            return { ok: false, status: "rejected", reasonCode: "guard.actionUnavailable", };
        }
        return { ok: true, action, row, messageId };
    }
    if (row.kind !== "turnHeader") {
        return { ok: false, status: "rejected", reasonCode: "guard.actionUnavailable", };
    }
    if ((action === "applyFileRewind" || action === "fileRewindPreview") &&
        (!row.fileChanges || row.actions?.canRewindFiles !== true)) {
        return { ok: false, status: "rejected", reasonCode: "guard.actionUnavailable", };
    }
    return { ok: true, action, row, messageIds: getMessageIdsForTurnRow(host, row.rowId), };
}
export function getMessageIdsForTurnRow(host: GetMessageIdsForTurnRowHost, rowId: number): string[] {
    const row = findRow(host, rowId);
    if (!row)
        return [];
    const messageIds = new Set<string>();
    const runtimeTurnId = host.runtimeTurnIdByProductTurnId.get(row.turnId);
    if (runtimeTurnId && runtimeTurnId !== row.turnId) {
        messageIds.add(row.turnId);
    }
    for (const candidate of host.snapshot.rows.window) {
        if (candidate.turnId !== row.turnId)
            continue;
        const messageId = host.messageIdByRowId.get(candidate.rowId);
        if (messageId)
            messageIds.add(messageId);
    }
    for (const [messageId, continuationRowId] of host.outputContinuationRowIdByMessageId) {
        const continuationRow = findRow(host, continuationRowId);
        if (continuationRow?.turnId === row.turnId)
            messageIds.add(messageId);
    }
    return [...messageIds];
}
export function isLatestAssistantSegmentRow(host: IsLatestAssistantSegmentRowHost, rowId: number): boolean {
    const row = findRow(host, rowId);
    if (row?.kind !== "assistantText")
        return false;
    for (let index = host.snapshot.rows.window.length - 1; index >= 0; index -= 1) {
        const candidate = host.snapshot.rows.window[index]!;
        if (candidate.kind === "assistantText" && candidate.turnId === row.turnId) {
            return candidate.rowId === rowId;
        }
    }
    return false;
}
export function resolveStableForkCandidate(host: ResolveStableForkCandidateHost, rowId: number): StableForkCandidateResolution {
    if (host.snapshot.control.activeWorks.some((work) => work.kind === "compact")) {
        return { ok: false, reasonCode: "guard.compactOperationLock" };
    }
    const row = findRow(host, rowId);
    if (row?.kind !== "assistantText") {
        return { ok: false, reasonCode: "guard.forkAssistantOnly" };
    }
    const headerRowId = host.turnHeaderRowIdByTurnId.get(row.turnId);
    const header = headerRowId === undefined ? undefined : findRow(host, headerRowId);
    if (row.state !== "complete" ||
        row.actions?.canFork !== true ||
        header?.kind !== "turnHeader" ||
        header.state !== "completedSuccess" ||
        !isLatestAssistantSegmentRow(host, rowId)) {
        return { ok: false, reasonCode: "guard.forkTargetNotStable" };
    }
    const boundaryMessageId = host.messageIdByRowId.get(rowId);
    if (!boundaryMessageId) {
        return { ok: false, reasonCode: "guard.forkTargetAmbiguous" };
    }
    const startMessageId = host.snapshot.rows.window
        .filter((candidate) => candidate.turnId === row.turnId && candidate.kind === "userInput")
        .map((candidate) => host.messageIdByRowId.get(candidate.rowId))
        .find((messageId): messageId is string => Boolean(messageId)) ?? null;
    return {
        ok: true,
        candidate: {
            productTurnId: row.turnId,
            transcriptTurnId: host.runtimeTurnIdByProductTurnId.get(row.turnId) ?? row.turnId,
            startMessageId,
            boundaryMessageId,
        },
    };
}
export function isLatestRetryAssistantRow(host: IsLatestRetryAssistantRowHost, rowId: number): boolean {
    const row = findRow(host, rowId);
    return Boolean(row?.kind === "assistantText" &&
        row.actions?.canRetry === true &&
        host.messageIdByRowId.has(rowId));
}
export function isLatestEditableUserRow(host: IsLatestRetryAssistantRowHost, rowId: number): boolean {
    const row = findRow(host, rowId);
    return Boolean(row?.kind === "userInput" &&
        row.origin === "realUser" &&
        row.actions?.canEdit === true &&
        host.messageIdByRowId.has(rowId));
}
export function getTurnIdForRow(host: IsLatestAssistantSegmentRowHost, rowId: number): string | null {
    return findRow(host, rowId)?.turnId ?? null;
}
export function getTurnRewindAnchor(host: GetTurnRewindAnchorHost, rowId: number): string | null {
    return rewindAnchorForRows(host, host.snapshot.rows.window, rowId);
}
