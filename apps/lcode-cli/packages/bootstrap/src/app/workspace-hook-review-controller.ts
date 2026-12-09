import { respondToWorkspaceHookReview } from "./workspace-hook-review-response.js";
import { SessionEventType, type WorkspaceHookBundleSnapshot } from "@lcode/contracts";
import { WorkspaceHookReviewFlowRegistry, createWorkspaceHookTrustRecords, type WorkspaceHookReviewFlow, type WorkspaceHookReviewTarget, type WorkspaceHookRuntimeAdmissionPort, type WorkspaceHookSnapshotEvaluation, type WorkspaceHookTrustCoordinator } from "@lcode/core";
import type { WorkspaceHookReviewDecision, WorkspaceHookReviewRequestPayload, WorkspaceHookTrustRevokeTarget } from "@lcode/shared/lcode-protocol-v4";
import type { WorkspaceHookReviewCommandResult, WorkspaceHookReviewControllerOptions, WorkspaceHookReviewHostPort, WorkspaceHookReviewMutationPort, WorkspaceHookTrustStoreMutationPort } from "./workspace-hook-review-types.js";
import { buildWorkspaceHookReviewRequest, resolveWorkspaceHookReviewDigests, toWorkspaceHookReviewTarget } from "./workspace-hook-review-request.js";
import { WorkspaceHookReviewTelemetry } from "./workspace-hook-review-telemetry.js";
import { superviseWorkspaceHookReviewFlow } from "./workspace-hook-review-supervisor.js";
import { applyWorkspaceHookRevoke } from "./workspace-hook-review-revoke.js";
import { toggleWorkspaceHookReviewItem } from "./workspace-hook-review-toggle.js";
export type * from "./workspace-hook-review-types.js";
export class WorkspaceHookReviewController {
    private readonly admission: WorkspaceHookRuntimeAdmissionPort;
    private readonly appVersion?: string;
    private readonly coordinator: WorkspaceHookTrustCoordinator;
    private readonly host: WorkspaceHookReviewHostPort;
    private readonly telemetry: WorkspaceHookReviewTelemetry;
    private readonly mutation: WorkspaceHookReviewMutationPort;
    private readonly sessionId: string;
    private readonly store: Promise<WorkspaceHookTrustStoreMutationPort>;
    private readonly now: () => number;
    private readonly createId: () => string;
    private readonly registry = new WorkspaceHookReviewFlowRegistry();
    private readonly supervisedFlows = new WeakMap<WorkspaceHookReviewFlow, Promise<void>>();
    private reviewFlowId?: string;
    private generation = 0;
    private mutationQueue: Promise<unknown> = Promise.resolve();
    constructor(options: WorkspaceHookReviewControllerOptions) {
        this.admission = options.admission;
        this.appVersion = options.appVersion;
        this.coordinator = options.coordinator;
        this.host = options.host;
        this.telemetry = new WorkspaceHookReviewTelemetry(this.admission, options.logger);
        this.mutation = options.mutation;
        this.sessionId = options.sessionId;
        this.store = options.store;
        this.now = options.now ?? Date.now;
        this.createId = options.createId ?? (() => crypto.randomUUID());
    }
    private superviseFlow(flow: WorkspaceHookReviewFlow): Promise<void> {
        const existing = this.supervisedFlows.get(flow);
        if (existing)
            return existing;
        const supervision = superviseWorkspaceHookReviewFlow({
            flow,
            host: this.host,
            registry: this.registry,
            sessionId: this.sessionId,
            telemetry: this.telemetry,
        });
        this.supervisedFlows.set(flow, supervision);
        return supervision;
    }
    async requestReview(target: { workspaceIdentity: string; bundleDigest: string; }): Promise<WorkspaceHookReviewCommandResult> {
        const snapshot = this.admission.getCurrentSnapshot();
        if (target.workspaceIdentity !== snapshot.workspaceIdentity ||
            target.bundleDigest !== snapshot.bundleDigest) {
            return { accepted: false, reasonCode: "workspace_hooks_snapshot_mismatch" as const, };
        }
        const evaluation = this.coordinator.evaluateSnapshot({ snapshot });
        const hasPending = evaluation.items.some((item) => item.admissionClass === "pending");
        if (!hasPending) {
            if (evaluation.items.some((item) => item.trustState === "blocked_policy")) {
                return { accepted: false, reasonCode: "workspace_hooks_blocked_by_policy" as const, };
            }
            if (evaluation.storeStatus === "corrupt") {
                return { accepted: false, reasonCode: "workspace_hooks_trust_store_corrupt" as const, };
            }
            return { accepted: true, reviewItemIds: [] };
        }
        const flow = await this.openOrReuseFlow(snapshot, evaluation);
        void this.superviseFlow(flow).catch(() => undefined);
        return { accepted: true, reviewItemIds: [] };
    }
    respond(target: WorkspaceHookReviewTarget, decision: WorkspaceHookReviewDecision): Promise<WorkspaceHookReviewCommandResult> {
        return this.enqueueMutation(() => respondToWorkspaceHookReview({
            admission: this.admission,
            coordinator: this.coordinator,
            host: this.host,
            registry: this.registry,
            telemetry: this.telemetry,
            sessionId: this.sessionId,
            applyPersistentTrust: (ids) => this.applyPersistentTrust(ids),
            emitAdmissionUpdatedAfterMutation: () => this.emitAdmissionUpdatedAfterMutation(),
            refreshPendingFlow: (snapshot) => this.refreshPendingFlow(snapshot),
        }, target, decision));
    }
    toggle(target: WorkspaceHookReviewTarget, reviewItemId: string, enabled: boolean): Promise<WorkspaceHookReviewCommandResult & { request?: WorkspaceHookReviewRequestPayload; }> {
        return this.enqueueMutation(() => toggleWorkspaceHookReviewItem({
            admission: this.admission,
            mutation: this.mutation,
            host: this.host,
            registry: this.registry,
            telemetry: this.telemetry,
            emitAdmissionUpdatedAfterMutation: () => this.emitAdmissionUpdatedAfterMutation(),
            refreshPendingFlow: (snapshot) => this.refreshPendingFlow(snapshot),
        }, target, reviewItemId, enabled));
    }
    revoke(target: WorkspaceHookReviewTarget, reviewItemIds: readonly string[]): Promise<WorkspaceHookReviewCommandResult> {
        return this.enqueueMutation(async () => {
            const validation = this.registry.validate(target, { action: "trust_selected", reviewItemIds: [...reviewItemIds], });
            if (!validation.accepted)
                return validation;
            const snapshot = this.admission.getCurrentSnapshot();
            const result = await applyWorkspaceHookRevoke({
                coordinator: this.coordinator,
                digests: resolveWorkspaceHookReviewDigests(snapshot, validation.reviewItemIds),
                reviewItemIds: validation.reviewItemIds,
                snapshot,
                store: this.store,
            });
            if (result.accepted) {
                this.telemetry.revoked(snapshot.bundleDigest, validation.reviewItemIds.length);
                await this.refreshPendingFlow(snapshot);
                await this.emitAdmissionUpdatedAfterMutation();
            }
            return result;
        });
    }
    revokeCurrent(target: WorkspaceHookTrustRevokeTarget): Promise<WorkspaceHookReviewCommandResult> {
        return this.enqueueMutation(async () => {
            const snapshot = this.admission.getCurrentSnapshot();
            if (target.sessionId !== this.sessionId ||
                target.remoteSessionId !== this.host.remoteSessionId ||
                target.workspaceIdentity !== snapshot.workspaceIdentity ||
                target.bundleDigest !== snapshot.bundleDigest) {
                return { accepted: false, reasonCode: "workspace_hooks_snapshot_mismatch" as const, };
            }
            const digests = [...new Set(target.hookDeclarationDigests)];
            const entries = snapshot.hooks.filter((entry) => digests.includes(entry.hookDeclarationDigest));
            if (digests.length === 0 ||
                new Set(entries.map((entry) => entry.hookDeclarationDigest)).size !== digests.length) {
                return { accepted: false, reasonCode: "workspace_hooks_snapshot_mismatch" as const, };
            }
            const result = await applyWorkspaceHookRevoke({
                coordinator: this.coordinator,
                digests,
                reviewItemIds: entries.map((entry) => entry.reviewItemId),
                snapshot,
                store: this.store,
            });
            if (result.accepted) {
                this.telemetry.revoked(snapshot.bundleDigest, digests.length);
                await this.refreshPendingFlow(snapshot);
                await this.emitAdmissionUpdatedAfterMutation();
            }
            return result;
        });
    }
    private async refreshPendingFlow(snapshot: WorkspaceHookBundleSnapshot): Promise<WorkspaceHookReviewFlow | undefined> {
        const current = this.registry.getCurrentFlow(this.sessionId);
        if (!current || current.state.state !== "pending") {
            return await this.openReviewFlowForNewPendingItems(snapshot);
        }
        const target = toWorkspaceHookReviewTarget(current.request);
        const evaluation = this.coordinator.evaluateSnapshot({ snapshot });
        const replacement = this.buildRequest(snapshot, evaluation, { reviewFlowId: current.request.reviewFlowId, generation: current.request.generation + 1, });
        const nextFlow = this.registry.supersede(target, replacement);
        this.telemetry.superseded(replacement);
        this.generation = replacement.generation;
        await this.host.emit({
            type: SessionEventType.WorkspaceHookReviewSuperseded,
            payload: { interactionId: current.request.interactionId, supersededByInteractionId: replacement.interactionId, },
        });
        this.telemetry.requestCreated(replacement);
        await this.host.emit({ type: SessionEventType.WorkspaceHookReviewRequested, payload: { request: replacement }, });
        if (replacement.summary.pendingCount === 0) {
            this.registry.closeWithoutDecision(toWorkspaceHookReviewTarget(replacement));
            await this.host.emit({
                type: SessionEventType.WorkspaceHookReviewSettled,
                payload: { interactionId: replacement.interactionId, state: "resolved", },
            });
        }
        return nextFlow;
    }
    private async openReviewFlowForNewPendingItems(snapshot: WorkspaceHookBundleSnapshot): Promise<WorkspaceHookReviewFlow | undefined> {
        const evaluation = this.coordinator.evaluateSnapshot({ snapshot, });
        const hasPending = evaluation.items.some((item) => item.admissionClass === "pending");
        if (!hasPending)
            return undefined;
        const flow = await this.openOrReuseFlow(snapshot, evaluation);
        void this.superviseFlow(flow).catch(() => undefined);
        return flow;
    }
    private async openOrReuseFlow(snapshot: WorkspaceHookBundleSnapshot, evaluation: WorkspaceHookSnapshotEvaluation): Promise<WorkspaceHookReviewFlow> {
        const current = this.registry.getCurrentFlow(this.sessionId);
        if (current?.state.state === "pending" &&
            current.request.bundleDigest === snapshot.bundleDigest) {
            return current;
        }
        this.reviewFlowId ??= `workspace-hook-review:${this.createId()}`;
        const request = this.buildRequest(snapshot, evaluation, { reviewFlowId: this.reviewFlowId, generation: this.generation + 1, });
        this.generation = request.generation;
        const flow = this.registry.open(request);
        this.telemetry.requestCreated(request);
        await this.host.emit({ type: SessionEventType.WorkspaceHookReviewRequested, payload: { request }, });
        return flow;
    }
    private buildRequest(snapshot: WorkspaceHookBundleSnapshot, evaluation: WorkspaceHookSnapshotEvaluation, flow: { reviewFlowId: string; generation: number; }): WorkspaceHookReviewRequestPayload {
        return buildWorkspaceHookReviewRequest({
            snapshot,
            evaluation,
            ...flow,
            sessionId: this.sessionId,
            host: this.host,
            now: this.now,
            createId: this.createId,
        });
    }
    private async applyPersistentTrust(reviewItemIds: readonly string[]): Promise<{ grantedRecordCount?: number; }> {
        const snapshot = this.admission.getCurrentSnapshot();
        this.coordinator.assertPersistentTrustMutationAllowed(snapshot.workspaceIdentity);
        const records = createWorkspaceHookTrustRecords({
            snapshot,
            reviewItemIds,
            grantedAt: new Date(this.now()).toISOString(),
            ...(this.appVersion ? { appVersion: this.appVersion } : {}),
        });
        const file = await (await this.store).grant(records);
        this.coordinator.replacePersistentTrustRecords(file.records, { status: "ok", });
        return { grantedRecordCount: records.length };
    }
    private enqueueMutation<T>(operation: () => Promise<T>): Promise<T> {
        const result = this.mutationQueue.then(operation, operation);
        this.mutationQueue = result.then(() => undefined, () => undefined);
        return result;
    }
    private async emitAdmissionUpdatedAfterMutation(): Promise<void> {
        const snapshot = this.admission.getCurrentSnapshot();
        const evaluation = this.coordinator.evaluateSnapshot({ snapshot });
        const pendingCount = evaluation.items.filter((item) => item.configuredEnabled && item.admissionClass === "pending").length;
        await this.host.emit({
            type: SessionEventType.WorkspaceHookAdmissionUpdated,
            payload: {
                pendingCount,
                bundleDigest: snapshot.bundleDigest,
                ...(snapshot.workspaceIdentity ? { workspaceIdentity: snapshot.workspaceIdentity } : {}),
            },
        });
    }
}
