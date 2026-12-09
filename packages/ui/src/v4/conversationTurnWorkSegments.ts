import type { AssistantTextRow, ConversationRow, TurnHeaderRow, UserInputRow } from "@lcode/shared/lcode-protocol-v4";
import { ENABLE_CUA_TOOL_CALL_GROUPING, prepareCuaGroupFlowItems } from "@/v4/conversationCuaGroups.js";
import { buildConversationFlowItems } from "@/v4/conversationTurnFlowItems.js";
import type { AssistantWorkRow, ConversationTurnFlowItem } from "@/v4/conversationTurnFlowItems.js";
export interface ConversationTurnWorkStatus {
    state: "running" | "completed" | "interrupted";
    durationMs?: number;
    startedAt?: number;
}
export interface ConversationTurnWorkSegment {
    key: string;
    triggerRow?: UserInputRow;
    flowItems: ConversationTurnFlowItem[];
    assistantWorkRows: AssistantWorkRow[];
    assistantHistoryRows: AssistantWorkRow[];
    assistantFollowingRows: AssistantWorkRow[];
    assistantHistoryDefaultOpen: boolean;
    workStatus?: ConversationTurnWorkStatus;
}
function computeRowsTimeBounds(rows: readonly ConversationRow[]): { minStart?: number; maxEnd?: number; summedMs: number; } {
    let minStart: number | undefined;
    let maxEnd: number | undefined;
    let summedMs = 0;
    const observe = (ts: number | undefined) => {
        if (typeof ts !== "number" || !Number.isFinite(ts) || ts <= 0)
            return;
        if (minStart === undefined || ts < minStart)
            minStart = ts;
        if (maxEnd === undefined || ts > maxEnd)
            maxEnd = ts;
    };
    for (const row of rows) {
        observe(row.createdAt);
        if (row.kind === "toolCall") {
            observe(row.startedAt);
            observe(row.endedAt);
            if (typeof row.startedAt === "number" && typeof row.endedAt === "number" && row.endedAt >= row.startedAt) {
                summedMs += row.endedAt - row.startedAt;
            }
        }
        else if (row.kind === "reasoning") {
            if (typeof row.durationMs === "number" && row.durationMs > 0) {
                summedMs += row.durationMs;
                observe(row.createdAt + row.durationMs);
            }
        }
    }
    return { minStart, maxEnd, summedMs };
}
function hasPendingInteractiveApproval(rows: readonly AssistantWorkRow[]): boolean {
    return rows.some((row) => row.kind === "toolCall" && row.status === "pendingApproval");
}
export function resolveConversationTurnWorkStatus(header: TurnHeaderRow | undefined, workRows: readonly AssistantWorkRow[], isRunning: boolean, durationMs: number | undefined, isInterrupted = false, startedAt?: number): ConversationTurnWorkStatus | undefined {
    if (header?.executionKind === "controlOnly")
        return undefined;
    const nonTextWorkCount = workRows.filter((r) => r.kind !== "assistantText").length;
    const hasWork = isRunning ||
        nonTextWorkCount > 0 ||
        (header?.executionKind === "agent" ? durationMs !== undefined : (durationMs ?? 0) >= 400);
    if (!hasWork)
        return undefined;
    const bounds = computeRowsTimeBounds(workRows);
    const resolvedStart = startedAt ?? header?.startedAt ?? bounds.minStart;
    let resolvedDuration = durationMs;
    if (resolvedDuration === undefined) {
        if (isRunning && resolvedStart !== undefined) {
            resolvedDuration = Math.max(0, Date.now() - resolvedStart);
        }
        else if (bounds.minStart !== undefined && bounds.maxEnd !== undefined && bounds.maxEnd > bounds.minStart) {
            resolvedDuration = Math.max(bounds.maxEnd - bounds.minStart, bounds.summedMs);
        }
        else if (bounds.summedMs > 0) {
            resolvedDuration = bounds.summedMs;
        }
    }
    return {
        state: isRunning ? "running" : isInterrupted ? "interrupted" : "completed",
        ...(resolvedDuration !== undefined ? { durationMs: resolvedDuration } : {}),
        ...(resolvedStart !== undefined ? { startedAt: resolvedStart } : {}),
    };
}
export function resolveConversationTurnWorkDurationMs(header: TurnHeaderRow | undefined, options: { nowMs?: number; }, isRunning: boolean): number | undefined {
    if (!header)
        return undefined;
    if (!isRunning && header.activeMs !== undefined)
        return header.activeMs;
    if (!isRunning && header.endedAt !== undefined)
        return Math.max(header.endedAt - header.startedAt, 0);
    if (isRunning) {
        const now = options.nowMs ?? Date.now();
        return Math.max(now - header.startedAt, 0);
    }
    if (header.activeMs !== undefined)
        return header.activeMs;
    return undefined;
}
interface DraftVisualWorkSegment { orderedRows: ConversationRow[]; triggerRow?: UserInputRow; }
function isUserInputRow(row: ConversationRow): row is UserInputRow {
    return row.kind === "userInput";
}
function isAssistantTextRow(row: ConversationRow): row is AssistantTextRow {
    return row.kind === "assistantText";
}
function isAssistantWorkRow(row: ConversationRow): row is AssistantWorkRow {
    return row.kind !== "turnHeader" && row.kind !== "userInput";
}
function splitVisualWorkSegments(rows: readonly ConversationRow[]): DraftVisualWorkSegment[] {
    const segments: DraftVisualWorkSegment[] = [];
    let current: DraftVisualWorkSegment = { orderedRows: [] };
    for (const row of rows) {
        if (isUserInputRow(row) && row.guided === true && current.orderedRows.length > 0) {
            segments.push(current);
            current = { orderedRows: [], triggerRow: row };
        }
        current.orderedRows.push(row);
    }
    if (current.orderedRows.length > 0)
        segments.push(current);
    return segments;
}
function resolveSegmentDurationMs(options: {
    header?: TurnHeaderRow;
    segmentIndex: number;
    orderedRows: readonly ConversationRow[];
    triggerRow?: UserInputRow;
    nextTriggerRow?: UserInputRow;
    segmentRunning: boolean;
    segmentCount: number;
    nowMs?: number;
}): { durationMs?: number; startedAt?: number; } {
    const bounds = computeRowsTimeBounds(options.orderedRows);
    const fact = (options.triggerRow?.entityId
        ? options.header?.workSegments?.find((candidate) => candidate.triggerEntityId === options.triggerRow?.entityId)
        : undefined) ?? options.header?.workSegments?.[options.segmentIndex];
    const startedAt = fact?.startedAt ??
        options.triggerRow?.createdAt ??
        (options.segmentIndex === 0 ? options.header?.startedAt : undefined) ??
        bounds.minStart;
    if (!options.segmentRunning && fact?.activeMs !== undefined)
        return { durationMs: fact.activeMs, startedAt };
    if (!options.segmentRunning && fact?.endedAt !== undefined)
        return { durationMs: Math.max(0, fact.endedAt - fact.startedAt), startedAt };
    if (fact && options.segmentRunning) {
        const now = options.nowMs ?? Date.now();
        return { durationMs: Math.max(0, now - fact.startedAt), startedAt: fact.startedAt };
    }
    if (options.segmentCount === 1) {
        const headerDuration = resolveConversationTurnWorkDurationMs(options.header, { nowMs: options.nowMs }, options.segmentRunning);
        if (headerDuration !== undefined) {
            return { durationMs: headerDuration, startedAt };
        }
    }
    const endedAt = options.nextTriggerRow?.createdAt ?? options.header?.endedAt ?? bounds.maxEnd;
    if (options.segmentRunning && startedAt !== undefined) {
        const now = options.nowMs ?? Date.now();
        return { durationMs: Math.max(0, now - startedAt), startedAt };
    }
    if (startedAt !== undefined && endedAt !== undefined && endedAt >= startedAt) {
        return { durationMs: Math.max(endedAt - startedAt, bounds.summedMs), startedAt };
    }
    if (bounds.summedMs > 0) {
        return { durationMs: bounds.summedMs, startedAt };
    }
    return { startedAt };
}
export function buildConversationTurnWorkSegments(options: {
    key: string;
    header?: TurnHeaderRow;
    orderedRows: readonly ConversationRow[];
    assistantTailRows: readonly AssistantWorkRow[];
    latestAssistantTextRow?: AssistantTextRow;
    isRunning: boolean;
    isLastTurn: boolean;
    isInterrupted: boolean;
    forceOpenHistory: boolean;
    timelineOnly: boolean;
    nowMs?: number;
}): ConversationTurnWorkSegment[] {
    const visualDrafts = splitVisualWorkSegments(options.orderedRows);
    const tailRowIds = new Set(options.assistantTailRows.map((row) => row.rowId));
    return visualDrafts.map((segment, segmentIndex) => {
        const segmentAssistantRows = segment.orderedRows.filter(isAssistantWorkRow);
        const segmentTailRows = segmentAssistantRows.filter((row) => tailRowIds.has(row.rowId));
        const segmentFlowRows = segmentAssistantRows.filter((row) => !tailRowIds.has(row.rowId));
        const lastSegmentFlowRow = segmentFlowRows.at(-1);
        const productLatestAssistantTextRow = options.latestAssistantTextRow
            ? segmentFlowRows.find((row) => row.rowId === options.latestAssistantTextRow?.rowId)
            : undefined;
        // Antigravity Mode: even while running, if the trailing row is `assistantText`, render it live below the collapsed execution card!
        const visibleAssistantTextRow = productLatestAssistantTextRow && isAssistantTextRow(productLatestAssistantTextRow)
            ? productLatestAssistantTextRow
            : lastSegmentFlowRow && isAssistantTextRow(lastSegmentFlowRow)
                ? lastSegmentFlowRow
                : undefined;
        const visibleAssistantIndex = visibleAssistantTextRow
            ? segmentFlowRows.findIndex((row) => row.rowId === visibleAssistantTextRow.rowId)
            : -1;
        const segmentHistoryRows = options.timelineOnly
            ? []
            : visibleAssistantIndex < 0
                ? segmentFlowRows
                : segmentFlowRows.slice(0, visibleAssistantIndex);
        const segmentFollowingRows = visibleAssistantIndex < 0 ? [] : segmentFlowRows.slice(visibleAssistantIndex + 1);
        const segmentRunning = segmentIndex === visualDrafts.length - 1 && options.isRunning;
        const { durationMs: segmentDurationMs, startedAt: segmentStartedAt } = resolveSegmentDurationMs({
            header: options.header,
            segmentIndex,
            orderedRows: segment.orderedRows,
            triggerRow: segment.triggerRow,
            nextTriggerRow: visualDrafts[segmentIndex + 1]?.triggerRow,
            segmentRunning,
            segmentCount: visualDrafts.length,
            nowMs: options.nowMs,
        });
        const segmentWorkStatus = resolveConversationTurnWorkStatus(
            options.header,
            segmentFlowRows,
            segmentRunning,
            segmentDurationMs,
            options.isInterrupted && segmentIndex === visualDrafts.length - 1,
            segmentStartedAt,
        );
        const segmentKey = segmentIndex === 0
            ? options.key
            : `${options.key}:guide:${segment.triggerRow?.entityId ?? segment.triggerRow?.rowId ?? segmentIndex}`;
        const flowItems = buildConversationFlowItems({
            orderedRows: segment.orderedRows,
            assistantHistoryRows: segmentHistoryRows,
            assistantFollowingRows: segmentFollowingRows,
            assistantTailRows: segmentTailRows,
            ...(visibleAssistantTextRow ? { visibleAssistantTextRow } : {}),
            ...(options.latestAssistantTextRow
                ? { latestAssistantTextRow: options.latestAssistantTextRow }
                : {}),
            timelineOnly: options.timelineOnly,
        });
        // Antigravity Mode: collapse low-level steps behind the live execution progress & elapsed-time card by default;
        // auto-open only if an interactive permission approval is waiting for user click.
        const needsApprovalOpen = hasPendingInteractiveApproval(segmentHistoryRows);
        return {
            key: segmentKey,
            ...(segment.triggerRow ? { triggerRow: segment.triggerRow } : {}),
            flowItems: prepareCuaGroupFlowItems(flowItems, { enabled: ENABLE_CUA_TOOL_CALL_GROUPING, stageTailIsRunning: segmentRunning, }),
            assistantWorkRows: segmentAssistantRows,
            assistantHistoryRows: segmentHistoryRows,
            assistantFollowingRows: segmentFollowingRows,
            assistantHistoryDefaultOpen: !options.timelineOnly && needsApprovalOpen,
            ...(segmentWorkStatus ? { workStatus: segmentWorkStatus } : {}),
        };
    });
}
