import type { ProductProjectionState } from "./product-projection-state.js";
import type { SessionEvent, TurnCompletePayload, TurnErrorPayload } from "@lcode/contracts";
import type { ConversationDelta, SessionControl, GoalState, TurnWorkSegment, TurnHeaderRow } from "@lcode/shared/lcode-protocol-v4";
import { mapTurnResultToHeaderState, buildTurnHeaderRow } from "./projection-rows.js";
import { closeStreamingRows } from "./product-projection-model-stream.js";
import { closeOpenToolRows } from "./product-projection-tool-lifecycle.js";
import { markStableForkAssistant } from "./product-projection-actions.js";
import { controlPatch } from "./product-projection-session.js";
import { ms, findRow, rowBase, turnIdOf } from "./product-projection-rows.js";
type TurnCompleteHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "streamingTextRowId" | "streamingReasoningRowId" | "outputContinuationTextRowId" | "toolRowIdByCallId" | "openForegroundToolCallIds" | "fileToolInputPreviewByCallId" | "messageIdByRowId" | "turnHeaderRowIdByTurnId" | "productTurnIdByRuntimeTurnId" | "productTurnSplitOrdinalByRuntimeTurnId" | "currentProductTurnStartedAtMs" | "currentTurnId" | "currentTurnStartedModelOnly">;
type LeaveDraftAfterControlOnlyTurnHost = Pick<ProductProjectionState, "snapshot">;
type TurnErrorHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "streamingTextRowId" | "streamingReasoningRowId" | "outputContinuationTextRowId" | "toolRowIdByCallId" | "openForegroundToolCallIds" | "fileToolInputPreviewByCallId" | "turnHeaderRowIdByTurnId" | "productTurnIdByRuntimeTurnId" | "currentTurnId" | "currentTurnStartedModelOnly">;
type SplitProductTurnHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "nextRowId" | "entityIdByRowId" | "turnHeaderRowIdByTurnId" | "productTurnIdByRuntimeTurnId" | "runtimeTurnIdByProductTurnId" | "productTurnSplitOrdinalByRuntimeTurnId" | "currentProductTurnStartedAtMs">;
type ActiveMsForCompletionHost = Pick<ProductProjectionState, "productTurnSplitOrdinalByRuntimeTurnId" | "currentProductTurnStartedAtMs" | "currentTurnId">;
type UpsertTurnHeaderHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "turnHeaderRowIdByTurnId" | "productTurnIdByRuntimeTurnId" | "currentTurnId">;
export function onTurnComplete(host: TurnCompleteHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as TurnCompletePayload;
    host.outputContinuationTextRowId = null;
    const headerState = mapTurnResultToHeaderState(payload.resultType);
    const header = turnHeaderForEvent(host, event);
    if (header?.executionKind === "controlOnly") {
        const deltas = [
            ...upsertTurnHeader(host, event, headerState, undefined, payload.historyRoundCount),
            ...leaveDraftAfterControlOnlyTurn(host, payload.resultType === "success" ? "completedSuccess" : "completedInterrupted"),
        ];
        host.currentTurnId = null;
        host.currentTurnStartedModelOnly = false;
        return deltas;
    }
    const phase: SessionControl["phase"] = payload.resultType === "success"
        ? "completedSuccess"
        : payload.resultType === "cancelled"
            ? "completedInterrupted"
            : "error";
    const streamClose = payload.resultType === "success" ? "complete" : "interrupted";
    const goal = host.snapshot.goal;
    const pausedGoal: GoalState | undefined = payload.resultType === "cancelled" &&
        (goal?.status === "active" || goal?.status === "verifying")
        ? { ...goal, status: "paused" }
        : undefined;
    const heldQueue = payload.resultType === "cancelled" &&
        payload.preserveQueueAutoDrainOnCancel !== true &&
        host.snapshot.queue.items.length > 0 &&
        (host.snapshot.queue.autoDrain || host.snapshot.queue.pauseReason !== "stopped")
        ? { ...host.snapshot.queue, autoDrain: false, pauseReason: "stopped" as const, }
        : undefined;
    const deltas: ConversationDelta[] = [
        ...closeStreamingRows(host, streamClose),
        ...closeOpenToolRows(host, event, payload.resultType === "cancelled" ? "cancelled" : "error"),
        ...upsertTurnHeader(host, event, headerState, activeMsForCompletion(host, event, payload.duration), payload.historyRoundCount),
        ...(payload.resultType === "success" ? markStableForkAssistant(host, event) : []),
        {
            op: "state.updated",
            patch: controlPatch(host, {
                phase,
                sessionEnded: phase !== "error",
                canStop: false,
                stopState: "idle",
                stopTargetKind: "unknown",
                activeWorks: [],
                apiRetry: null,
            }, pausedGoal, heldQueue),
        },
    ];
    host.currentTurnId = null;
    host.currentTurnStartedModelOnly = false;
    return deltas;
}
function leaveDraftAfterControlOnlyTurn(host: LeaveDraftAfterControlOnlyTurnHost, phase: Exclude<SessionControl["phase"], "draft" | "prewarming" | "running">): ConversationDelta[] {
    if (host.snapshot.control.phase !== "draft")
        return [];
    return [
        {
            op: "state.updated",
            patch: controlPatch(host, {
                phase,
                sessionEnded: phase !== "error",
                canStop: false,
                stopState: "idle",
                stopTargetKind: "unknown",
                activeWorks: [],
            }),
        },
    ];
}
export function onTurnError(host: TurnErrorHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as TurnErrorPayload;
    host.outputContinuationTextRowId = null;
    if (turnHeaderForEvent(host, event)?.executionKind === "controlOnly") {
        const deltas = [ ...upsertTurnHeader(host, event, "failed"), ...leaveDraftAfterControlOnlyTurn(host, "error"), ];
        host.currentTurnId = null;
        host.currentTurnStartedModelOnly = false;
        return deltas;
    }
    const heldQueue = host.snapshot.queue.items.length > 0
        ? { ...host.snapshot.queue, autoDrain: false, pauseReason: "error" as const, }
        : undefined;
    return [
        ...closeStreamingRows(host, "interrupted"),
        ...closeOpenToolRows(host, event, "error"),
        ...upsertTurnHeader(host, event, "failed"),
        {
            op: "state.updated",
            patch: controlPatch(host, {
                phase: "error",
                sessionEnded: false,
                canStop: false,
                stopState: "idle",
                stopTargetKind: "unknown",
                activeWorks: [],
                lastError: {
                    code: payload.error.code ?? payload.error.type ?? "fault.runtime.unknown",
                    message: payload.error.message,
                    recoverable: payload.error.retryable ?? LEGACY_TURN_ERROR_RECOVERABLE_FALLBACK,
                    at: ms(event),
                    source: payload.error.attribution?.source ?? "runtime",
                    traceId: String(event.traceId),
                    ...(payload.error.detail ? { detail: payload.error.detail } : {}),
                    ...(payload.error.underlyingErrorMessage
                        ? { underlyingErrorMessage: payload.error.underlyingErrorMessage }
                        : {}),
                    ...(payload.error.underlyingErrorDetail
                        ? { underlyingErrorDetail: payload.error.underlyingErrorDetail }
                        : {}),
                    ...(payload.error.attribution ? { attribution: payload.error.attribution } : {}),
                },
                apiRetry: null,
            }, undefined, heldQueue),
        },
    ];
}
export function splitProductTurn(host: SplitProductTurnHost, event: SessionEvent, runtimeTurnId: string, promotedUserMessageId?: string): ConversationDelta[] {
    const deltas: ConversationDelta[] = [];
    const previousProductTurnId = host.productTurnIdByRuntimeTurnId.get(runtimeTurnId) ?? runtimeTurnId;
    const headerRowId = host.turnHeaderRowIdByTurnId.get(previousProductTurnId);
    const headerRow = headerRowId !== undefined ? findRow(host, headerRowId) : undefined;
    if (headerRow?.kind === "turnHeader") {
        const endedAt = ms(event);
        deltas.push({
            op: "row.upserted",
            row: {
                ...headerRow,
                state: "completedSuccess",
                endedAt,
                activeMs: Math.max(0, endedAt - (host.currentProductTurnStartedAtMs ?? headerRow.startedAt)),
                ...(headerRow.workSegments
                    ? { workSegments: completeWorkSegments(headerRow.workSegments, endedAt), }
                    : {}),
            },
        });
    }
    const ordinal = (host.productTurnSplitOrdinalByRuntimeTurnId.get(runtimeTurnId) ?? 0) + 1;
    host.productTurnSplitOrdinalByRuntimeTurnId.set(runtimeTurnId, ordinal);
    const productTurnId = promotedUserMessageId ?? `${runtimeTurnId}~q${ordinal}`;
    host.productTurnIdByRuntimeTurnId.set(runtimeTurnId, productTurnId);
    host.runtimeTurnIdByProductTurnId.set(productTurnId, runtimeTurnId);
    host.currentProductTurnStartedAtMs = ms(event);
    const header = buildTurnHeaderRow(rowBase(host, event, productTurnId, productTurnId), { turnNumber: 0, input: "", });
    host.turnHeaderRowIdByTurnId.set(productTurnId, header.rowId);
    deltas.push({ op: "row.appended", row: header });
    return deltas;
}
function activeMsForCompletion(host: ActiveMsForCompletionHost, event: SessionEvent, runtimeDuration?: number): number | undefined {
    const runtimeTurnId = String(event.turnId ?? host.currentTurnId ?? "turn-unknown");
    if (!host.productTurnSplitOrdinalByRuntimeTurnId.has(runtimeTurnId))
        return runtimeDuration;
    if (host.currentProductTurnStartedAtMs === null)
        return runtimeDuration;
    return Math.max(0, ms(event) - host.currentProductTurnStartedAtMs);
}
function upsertTurnHeader(host: UpsertTurnHeaderHost, event: SessionEvent, state: "completedSuccess" | "completedInterrupted" | "failed", activeMs?: number, historyRoundCount?: number): ConversationDelta[] {
    const row = turnHeaderForEvent(host, event);
    if (!row)
        return [];
    const endedAt = ms(event);
    return [
        {
            op: "row.upserted",
            row: {
                ...row,
                state,
                endedAt,
                ...(activeMs !== undefined ? { activeMs } : {}),
                ...(historyRoundCount !== undefined ? { historyRoundCount } : {}),
                ...(row.workSegments
                    ? { workSegments: completeWorkSegments(row.workSegments, endedAt), }
                    : {}),
            },
        },
    ];
}
export function openGuidedWorkSegment(host: UpsertTurnHeaderHost, event: SessionEvent, triggerEntityId: string): ConversationDelta[] {
    const row = turnHeaderForEvent(host, event);
    if (!row || row.executionKind === "controlOnly")
        return [];
    const startedAt = ms(event);
    const existingSegments: TurnWorkSegment[] = row.workSegments ?? [ { segmentId: `${row.turnId}:initial`, startedAt: row.startedAt, }, ];
    const workSegments = [
        ...completeWorkSegments(existingSegments, startedAt),
        { segmentId: triggerEntityId, triggerEntityId, startedAt, },
    ];
    return [{ op: "row.upserted", row: { ...row, workSegments } }];
}
function completeWorkSegments(segments: readonly TurnWorkSegment[], endedAt: number): TurnWorkSegment[] {
    return segments.map((segment, index) => index === segments.length - 1 && segment.endedAt === undefined
        ? { ...segment, endedAt, activeMs: Math.max(0, endedAt - segment.startedAt), }
        : segment);
}
function turnHeaderForEvent(host: UpsertTurnHeaderHost, event: SessionEvent): TurnHeaderRow | undefined {
    const rowId = host.turnHeaderRowIdByTurnId.get(turnIdOf(host, event));
    if (rowId === undefined)
        return undefined;
    const row = findRow(host, rowId);
    return row?.kind === "turnHeader" ? row : undefined;
}
const LEGACY_TURN_ERROR_RECOVERABLE_FALLBACK = true;
