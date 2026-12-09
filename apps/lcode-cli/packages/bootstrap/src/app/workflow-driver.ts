import type { SessionId, SubmitResultRequest, SubmitVerdict as ContractsSubmitVerdict, WorkflowEscalatePort, WorkflowSubmitPort } from "@lcode/contracts";
import type { AgentRuntime } from "@lcode/core";
import { GENERIC_SUBMIT_PROFILE, refToString, WorkflowError, type ActorRef, type ActorSessionSeed, type ArtifactPublishRequest, type ArtifactVersionRecord, type AskMessage, type InstanceRef, type JournalStorePort, type PersonaSpec, type RunEvent, type SessionRef, type SubmitVerdict as EngineSubmitVerdict, type WorkflowDriver, type WorkflowReportSink, type WorldReadOp } from "@lcode/dynamic-workflow";
import { executeArtifactPublish } from "./workflow-artifact-publish.js";
import { qualityEpilogue } from "./workflow-ask-epilogue.js";
import { ensureSubmitProfileFits } from "./workflow-driver-submit-profile.js";
import { executeWorldRead } from "./workflow-world-read.js";
import { closeActorRuntimeAfterTurn, prepareActorRuntimeForDispose, type ActorRuntimeCleanupHost } from "./workflow-driver-cleanup.js";
import { createActorModelActivity, createRunStallClock, type RunStallClock } from "./workflow-driver-concurrency.js";
import { runWorkflowTurn, type WorkflowTurnHost } from "./workflow-driver-turn.js";
import { makeSessionEscalatePort, respondToParkedEscalation, withdrawSessionEscalations, type EscalationHost } from "./workflow-driver-escalation.js";
import { NUDGE_PROMPT, TYPED_TOOL_EPILOGUE, defer, effectiveActorName, mapViolations, resolveActorSessionId, rejectWith, sameAskAttempt, schemaEpilogue } from "./workflow-driver-helpers.js";
import { seedActorSession } from "./workflow-driver-transcript.js";
import type { AgentRuntimeWorkflowDriverDeps, Deferred, SessionState } from "./workflow-driver-types.js";
class AgentRuntimeWorkflowDriver implements WorkflowDriver {
    readonly journal: JournalStorePort;
    readonly emit: (event: RunEvent) => void;
    private readonly sink: WorkflowReportSink;
    private readonly deps: AgentRuntimeWorkflowDriverDeps;
    private readonly sessions = new Map<string, SessionState>();
    private readonly instanceToSession = new Map<string, SessionState>();
    private readonly qidToSession = new Map<string, SessionState>();
    private escalationSeq = 0;
    private disposed = false;
    private disposeCompletion?: Deferred<void>;
    private actorSessionCreations = 0;
    private readonly concurrencyUnsubscribe?: () => void;
    private readonly escalationHost: EscalationHost;
    private readonly turnHost: WorkflowTurnHost;
    private readonly cleanupHost: ActorRuntimeCleanupHost;
    private readonly stallClock: RunStallClock;
    constructor(deps: AgentRuntimeWorkflowDriverDeps, sink: WorkflowReportSink) {
        this.deps = deps;
        this.sink = sink;
        this.journal = deps.journal;
        this.emit = deps.emit;
        this.escalationHost = {
            deps,
            sessions: this.sessions,
            qidToSession: this.qidToSession,
            nextEscalationSeq: () => ++this.escalationSeq,
            record: (event) => this.record(event),
        };
        this.turnHost = {
            deps,
            sink,
            isDisposed: () => this.disposed,
            runTurn: (state, instance, input, epilogueStart) => runWorkflowTurn(this.turnHost, state, instance, input, epilogueStart),
            withdrawEscalations: (state) => this.withdrawEscalations(state),
        };
        this.cleanupHost = {
            deps,
            ownsSession: (state) => this.sessions.get(state.sessionId) === state,
            completeActorRuntimeClose: (state) => this.completeActorRuntimeClose(state),
        };
        this.stallClock = createRunStallClock({
            ...(deps.clock?.now === undefined ? {} : { now: deps.clock.now }),
            ...(deps.clock?.schedule === undefined ? {} : { schedule: deps.clock.schedule }),
            ...(deps.clock?.stallAfterMs === undefined ? {} : { afterMs: deps.clock.stallAfterMs }),
            onStalled: (info) => this.sink.runStalled(info),
        });
        if (deps.concurrency !== undefined) {
            this.concurrencyUnsubscribe = deps.concurrency.subscribe(deps.runId ?? "run", (change) => {
                this.stallClock.noteCap(change.next);
                this.sink.concurrencyChanged(change);
            });
        }
    }
    async createActorSession(actor: ActorRef, persona: PersonaSpec, seed?: ActorSessionSeed): Promise<SessionRef> {
        if (this.disposed) {
            throw new WorkflowError("DriverError", "Cannot create an actor session after driver dispose.");
        }
        const journaled = this.journal.getActor(this.deps.runId ?? "run", actor.siteId, actor.ordinal)?.sessionId;
        const sessionId = resolveActorSessionId(this.deps.runId ?? "run", actor, journaled);
        const ref: SessionRef = { id: sessionId };
        const submitPort = this.makeSubmitPort(sessionId);
        const escalatePort = this.makeEscalatePort(sessionId, actor, persona);
        let state: SessionState | undefined;
        const live = (): InstanceRef | undefined => state === undefined ||
            state.currentInstance === undefined ||
            state.accepted ||
            state.cancelled
            ? undefined
            : state.currentInstance;
        const modelActivity = createActorModelActivity({
            port: this.deps.concurrency,
            runId: this.deps.runId ?? "run",
            live,
            clock: this.deps.clock,
            handlers: {
                onActivity: (instance, activity) => this.sink.askActivity(instance, activity),
                onMutating: (instance) => this.sink.askMutating(instance),
                onWaiting: (info) => {
                    const instance = live();
                    if (instance !== undefined)
                        this.sink.askWaiting(instance, info);
                },
                onExecuting: () => {
                    const instance = live();
                    if (instance !== undefined)
                        this.sink.askExecuting(instance);
                },
                onRequestCompleted: () => this.stallClock.noteSuccess(),
                onRetryScheduled: (reason) => this.stallClock.noteRetryScheduled(reason),
            },
        });
        const submitProfile = this.deps.actorSubmitProfiles?.get(actor.siteId) ?? GENERIC_SUBMIT_PROFILE;
        this.actorSessionCreations += 1;
        let runtime: AgentRuntime | undefined;
        let runtimeTransferred = false;
        const createState = (createdRuntime: AgentRuntime): SessionState => ({
            ref,
            sessionId,
            runtime: createdRuntime,
            submitProfile,
            currentTyped: false,
            accepted: false,
            cancelled: false,
            turnGeneration: 0,
            pendingEscalations: new Map(),
            escalationsUsed: 0,
            modelActivity,
            actor,
            actorName: effectiveActorName(persona),
            transientAttempts: 0,
        });
        try {
            runtime = await this.deps.runtimeFactory({
                sessionId,
                actor,
                persona,
                submitPort,
                submitProfile,
                escalatePort,
                ...(seed === undefined ? {} : { seed }),
                ...(modelActivity.admission === undefined
                    ? {}
                    : { modelRequestAdmission: modelActivity.admission }),
            });
            if (seed !== undefined) {
                await seedActorSession(this.deps, { journaledSessionId: journaled, runtime, seed, sessionId, });
            }
            state = createState(runtime);
            modelActivity.observe(runtime, sessionId);
            this.sessions.set(sessionId, state);
            runtimeTransferred = true;
            if (this.disposed) {
                prepareActorRuntimeForDispose(state);
                closeActorRuntimeAfterTurn(this.cleanupHost, state);
            }
            return ref;
        }
        catch (error) {
            if (runtime !== undefined && !runtimeTransferred) {
                state = createState(runtime);
                state.runtimeCloseCompletion = defer<void>();
                this.deps.registerResidencyBlockingWork?.(state.runtimeCloseCompletion.promise);
                this.sessions.set(sessionId, state);
                runtimeTransferred = true;
                prepareActorRuntimeForDispose(state);
                closeActorRuntimeAfterTurn(this.cleanupHost, state);
            }
            throw error;
        }
        finally {
            this.actorSessionCreations = Math.max(0, this.actorSessionCreations - 1);
            this.resolveDisposeCompletionIfClosed();
        }
    }
    startAsk(session: SessionRef, instance: InstanceRef, message: AskMessage): void {
        const state = this.sessions.get(session.id);
        if (state === undefined) {
            this.sink.askFailed(instance, new WorkflowError("DriverError", `Unknown subagent session: ${session.id}`));
            return;
        }
        this.withdrawEscalations(state);
        state.currentInstance = instance;
        state.currentTyped = message.typed;
        state.accepted = false;
        state.cancelled = false;
        state.pendingSubmit = undefined;
        state.escalationsUsed = 0;
        state.abortController = new AbortController();
        state.modelActivity.reset();
        state.transientAttempts = 0;
        state.cancelRedrive?.();
        state.cancelRedrive = undefined;
        this.instanceToSession.set(refToString(instance), state);
        if (message.typed && !ensureSubmitProfileFits(this.deps, this.sink, state, instance, message)) {
            return;
        }
        const input = message.typed
            ? `${message.instructions}${qualityEpilogue(message.schema)}${state.submitProfile.kind === "mono" ? TYPED_TOOL_EPILOGUE : schemaEpilogue(message.schema)}`
            : `${message.instructions}${qualityEpilogue(undefined)}`;
        runWorkflowTurn(this.turnHost, state, instance, input, message.instructions.length, message.attachments);
    }
    respondToSubmit(instance: InstanceRef, verdict: EngineSubmitVerdict): void {
        const state = this.instanceToSession.get(refToString(instance));
        if (state === undefined || !sameAskAttempt(state.currentInstance, instance) || state.cancelled)
            return;
        switch (verdict.kind) {
            case "accept": {
                state.modelActivity.flush();
                state.modelActivity.suspend();
                state.accepted = true;
                const deferred = state.pendingSubmit;
                state.pendingSubmit = undefined;
                deferred?.resolve({ accept: true });
                return;
            }
            case "reject": {
                state.modelActivity.flush();
                const deferred = state.pendingSubmit;
                state.pendingSubmit = undefined;
                deferred?.resolve({ accept: false, violations: mapViolations(verdict.violations) });
                return;
            }
            case "nudge": {
                runWorkflowTurn(this.turnHost, state, instance, NUDGE_PROMPT, 0);
                return;
            }
        }
    }
    cancelAsk(instance: InstanceRef): void {
        const state = this.instanceToSession.get(refToString(instance));
        if (state === undefined || !sameAskAttempt(state.currentInstance, instance) || state.cancelled)
            return;
        state.cancelled = true;
        state.modelActivity.suspend();
        const deferred = state.pendingSubmit;
        state.pendingSubmit = undefined;
        deferred?.reject(new WorkflowError("Cancelled", "The ask was cancelled by the engine."));
        this.withdrawEscalations(state);
        state.cancelRedrive?.();
        state.cancelRedrive = undefined;
        state.abortController?.abort(new Error("workflow ask cancelled"));
    }
    dispose(): void {
        if (!this.disposed) {
            this.disposed = true;
            this.stallClock.dispose();
            this.disposeCompletion = defer<void>();
            this.deps.registerResidencyBlockingWork?.(this.disposeCompletion.promise);
            for (const state of this.sessions.values()) {
                prepareActorRuntimeForDispose(state);
            }
            this.concurrencyUnsubscribe?.();
            this.instanceToSession.clear();
            this.qidToSession.clear();
        }
        for (const state of this.sessions.values())
            closeActorRuntimeAfterTurn(this.cleanupHost, state);
        this.resolveDisposeCompletionIfClosed();
    }
    private completeActorRuntimeClose(state: SessionState): void {
        state.cancelRuntimeCloseRetry?.();
        state.cancelRuntimeCloseRetry = undefined;
        if (this.sessions.get(state.sessionId) === state)
            this.sessions.delete(state.sessionId);
        state.runtimeCloseCompletion?.resolve();
        this.resolveDisposeCompletionIfClosed();
    }
    private resolveDisposeCompletionIfClosed(): void {
        if (this.disposed && this.sessions.size === 0 && this.actorSessionCreations === 0) {
            this.disposeCompletion?.resolve();
        }
    }
    respondToEscalation(qid: string, answer: string): boolean {
        return respondToParkedEscalation(this.escalationHost, qid, answer);
    }
    private withdrawEscalations(state: SessionState): void {
        withdrawSessionEscalations(this.escalationHost, state);
    }
    async executeWorldRead(op: WorldReadOp, args: unknown[]): Promise<unknown> {
        return await executeWorldRead(this.deps, op, args);
    }
    async executeArtifactPublish(request: ArtifactPublishRequest): Promise<ArtifactVersionRecord> {
        return await executeArtifactPublish(this.deps, request);
    }
    private makeSubmitPort(sessionId: SessionId): WorkflowSubmitPort {
        return {
            respond: (request: SubmitResultRequest): Promise<ContractsSubmitVerdict> => {
                const state = this.sessions.get(sessionId);
                const instance = state?.currentInstance;
                if (state === undefined || instance === undefined || state.cancelled) {
                    return Promise.resolve(rejectWith("no active ask is awaiting a submitted result"));
                }
                if (!state.currentTyped) {
                    return Promise.resolve(rejectWith("this ask does not accept submit_result; provide your answer as your final message"));
                }
                state.pendingSubmit?.reject(new WorkflowError("DriverError", "This submit was superseded by a newer submit."));
                const deferred = defer<ContractsSubmitVerdict>();
                state.pendingSubmit = deferred;
                this.sink.askSubmitAttempted(instance, request.result);
                return deferred.promise;
            },
        };
    }
    private makeEscalatePort(sessionId: SessionId, actor: ActorRef, persona: PersonaSpec): WorkflowEscalatePort {
        return makeSessionEscalatePort(this.escalationHost, sessionId, actor, persona);
    }
    private record(event: RunEvent): void {
        this.journal.appendEvent(this.deps.runId ?? "run", event);
        this.emit(event);
    }
}
export function createAgentRuntimeWorkflowDriver(deps: AgentRuntimeWorkflowDriverDeps): (sink: WorkflowReportSink) => WorkflowDriver {
    return (sink) => new AgentRuntimeWorkflowDriver(deps, sink);
}
export { createActorRuntimeCloseRetryTimer } from "./workflow-driver-cleanup.js";
export { mintActorSessionId } from "./workflow-driver-helpers.js";
export type { ActorRuntimeFactory } from "./workflow-driver-types.js";
