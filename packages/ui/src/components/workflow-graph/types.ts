import type { ToolCallCreateWorkflowCausalityGraph } from "@lcode/shared/lcode-protocol-v4";
export type WorkflowCausalityGraphData = ToolCallCreateWorkflowCausalityGraph;
export type WorkflowStepData = WorkflowCausalityGraphData["steps"][number];
export type WorkflowLaneData = WorkflowCausalityGraphData["lanes"][number];
export type WorkflowParticipantData = WorkflowCausalityGraphData["participants"][number];
export type WorkflowHandoffData = WorkflowCausalityGraphData["handoffs"][number];
export type WorkflowPhaseData = NonNullable<WorkflowCausalityGraphData["phases"]>[number];
export type WorkflowPhaseEdgeData = NonNullable<WorkflowCausalityGraphData["phaseEdges"]>[number];
export type StepRunStatus = "pending" | "running" | "done" | "failed" | "cancelled";
export type StepStatusTable = Partial<Record<string, StepRunStatus>>;
export type WorkflowGraphSelectionKind = "participant" | "phase" | "sink";
export interface WorkflowCausalityGraphSelection { id: string; kind: WorkflowGraphSelectionKind; line?: number; }
export const WORKSPACE_LANE_ID = "workspace";
export const UNKNOWN_LANE_ID = "unknown";
export const SINK_NODE_ID = "sink";
export const UNPHASED_PHASE_ID = "unphased";
export const IMPLICIT_PHASE_ID = "workflow";
export type LaneClass = "agent" | "workspace" | "unresolved";
export function laneClassOf(laneId: string): LaneClass {
  if (laneId === WORKSPACE_LANE_ID) return "workspace";
  if (laneId === UNKNOWN_LANE_ID) return "unresolved";
  return "agent";
}
export function isSyntheticLaneId(id: string): boolean {
  return id === WORKSPACE_LANE_ID || id === UNKNOWN_LANE_ID;
}
