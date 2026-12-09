import type { WorkflowLaunchMeta, WorkflowSettingsAmendMeta } from "@lcode/shared/lcode-protocol-v4";
import type { WorkflowCausalityGraphData } from "@/components/workflow-graph/types.js";
import type { WorkflowRunCardSummary } from "@/ToolCallBlocks/fileSummaryTypes.js";
import { readWorkflowName } from "@/ToolCallBlocks/renderers/createWorkflowInput.js";
import type { AssistantWorkRow } from "@/v4/conversationTurnFlowItems.js";
export interface WorkflowTurnDigest {
  key: string;
  toolCallId: string;
  runId: string;
  name: string | undefined;
  graph: WorkflowCausalityGraphData | undefined;
  summary: WorkflowRunCardSummary | undefined;
  settings?: { amend: WorkflowSettingsAmendMeta; at?: number };
}
interface WorkflowTurnDigestSource { workflowLaunch?: WorkflowLaunchMeta; assistantWorkRows: readonly AssistantWorkRow[]; startedAt?: number; }
interface WorkflowTurnDigestJoin {
  byToolCallId?: ReadonlyMap<string, WorkflowRunCardSummary>;
  byRunId?: ReadonlyMap<string, WorkflowRunCardSummary>;
  graphByToolCallId?: ReadonlyMap<string, WorkflowCausalityGraphData>;
}
export function resolveWorkflowTurnDigests(
  unit: WorkflowTurnDigestSource,
  join: WorkflowTurnDigestJoin,
): WorkflowTurnDigest[] {
  const digests: WorkflowTurnDigest[] = [];
  const seen = new Set<string>();
  const graphOf = (originToolCallId: string | undefined) =>
    originToolCallId === undefined ? undefined : join.graphByToolCallId?.get(originToolCallId);
  const launch = unit.workflowLaunch;
  if (launch !== undefined) {
    seen.add(launch.runId);
    digests.push({
      graph: graphOf(launch.toolCallId),
      key: `launch:${launch.toolCallId}`,
      name: launch.name,
      runId: launch.runId,
      summary: join.byRunId?.get(launch.runId),
      toolCallId: launch.toolCallId,
      ...(launch.amend === undefined
        ? {}
        : {
            settings: { amend: launch.amend, ...(unit.startedAt === undefined ? {} : { at: unit.startedAt }), },
          }),
    });
  }
  for (const row of unit.assistantWorkRows) {
    if (row.kind !== "toolCall") continue;
    const created = join.byToolCallId?.get(row.toolCallId);
    if (created !== undefined) {
      if (seen.has(created.runId)) continue;
      seen.add(created.runId);
      digests.push({
        graph: graphOf(row.toolCallId),
        key: `${row.rowId}:${row.toolCallId}`,
        name: readWorkflowName(row.input),
        runId: created.runId,
        summary: created,
        toolCallId: row.toolCallId,
      });
      continue;
    }
    if (row.display?.kind !== "resume_workflow_run") continue;
    const runId = row.display.runId;
    if (seen.has(runId)) continue;
    seen.add(runId);
    const resumed = join.byRunId?.get(runId);
    digests.push({
      graph: graphOf(resumed?.toolCallId),
      key: `${row.rowId}:${row.toolCallId}`,
      name: undefined,
      runId,
      summary: resumed,
      toolCallId: row.toolCallId,
    });
  }
  return digests;
}
