import type { ProductProjectionState } from "./product-projection-state.js";
import type { SessionEvent, DynamicWorkflowRunProgressPayload } from "@lcode/contracts";
import { type ConversationDelta, type WorkflowRunProgressEnvelope, reduceWorkflowRunsState } from "@lcode/shared/lcode-protocol-v4";
import { trackWorkflowProjectionBytes } from "./conversation-topic-workflow-bytes.js";
type DynamicWorkflowRunProgressHost = Pick<ProductProjectionState, "snapshot">;
export function onDynamicWorkflowRunProgress(host: DynamicWorkflowRunProgressHost, event: SessionEvent): ConversationDelta[] {
    const envelope: WorkflowRunProgressEnvelope = event.payload as DynamicWorkflowRunProgressPayload;
    const workflowRuns = reduceWorkflowRunsState(host.snapshot.workflowRuns, envelope);
    if (workflowRuns === null)
        return [];
    trackWorkflowProjectionBytes(workflowRuns, host.snapshot.workflowRuns);
    return [{ op: "state.updated", patch: { workflowRuns } }];
}
