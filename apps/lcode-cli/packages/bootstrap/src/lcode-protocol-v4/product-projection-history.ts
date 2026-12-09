import type { ProductProjectionState } from "./product-projection-state.js";
import type { SessionEvent, CompactLifecyclePayload, SessionForkedPayload } from "@lcode/contracts";
import type { ConversationDelta, TimelineMarkerPayload, TimelineMarkerRow } from "@lcode/shared/lcode-protocol-v4";
import { rowIdForMessageId, findRow, rowBase, turnIdOf, ms } from "./product-projection-rows.js";
import { mapCompactMarkerStatus, mapCompactMarkerOrigin } from "./projection-rows.js";
import { controlPatch } from "./product-projection-session.js";
type RewindTriggeredHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "hookRowIdByInvocationId" | "rewoundHookInvocationIds" | "messageIdByRowId" | "outputContinuationRowIdByMessageId" | "entityIdByRowId" | "editTargetByEntityId" | "turnHeaderRowIdByTurnId">;
type CompactLifecycleHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "nextRowId" | "messageIdByRowId" | "outputContinuationRowIdByMessageId" | "entityIdByRowId" | "editTargetByEntityId" | "stableCompactCoverageBoundaryRowId" | "compactMarkerRowIdByOperationId" | "productTurnIdByRuntimeTurnId" | "currentTurnId" | "contextWindowState">;
type SessionForkedHost = Pick<ProductProjectionState, "snapshot" | "nextRowId" | "entityIdByRowId" | "productTurnIdByRuntimeTurnId" | "currentTurnId">;
export function onRewindTriggered(host: RewindTriggeredHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as {
        targetMessageId?: string;
        scope?: string;
        branchCutAfterMessageId?: string;
        branchGeneration?: number;
        createdMessageId?: string;
        reason?: string;
    };
    if (payload.scope === "workspace" && payload.reason === "file_summary_rewind") {
        const targetMessageId = payload.targetMessageId;
        if (!targetMessageId)
            return [];
        const targetRowId = rowIdForMessageId(host, targetMessageId);
        if (targetRowId === null)
            return [];
        const targetRow = findRow(host, targetRowId);
        if (!targetRow)
            return [];
        const headerRowId = host.turnHeaderRowIdByTurnId.get(targetRow.turnId);
        const headerRow = headerRowId !== undefined ? findRow(host, headerRowId) : undefined;
        if (headerRow?.kind !== "turnHeader" || !headerRow.fileChanges)
            return [];
        return [
            {
                op: "row.upserted",
                row: {
                    ...headerRow,
                    fileChanges: { ...headerRow.fileChanges, state: "reverted", },
                },
            },
        ];
    }
    const applied = (payload.branchGeneration !== undefined && payload.branchCutAfterMessageId !== undefined) ||
        payload.createdMessageId !== undefined;
    if ((payload.scope !== "conversation" && payload.scope !== "both") || !applied)
        return [];
    const targetMessageId = payload.targetMessageId;
    if (!targetMessageId)
        return [];
    const targetRowId = rowIdForMessageId(host, targetMessageId);
    if (targetRowId === null)
        return [];
    const targetRow = findRow(host, targetRowId);
    if (!targetRow)
        return [];
    const turnHeaderRowId = host.turnHeaderRowIdByTurnId.get(targetRow.turnId) ?? targetRowId;
    const fromRowId = Math.min(turnHeaderRowId, targetRowId);
    for (const [rowId] of host.messageIdByRowId) {
        if (rowId >= fromRowId)
            host.messageIdByRowId.delete(rowId);
    }
    for (const [messageId, rowId] of host.outputContinuationRowIdByMessageId) {
        if (rowId >= fromRowId)
            host.outputContinuationRowIdByMessageId.delete(messageId);
    }
    for (const [rowId, entityId] of host.entityIdByRowId) {
        if (rowId >= fromRowId) {
            host.entityIdByRowId.delete(rowId);
            host.editTargetByEntityId.delete(entityId);
        }
    }
    for (const [hookInvocationId, rowId] of host.hookRowIdByInvocationId) {
        if (rowId >= fromRowId) {
            host.rewoundHookInvocationIds.add(hookInvocationId);
            host.hookRowIdByInvocationId.delete(hookInvocationId);
        }
    }
    return [{ op: "row.removed", fromRowId }];
}
export function onCompactLifecycle(host: CompactLifecycleHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as CompactLifecyclePayload & { anchorMessageId?: string; tailStartMessageId?: string; };
    const existingRowId = host.compactMarkerRowIdByOperationId.get(payload.operationId);
    const existingRow = existingRowId !== undefined ? findRow(host, existingRowId) : undefined;
    const prev = existingRow?.kind === "timelineMarker" && existingRow.marker.type === "compact"
        ? existingRow.marker
        : undefined;
    const status = mapCompactMarkerStatus(payload.status);
    if (status === "success") {
        const coverageMessageId = payload.tailStartMessageId ?? payload.anchorMessageId;
        const coverageRowId = coverageMessageId ? rowIdForMessageId(host, coverageMessageId) : null;
        if (coverageRowId !== null) {
            host.stableCompactCoverageBoundaryRowId = Math.max(host.stableCompactCoverageBoundaryRowId ?? 0, coverageRowId);
            for (const [rowId, entityId] of host.entityIdByRowId) {
                if (rowId > host.stableCompactCoverageBoundaryRowId)
                    continue;
                const target = host.editTargetByEntityId.get(entityId);
                if (target && !target.coveredByStableCompact) {
                    host.editTargetByEntityId.set(entityId, { ...target, coveredByStableCompact: true, });
                }
            }
        }
    }
    const tokensAfter = payload.truePostCompactTokenCount ?? payload.postCompactTokenCount ?? prev?.tokensAfter;
    const marker: TimelineMarkerPayload = {
        type: "compact",
        origin: prev?.origin ?? mapCompactMarkerOrigin(payload.trigger),
        status,
        ...(payload.preCompactTokenCount !== undefined || prev?.tokensBefore !== undefined
            ? { tokensBefore: payload.preCompactTokenCount ?? prev?.tokensBefore }
            : {}),
        ...(tokensAfter !== undefined ? { tokensAfter } : {}),
        ...(payload.summaryMessageId !== undefined || prev?.summaryRef
            ? {
                summaryRef: payload.summaryMessageId !== undefined
                    ? String(payload.summaryMessageId)
                    : prev?.summaryRef,
            }
            : {}),
    };
    const deltas: ConversationDelta[] = [];
    if (existingRow?.kind === "timelineMarker") {
        deltas.push({
            op: "row.upserted",
            row: {
                ...existingRow,
                marker,
                ...(payload.sourceCommandId ? { sourceCommandId: payload.sourceCommandId } : {}),
            },
        });
    }
    else {
        const row: TimelineMarkerRow = {
            ...rowBase(host, event, turnIdOf(host, event), String(payload.operationId)),
            kind: "timelineMarker",
            lane: "assistantWork",
            marker,
            ...(payload.sourceCommandId ? { sourceCommandId: payload.sourceCommandId } : {}),
        };
        host.compactMarkerRowIdByOperationId.set(payload.operationId, row.rowId);
        deltas.push({ op: "row.appended", row });
    }
    const otherWorks = host.snapshot.control.activeWorks.filter((work) => work.kind !== "compact");
    if (status === "running") {
        deltas.push({
            op: "state.updated",
            patch: controlPatch(host, {
                activeWorks: [...otherWorks, { kind: "compact", startedAt: ms(event) }],
                canStop: true,
                stopState: "stoppable",
                stopTargetKind: otherWorks.length > 0 ? "mixed" : "compact",
            }),
        });
    }
    else {
        deltas.push({
            op: "state.updated",
            patch: controlPatch(host, {
                activeWorks: otherWorks,
                ...(otherWorks.length === 0
                    ? {
                        canStop: false,
                        stopState: "idle" as const,
                        stopTargetKind: "unknown" as const,
                    }
                    : {}),
            }),
        });
    }
    if (status === "success" && tokensAfter !== undefined) {
        host.contextWindowState.usedTokens = tokensAfter;
        const maxTokens = host.snapshot.usage.contextWindow?.maxTokens ?? host.contextWindowState.maxTokens;
        deltas.push({
            op: "state.updated",
            patch: {
                usage: {
                    ...host.snapshot.usage,
                    contextWindow: maxTokens === null
                        ? null
                        : {
                            usedTokens: tokensAfter,
                            maxTokens,
                            autoCompactThresholdTokens: host.snapshot.usage.contextWindow?.autoCompactThresholdTokens ?? null,
                        },
                },
            },
        });
    }
    return deltas;
}
export function onSessionForked(host: SessionForkedHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as SessionForkedPayload;
    const isParent = String(payload.originalSessionId) === host.snapshot.sessionId;
    if (isParent) {
        return [];
    }
    const row: TimelineMarkerRow = {
        ...rowBase(host, event, turnIdOf(host, event), `fork:${String(payload.originalSessionId)}:${String(payload.targetMessageId ?? "unknown")}`),
        kind: "timelineMarker",
        lane: "turnTailBoundary",
        marker: { type: "forkNotice", parentSessionId: String(payload.originalSessionId), parentRowId: 0, },
    };
    return [{ op: "row.appended", row }];
}
