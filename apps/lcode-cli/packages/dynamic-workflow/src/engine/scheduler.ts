import { inputHash } from "./hash.js";
import type { ImportedActorState } from "./imported-cache.js";
import { applyTaskSupplement, nodeRecordFor, releaseCachedAsk, settleImportedAsk } from "./scheduler-cached.js";
import { hashMismatch, headOfInstructions } from "./scheduler-helpers.js";
import { recoverInstanceAttempt } from "./ask-control-recovery.js";
import { defer, type Actor, type AskNode, type Deferred, type SchedulerHost } from "./scheduler-types.js";
import { handleSubmitAttempted, handleTurnEnded, type SubmitSeam } from "./scheduler-submit.js";
import { dispatchAsk, type SchedulerDispatchSeam } from "./scheduler-dispatch.js";
import { clearActorAdmission, observeActorAdmission } from "./scheduler-admission.js";
import type { ActorId, ActorRef, AskSpec, AskStats, InstanceRef, JournalStorePort, PersonaSpec, WorkflowImageRef } from "./types.js";
import { NUDGE_ATTEMPTS, refToString, REPAIR_ATTEMPTS, WorkflowError } from "./types.js";
export type { SchedulerHost } from "./scheduler-types.js";
export { hashMismatch } from "./scheduler-helpers.js";
export class AskScheduler {
    private readonly actors = new Map<ActorId, Actor>();
    private readonly actorOrder: Actor[] = [];
    private readonly liveNodes = new Map<string, AskNode>();
    private readonly settledAttempts = new Map<string, number>();
    private activeAsks = 0;
    private readonly submitSeam: SubmitSeam;
    private readonly dispatchSeam: SchedulerDispatchSeam;
    constructor(private readonly host: SchedulerHost) {
        this.submitSeam = {
            host,
            liveNode: (instance) => {
                const node = this.currentAttempt(instance);
                return node?.paused ? undefined : node;
            },
            settleOk: (node, artifact) => this.settleOk(node, artifact),
            settleFailed: (node, error) => this.settleFailed(node, error),
        };
        this.dispatchSeam = { host, settleFailed: (node, error) => this.settleFailed(node, error), };
    }
    private get journal(): JournalStorePort {
        return this.host.driver.journal;
    }
    hasActor(id: ActorId): boolean {
        return this.actors.has(id);
    }
    registerActor(ref: ActorRef, id: ActorId, name: string | undefined, persona: PersonaSpec, imported?: ImportedActorState): Actor {
        const recordedCount = this.journal
            .listNodes(this.host.runId)
            .filter((n) => n.kind === "ask" && n.actorSiteId === ref.siteId && n.actorOrdinal === ref.ordinal).length;
        const actor: Actor = {
            ref,
            id,
            persona,
            name,
            recordedCount,
            nextAdmitSeq: 0,
            pendingRecorded: new Map(),
            pendingLive: [],
            liveQueue: [],
            ...(imported === undefined ? {} : { imported }),
        };
        this.actors.set(id, actor);
        this.actorOrder.push(actor);
        return actor;
    }
    admitAsk(siteId: string, actorId: ActorId, instructions: string, spec: AskSpec): Promise<unknown> {
        const actor = this.actors.get(actorId)!;
        const ordinal = this.host.nextOrdinal(siteId);
        const instance: InstanceRef = { siteId, ordinal };
        const admittedInstructions = this.host.instructionsForAdmission(instance, instructions);
        const admittedAttachments = this.host.attachmentsForAdmission(instance);
        const hash = inputHash(admittedInstructions +
            (admittedAttachments?.length ? JSON.stringify(admittedAttachments) : ""));
        const deferred = defer<unknown>();
        const recorded = this.journal.getNode(this.host.runId, siteId, ordinal);
        if (recorded !== undefined) {
            if (recorded.inputHash !== hash) {
                const err = hashMismatch(instance, recorded.inputHash, hash);
                this.host.failRun(err);
                return Promise.reject(err);
            }
            const seq = recorded.actorSeq ?? 0;
            if (recorded.status === "running") {
                actor.pendingRecorded.set(seq, () => {
                    actor.imported?.reconcileRecorded(seq, recorded.inputHash, this.host.wasLiveBeforeResume(instance));
                    if (this.host.invalidatesImportedAsk(instance))
                        actor.imported?.invalidate();
                    const controlState = this.host.resumeAskControlState(instance);
                    this.admitLive(recoverInstanceAttempt(instance, controlState), actor, seq, admittedInstructions, hash, spec, deferred, controlState?.paused === true, controlState?.supplement, controlState?.attachments ?? admittedAttachments);
                });
            }
            else {
                actor.pendingRecorded.set(seq, () => {
                    actor.imported?.reconcileRecorded(seq, recorded.inputHash, this.host.wasLiveBeforeResume(instance));
                    releaseCachedAsk(this.host, instance, recorded, deferred);
                });
            }
            this.drainAdmission(actor);
            return deferred.promise;
        }
        actor.pendingLive.push(() => {
            const seq = actor.nextAdmitSeq++;
            if (settleImportedAsk({ instance, actor, seq, hash, deferred, host: this.host }))
                return;
            this.admitLive(instance, actor, seq, admittedInstructions, hash, spec, deferred, false, undefined, admittedAttachments);
        });
        this.drainAdmission(actor);
        this.pumpAll();
        return deferred.promise;
    }
    private admitLive(instance: InstanceRef, actor: Actor, seq: number, instructions: string, hash: string, spec: AskSpec, deferred: Deferred<unknown>, paused = false, supplement?: string, attachments?: WorkflowImageRef[]): void {
        const effectiveInstructions = applyTaskSupplement(instructions, supplement);
        const node: AskNode = {
            instance,
            actor,
            actorSeq: seq,
            originalInstructions: instructions,
            instructions: effectiveInstructions,
            ...(supplement === undefined ? {} : { supplement }),
            ...(attachments === undefined ? {} : { attachments }),
            hash,
            spec,
            deferred,
            repairsRemaining: REPAIR_ATTEMPTS,
            nudgesRemaining: NUDGE_ATTEMPTS,
            settled: false,
            dispatched: false,
            ...(paused ? { paused: true } : {}),
        };
        this.liveNodes.set(refToString(instance), node);
        this.journal.putNode({
            runId: this.host.runId,
            siteId: instance.siteId,
            ordinal: instance.ordinal,
            kind: "ask",
            actorSiteId: actor.ref.siteId,
            actorOrdinal: actor.ref.ordinal,
            actorSeq: seq,
            inputHash: hash,
            status: "running",
        });
        if (paused)
            actor.paused = node;
        else
            actor.liveQueue.push(node);
        const instructionsHead = headOfInstructions(instructions);
        this.host.record({
            type: "node-queued",
            instance,
            kind: "ask",
            actor: actor.ref,
            actorSeq: seq,
            ...(instructionsHead === undefined ? {} : { instructionsHead }),
        });
        if (paused)
            this.host.record({ type: "node-paused", instance });
    }
    submitAttempted(instance: InstanceRef, payload: unknown): void {
        handleSubmitAttempted(this.submitSeam, instance, payload);
    }
    turnEnded(instance: InstanceRef, finalText: string): void {
        handleTurnEnded(this.submitSeam, instance, finalText);
    }
    noteStats(instance: InstanceRef, stats: AskStats): void {
        const key = refToString(instance);
        const node = this.liveNodes.get(key);
        if (node !== undefined) {
            if (node.paused || (node.instance.attempt ?? 1) !== (instance.attempt ?? 1))
                return;
            node.lastStats = stats;
            return;
        }
        const settledAttempt = this.settledAttempts.get(key);
        if (settledAttempt !== undefined && settledAttempt !== (instance.attempt ?? 1))
            return;
        const recorded = this.journal.getNode(this.host.runId, instance.siteId, instance.ordinal);
        if (recorded === undefined)
            return;
        this.journal.putNode({ ...recorded, stats });
    }
    failed(instance: InstanceRef, error: WorkflowError): void {
        const node = this.currentAttempt(instance);
        if (node === undefined || node.settled || node.paused)
            return;
        this.settleFailed(node, error);
    }
    isLive(instance: InstanceRef): boolean {
        const node = this.currentAttempt(instance);
        return node !== undefined && !node.settled && !node.paused;
    }
    liveActorName(instance: InstanceRef): string | undefined {
        const node = this.currentAttempt(instance);
        return node === undefined || node.settled || node.paused ? undefined : node.actor.persona.name;
    }
    abortInFlight(error: WorkflowError, emitCancelled: boolean): void {
        for (const node of this.liveNodes.values()) {
            if (node.settled)
                continue;
            node.settled = true;
            if (node.dispatched)
                this.host.driver.cancelAsk(node.instance);
            if (emitCancelled) {
                this.host.record({ type: "node-settled", instance: node.instance, outcome: "cancelled" });
            }
            node.deferred.reject(error);
        }
        this.liveNodes.clear();
        this.activeAsks = 0;
        for (const actor of this.actorOrder)
            actor.paused = undefined;
    }
    pauseAsk(instance: InstanceRef): boolean {
        const node = this.currentAttempt(instance);
        if (node === undefined || node.paused || this.host.isRunSettled())
            return false;
        node.paused = true;
        node.lastAdmission = undefined;
        if (node.dispatched)
            this.host.driver.cancelAsk(node.instance);
        if (node.actor.current === node) {
            node.actor.current = undefined;
            this.activeAsks--;
        }
        else {
            node.actor.liveQueue = node.actor.liveQueue.filter((queued) => queued !== node);
        }
        node.actor.paused = node;
        this.host.record({ type: "node-paused", instance: node.instance });
        this.pumpAll();
        return true;
    }
    retryAsk(instance: InstanceRef, supplement?: string, attachments?: WorkflowImageRef[]): boolean {
        const node = this.currentAttempt(instance);
        if (node === undefined || !node.paused || this.host.isRunSettled())
            return false;
        const revision = supplement?.trim();
        if (revision) {
            node.supplement =
                node.supplement === undefined ? revision : `${node.supplement}\n\n${revision}`;
        }
        if (attachments?.length)
            node.attachments = [...(node.attachments ?? []), ...attachments];
        node.instructions = applyTaskSupplement(node.originalInstructions, node.supplement);
        node.instance = { siteId: instance.siteId, ordinal: instance.ordinal, attempt: (node.instance.attempt ?? 1) + 1, };
        node.paused = false;
        node.dispatched = false;
        node.lastAdmission = undefined;
        node.repairsRemaining = REPAIR_ATTEMPTS;
        node.nudgesRemaining = NUDGE_ATTEMPTS;
        node.actor.paused = undefined;
        node.actor.liveQueue.unshift(node);
        this.host.record({
            type: "node-retried",
            instance: node.instance,
            ...(node.supplement === undefined ? {} : { supplement: node.supplement }),
            ...(node.attachments === undefined ? {} : { attachments: node.attachments }),
        });
        this.pumpActor(node.actor);
        return true;
    }
    private currentAttempt(instance: InstanceRef): AskNode | undefined {
        const node = this.liveNodes.get(refToString(instance));
        return node !== undefined && (node.instance.attempt ?? 1) === (instance.attempt ?? 1)
            ? node
            : undefined;
    }
    private drainAdmission(actor: Actor): void {
        let progressed = true;
        while (progressed) {
            progressed = false;
            const release = actor.pendingRecorded.get(actor.nextAdmitSeq);
            if (release !== undefined) {
                actor.pendingRecorded.delete(actor.nextAdmitSeq);
                actor.nextAdmitSeq++;
                release();
                progressed = true;
                continue;
            }
            if (actor.nextAdmitSeq >= actor.recordedCount && actor.pendingLive.length > 0) {
                const admit = actor.pendingLive.shift()!;
                admit();
                progressed = true;
            }
        }
        this.pumpActor(actor);
    }
    private pumpAll(): void {
        for (const actor of this.actorOrder)
            this.pumpActor(actor);
    }
    private pumpActor(actor: Actor): void {
        if (this.host.isRunSettled())
            return;
        if (actor.paused !== undefined || actor.current !== undefined ||
            actor.liveQueue.length === 0 || this.activeAsks >= this.host.caps.maxConcurrency) {
            observeActorAdmission(this.host, actor, this.activeAsks);
            return;
        }
        const node = actor.liveQueue.shift()!;
        actor.current = node;
        this.activeAsks++;
        void dispatchAsk(this.dispatchSeam, node);
        clearActorAdmission(this.host, node);
        observeActorAdmission(this.host, actor, this.activeAsks);
    }
    private settleOk(node: AskNode, artifact: unknown): void {
        if (node.settled)
            return;
        node.settled = true;
        this.journal.putNode(nodeRecordFor(this.host, node, { status: "completed", result: artifact }));
        this.host.record({ type: "node-settled", instance: node.instance, outcome: "ok" });
        this.finishLiveNode(node);
        node.deferred.resolve(artifact);
    }
    private settleFailed(node: AskNode, error: WorkflowError): void {
        if (node.settled)
            return;
        node.settled = true;
        this.journal.putNode(nodeRecordFor(this.host, node, { status: "failed", error: error.toJSON() }));
        this.host.record({ type: "node-settled", instance: node.instance, outcome: "failed", error: error.toJSON(), });
        this.finishLiveNode(node);
        node.deferred.reject(error);
    }
    private finishLiveNode(node: AskNode): void {
        this.settledAttempts.set(refToString(node.instance), node.instance.attempt ?? 1);
        this.liveNodes.delete(refToString(node.instance));
        if (node.actor.current === node) {
            node.actor.current = undefined;
            this.activeAsks--;
        }
        this.pumpAll();
    }
}
