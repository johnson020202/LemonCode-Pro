import type { AssistantTextRow, ConversationRow, HookInvocationRow, SessionPhase, TimelineMarkerRow, TurnHeaderRow, UserInputRow, WorkflowLaunchMeta } from "@lcode/shared/lcode-protocol-v4";
import type { AssistantWorkRow, ConversationTurnFlowItem } from "@/v4/conversationTurnFlowItems.js";
import { isWorkflowLaunchUserInputRow, resolveWorkflowLaunchMeta } from "@/v4/workflowLaunchTurn.js";
import { buildConversationTurnWorkSegments, resolveConversationTurnWorkDurationMs, resolveConversationTurnWorkStatus } from "@/v4/conversationTurnWorkSegments.js";
import type { ConversationTurnWorkSegment, ConversationTurnWorkStatus } from "@/v4/conversationTurnWorkSegments.js";
export type { AssistantWorkRow, ConversationTurnFlowItem } from "@/v4/conversationTurnFlowItems.js";
export type { ConversationTurnWorkSegment, ConversationTurnWorkStatus } from "@/v4/conversationTurnWorkSegments.js";
export interface ConversationTurnRenderUnit {
    key: string;
    turnId: string;
    header?: TurnHeaderRow;
    visibleUserInputs: UserInputRow[];
    assistantWorkRows: AssistantWorkRow[];
    assistantHistoryRows: AssistantWorkRow[];
    assistantFollowingRows: AssistantWorkRow[];
    assistantTailRows: AssistantWorkRow[];
    browserTurnEndRows: AssistantWorkRow[];
    hookInvocations: HookInvocationRow[];
    assistantTextRows: AssistantTextRow[];
    leadingBoundaryRows: TimelineMarkerRow[];
    latestAssistantTextRow?: AssistantTextRow;
    flowItems: ConversationTurnFlowItem[];
    workSegments?: ConversationTurnWorkSegment[];
    renderRows: ConversationRow[];
    isLastTurn: boolean;
    isRunning: boolean;
    assistantHistoryDefaultOpen: boolean;
    timelineOnly: boolean;
    workStatus?: ConversationTurnWorkStatus;
    startedAt?: number;
    workflowLaunch?: WorkflowLaunchMeta;
}
interface BuildConversationTurnRenderUnitsOptions { nowMs?: number; sessionPhase?: SessionPhase; }
interface DraftTurnRenderUnit {
    key: string;
    turnId: string;
    header?: TurnHeaderRow;
    userInputs: UserInputRow[];
    assistantWorkRows: AssistantWorkRow[];
    hookInvocations: HookInvocationRow[];
    orderedRows: ConversationRow[];
}
function isAssistantTextRow(row: ConversationRow): row is AssistantTextRow {
    return row.kind === "assistantText";
}
function isTurnHeaderRow(row: ConversationRow): row is TurnHeaderRow {
    return row.kind === "turnHeader";
}
function isUserInputRow(row: ConversationRow): row is UserInputRow {
    return row.kind === "userInput";
}
function isTimelineMarkerRow(row: ConversationRow): row is TimelineMarkerRow {
    return row.kind === "timelineMarker";
}
function isHookInvocationRow(row: ConversationRow): row is HookInvocationRow {
    return row.kind === "hookInvocation";
}
function isVisibleAssistantWorkRow(row: AssistantWorkRow): boolean {
    if (row.kind === "reasoning" && row.text.trim().length === 0) {
        return false;
    }
    return row.kind !== "toolCall" || row.toolName !== "EnterPlanMode";
}
function isVisibleConversationRow(row: ConversationRow): boolean {
    if (isUserInputRow(row))
        return true;
    if (isTurnHeaderRow(row))
        return false;
    if (isHookInvocationRow(row))
        return false;
    return isVisibleAssistantWorkRow(row);
}
function isTurnEndingTimelineMarkerRow(row: AssistantWorkRow): row is TimelineMarkerRow {
    return row.kind === "timelineMarker" && row.lane === "turnTailBoundary";
}
function isTurnTrailingArtifactRow(row: AssistantWorkRow): boolean {
    return row.kind === "artifact";
}
function splitTurnTailRows(rows: readonly AssistantWorkRow[]): { flowRows: AssistantWorkRow[]; tailRows: AssistantWorkRow[]; } {
    let tailStart = rows.length;
    while (tailStart > 0 &&
        (isTurnEndingTimelineMarkerRow(rows[tailStart - 1]!) ||
            isTurnTrailingArtifactRow(rows[tailStart - 1]!))) {
        tailStart -= 1;
    }
    return { flowRows: rows.slice(0, tailStart), tailRows: rows.slice(tailStart), };
}
function isBrowserTurnEndRow(row: AssistantWorkRow): boolean {
    return (row.kind === "toolCall" &&
        row.display?.kind === "node_repl_images" &&
        row.display.source === "browser_turn_end");
}
function isLightBoundaryMarkerRow(row: AssistantWorkRow): row is TimelineMarkerRow {
    return row.kind === "timelineMarker" && row.lane === "lightBoundary";
}
function isCompletionBlockingWorkRowRunning(row: AssistantWorkRow): boolean {
    switch (row.kind) {
        case "assistantText":
        case "reasoning":
            return row.state === "streaming";
        case "toolCall":
            return (row.backgrounded !== true &&
                (row.status === "inputStreaming" ||
                    row.status === "pendingApproval" ||
                    row.status === "running"));
        case "subagent":
            return row.backgrounded !== true && row.status === "running";
        case "timelineMarker":
            return "status" in row.marker && row.marker.status === "running";
        default:
            return false;
    }
}
function resolveTurnRunning(draft: DraftTurnRenderUnit, options: BuildConversationTurnRenderUnitsOptions): boolean {
    if (draft.header) {
        if (draft.header.executionKind === "controlOnly")
            return false;
        return draft.header.state === "running";
    }
    if (options.sessionPhase === "completedSuccess" ||
        options.sessionPhase === "completedInterrupted" ||
        options.sessionPhase === "error") {
        return false;
    }
    return draft.assistantWorkRows.some(isCompletionBlockingWorkRowRunning);
}
function shouldForceOpenAbnormalHistory(header: TurnHeaderRow | undefined, sessionPhase: SessionPhase | undefined): boolean {
    if (header) {
        return header.state === "completedInterrupted" || header.state === "failed";
    }
    return sessionPhase === "completedInterrupted" || sessionPhase === "error";
}
function materializeDraftUnit(draft: DraftTurnRenderUnit, index: number, total: number, options: BuildConversationTurnRenderUnitsOptions): ConversationTurnRenderUnit {
    const workflowLaunch = resolveWorkflowLaunchMeta(draft.header, draft.userInputs);
    const renderedRows = workflowLaunch === undefined
        ? draft.orderedRows
        : draft.orderedRows.filter((row) => !isWorkflowLaunchUserInputRow(row));
    const visibleUserInputs = renderedRows.filter(isUserInputRow);
    const visibleAssistantWorkRows = draft.assistantWorkRows.filter(isVisibleAssistantWorkRow);
    const visibleOrderedRows = renderedRows.filter(isVisibleConversationRow);
    const timelineOnly = visibleUserInputs.length === 0 &&
        visibleAssistantWorkRows.length > 0 &&
        visibleAssistantWorkRows.every(isTimelineMarkerRow);
    const leadingBoundaryRows = timelineOnly
        ? []
        : visibleAssistantWorkRows.filter(isLightBoundaryMarkerRow);
    const leadingBoundaryRowIds = new Set(leadingBoundaryRows.map((row) => row.rowId));
    const bodyRows = timelineOnly
        ? visibleAssistantWorkRows
        : visibleAssistantWorkRows.filter((row) => !isLightBoundaryMarkerRow(row));
    const browserTurnEndRows: AssistantWorkRow[] = [];
    const nonBrowserRows: AssistantWorkRow[] = [];
    if (!timelineOnly) {
        for (const row of bodyRows) {
            if (isBrowserTurnEndRow(row)) {
                browserTurnEndRows.push(row);
            }
            else {
                nonBrowserRows.push(row);
            }
        }
    }
    const { flowRows, tailRows: assistantTailRows } = timelineOnly
        ? { flowRows: [], tailRows: [] }
        : splitTurnTailRows(nonBrowserRows);
    const isLastTurn = index === total - 1;
    const isRunning = resolveTurnRunning(draft, options);
    const isInterrupted = draft.header
        ? draft.header.state === "completedInterrupted"
        : options.sessionPhase === "completedInterrupted";
    const forceOpenHistory = shouldForceOpenAbnormalHistory(draft.header, options.sessionPhase);
    const assistantTextRows = flowRows.filter(isAssistantTextRow);
    const actionAssistantTextRow = assistantTextRows.find((row) => row.actions?.canFork === true || row.actions?.canRetry === true);
    const lastFlowRow = flowRows.at(-1);
    const latestAssistantTextRow = actionAssistantTextRow ??
        (!isRunning && lastFlowRow && isAssistantTextRow(lastFlowRow) ? lastFlowRow : undefined);
    const workDurationMs = resolveConversationTurnWorkDurationMs(draft.header, options, isRunning);
    const workStatus = resolveConversationTurnWorkStatus(draft.header, bodyRows, isRunning, workDurationMs, isInterrupted);
    const browserTurnEndRowIds = new Set(browserTurnEndRows.map((row) => row.rowId));
    const orderedBodyRows = visibleOrderedRows.filter((row) => !leadingBoundaryRowIds.has(row.rowId) && !browserTurnEndRowIds.has(row.rowId));
    const workSegments = buildConversationTurnWorkSegments({
        key: draft.key,
        header: draft.header,
        orderedRows: orderedBodyRows,
        assistantTailRows,
        latestAssistantTextRow,
        isRunning,
        isLastTurn,
        isInterrupted,
        forceOpenHistory,
        timelineOnly,
        nowMs: options.nowMs,
    });
    const orderedAssistantHistoryRows = workSegments.flatMap((segment) => segment.assistantHistoryRows);
    const assistantFollowingRows = workSegments.flatMap((segment) => segment.assistantFollowingRows);
    const flowItems = workSegments.flatMap((segment) => segment.flowItems);
    const mustOpenHistory = workSegments.at(-1)?.assistantHistoryDefaultOpen ?? false;
    return {
        key: draft.key,
        turnId: draft.turnId,
        ...(draft.header ? { header: draft.header } : {}),
        visibleUserInputs,
        assistantWorkRows: bodyRows,
        assistantHistoryRows: orderedAssistantHistoryRows,
        assistantFollowingRows,
        assistantTailRows,
        browserTurnEndRows,
        hookInvocations: draft.hookInvocations,
        assistantTextRows,
        leadingBoundaryRows,
        ...(latestAssistantTextRow ? { latestAssistantTextRow } : {}),
        flowItems,
        workSegments,
        renderRows: visibleOrderedRows,
        isLastTurn,
        isRunning,
        assistantHistoryDefaultOpen: mustOpenHistory,
        timelineOnly,
        ...(workStatus ? { workStatus } : {}),
        ...(draft.header ? { startedAt: draft.header.startedAt } : {}),
        ...(workflowLaunch ? { workflowLaunch } : {}),
    };
}
function createDraftUnit(turnId: string): DraftTurnRenderUnit {
    return { key: turnId, turnId, userInputs: [], assistantWorkRows: [], hookInvocations: [], orderedRows: [], };
}
function shouldKeepRenderUnit(unit: ConversationTurnRenderUnit): boolean {
    return (unit.visibleUserInputs.length > 0 ||
        unit.assistantWorkRows.length > 0 ||
        unit.hookInvocations.some((row) => row.executions.some((execution) => execution.didExecute)) ||
        unit.leadingBoundaryRows.length > 0 ||
        unit.workflowLaunch !== undefined ||
        unit.isRunning);
}
function normalizeRenderUnitPosition(unit: ConversationTurnRenderUnit, index: number, total: number, options: BuildConversationTurnRenderUnitsOptions): ConversationTurnRenderUnit {
    const isLastTurn = index === total - 1;
    const forceOpenHistory = shouldForceOpenAbnormalHistory(unit.header, options.sessionPhase);
    const assistantHistoryDefaultOpen = unit.workSegments && unit.workSegments.length > 0
        ? !unit.timelineOnly &&
            (forceOpenHistory ||
                (isLastTurn && unit.workSegments.at(-1)?.workStatus?.state === "running") ||
                (unit.workSegments.length === 1 &&
                    unit.latestAssistantTextRow === undefined &&
                    unit.assistantWorkRows.length > 0))
        : !unit.timelineOnly &&
            (forceOpenHistory ||
                (isLastTurn && unit.workStatus?.state === "running") ||
                (unit.latestAssistantTextRow === undefined && unit.assistantWorkRows.length > 0));
    const workSegments = unit.workSegments?.map((segment, segmentIndex, segments) => segmentIndex === segments.length - 1
        ? {
            ...segment,
            assistantHistoryDefaultOpen: !unit.timelineOnly &&
                (forceOpenHistory ||
                    (isLastTurn && segment.workStatus?.state === "running") ||
                    (segments.length === 1 &&
                        unit.latestAssistantTextRow === undefined &&
                        segment.assistantWorkRows.length > 0)),
        }
        : segment);
    if (unit.isLastTurn === isLastTurn &&
        unit.assistantHistoryDefaultOpen === assistantHistoryDefaultOpen &&
        workSegments?.at(-1)?.assistantHistoryDefaultOpen ===
            unit.workSegments?.at(-1)?.assistantHistoryDefaultOpen) {
        return unit;
    }
    return { ...unit, isLastTurn, assistantHistoryDefaultOpen, ...(workSegments ? { workSegments } : {}), };
}
export function buildConversationTurnRenderUnits(rows: readonly ConversationRow[], options: BuildConversationTurnRenderUnitsOptions = {}): ConversationTurnRenderUnit[] {
    const units: DraftTurnRenderUnit[] = [];
    const unitByTurnId = new Map<string, DraftTurnRenderUnit>();
    const getOrCreateUnit = (turnId: string) => {
        const existing = unitByTurnId.get(turnId);
        if (existing) {
            return existing;
        }
        const unit = createDraftUnit(turnId);
        units.push(unit);
        unitByTurnId.set(turnId, unit);
        return unit;
    };
    for (const row of rows) {
        const unit = getOrCreateUnit(row.turnId);
        if (isTurnHeaderRow(row)) {
            unit.header = row;
            continue;
        }
        unit.orderedRows.push(row);
        if (isUserInputRow(row)) {
            unit.userInputs.push(row);
            continue;
        }
        if (isHookInvocationRow(row)) {
            unit.hookInvocations.push(row);
            continue;
        }
        unit.assistantWorkRows.push(row);
    }
    const materializedUnits = units.map((unit, index) => materializeDraftUnit(unit, index, units.length, options));
    const keptUnits = materializedUnits.filter(shouldKeepRenderUnit);
    return keptUnits.map((unit, index) => normalizeRenderUnitPosition(unit, index, keptUnits.length, options));
}
