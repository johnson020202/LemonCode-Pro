import { inspectWorkflowModelFailure, type WorkflowModelFailureInspection } from "@lcode/adapters/model";
import { refToString, WorkflowError, type InstanceRef, type ProviderStopDetails, type WorkflowReportSink } from "@lcode/dynamic-workflow";
import { PROVIDER_STOP_RAW_MESSAGE_MAX_CHARS, TRANSIENT_CONTINUE_PROMPT, defaultSchedule, readRetryAfterMs, subagentLabel, transientBackoffMs, sameAskAttempt } from "./workflow-driver-helpers.js";
import type { AgentRuntimeWorkflowDriverDeps, SessionState } from "./workflow-driver-types.js";
export interface ModelFailureHost {
    readonly deps: Pick<AgentRuntimeWorkflowDriverDeps, "clock" | "logger" | "runId">;
    readonly sink: WorkflowReportSink;
    isDisposed(): boolean;
    runTurn(state: SessionState, instance: InstanceRef, input: string, epilogueStart: number): void;
}
export function handleModelTurnFailure(host: ModelFailureHost, state: SessionState, instance: InstanceRef, error: unknown): boolean {
    const inspected = inspectWorkflowModelFailure(error);
    if (inspected === undefined)
        return false;
    switch (inspected.policy.decision) {
        case "stop":
            host.sink.stopRun(providerStopError(state, inspected, error));
            return true;
        case "context_exceeded":
            host.sink.askFailed(instance, new WorkflowError("ContextLimit", `Subagent ${subagentLabel(state)} exceeded the model's context window even after ` +
                `compaction. Give this ask a smaller input or split the work across subagents.`, { cause: error }));
            return true;
        default:
            scheduleTransientRedrive(host, state, instance, inspected, error);
            return true;
    }
}
function scheduleTransientRedrive(host: ModelFailureHost, state: SessionState, instance: InstanceRef, inspected: WorkflowModelFailureInspection, error: unknown): void {
    state.transientAttempts += 1;
    const attempt = state.transientAttempts;
    const retryAfterMs = readRetryAfterMs(error);
    const delayMs = retryAfterMs ?? transientBackoffMs(attempt, host.deps.clock?.random);
    host.sink.askWaiting(instance, {
        cause: "backoff",
        reason: inspected.reason,
        attempt: attempt + 1,
        delayMs,
        ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
    });
    host.deps.logger?.warn?.("Dynamic workflow subagent turn failed transiently; redriving", {
        attempt,
        delayMs,
        event: "dynamic_workflow.ask.transient_redrive",
        instance: refToString(instance),
        module: "bootstrap.app",
        reason: inspected.reason,
        runId: host.deps.runId ?? "run",
    });
    const schedule = host.deps.clock?.schedule ?? defaultSchedule;
    state.cancelRedrive?.();
    state.cancelRedrive = schedule(() => {
        state.cancelRedrive = undefined;
        if (host.isDisposed() ||
            state.cancelled ||
            state.accepted ||
            state.abortController?.signal.aborted === true ||
            state.currentInstance === undefined ||
            !sameAskAttempt(state.currentInstance, instance)) {
            return;
        }
        host.runTurn(state, instance, TRANSIENT_CONTINUE_PROMPT, 0);
    }, delayMs);
}
function providerStopError(state: SessionState, inspected: WorkflowModelFailureInspection, cause: unknown): WorkflowError {
    const kind = inspected.policy.decision === "stop" ? inspected.policy.kind : "other";
    const rawMessage = (inspected.rawMessage ?? (cause instanceof Error ? cause.message : String(cause))).slice(0, PROVIDER_STOP_RAW_MESSAGE_MAX_CHARS);
    const details: ProviderStopDetails = {
        kind,
        reason: inspected.reason,
        subagent: refToString(state.actor),
        ...(state.actorName === undefined ? {} : { subagentName: state.actorName }),
        ...(inspected.providerId === undefined ? {} : { providerId: inspected.providerId }),
        ...(inspected.modelId === undefined ? {} : { modelId: inspected.modelId }),
        ...(inspected.providerCode === undefined ? {} : { providerCode: inspected.providerCode }),
        ...(rawMessage.length === 0 ? {} : { rawMessage }),
        ...(inspected.resetAt === undefined ? {} : { resetAt: inspected.resetAt }),
    };
    const code = inspected.providerCode === undefined ? "" : ` [${inspected.providerCode}]`;
    return new WorkflowError("ProviderStop", `Subagent ${subagentLabel(state)} hit a permanent model-side error ` +
        `(${inspected.reason}${code}): ${rawMessage}`, { cause, providerStop: details });
}
