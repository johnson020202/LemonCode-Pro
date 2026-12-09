import { continueGoalAfterChange } from "./goal-continuation.js";
import type { CommandEnvelope, CommandPayloadMap, CommandResult } from "@lcode/shared/lcode-protocol-v4";
import type { SteerTurnOptions } from "../../../app/types.js";
import { runWithSessionResidencyFinalization } from "../../../lcode-protocol/session-residency.js";
import { inputIntentMetadata } from "../input-intent.js";
import { requireRecord } from "../record-access.js";
import type { V4CommandCoreHost, V4SessionRecordView } from "../types.js";
import { applyHeldQueueDisposition, enqueueDeferredInputForBusyWork, resolveSubmittedExecutionState, V4InputAdmissionRejectedError } from "./session-flow.js";
export class V4GoalCompactRejectedError extends Error {
    constructor(readonly reasonCode: "activeTurn" | "compactOperationLock" | "restoreWarning" | "guard.planGoalMutuallyExclusive" | "emptyObjective", message: string) {
        super(message);
        this.name = "V4GoalCompactRejectedError";
    }
}
const manualCompactControllers = new WeakSet<AbortController>();
async function compact(host: V4CommandCoreHost, envelope: CommandEnvelope): Promise<CommandResult | undefined> {
    const record = requireRecord(host, envelope.sessionId);
    const activeTurn = record.app.runtime.getActiveTurnInfo();
    const activeController = record.activeAbortController;
    if (activeTurn?.kind === "compact" ||
        (activeController ? manualCompactControllers.has(activeController) : false) ||
        host.hasQueueItemKind?.(record.app.sessionId, "compact")) {
        host.logger?.info?.("v4 compact already running or queued, rejected", { commandId: envelope.commandId, sessionId: record.app.sessionId, workspacePath: record.workspace.workspacePath, });
        throw new V4GoalCompactRejectedError("compactOperationLock", "Compact is already running or queued");
    }
    if (record.restoreWarning) {
        throw new V4GoalCompactRejectedError("restoreWarning", record.restoreWarning.message);
    }
    const routingMode = host.getInputRoutingMode?.(record.app.sessionId) ?? null;
    const busy = Boolean(record.activeAbortController) || Boolean(activeTurn);
    if (busy || routingMode === "enqueue" || routingMode === "guide" || routingMode === "choice") {
        const intent = inputIntentMetadata(envelope, { requestedDelivery: "queue", text: "/compact", });
        const queueOptions = {
            commandKind: "compact" as const,
            inputId: envelope.commandId,
            intent,
            queryId: envelope.commandId as NonNullable<SteerTurnOptions["queryId"]>,
        };
        if (await enqueueDeferredInputForBusyWork(record, "/compact", queueOptions)) {
            return undefined;
        }
        const queued = await record.app.steerTurn("/compact", { ...queueOptions, delivery: "queue", });
        if (queued.kind === "rejected") {
            throw new V4InputAdmissionRejectedError(queued.reason === "input_too_large"
                ? "proto.payloadTooLarge"
                : queued.reason === "empty_input"
                    ? "proto.invalidPayload"
                    : "fault.command.inputRejected", `compact input queue rejected: ${queued.reason}`);
        }
        return undefined;
    }
    await startManualCompact(host, record, envelope.commandId);
    return undefined;
}
export async function startManualCompact(host: V4CommandCoreHost, record: V4SessionRecordView, inputId: string, foregroundPromotionLeaseId?: string): Promise<void> {
    if (record.restoreWarning) {
        throw new V4GoalCompactRejectedError("restoreWarning", record.restoreWarning.message);
    }
    await host.ensureModelReady?.(record);
    const abortController = new AbortController();
    record.activeAbortController = abortController;
    manualCompactControllers.add(abortController);
    void runWithSessionResidencyFinalization(record, () => runCompactTurnInBackground(host, record, { abortController, foregroundPromotionLeaseId, inputId, })).catch(() => {
    });
}
async function runCompactTurnInBackground(host: V4CommandCoreHost, record: V4SessionRecordView, params: { abortController: AbortController; foregroundPromotionLeaseId?: string; inputId: string; }): Promise<void> {
    const startedAt = Date.now();
    let mutationReason = "session_compacted";
    let lifecycleStatus: "success" | "failed" | "cancelled" = "success";
    host.logger?.info?.("v4 background compact started", { inputId: params.inputId, sessionId: record.app.sessionId, workspacePath: record.workspace.workspacePath, });
    try {
        await record.app.submitPrompt("/compact", { abortSignal: params.abortController.signal, inputId: params.inputId, });
    }
    catch (error) {
        lifecycleStatus = params.abortController.signal.aborted ? "cancelled" : "failed";
        mutationReason =
            lifecycleStatus === "cancelled" ? "session_compact_cancelled" : "session_compact_failed";
        if ((host.getQueueLength?.(record.app.sessionId) ?? 0) > 0) {
            try {
                await record.app.setQueueAutoDrain(false);
            }
            catch (holdError) {
                host.logger?.warn?.("v4 compact failed to hold following queue", {
                    error: holdError instanceof Error ? holdError.message : String(holdError),
                    inputId: params.inputId,
                    sessionId: record.app.sessionId,
                });
            }
        }
        host.logger?.warn?.("v4 background compact failed", {
            durationMs: Date.now() - startedAt,
            error: error instanceof Error ? error.message : String(error),
            inputId: params.inputId,
            sessionId: record.app.sessionId,
            workspacePath: record.workspace.workspacePath,
        });
    }
    finally {
        if (params.foregroundPromotionLeaseId) {
            record.app.runtime.releaseForegroundPromotionLease(params.foregroundPromotionLeaseId);
        }
        manualCompactControllers.delete(params.abortController);
        if (record.activeAbortController === params.abortController) {
            record.activeAbortController = undefined;
        }
    }
    try {
        await host.recordPersistentCommandFact?.(record.app.sessionId, "timeline", { commandId: params.inputId, status: "accepted", revisionAtDecision: 0, }, { lifecycleStatus });
    }
    catch (error) {
        host.logger?.warn?.("v4 compact persistent command fact failed", {
            commandId: params.inputId,
            error: error instanceof Error ? error.message : String(error),
            sessionId: record.app.sessionId,
        });
    }
    await host.afterLegacyStateMutation?.(record, mutationReason);
}
async function sendGoalCommand(host: V4CommandCoreHost, envelope: CommandEnvelope): Promise<CommandResult | undefined> {
    const payload = envelope.payload as CommandPayloadMap["sendGoalCommand"];
    const record = requireRecord(host, envelope.sessionId);
    const objective = payload.text.trim();
    if (objective.length === 0) {
        throw new V4GoalCompactRejectedError("emptyObjective", "Usage: /goal <objective>");
    }
    const submittedExecutionState = resolveSubmittedExecutionState(record, payload);
    if (submittedExecutionState.planEnabled) {
        throw new V4GoalCompactRejectedError("guard.planGoalMutuallyExclusive", "Plan and Goal cannot be active at the same time.");
    }
    const submissionIntent = (options: Parameters<typeof inputIntentMetadata>[1]) => inputIntentMetadata(envelope, { ...options, ...submittedExecutionState });
    const routingMode = host.getInputRoutingMode?.(record.app.sessionId) ?? null;
    if (record.activeAbortController || routingMode === "enqueue" || routingMode === "guide") {
        const queuedText = goalCommandQueueText(payload.displayText, objective);
        if (await enqueueDeferredInputForBusyWork(record, queuedText, {
            commandKind: "sendGoalCommand",
            inputId: envelope.commandId,
            queryId: envelope.commandId as SteerTurnOptions["queryId"],
            intent: submissionIntent({ requestedDelivery: "queue", text: objective }),
        })) {
            return undefined;
        }
        const queued = await record.app.steerTurn(queuedText, {
            commandKind: "sendGoalCommand",
            inputId: envelope.commandId,
            queryId: envelope.commandId as SteerTurnOptions["queryId"],
            intent: submissionIntent({ requestedDelivery: "queue", text: objective }),
        });
        if (queued.kind === "rejected") {
            throw new V4InputAdmissionRejectedError(queued.reason === "input_too_large"
                ? "proto.payloadTooLarge"
                : queued.reason === "empty_input"
                    ? "proto.invalidPayload"
                    : "fault.command.inputRejected", `goal input queue rejected: ${queued.reason}`);
        }
        return undefined;
    }
    await applyGoalCommand(host, record, {
        displayText: goalCommandQueueText(payload.displayText, objective),
        heldQueueDisposition: payload.heldQueueDisposition,
        expectedHeldQueueItemIds: payload.expectedHeldQueueItemIds,
        inputId: envelope.commandId,
        objective,
        intent: submissionIntent({ requestedDelivery: "startNow", text: objective }),
    });
    return undefined;
}
export async function applyGoalCommand(host: V4CommandCoreHost, record: V4SessionRecordView, params: {
    displayText?: string;
    heldQueueDisposition?: "clearQueueAndSend" | "keepQueueAndSend";
    expectedHeldQueueItemIds?: readonly string[];
    inputId: string;
    objective: string;
    foregroundPromotionLeaseId?: string;
    intent?: SteerTurnOptions["intent"];
}): Promise<void> {
    await applyHeldQueueDisposition(host, record, params.heldQueueDisposition, params.expectedHeldQueueItemIds);
    const replacesExistingGoal = Boolean(await record.app.readTarget());
    if (params.intent?.planEnabled !== undefined) {
        if (params.intent.planEnabled)
            throw new V4GoalCompactRejectedError("guard.planGoalMutuallyExclusive", "Plan and Goal cannot be active at the same time.");
        await record.app.runtime.setExecutionState({ mode: params.intent.mode, planEnabled: false }, record.traceContext);
    }
    await record.app.setTarget({
        ...(params.displayText ? { displayText: params.displayText } : {}),
        objective: params.objective,
        status: "active",
        ...(params.intent ? { intent: params.intent } : {}),
    });
    await continueGoalAfterChange(host, record, {
        foregroundPromotionLeaseId: params.foregroundPromotionLeaseId,
        inputId: params.inputId,
        intent: params.intent,
        reason: replacesExistingGoal ? "goal_replaced" : "goal_set",
    });
}
export function parseGoalObjectiveFromCommandText(text: string): string {
    const trimmed = text.trim();
    const match = /^\/(?:goal|target)(?:\s+([\s\S]*))?$/i.exec(trimmed);
    if (!match)
        return trimmed;
    const args = match[1]?.trim() ?? "";
    return args.replace(/^replace\s+/i, "").trim();
}
function goalCommandQueueText(displayText: string | undefined, objective: string): string {
    const trimmed = displayText?.trim();
    return trimmed ? trimmed : `/goal ${objective}`;
}
async function pauseGoal(host: V4CommandCoreHost, envelope: CommandEnvelope): Promise<CommandResult | undefined> {
    const record = requireRecord(host, envelope.sessionId);
    const target = await record.app.readTarget();
    if (!target || target.status !== "active") {
        return undefined;
    }
    const activeController = record.activeAbortController;
    const paused = await record.app.updateTargetStatus("paused");
    if (!paused)
        return undefined;
    activeController?.abort(new Error("v4 goal paused"));
    await host.afterLegacyStateMutation?.(record, "goal_paused");
    return undefined;
}
async function resumeGoal(host: V4CommandCoreHost, envelope: CommandEnvelope): Promise<CommandResult | undefined> {
    const record = requireRecord(host, envelope.sessionId);
    if (record.activeAbortController) {
        throw new V4GoalCompactRejectedError("activeTurn", "Cannot manage goals while a prompt is running");
    }
    const planEnabled = record.app.runtime?.getPlanEnabled?.() ?? record.app.getMode?.() === "plan";
    if (planEnabled && (await record.app.readTarget())) {
        throw new V4GoalCompactRejectedError("guard.planGoalMutuallyExclusive", "Plan and Goal cannot be active at the same time.");
    }
    const target = await record.app.updateTargetStatus("active");
    if (!target) {
        host.logger?.info?.("v4 resumeGoal without target, noop", { commandId: envelope.commandId, sessionId: record.app.sessionId, });
        return undefined;
    }
    await continueGoalAfterChange(host, record, { inputId: envelope.commandId, reason: "goal_resumed", });
    return undefined;
}
export const goalCompactHandlers = { compact, pauseGoal, resumeGoal, sendGoalCommand };
