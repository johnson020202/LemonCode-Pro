import type { ProductProjectionState } from "./product-projection-state.js";
import type { SessionEvent, TargetChangedPayload, TargetCompletionVerificationPayload } from "@lcode/contracts";
import { type ConversationDelta, type GoalState, type TimelineMarkerRow, type TimelineMarkerPayload, type SessionControl, PROTOCOL_V4_LIMITS } from "@lcode/shared/lcode-protocol-v4";
import { mapGoalStatus } from "./projection-rows.js";
import { goalPatch, controlPatch } from "./product-projection-session.js";
import { ms, findRow, rowBase, rowIdForMessageId, turnIdOf } from "./product-projection-rows.js";
type TargetChangedHost = Pick<ProductProjectionState, "snapshot">;
type TargetVerificationHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "nextRowId" | "messageIdByRowId" | "outputContinuationRowIdByMessageId" | "entityIdByRowId" | "turnHeaderRowIdByTurnId" | "goalVerifyMarkerRowIdByLifecycleKey" | "productTurnIdByRuntimeTurnId" | "currentTurnId">;
type GoalVerifyTurnIdHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "messageIdByRowId" | "outputContinuationRowIdByMessageId" | "turnHeaderRowIdByTurnId" | "productTurnIdByRuntimeTurnId" | "currentTurnId">;
export function onTargetChanged(host: TargetChangedHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as TargetChangedPayload;
    switch (payload.action) {
        case "set": {
            if (!payload.target)
                return [];
            const goal: GoalState = {
                targetId: payload.target.targetID,
                objective: payload.target.objective,
                summaryTitle: payload.target.summaryTitle,
                timeUsedSeconds: payload.target.timeUsedSeconds,
                activeRunStartedAtMs: payload.target.activeRunStartedAtMs ?? null,
                status: mapGoalStatus(payload.target.status),
                iteration: 0,
                verifications: [],
                iterations: [],
            };
            return [{ op: "state.updated", patch: goalPatch(host, goal) }];
        }
        case "cleared": {
            if (!host.snapshot.goal)
                return [];
            return [{ op: "state.updated", patch: goalPatch(host, null) }];
        }
        default: {
            const goal = host.snapshot.goal;
            if (!goal || !payload.target)
                return [];
            const nextGoal: GoalState = {
                ...goal,
                targetId: payload.target.targetID,
                objective: payload.target.objective,
                summaryTitle: payload.target.summaryTitle,
                timeUsedSeconds: payload.target.timeUsedSeconds,
                activeRunStartedAtMs: payload.target.activeRunStartedAtMs ?? null,
                status: mapGoalStatus(payload.target.status),
            };
            if (nextGoal.targetId === goal.targetId &&
                nextGoal.objective === goal.objective &&
                nextGoal.summaryTitle === goal.summaryTitle &&
                nextGoal.timeUsedSeconds === goal.timeUsedSeconds &&
                nextGoal.activeRunStartedAtMs === goal.activeRunStartedAtMs &&
                nextGoal.status === goal.status) {
                return [];
            }
            return [{ op: "state.updated", patch: goalPatch(host, nextGoal) }];
        }
    }
}
export function onTargetVerification(host: TargetVerificationHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as TargetCompletionVerificationPayload;
    const goal = host.snapshot.goal;
    if (payload.status === "started") {
        const iteration = payload.goalIteration ?? (goal ? goal.iteration + 1 : 1);
        const lifecycleKey = goalVerifyLifecycleKey(payload, iteration);
        const verifyingGoal = goal ? { ...goal, status: "verifying" as const, iteration } : undefined;
        const otherWorks = host.snapshot.control.activeWorks.filter((work) => work.kind !== "goalVerifier");
        const controlDelta: ConversationDelta = {
            op: "state.updated",
            patch: controlPatch(host, {
                phase: "running",
                sessionEnded: false,
                activeWorks: [
                    ...otherWorks,
                    {
                        kind: "goalVerifier",
                        ...(payload.foregroundExecutionId
                            ? { foregroundExecutionId: payload.foregroundExecutionId }
                            : {}),
                        startedAt: ms(event),
                    },
                ],
                canStop: true,
                stopState: "stoppable",
                stopTargetKind: otherWorks.length > 0 ? ("mixed" as const) : ("goalVerifier" as const),
                lastError: null,
                apiRetry: null,
            }, verifyingGoal),
        };
        const existingRowId = host.goalVerifyMarkerRowIdByLifecycleKey.get(lifecycleKey);
        const existingRow = existingRowId !== undefined ? findRow(host, existingRowId) : undefined;
        if (existingRow?.kind === "timelineMarker") {
            return [
                {
                    op: "row.upserted",
                    row: { ...existingRow, marker: { type: "goalVerify", iteration, outcome: "running" }, },
                },
                controlDelta,
            ];
        }
        const row: TimelineMarkerRow = {
            ...rowBase(host, event, goalVerifyTurnId(host, payload, event), lifecycleKey),
            kind: "timelineMarker",
            lane: "turnTailBoundary",
            marker: { type: "goalVerify", iteration, outcome: "running" },
        };
        host.goalVerifyMarkerRowIdByLifecycleKey.set(lifecycleKey, row.rowId);
        return [{ op: "row.appended", row }, controlDelta];
    }
    const iteration = payload.goalIteration ?? goal?.iteration ?? 1;
    const outcome: "pass" | "notSatisfied" | "failed" = payload.status === "completed"
        ? payload.verification?.passed
            ? "pass"
            : "notSatisfied"
        : "failed";
    const goalStatus: GoalState["status"] = payload.status === "cancelled"
        ? "paused"
        : payload.status === "failed_closed"
            ? "failed"
            : outcome === "pass"
                ? "verified"
                : "notSatisfied";
    const deltas: ConversationDelta[] = [];
    const lifecycleKey = goalVerifyLifecycleKey(payload, iteration);
    const markerRowId = host.goalVerifyMarkerRowIdByLifecycleKey.get(lifecycleKey);
    let anchorRowId: number | null = null;
    const markerRow = markerRowId !== undefined ? findRow(host, markerRowId) : undefined;
    const terminalMarker: TimelineMarkerPayload = {
        type: "goalVerify",
        iteration,
        outcome,
        ...(payload.status === "cancelled"
            ? { detail: "cancelled" }
            : payload.verification?.reason
                ? { detail: payload.verification.reason }
                : {}),
    };
    if (markerRow?.kind === "timelineMarker") {
        anchorRowId = markerRow.rowId;
        deltas.push({ op: "row.upserted", row: { ...markerRow, marker: terminalMarker }, });
    }
    else {
        const row: TimelineMarkerRow = {
            ...rowBase(host, event, goalVerifyTurnId(host, payload, event), lifecycleKey),
            kind: "timelineMarker",
            lane: "turnTailBoundary",
            marker: terminalMarker,
        };
        host.goalVerifyMarkerRowIdByLifecycleKey.set(lifecycleKey, row.rowId);
        anchorRowId = row.rowId;
        deltas.push({ op: "row.appended", row });
    }
    const hadGoalVerifierWork = host.snapshot.control.activeWorks.some((work) => work.kind === "goalVerifier");
    const shouldPatchControl = hadGoalVerifierWork || host.snapshot.goal?.status === "verifying";
    const otherWorks = host.snapshot.control.activeWorks.filter((work) => work.kind !== "goalVerifier");
    const terminalPhase: SessionControl["phase"] = payload.status === "cancelled"
        ? "completedInterrupted"
        : payload.status === "failed_closed"
            ? "error"
            : "completedSuccess";
    const heldQueue = payload.status === "cancelled" &&
        payload.preserveQueueAutoDrainOnCancel !== true &&
        host.snapshot.queue.items.length > 0
        ? { ...host.snapshot.queue, autoDrain: false, pauseReason: "stopped" as const, }
        : undefined;
    if (!goal) {
        if (!shouldPatchControl)
            return deltas;
        deltas.push({
            op: "state.updated",
            patch: controlPatch(host, {
                phase: terminalPhase,
                sessionEnded: terminalPhase !== "error",
                activeWorks: otherWorks,
                ...(otherWorks.length === 0
                    ? {
                        canStop: false,
                        stopState: "idle" as const,
                        stopTargetKind: "unknown" as const,
                    }
                    : { stopTargetKind: "mixed" as const, }),
            }, undefined, heldQueue),
        });
        return deltas;
    }
    const verifications = payload.status === "cancelled"
        ? goal.verifications
        : [
            ...goal.verifications,
            {
                iteration,
                outcome,
                at: ms(event),
                anchorRowId,
                ...(payload.verification?.reason ? { reason: payload.verification.reason } : {}),
                ...(payload.verification?.nextAction
                    ? { nextAction: payload.verification.nextAction }
                    : {}),
            },
        ].slice(-PROTOCOL_V4_LIMITS.goalVerificationsRetained);
    const nextGoal = { ...goal, status: goalStatus, iteration, verifications, };
    deltas.push({
        op: "state.updated",
        patch: shouldPatchControl
            ? controlPatch(host, {
                phase: terminalPhase,
                sessionEnded: terminalPhase !== "error",
                activeWorks: otherWorks,
                ...(otherWorks.length === 0
                    ? {
                        canStop: false,
                        stopState: "idle" as const,
                        stopTargetKind: "unknown" as const,
                    }
                    : { stopTargetKind: "mixed" as const, }),
            }, nextGoal, heldQueue)
            : goalPatch(host, nextGoal),
    });
    return deltas;
}
function goalVerifyLifecycleKey(payload: TargetCompletionVerificationPayload, iteration: number): string {
    return payload.targetId ? `${payload.targetId}_${iteration}` : payload.verificationId;
}
function goalVerifyTurnId(host: GoalVerifyTurnIdHost, payload: TargetCompletionVerificationPayload, event: SessionEvent): string {
    const anchorMessageId = payload.anchorAssistantMessageId
        ? String(payload.anchorAssistantMessageId)
        : null;
    if (anchorMessageId) {
        const rowId = rowIdForMessageId(host, anchorMessageId);
        const row = rowId !== null ? findRow(host, rowId) : undefined;
        if (row)
            return row.turnId;
    }
    const anchorTurnId = payload.anchorTurnId ? String(payload.anchorTurnId) : null;
    if (anchorTurnId) {
        const mapped = host.productTurnIdByRuntimeTurnId.get(anchorTurnId) ?? anchorTurnId;
        if (host.turnHeaderRowIdByTurnId.has(mapped))
            return mapped;
    }
    return turnIdOf(host, event);
}
