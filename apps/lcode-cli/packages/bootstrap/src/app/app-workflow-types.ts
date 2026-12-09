import type { ExpertWorkflowCommandResult, StartSavedWorkflowRunResult, AmendWorkflowRunSettingsInput, AmendWorkflowRunSettingsResult } from "@lcode/core";
import type { DynamicWorkflowRunArtifact, DynamicWorkflowRunArtifactBytes, DynamicWorkflowRunArtifactItem, DynamicWorkflowRunWorkspaceNode, DynamicWorkflowRunWorkspaceNodeResult, DynamicWorkflowRunEvent, DynamicWorkflowRunResumeResult, DynamicWorkflowRunProgressPayload, DynamicWorkflowRunSessionSummary, TraceContext, WorkflowEvent, WorkflowRunListItem } from "@lcode/contracts";
import type { SubmitPromptOptions } from "./app-options.js";
export interface LCodeAppWorkflow {
  listDynamicWorkflowRunEvents?(input: { runId: string; afterSequence?: number; limit?: number; }): Promise<DynamicWorkflowRunEvent[]>;
  resumeWorkflowRun?(input: { workId: string; name?: string; }): Promise<DynamicWorkflowRunResumeResult>;
  controlWorkflowAsk?(
    input: import("@lcode/contracts").DynamicWorkflowAskControlRequest,
  ): Promise<import("@lcode/contracts").DynamicWorkflowAskControlResult>;
  reviseWorkflowAsk?(
    input: import("@lcode/contracts").DynamicWorkflowAskRevisionRequest,
  ): Promise<import("@lcode/contracts").DynamicWorkflowAskRevisionResult>;
  startSavedWorkflow?(input: { name: string; scope?: "project" | "global"; args?: Record<string, unknown>; }): Promise<StartSavedWorkflowRunResult>;
  amendWorkflowRunSettings?(
    input: Omit<AmendWorkflowRunSettingsInput, "traceContext">,
  ): Promise<AmendWorkflowRunSettingsResult>;
  listDynamicWorkflowRuns?(input: { limit?: number }): Promise<DynamicWorkflowRunSessionSummary[]>;
  replayDynamicWorkflowRuns?(input: { excludeRunIds: ReadonlySet<string>; }): Promise<DynamicWorkflowRunProgressPayload[]>;
  listDynamicWorkflowRunArtifacts?(input: { runId: string; }): Promise<readonly DynamicWorkflowRunArtifact[] | undefined>;
  listDynamicWorkflowRunArtifactItems?(input: { runId: string; artifactId: string; afterSequence?: number; limit: number; }): Promise<readonly DynamicWorkflowRunArtifactItem[]>;
  readDynamicWorkflowRunArtifact?(input: { runId: string; artifactId: string; version: number; }): Promise<DynamicWorkflowRunArtifactBytes | undefined>;
  listDynamicWorkflowRunWorkspaceNodes?(input: { runId: string; }): Promise<readonly DynamicWorkflowRunWorkspaceNode[] | undefined>;
  readDynamicWorkflowRunNodeResult?(input: { runId: string; siteId: string; ordinal: number; maxBytes: number; }): Promise<DynamicWorkflowRunWorkspaceNodeResult | undefined>;
  expertWorkflowStatus(options?: { abortSignal?: AbortSignal; definitionId?: string; runId?: string; workflowKind?: string; }): Promise<ExpertWorkflowCommandResult>;
  workflowStatus?(options?: { abortSignal?: AbortSignal; definitionId?: string; runId?: string; workflowKind?: string; }): Promise<ExpertWorkflowCommandResult>;
  validateWorkflowScript?(input: { scriptPath: string }): Promise<ExpertWorkflowCommandResult>;
  runWorkflowScript?(
    input: { args?: unknown; resumeFromRunId?: string; scriptPath: string },
    options?: SubmitPromptOptions,
  ): Promise<ExpertWorkflowCommandResult>;
  resumeWorkflowScript?(
    input: { runId: string },
    options?: SubmitPromptOptions,
  ): Promise<ExpertWorkflowCommandResult>;
  scriptWorkflowStatus?(options?: { runId?: string }): Promise<ExpertWorkflowCommandResult>;
  listScriptWorkflows?(options?: { limit?: number }): Promise<ExpertWorkflowCommandResult>;
  retryWorkflow?(options?: {
    abortSignal?: AbortSignal;
    activityId?: string;
    definitionId?: string;
    nodeId?: string;
    onEvent?: SubmitPromptOptions["onEvent"];
    phase?: string;
    runId?: string;
    traceContext?: TraceContext;
    workflowKind?: string;
  }): Promise<ExpertWorkflowCommandResult>;
  listExpertWorkflows?(options?: { abortSignal?: AbortSignal; definitionId?: string; limit?: number; workflowKind?: string; }): Promise<WorkflowRunListItem[]>;
  listWorkflows?(options?: { abortSignal?: AbortSignal; definitionId?: string; limit?: number; workflowKind?: string; }): Promise<WorkflowRunListItem[]>;
  readExpertWorkflowEvents?(options: { abortSignal?: AbortSignal; limit?: number; runId: string; }): Promise<WorkflowEvent[]>;
  readWorkflowEvents?(options: { abortSignal?: AbortSignal; limit?: number; runId: string; }): Promise<WorkflowEvent[]>;
  resumeExpertWorkflow(options?: {
    abortSignal?: AbortSignal;
    definitionId?: string;
    onEvent?: SubmitPromptOptions["onEvent"];
    runId?: string;
    traceContext?: TraceContext;
    workflowKind?: string;
  }): Promise<ExpertWorkflowCommandResult>;
  resumeWorkflow?(options?: {
    abortSignal?: AbortSignal;
    definitionId?: string;
    onEvent?: SubmitPromptOptions["onEvent"];
    runId?: string;
    traceContext?: TraceContext;
    workflowKind?: string;
  }): Promise<ExpertWorkflowCommandResult>;
  stopExpertWorkflow(options?: { abortSignal?: AbortSignal; definitionId?: string; runId?: string; workflowKind?: string; }): Promise<ExpertWorkflowCommandResult>;
  stopWorkflow?(options?: { abortSignal?: AbortSignal; definitionId?: string; runId?: string; workflowKind?: string; }): Promise<ExpertWorkflowCommandResult>;
  runExpertWorkflowBackground?(
    input: { definitionId?: string; task: string; workflowKind?: string },
    options?: SubmitPromptOptions,
  ): Promise<ExpertWorkflowCommandResult>;
  runWorkflowBackground?(
    input: { definitionId?: string; task: string; workflowKind?: string },
    options?: SubmitPromptOptions,
  ): Promise<ExpertWorkflowCommandResult>;
  runExpertWorkflow(
    input: { definitionId?: string; task: string; workflowKind?: string },
    options?: SubmitPromptOptions,
  ): Promise<ExpertWorkflowCommandResult>;
  runWorkflow?(
    input: { definitionId?: string; task: string; workflowKind?: string },
    options?: SubmitPromptOptions,
  ): Promise<ExpertWorkflowCommandResult>;
}
