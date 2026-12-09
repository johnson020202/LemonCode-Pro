import type { CommandEnvelope, CommandPayloadMap, CommandResult, SubmissionMode } from "@lcode/shared/lcode-protocol-v4";
import type { ModelSelection } from "@lcode/shared";
import { createModelExecutionContext } from "../../../lcode-protocol/model-execution.js";
import type { SteerTurnOptions } from "../../../app/types.js";
import { parseProviderQualifiedModelSelection } from "../../../app/provider-registry-selection.js";
import type { TurnAttachment } from "@lcode/core";
import { mapAttachmentRefsToTurnAttachments } from "../attachment-refs.js";
import { inputIntentMetadata } from "../input-intent.js";
import { startPromptTurn, turnBackgroundAttributionOf } from "../prompt-turn.js";
import { requireRecord } from "../record-access.js";
import type { V4CommandCoreHost, V4SessionRecordView } from "../types.js";
import { V4CommandNoopError } from "../../v4-gateway.js";
const IDLE_POLL_INTERVAL_MS = 25;
const IDLE_POLL_TIMEOUT_MS = 5000;
export class V4InputAdmissionRejectedError extends Error {
    constructor(readonly reasonCode: string, message: string) {
        super(message);
        this.name = "V4InputAdmissionRejectedError";
    }
}
export function hasPromptInput(text: string, attachments: readonly unknown[] | undefined): boolean {
    return text.trim().length > 0 || Boolean(attachments && attachments.length > 0);
}
class V4HeldQueueDispositionRequiredError extends Error {
    readonly reasonCode = "heldQueueDispositionRequired";
    constructor() {
        super("held queue requires heldQueueDisposition (clearQueueAndSend | keepQueueAndSend)");
        this.name = "V4HeldQueueDispositionRequiredError";
    }
}
class V4HeldQueueConfirmationStaleError extends Error {
    readonly reasonCode = "guard.heldQueueConfirmationStale";
    constructor() {
        super("paused queue changed after send confirmation opened");
        this.name = "V4HeldQueueConfirmationStaleError";
    }
}
export async function enqueueDeferredInputForBusyWork(record: V4SessionRecordView, text: string, options: {
    commandKind?: SteerTurnOptions["commandKind"];
    inputId: string;
    queryId: SteerTurnOptions["queryId"];
    intent?: SteerTurnOptions["intent"];
    attachments?: TurnAttachment[];
    toolDisallowlist?: SteerTurnOptions["toolDisallowlist"];
}): Promise<boolean> {
    if (!record.app.enqueueDeferredInput)
        return false;
    const result = await record.app.enqueueDeferredInput(text, {
        ...(options.commandKind ? { commandKind: options.commandKind } : {}),
        delivery: "queue",
        inputId: options.inputId,
        ...(options.intent ? { intent: options.intent } : {}),
        ...(options.attachments ? { attachments: options.attachments } : {}),
        ...(options.toolDisallowlist ? { toolDisallowlist: options.toolDisallowlist } : {}),
        queryId: options.queryId,
    });
    if (result.kind === "queued")
        return true;
    throw new V4InputAdmissionRejectedError(result.reason === "input_too_large"
        ? "proto.payloadTooLarge"
        : result.reason === "empty_input"
            ? "proto.invalidPayload"
            : "fault.command.inputRejected", `deferred input rejected: ${result.reason}`);
}
export class V4SessionIdleTimeoutError extends Error {
    readonly reasonCode = "fault.command.sessionIdleTimeout";
    constructor(sessionId: string) {
        super(`v4 timed out waiting for session idle: ${sessionId}`);
        this.name = "V4SessionIdleTimeoutError";
    }
}
export async function applyHeldQueueDisposition(host: V4CommandCoreHost, record: V4SessionRecordView, disposition: "clearQueueAndSend" | "keepQueueAndSend" | undefined, expectedQueueItemIds?: readonly string[]): Promise<void> {
    const routing = host.getInputRoutingMode?.(record.app.sessionId) ?? null;
    if (routing !== "choice")
        return;
    if (!disposition) {
        throw new V4HeldQueueDispositionRequiredError();
    }
    if (expectedQueueItemIds) {
        const expected = new Set(expectedQueueItemIds);
        const sameItems = expected.size === expectedQueueItemIds.length &&
            host.getQueueLength?.(record.app.sessionId) === expected.size &&
            expectedQueueItemIds.every((queueItemId) => host.getQueueItem?.(record.app.sessionId, queueItemId) !== null);
        if (!sameItems) {
            throw new V4HeldQueueConfirmationStaleError();
        }
    }
    if (disposition === "clearQueueAndSend") {
        await record.app.clearQueueItems();
    }
}
export function resolveSubmittedExecutionState(record: V4SessionRecordView, payload: { modelSelection?: ModelSelection; mode?: SubmissionMode; planEnabled?: boolean; }): { modelSelection: ModelSelection; mode: SubmissionMode; planEnabled: boolean; } {
    let modelSelection = payload.modelSelection;
    if (!modelSelection) {
        const runtimeSelection = record.app.runtime?.getSessionModelSelection?.();
        const entrySelection = runtimeSelection
            ? undefined
            : parseProviderQualifiedModelSelection(record.app.getModel());
        if (!runtimeSelection && !entrySelection) {
            throw new Error(`Session model must be provider-qualified: ${record.app.getModel()}`);
        }
        modelSelection = runtimeSelection
            ? {
                providerId: runtimeSelection.providerId,
                modelId: runtimeSelection.modelId,
                ...(runtimeSelection.options ? { options: { ...runtimeSelection.options } } : {}),
            }
            : {
                providerId: entrySelection!.providerId,
                modelId: entrySelection!.modelId,
                ...(entrySelection!.options ? { options: { ...entrySelection!.options } } : {}),
            };
    }
    const current = resolveExecutionState({ mode: record.app.getMode?.(), planEnabled: record.app.runtime?.getPlanEnabled?.(), });
    const state = resolveExecutionState(payload, current);
    return { modelSelection, mode: state.mode === "auto" ? "build" : state.mode, planEnabled: state.planEnabled, };
}
async function sendText(host: V4CommandCoreHost, envelope: CommandEnvelope): Promise<CommandResult | undefined> {
    const payload = envelope.payload as CommandPayloadMap["sendText"];
    const record = requireRecord(host, envelope.sessionId);
    if (!hasPromptInput(payload.text, payload.attachments)) {
        throw new V4InputAdmissionRejectedError("proto.invalidPayload", "input must not be empty");
    }
    const attachments = await mapAttachmentRefsToTurnAttachments(record.app, payload.attachments);
    const submittedExecutionState = resolveSubmittedExecutionState(record, payload);
    const submissionIntent = (options: Parameters<typeof inputIntentMetadata>[1]) => inputIntentMetadata(envelope, { ...options, ...submittedExecutionState });
    const routingMode = host.getInputRoutingMode?.(envelope.sessionId ?? "") ?? null;
    const forceStartNow = payload.requestedDelivery === "startNow";
    const foregroundPromotionLeaseId = forceStartNow ? `send-now:${envelope.commandId}` : undefined;
    let foregroundPromotionLeaseAcquired = false;
    let preempted = false;
    const releaseForegroundPromotionLease = () => {
        if (!foregroundPromotionLeaseAcquired || !foregroundPromotionLeaseId)
            return;
        record.app.runtime.releaseForegroundPromotionLease(foregroundPromotionLeaseId);
        foregroundPromotionLeaseAcquired = false;
    };
    if (forceStartNow) {
        const leaseResult = record.app.runtime.acquireForegroundPromotionLease({ leaseId: foregroundPromotionLeaseId!, mode: "after-current", promotedInputId: envelope.commandId, });
        if (leaseResult.kind !== "acquired") {
            throw new V4InputAdmissionRejectedError("fault.command.inputRejected", "send now foreground promotion is busy");
        }
        foregroundPromotionLeaseAcquired = true;
        try {
            await applyHeldQueueDisposition(host, record, payload.heldQueueDisposition, payload.expectedHeldQueueItemIds);
            preempted = await preemptActiveTurnAndWait(host, record, {
                abortMessage: "v4 sendText startNow preempts active turn",
                goalPausedMutationReason: "send_now_goal_paused",
                preserveQueueAutoDrainOnCancel: true,
            });
        }
        catch (error) {
            releaseForegroundPromotionLease();
            throw error;
        }
    }
    if (!forceStartNow) {
        await applyHeldQueueDisposition(host, record, payload.heldQueueDisposition, payload.expectedHeldQueueItemIds);
    }
    let started;
    try {
        const intent = submissionIntent({
            text: payload.text,
            requestedDelivery: payload.requestedDelivery ??
                (routingMode === "guide" ? "guide" : routingMode === "enqueue" ? "queue" : "startNow"),
            ...(routingMode === "guide" && attachments?.length
                ? { fallbackReasonCode: "guide.attachmentsUnsupported" }
                : {}),
            attachmentRefs: payload.attachments,
            sharedContextRefs: payload.context_refs,
        });
        started = await startPromptTurn(host, record, {
            content: payload.text,
            ...(payload.browserAmbientContext
                ? { browserAmbientContext: payload.browserAmbientContext }
                : {}),
            inputId: envelope.commandId,
            ...(preempted && !attachments?.length ? { inputPresentation: "user_steer" as const } : {}),
            intent,
            ...(payload.context_refs ? { sharedContextRefs: payload.context_refs } : {}),
            ...turnBackgroundAttributionOf(payload),
            toolDisallowlist: payload.toolDisallowlist,
            ...(payload.modelExecution
                ? { modelExecution: createModelExecutionContext(payload.modelExecution) }
                : {}),
            ...(attachments ? { attachments } : {}),
            ...(forceStartNow ? { requireIdle: true } : {}),
        });
    }
    finally {
        releaseForegroundPromotionLease();
    }
    if (started.admission.kind === "queued") {
        return { type: "inputAccepted", delivery: "queue", inputId: envelope.commandId, };
    }
    return { type: "inputAccepted", delivery: "startNow", inputId: envelope.commandId, };
}
async function stop(host: V4CommandCoreHost, envelope: CommandEnvelope): Promise<CommandResult | undefined> {
    const record = requireRecord(host, envelope.sessionId);
    const payload = envelope.payload as CommandPayloadMap["stop"];
    const runtimeStop = record.app.runtime?.stopActiveForegroundExecution?.({ expectedForegroundExecutionId: payload.expectedForegroundExecutionId, reason: "v4 session stopped", });
    host.logger?.info?.("v4 stop foreground execution inspected", {
        activeForegroundExecutionId: runtimeStop?.kind === "mismatch"
            ? runtimeStop.activeForegroundExecutionId
            : runtimeStop?.kind === "stopped"
                ? runtimeStop.foregroundExecutionId
                : undefined,
        event: "v4.stop.foreground_execution_inspected",
        expectedForegroundExecutionId: payload.expectedForegroundExecutionId,
        module: "bootstrap.lcode_protocol_v4.commands",
        runtimeStopKind: runtimeStop?.kind ?? "unsupported",
        sessionId: record.app.sessionId,
    });
    if (payload.expectedForegroundExecutionId !== undefined &&
        (runtimeStop?.kind === "idle" || runtimeStop?.kind === "mismatch")) {
        throw new V4CommandNoopError("guard.stopTargetChanged");
    }
    if (runtimeStop?.kind === "stopped") {
        record.activeAbortController?.abort(new Error("v4 session stopped"));
        if ((host.getQueueLength?.(record.app.sessionId) ?? 0) > 0) {
            try {
                await record.app.setQueueAutoDrain(false);
            }
            catch (error) {
                host.logger?.warn?.("v4 stop failed to hold following queue", { error: error instanceof Error ? error.message : String(error), sessionId: record.app.sessionId, });
            }
        }
        const pausedGoal = await pauseActiveGoal(host, record);
        if (pausedGoal) {
            await host.afterLegacyStateMutation?.(record, "session_stop_goal_paused");
        }
        return undefined;
    }
    const hadActivePrompt = Boolean(record.activeAbortController);
    let pausedGoal = false;
    if (hadActivePrompt) {
        pausedGoal = await pauseActiveGoal(host, record);
    }
    record.activeAbortController?.abort(new Error("v4 session stopped"));
    if (pausedGoal) {
        await host.afterLegacyStateMutation?.(record, "session_stop_goal_paused");
    }
    return undefined;
}
async function pauseActiveGoal(host: V4CommandCoreHost, record: V4SessionRecordView): Promise<boolean> {
    const target = await record.app.readTarget();
    if (!target || target.status !== "active") {
        return false;
    }
    try {
        const paused = await record.app.updateTargetStatus("paused");
        return Boolean(paused);
    }
    catch (error) {
        host.logger?.warn?.("v4 stop failed to pause active goal", { error: error instanceof Error ? error.message : String(error), sessionId: record.app.sessionId, });
        return false;
    }
}
async function waitForSessionIdle(record: V4SessionRecordView): Promise<void> {
    const deadline = Date.now() + IDLE_POLL_TIMEOUT_MS;
    while (record.activeAbortController !== undefined ||
        record.app.runtime?.getActiveForegroundExecutionId?.() !== undefined ||
        record.app.runtime?.isForegroundExecutionIdleForPromotion?.() === false) {
        if (Date.now() >= deadline) {
            throw new V4SessionIdleTimeoutError(record.app.sessionId);
        }
        await new Promise((resolve) => setTimeout(resolve, IDLE_POLL_INTERVAL_MS));
    }
}
export async function preemptActiveTurnAndWait(host: V4CommandCoreHost, record: V4SessionRecordView, options: { abortMessage: string; goalPausedMutationReason: string; preserveQueueAutoDrainOnCancel?: boolean; }): Promise<boolean> {
    const bootstrapAbortController = record.activeAbortController;
    const runtimeStop = record.app.runtime?.stopActiveForegroundExecution?.({ preserveQueueAutoDrainOnCancel: options.preserveQueueAutoDrainOnCancel === true, reason: options.abortMessage, });
    bootstrapAbortController?.abort(new Error(options.abortMessage));
    if (bootstrapAbortController || runtimeStop?.kind === "stopped") {
        const pausedGoal = await pauseActiveGoal(host, record);
        if (pausedGoal) {
            await host.afterLegacyStateMutation?.(record, options.goalPausedMutationReason);
        }
    }
    try {
        await waitForSessionIdle(record);
    }
    catch (error) {
        host.logger?.warn?.("v4 queue handoff did not release execution authority", {
            event: "v4.queue_handoff.await_idle_failed",
            sessionId: record.app.sessionId,
            bootstrapPending: record.activeAbortController !== undefined,
            bootstrapAborted: record.activeAbortController?.signal.aborted ?? null,
            foregroundExecutionId: record.app.runtime?.getActiveForegroundExecutionId?.() ?? null,
            foregroundIdle: record.app.runtime?.isForegroundExecutionIdleForPromotion?.() ?? null,
        });
        throw error;
    }
    return runtimeStop?.kind === "stopped";
}
export const sessionFlowHandlers = { sendText, stop };
import { resolveExecutionState } from "@lcode/shared";
