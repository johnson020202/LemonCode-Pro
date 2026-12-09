import type { EscalateQuestionRequest, SessionId, WorkflowEscalateOutcome, WorkflowEscalatePort } from "@lcode/contracts";
import { refToString, WorkflowError, type ActorRef, type PersonaSpec, type RunEvent } from "@lcode/dynamic-workflow";
import { ESCALATION_BUDGET_EXHAUSTED, MAX_ESCALATIONS_PER_ASK, defer, effectiveActorName, normalizeEscalationContext, questionIdFragments } from "./workflow-driver-helpers.js";
import type { AgentRuntimeWorkflowDriverDeps, SessionState } from "./workflow-driver-types.js";
export interface EscalationHost {
    readonly deps: AgentRuntimeWorkflowDriverDeps;
    readonly sessions: ReadonlyMap<string, SessionState>;
    readonly qidToSession: Map<string, SessionState>;
    nextEscalationSeq(): number;
    record(event: RunEvent): void;
}
export function respondToParkedEscalation(host: EscalationHost, qid: string, answer: string): boolean {
    const state = host.qidToSession.get(qid);
    if (state === undefined)
        return false;
    const deferred = state.pendingEscalations.get(qid);
    host.qidToSession.delete(qid);
    state.pendingEscalations.delete(qid);
    if (deferred === undefined)
        return false;
    try {
        host.record({ type: "escalation-resolved", qid, answer });
    }
    catch (error) {
        host.deps.logger?.warn?.("Dynamic workflow escalation resolved event not journaled", {
            errorMessage: error instanceof Error ? error.message : String(error),
            event: "dynamic_workflow.escalation.resolved_journal_failed",
            module: "bootstrap.app",
            qid,
            runId: host.deps.runId ?? "run",
        });
    }
    deferred.resolve(answer);
    return true;
}
export function withdrawSessionEscalations(host: EscalationHost, state: SessionState): void {
    if (state.pendingEscalations.size === 0)
        return;
    const entries = [...state.pendingEscalations];
    state.pendingEscalations.clear();
    for (const [qid, deferred] of entries) {
        host.qidToSession.delete(qid);
        host.deps.escalationRegistry.withdraw(qid);
        deferred.reject(new WorkflowError("Cancelled", `Escalation ${qid} was cancelled along with its ask.`));
    }
}
export function makeSessionEscalatePort(host: EscalationHost, sessionId: SessionId, actor: ActorRef, persona: PersonaSpec): WorkflowEscalatePort {
    const actorName = effectiveActorName(persona);
    return {
        escalate: (request: EscalateQuestionRequest): Promise<WorkflowEscalateOutcome> => {
            const state = host.sessions.get(sessionId);
            if (state === undefined || state.currentInstance === undefined) {
                return Promise.resolve({
                    kind: "refused",
                    reason: "no_active_ask",
                    message: "No ask is in flight, so there is nowhere to park this question and nobody " +
                        "would answer it. Escalate only while working on an ask.",
                });
            }
            if (state.escalationsUsed >= MAX_ESCALATIONS_PER_ASK) {
                return Promise.resolve({
                    kind: "refused",
                    reason: "budget_exhausted",
                    message: ESCALATION_BUDGET_EXHAUSTED,
                });
            }
            state.escalationsUsed++;
            const qid = mintEscalationQuestionId(host);
            const deferred = defer<string>();
            state.pendingEscalations.set(qid, deferred);
            host.qidToSession.set(qid, state);
            const context = normalizeEscalationContext(request.context);
            const askedAt = Date.now();
            host.deps.escalationRegistry.park({
                qid,
                runId: host.deps.runId ?? "run",
                actor: refToString(actor),
                ...(actorName === undefined ? {} : { actorName }),
                question: request.question,
                ...(context === undefined ? {} : { context }),
                askedAt,
            }, (answer) => {
                respondToParkedEscalation(host, qid, answer);
            });
            try {
                host.record({
                    type: "escalation-raised",
                    qid,
                    actor,
                    ...(actorName === undefined ? {} : { actorName }),
                    question: request.question,
                    ...(context === undefined ? {} : { context }),
                    askedAt,
                });
            }
            catch (error) {
                state.pendingEscalations.delete(qid);
                host.qidToSession.delete(qid);
                host.deps.escalationRegistry.withdraw(qid);
                throw error;
            }
            return deferred.promise.then((answer) => ({ kind: "answered", answer, qid }) as const);
        },
    };
}
function mintEscalationQuestionId(host: EscalationHost): string {
    const seq = host.nextEscalationSeq();
    for (const fragment of questionIdFragments(host.deps.runId ?? "run")) {
        const candidate = `dwfq-${fragment}-${seq}`;
        if (!host.deps.escalationRegistry.isTaken(candidate))
            return candidate;
    }
    throw new WorkflowError("DriverError", `Cannot mint a free escalation question id for run ${host.deps.runId ?? "run"} ` +
        `(seq=${seq}): every candidate is already taken in the registry. Two drivers may be ` +
        `sharing one runId.`);
}
