import type { DynamicWorkflowRunHealth, DynamicWorkflowRunPhaseView, DynamicWorkflowRunSubagentView } from "../dynamic-workflow-run-roster.port.js";
import type { ModelSelection } from "../../model/model.js";
import type { WorkflowTaskSnapshot } from "../workflow.port.js";
import type { DynamicWorkflowRunLifecycleStatus, DynamicWorkflowRunStopReason, DynamicWorkflowRunError, DynamicWorkflowRunSummary, DynamicWorkflowRunUsage, DynamicWorkflowRunActor, DynamicWorkflowRunLogEntry } from "./observation.js";
import type { DynamicWorkflowActorModelOverride } from "./commands.js";
import type { DynamicWorkflowRunPendingQuestion } from "./questions.js";
import type { DynamicWorkflowRunArtifact } from "./artifacts.js";
export type DynamicWorkflowRunSnapshot = Omit<WorkflowTaskSnapshot, "output"> & {
  output?: unknown;
  runStatus?: DynamicWorkflowRunLifecycleStatus;
  stopReason?: DynamicWorkflowRunStopReason;
  parentSessionId?: string;
  resumedFrom?: string;
  supersededBy?: string;
  maxConcurrency?: number;
  subagentModel?: string;
  subagentSelection?: ModelSelection;
  sessionSelection?: ModelSelection;
  actorModelOverrides?: DynamicWorkflowActorModelOverride[];
  scriptPath?: string;
  failure?: DynamicWorkflowRunError;
  reports?: readonly unknown[];
  pendingQuestions?: readonly DynamicWorkflowRunPendingQuestion[];
  artifacts?: readonly DynamicWorkflowRunArtifact[];
};
export interface DynamicWorkflowRunDetail extends DynamicWorkflowRunSummary {
  usage: DynamicWorkflowRunUsage;
  maxConcurrency?: number;
  subagentModel?: string;
  scriptPath?: string;
  actors: DynamicWorkflowRunActor[];
  logTail: DynamicWorkflowRunLogEntry[];
  phases?: DynamicWorkflowRunPhaseView[];
  subagents: DynamicWorkflowRunSubagentView[];
  health: DynamicWorkflowRunHealth;
  result?: unknown;
  error?: DynamicWorkflowRunError;
  pendingQuestions?: readonly DynamicWorkflowRunPendingQuestion[];
  artifacts?: readonly DynamicWorkflowRunArtifact[];
}
export interface DynamicWorkflowRunSessionSummary {
  runId: string;
  toolCallId?: string;
  label?: string;
  updatedAt?: number;
  status: "completed" | "errored" | "pending" | "running" | "stopped";
  stopReason?: DynamicWorkflowRunStopReason;
  resumedFrom?: string;
  supersededBy?: string;
  failureCode?: string;
  failureMessage?: string;
  resumable: boolean;
}
