import { SessionEventType, type WorkspaceHookBundleSnapshot } from "@lcode/contracts";
import { WorkspaceHookReviewFlowRegistry, type WorkspaceHookReviewFlow, type WorkspaceHookReviewTarget, type WorkspaceHookRuntimeAdmissionPort, type WorkspaceHookTrustCoordinator } from "@lcode/core";
import type { WorkspaceHookReviewDecision } from "@lcode/shared/lcode-protocol-v4";
import type { WorkspaceHookReviewCommandResult, WorkspaceHookReviewHostPort } from "./workspace-hook-review-types.js";
import { WorkspaceHookReviewTelemetry } from "./workspace-hook-review-telemetry.js";
interface WorkspaceHookReviewResponseContext {
    admission: WorkspaceHookRuntimeAdmissionPort;
    coordinator: WorkspaceHookTrustCoordinator;
    host: WorkspaceHookReviewHostPort;
    registry: WorkspaceHookReviewFlowRegistry;
    telemetry: WorkspaceHookReviewTelemetry;
    sessionId: string;
    applyPersistentTrust(reviewItemIds: readonly string[]): Promise<{ grantedRecordCount?: number; }>;
    emitAdmissionUpdatedAfterMutation(): Promise<void>;
    refreshPendingFlow(snapshot: WorkspaceHookBundleSnapshot): Promise<WorkspaceHookReviewFlow | undefined>;
}
export async function respondToWorkspaceHookReview(context: WorkspaceHookReviewResponseContext, target: WorkspaceHookReviewTarget, decision: WorkspaceHookReviewDecision): Promise<WorkspaceHookReviewCommandResult> {
    const validation = context.registry.validate(target, decision);
    if (!validation.accepted) {
        context.telemetry.responseRejected(target, validation.reasonCode);
        return validation;
    }
    const flow = context.registry.getCurrentFlow(context.sessionId);
    if (!flow) {
        return { accepted: false, reasonCode: "workspace_hooks_review_superseded" as const, };
    }
    const snapshot = context.admission.getCurrentSnapshot();
    if (target.workspaceIdentity !== snapshot.workspaceIdentity ||
        target.bundleDigest !== snapshot.bundleDigest) {
        context.telemetry.responseRejected(target, "workspace_hooks_snapshot_mismatch");
        return { accepted: false, reasonCode: "workspace_hooks_snapshot_mismatch" as const, };
    }
    if (!context.coordinator.canMutatePersistentTrust(snapshot.workspaceIdentity)) {
        context.telemetry.responseRejected(target, "workspace_hooks_blocked_by_policy");
        return { accepted: false, reasonCode: "workspace_hooks_blocked_by_policy" as const, };
    }
    let applied: { grantedRecordCount?: number; };
    try {
        applied = await context.applyPersistentTrust(validation.reviewItemIds);
    }
    catch (error) {
        context.telemetry.trustStoreFailure(target.bundleDigest, error instanceof Error ? error.message : String(error));
        return { accepted: false, reasonCode: "workspace_hooks_trust_store_corrupt" as const, };
    }
    context.telemetry.decisionAccepted(target, decision, {
        ...(applied.grantedRecordCount === undefined
            ? {}
            : { grantedRecordCount: applied.grantedRecordCount }),
        requestEnabledCount: flow.request.items.filter((item) => item.configuredEnabled).length,
    });
    const resolved = context.registry.resolve(target, decision);
    if (!resolved.accepted) {
        context.telemetry.responseRejected(target, resolved.reasonCode);
    }
    await context.host.emit({ type: SessionEventType.WorkspaceHookReviewSettled, payload: { interactionId: target.interactionId, state: "resolved" }, });
    await context.emitAdmissionUpdatedAfterMutation();
    await context.refreshPendingFlow(snapshot);
    return resolved.accepted
        ? resolved
        : { accepted: true as const, reviewItemIds: [...validation.reviewItemIds], };
}
