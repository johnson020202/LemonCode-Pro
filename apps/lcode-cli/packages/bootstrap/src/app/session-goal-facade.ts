import { type GoalStatus, type TurnInputIntentMetadata } from "@lcode/contracts";
import type { LCodeApp } from "./types.js";
import type { CreateSessionFacadeDeps } from "./session-facade-types.js";
type SessionGoalDeps = Pick<CreateSessionFacadeDeps, "runtime" | "sessionStore" | "sessionId" | "traceContext" | "prepareUserExecutionBoundary">;
export function createSessionGoalFacade(deps: SessionGoalDeps): Pick<LCodeApp, "readTarget" | "setTarget" | "updateTargetStatus" | "clearTarget"> {
    const readTargetWithInterruptedRunRecovery = async () => {
        const target = await deps.sessionStore.readTarget({ sessionID: deps.sessionId, });
        if (!deps.runtime.getActiveTurnInfo() &&
            target?.activeInputId &&
            target.activeRunStartedAtMs != null &&
            deps.sessionStore.recoverInterruptedTargetRun) {
            return await deps.sessionStore.recoverInterruptedTargetRun({ sessionID: deps.sessionId, });
        }
        return target;
    };
    const setTargetStatus = async (action: "cleared" | "set" | "status_updated", input: {
        objective?: string;
        displayText?: string;
        status?: GoalStatus;
        tokenBudget?: number | null;
        intent?: TurnInputIntentMetadata;
    }) => {
        const visibleObjective = action === "set" ? (input.objective ?? "").trim() : undefined;
        const visibleGoalQuery = action === "set" ? input.displayText?.trim() || visibleObjective : undefined;
        await deps.prepareUserExecutionBoundary({ traceContext: deps.traceContext, });
        await deps.runtime.ensureSessionPersistedForExternalActivity(visibleObjective ?? `/goal ${input.status ?? "clear"}`, { traceContext: deps.traceContext });
        const previousTarget = await deps.sessionStore.readTarget({ sessionID: deps.sessionId, });
        const target = action === "set"
            ? await deps.sessionStore.setTarget({
                objective: visibleObjective ?? "",
                sessionID: deps.sessionId,
                status: input.status,
                tokenBudget: input.tokenBudget,
            })
            : action === "status_updated"
                ? await deps.sessionStore.updateTargetStatus({ sessionID: deps.sessionId, status: input.status ?? "active", })
                : null;
        if (action === "cleared") {
            const cleared = await deps.sessionStore.clearTarget({ sessionID: deps.sessionId, });
            if (cleared) {
                await deps.runtime.recordGoalStateChangeReminder({ text: goalStateChangeReminderText("cleared"), traceContext: deps.traceContext, });
            }
            await deps.runtime.recordTargetChanged({
                action,
                previousTarget,
                source: "command",
                target,
                traceContext: deps.traceContext,
            });
            return cleared;
        }
        if (target) {
            if (visibleObjective !== undefined) {
                await deps.runtime.recordExternalUserPrompt(visibleGoalQuery ?? visibleObjective, {
                    goalSummaryTargetID: target.targetID,
                    intent: input.intent,
                    traceContext: deps.traceContext,
                });
            }
            const reminderAction = input.status === "paused" && previousTarget?.status !== "paused"
                ? "paused"
                : input.status === "active" && previousTarget?.status === "paused"
                    ? "resumed"
                    : undefined;
            const reminderText = goalStateChangeReminderText(reminderAction);
            if (reminderText) {
                await deps.runtime.recordGoalStateChangeReminder({ text: reminderText, traceContext: deps.traceContext, });
            }
            await deps.runtime.recordTargetChanged({
                action,
                previousTarget,
                source: "command",
                target,
                traceContext: deps.traceContext,
            });
        }
        return target;
    };
    return {
        readTarget: readTargetWithInterruptedRunRecovery,
        setTarget: async (input) => (await setTargetStatus("set", input)) as Awaited<ReturnType<LCodeApp["setTarget"]>>,
        updateTargetStatus: async (status) => (await setTargetStatus("status_updated", { status })) as Awaited<ReturnType<LCodeApp["updateTargetStatus"]>>,
        clearTarget: async () => (await setTargetStatus("cleared", {})) as boolean,
    };
}
type GoalStateChangeReminderAction = "paused" | "resumed" | "cleared";
function goalStateChangeReminderText(action: GoalStateChangeReminderAction): string;
function goalStateChangeReminderText(action: undefined): undefined;
function goalStateChangeReminderText(action: GoalStateChangeReminderAction | undefined): string | undefined;
function goalStateChangeReminderText(action: GoalStateChangeReminderAction | undefined): string | undefined {
    switch (action) {
        case "paused":
            return "The active session goal is paused. Do not continue pursuing it unless the user resumes or replaces the goal.";
        case "resumed":
            return "The session goal is active again and will be pursued.";
        case "cleared":
            return "The session goal has been cleared. Do not continue pursuing any previous goal unless the user sets a new goal.";
        default:
            return undefined;
    }
}
