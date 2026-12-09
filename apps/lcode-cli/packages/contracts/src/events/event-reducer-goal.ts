import type { TargetChangedPayload, TargetCompletionVerificationPayload } from "./session.events.js";
import { SessionEventType as EventTypes } from "./session.events.js";
import { failedGoalCompletionVerification } from "../tools/target.js";
import type { EventProjectionHandlers } from "./event-reducer-types.js";
export const goalProjectionHandlers: EventProjectionHandlers = {
    [EventTypes.TargetChanged]: (p, e) => {
        const payload = e.payload as TargetChangedPayload;
        const targetChanged = payload.action === "set" && payload.previousTarget?.targetID !== payload.target?.targetID;
        return {
            ...p,
            target: payload.target,
            targetCompletionVerifications: targetChanged ? [] : p.targetCompletionVerifications,
            targetCompletionVerificationTimeline: targetChanged
                ? []
                : p.targetCompletionVerificationTimeline,
            updatedAt: e.timestamp,
        };
    },
    [EventTypes.TargetCompletionVerification]: (p, e) => {
        const payload = e.payload as TargetCompletionVerificationPayload;
        const existing = p.targetCompletionVerificationTimeline.find((item) => item.verificationId === payload.verificationId ||
            (payload.goalIteration !== undefined &&
                item.targetId === payload.targetId &&
                item.goalIteration === payload.goalIteration));
        const startedAt = existing?.startedAt ?? (payload.status === "started" ? e.timestamp : undefined);
        const goalIteration = payload.goalIteration ??
            existing?.goalIteration ??
            p.targetCompletionVerificationTimeline.length + 1;
        const nextTimelineItem = {
            targetId: payload.targetId,
            status: payload.status,
            verificationId: payload.verificationId,
            ...(payload.verification ? { verification: payload.verification } : {}),
            goalIteration,
            ...((payload.anchorAssistantMessageId ?? existing?.anchorAssistantMessageId)
                ? { anchorAssistantMessageId: payload.anchorAssistantMessageId ?? existing?.anchorAssistantMessageId, }
                : {}),
            ...((payload.anchorTurnId ?? existing?.anchorTurnId)
                ? { anchorTurnId: payload.anchorTurnId ?? existing?.anchorTurnId }
                : {}),
            ...(startedAt ? { startedAt } : {}),
            updatedAt: e.timestamp,
        };
        const nextTimeline = existing
            ? p.targetCompletionVerificationTimeline.map((item) => item === existing ? nextTimelineItem : item)
            : [...p.targetCompletionVerificationTimeline, nextTimelineItem];
        return {
            ...p,
            targetCompletionVerifications: payload.status === "failed_closed" || payload.status === "cancelled"
                ? [
                    ...p.targetCompletionVerifications,
                    payload.verification ??
                        failedGoalCompletionVerification("The completion verifier did not return a persisted result."),
                ]
                : p.targetCompletionVerifications,
            targetCompletionVerificationTimeline: nextTimeline,
            updatedAt: e.timestamp,
        };
    },
};
