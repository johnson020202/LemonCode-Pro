import type { ProductProjectionState, SessionSubagentsSeed } from "./product-projection-state.js";
import type { ConversationDelta, SubagentProjectionState, SubagentRow, ConversationRow, RunningSubagentSummary } from "@lcode/shared/lcode-protocol-v4";
import { findRow } from "./product-projection-rows.js";
type SeedSubagentsHost = Pick<ProductProjectionState, "snapshot" | "invalidSubagentChildSessionIds">;
type ShouldMaterializeSubagentProjectionHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "hydrationAccumulator">;
type MaterializeSubagentProjectionHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "subagentRowIdByAgentId" | "invalidSubagentChildSessionIds">;
export function seedSubagents(host: SeedSubagentsHost, seed: SessionSubagentsSeed): void {
    const childSessionIds = [...new Set(seed.childSessionIds)];
    const allowed = new Set(childSessionIds);
    host.invalidSubagentChildSessionIds = new Set(host.snapshot.rows.window.flatMap((row) => row.kind === "subagent" && row.childSessionId && !allowed.has(row.childSessionId)
        ? [row.childSessionId]
        : []));
    const running = seed.running.filter((item) => allowed.has(item.childSessionId));
    host.snapshot = {
        ...host.snapshot,
        subagents: {
            revision: Math.max(childSessionIds.length > 0 ? 1 : 0, Math.floor(seed.revision)),
            childSessionIds,
            running,
            endedTotal: Math.max(0, childSessionIds.length - running.length),
        },
    };
}
export function shouldMaterializeSubagentProjection(host: ShouldMaterializeSubagentProjectionHost, reduced: readonly ConversationDelta[]): boolean {
    if (!host.hydrationAccumulator)
        return true;
    for (const delta of reduced) {
        switch (delta.op) {
            case "row.appended":
            case "row.upserted":
                if (delta.row.kind === "subagent" || findRow(host, delta.row.rowId)?.kind === "subagent") {
                    return true;
                }
                break;
            case "row.delta":
                if (findRow(host, delta.rowId)?.kind === "subagent")
                    return true;
                break;
            case "row.removed":
                return true;
            case "state.updated":
                if (delta.patch.pendingInteractions !== undefined ||
                    delta.patch.backgroundWorks !== undefined) {
                    return true;
                }
                break;
            default: {
                const exhaustiveDelta: never = delta;
                return exhaustiveDelta;
            }
        }
    }
    return false;
}
export function materializeSubagentProjection(host: MaterializeSubagentProjectionHost, reduced: readonly ConversationDelta[]): ConversationDelta[] {
    const previous: SubagentProjectionState = host.snapshot.subagents ?? { revision: 0, childSessionIds: [], running: [], endedTotal: 0, };
    const previousRunningById = new Map(previous.running.map((item) => [item.childSessionId, item]));
    const latestRowByChildId = new Map<string, SubagentRow>();
    const collectSubagentRow = (row: SubagentRow | null): void => {
        if (row?.childSessionId && !host.invalidSubagentChildSessionIds.has(row.childSessionId)) {
            latestRowByChildId.set(row.childSessionId, row);
        }
    };
    const currentRowIds = new Set(host.subagentRowIdByAgentId.values());
    for (const delta of reduced) {
        if (delta.op === "row.upserted") {
            if (delta.row.kind === "subagent" || findRow(host, delta.row.rowId)?.kind === "subagent") {
                currentRowIds.add(delta.row.rowId);
            }
        }
        else if (delta.op === "row.delta" && findRow(host, delta.rowId)?.kind === "subagent") {
            currentRowIds.add(delta.rowId);
        }
    }
    const currentRows: Array<{ rowIndex: number; row: ConversationRow; }> = [];
    for (const rowId of currentRowIds) {
        const rowIndex = host.rowIndexById.get(rowId);
        const row = rowIndex === undefined ? undefined : host.snapshot.rows.window[rowIndex];
        if (rowIndex !== undefined && row !== undefined)
            currentRows.push({ rowIndex, row });
    }
    currentRows.sort((left, right) => left.rowIndex - right.rowIndex);
    for (const { row } of currentRows) {
        collectSubagentRow(prospectiveSubagentRow(row, reduced, 0));
    }
    for (let index = 0; index < reduced.length; index += 1) {
        const delta = reduced[index]!;
        if (delta.op !== "row.appended")
            continue;
        collectSubagentRow(prospectiveSubagentRow(delta.row, reduced, index + 1));
    }
    let pendingInteractions = host.snapshot.pendingInteractions;
    let backgroundWorks = host.snapshot.backgroundWorks;
    for (const delta of reduced) {
        if (delta.op !== "state.updated")
            continue;
        if (delta.patch.pendingInteractions !== undefined) {
            pendingInteractions = delta.patch.pendingInteractions;
        }
        if (delta.patch.backgroundWorks !== undefined) {
            backgroundWorks = delta.patch.backgroundWorks;
        }
    }
    const waitingChildIds = new Set<string>();
    for (const interaction of pendingInteractions) {
        if (!("origin" in interaction.payload))
            continue;
        const origin = interaction.payload.origin;
        if (origin?.kind === "subagent")
            waitingChildIds.add(origin.childSessionId);
    }
    const blockedChildIds = new Set(backgroundWorks.flatMap((work) => work.kind === "subagent" && work.status === "running" && work.blocked && work.childSessionId
        ? [work.childSessionId]
        : []));
    const childSessionIds = [...latestRowByChildId.keys()];
    const running: RunningSubagentSummary[] = [];
    for (const [childSessionId, row] of latestRowByChildId) {
        if (row.status !== "running")
            continue;
        const previousItem = previousRunningById.get(childSessionId);
        const title = previousItem?.title || row.summaryText.trim() || row.subagentType;
        running.push({
            childSessionId,
            agentId: row.entityId,
            ...(row.parentToolCallId ? { toolCallId: row.parentToolCallId } : {}),
            subagentType: row.subagentType,
            title,
            status: waitingChildIds.has(childSessionId)
                ? "waiting"
                : blockedChildIds.has(childSessionId)
                    ? "blocked"
                    : "running",
            ...(row.startedAt !== undefined ? { startedAt: row.startedAt } : {}),
        });
    }
    running.sort((left, right) => (right.startedAt ?? 0) - (left.startedAt ?? 0) ||
        right.childSessionId.localeCompare(left.childSessionId));
    const endedTotal = childSessionIds.length - running.length;
    const semanticState = { childSessionIds, running, endedTotal };
    if (JSON.stringify(semanticState) ===
        JSON.stringify({ childSessionIds: previous.childSessionIds, running: previous.running, endedTotal: previous.endedTotal, })) {
        return [];
    }
    return [
        {
            op: "state.updated",
            patch: { subagents: { revision: previous.revision + 1, ...semanticState, }, },
        },
    ];
}
function prospectiveSubagentRow(row: ConversationRow, reduced: readonly ConversationDelta[], startIndex: number): SubagentRow | null {
    let prospective: ConversationRow | null = row;
    for (let index = startIndex; index < reduced.length && prospective; index += 1) {
        const delta = reduced[index]!;
        switch (delta.op) {
            case "row.appended":
            case "state.updated":
                break;
            case "row.upserted":
                if (delta.row.rowId === prospective.rowId)
                    prospective = delta.row;
                break;
            case "row.delta":
                if (delta.rowId === prospective.rowId &&
                    delta.path === "summaryText" &&
                    prospective.kind === "subagent") {
                    prospective = { ...prospective, summaryText: prospective.summaryText + delta.append, };
                }
                break;
            case "row.removed":
                if (prospective.rowId >= delta.fromRowId)
                    prospective = null;
                break;
            default: {
                const exhaustiveDelta: never = delta;
                return exhaustiveDelta;
            }
        }
    }
    return prospective?.kind === "subagent" ? prospective : null;
}
