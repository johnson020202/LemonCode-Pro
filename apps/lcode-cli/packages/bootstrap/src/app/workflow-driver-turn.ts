import { createQueryId } from "@lcode/contracts";
import type { TurnResult } from "@lcode/core";
import type { InstanceRef, WorkflowImageRef } from "@lcode/dynamic-workflow";
import { handleModelTurnFailure, type ModelFailureHost } from "./workflow-driver-model-failure.js";
import { isTurnCancelled, reportTurnObservations, sameAskAttempt, toWorkflowError } from "./workflow-driver-helpers.js";
import { countSessionTranscript, journalAskMessageBoundary } from "./workflow-driver-transcript.js";
import type { AgentRuntimeWorkflowDriverDeps, SessionState } from "./workflow-driver-types.js";
import { verifyWorkflowImageRefs, workflowImageTurnAttachments } from "./workflow-image-refs.js";
export interface WorkflowTurnHost extends ModelFailureHost {
    readonly deps: AgentRuntimeWorkflowDriverDeps;
    withdrawEscalations(state: SessionState): void;
}
export function runWorkflowTurn(host: WorkflowTurnHost, state: SessionState, instance: InstanceRef, input: string, epilogueStart: number, attachments?: WorkflowImageRef[]): void {
    const abortSignal = state.abortController?.signal;
    const previous = state.turn;
    const execute = (): Promise<void> => {
        if (host.isDisposed() || !sameAskAttempt(state.currentInstance, instance) || state.cancelled)
            return Promise.resolve();
        state.turnGeneration++;
        const start = () => {
            const queryId = createQueryId();
            state.modelActivity.beginTurn(queryId);
            return state.runtime.executeTurn(input, workflowImageTurnAttachments(attachments), { ...(abortSignal ? { abortSignal } : {}), epilogueStart, queryId, });
        };
        return Promise.resolve()
            .then(() => attachments?.length
            ? verifyWorkflowImageRefs(attachments, host.deps.artifactStore).then((valid) => {
                if (!valid)
                    throw new Error("Workflow image reference is unavailable");
                return start();
            })
            : start())
            .then((result) => onTurnResolved(host, state, instance, result), (error) => onTurnRejected(host, state, instance, error));
    };
    state.turn = previous === undefined ? execute() : previous.then(execute, execute);
}
function onTurnResolved(host: WorkflowTurnHost, state: SessionState, instance: InstanceRef, result: TurnResult): void | Promise<void> {
    if (!sameAskAttempt(state.currentInstance, instance) || state.cancelled)
        return;
    state.modelActivity.endTurn();
    reportTurnObservations(host.sink, state, instance, result);
    if (host.deps.actorTranscriptStore === undefined) {
        reportTurnOutcome(host, state, instance, result);
        return;
    }
    return settleExchange(host, state, instance, result);
}
function reportTurnOutcome(host: WorkflowTurnHost, state: SessionState, instance: InstanceRef, result: TurnResult): boolean {
    if (!sameAskAttempt(state.currentInstance, instance) || state.cancelled || state.accepted)
        return true;
    const generation = state.turnGeneration;
    host.sink.askTurnEnded(instance, result.response);
    return state.turnGeneration === generation;
}
async function settleExchange(host: WorkflowTurnHost, state: SessionState, instance: InstanceRef, result: TurnResult): Promise<void> {
    const boundary = await countSessionTranscript(host.deps, state, instance);
    if (!sameAskAttempt(state.currentInstance, instance) || state.cancelled)
        return;
    const ended = reportTurnOutcome(host, state, instance, result);
    if (!ended || boundary === undefined)
        return;
    journalAskMessageBoundary(host.deps, state, instance, boundary);
}
function onTurnRejected(host: WorkflowTurnHost, state: SessionState, instance: InstanceRef, error: unknown): void {
    if (!sameAskAttempt(state.currentInstance, instance) || state.cancelled)
        return;
    state.modelActivity.endTurn();
    host.withdrawEscalations(state);
    if (state.cancelled || isTurnCancelled(error)) {
        return;
    }
    if (handleModelTurnFailure(host, state, instance, error))
        return;
    host.sink.askFailed(instance, toWorkflowError(error));
}
