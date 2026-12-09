import type { ProductProjectionState } from "./product-projection-state.js";
import type { SessionEvent } from "@lcode/contracts";
import type { ToolCallRow, ConversationDelta } from "@lcode/shared/lcode-protocol-v4";
import { findToolRow, ms, pruneRemovedSubagentIndexes } from "./product-projection-rows.js";
import { takePendingStreamingToolInput } from "./product-projection-tool-stream.js";
type CloseOpenToolRowsHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "toolRowIdByCallId" | "openForegroundToolCallIds" | "fileToolInputPreviewByCallId">;
type UpdateToolIndexesAfterDeltasHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "toolRowIdByCallId" | "openForegroundToolCallIds" | "fileToolInputPreviewByCallId" | "subagentRowIdByAgentId">;
export function closeOpenToolRows(host: CloseOpenToolRowsHost, event: SessionEvent, status: "cancelled" | "error", only?: (row: ToolCallRow) => boolean): ConversationDelta[] {
    if (host.openForegroundToolCallIds.size === 0)
        return [];
    const openRows: ToolCallRow[] = [];
    for (const toolCallId of host.openForegroundToolCallIds) {
        const row = findToolRow(host, toolCallId);
        if (!row || !isOpenForegroundToolRow(row))
            continue;
        if (only && !only(row))
            continue;
        openRows.push(row);
    }
    if (openRows.length === 0)
        return [];
    if (openRows.length > 1) {
        openRows.sort((left, right) => left.rowId - right.rowId);
    }
    const deltas: ConversationDelta[] = [];
    const closedToolCallIds = new Set<string>();
    for (const row of openRows) {
        const next: ToolCallRow = {
            ...row,
            status,
            inputText: `${row.inputText ?? ""}${takePendingStreamingToolInput(host, row.toolCallId)}`,
            endedAt: ms(event),
        };
        delete next.approvalInteractionId;
        if (status === "error") {
            next.error = { code: "fault.runtime.toolLifecycleIncomplete", message: "Tool call ended without a terminal event.", };
        }
        else {
            delete next.error;
        }
        closedToolCallIds.add(row.toolCallId);
        deltas.push({ op: "row.upserted", row: next });
    }
    const pendingInteractions = host.snapshot.pendingInteractions.filter((interaction) => !((interaction.payload.kind === "permission" || interaction.payload.kind === "userInput") &&
        typeof interaction.payload.toolCallId === "string" &&
        closedToolCallIds.has(interaction.payload.toolCallId)));
    if (pendingInteractions.length !== host.snapshot.pendingInteractions.length) {
        deltas.push({ op: "state.updated", patch: { pendingInteractions } });
    }
    return deltas;
}
function isOpenForegroundToolRow(row: ToolCallRow): boolean {
    return (row.backgrounded !== true &&
        (row.status === "inputStreaming" ||
            row.status === "pendingApproval" ||
            row.status === "running"));
}
export function updateToolIndexesAfterDeltas(host: UpdateToolIndexesAfterDeltasHost, deltas: readonly ConversationDelta[]): void {
    for (const delta of deltas) {
        if (delta.op === "row.appended" || delta.op === "row.upserted") {
            if (delta.row.kind !== "toolCall")
                continue;
            if (isOpenForegroundToolRow(delta.row)) {
                host.openForegroundToolCallIds.add(delta.row.toolCallId);
            }
            else {
                host.openForegroundToolCallIds.delete(delta.row.toolCallId);
            }
            continue;
        }
        if (delta.op !== "row.removed")
            continue;
        for (const [toolCallId, rowId] of host.toolRowIdByCallId) {
            if (rowId < delta.fromRowId)
                continue;
            host.toolRowIdByCallId.delete(toolCallId);
            host.openForegroundToolCallIds.delete(toolCallId);
            host.fileToolInputPreviewByCallId.delete(toolCallId);
        }
        pruneRemovedSubagentIndexes(host);
    }
}
