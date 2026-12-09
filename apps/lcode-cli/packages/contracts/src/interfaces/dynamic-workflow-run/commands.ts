import type { ModelSelection } from "../../model/model.js";
import type { SessionId, ToolCallId } from "../shared.js";
import type { TraceContext } from "../../tracing/tracer.js";
export interface DynamicWorkflowRunSubmitRequest {
  scriptText: string;
  cwd: string;
  name?: string;
  args?: Record<string, unknown>;
  parentSessionId?: SessionId | string;
  toolCallId?: ToolCallId | string;
  launchInputId?: string;
  phaseNames?: string[];
  maxConcurrency?: number;
  subagentModel?: ModelSelection;
  actorModelOverrides?: DynamicWorkflowActorModelOverride[];
  scriptPath?: string;
  phaseAlongside?: number[][];
  trace: TraceContext;
}
export interface DynamicWorkflowRunSubmitOptions { signal?: AbortSignal; }
export type DynamicWorkflowRunSubmitResult = { ok: true; runId: string };
export interface DynamicWorkflowAskControlRequest {
  runId: string;
  siteId: string;
  ordinal: number;
  attempt: number;
  action: "stop" | "retry";
  supplement?: string;
  attachments?: Array<{ ref: string; fileName: string; mime: string; bytes: number; previewRef?: string; }>;
}
export interface DynamicWorkflowActorModelOverride { siteId?: string; name?: string; ordinal?: number; selection: ModelSelection; }
export type DynamicWorkflowAskControlResult = | { ok: true } | { ok: false; reason: "not_found" | "not_running" | "not_ready" | "not_active" };
export interface DynamicWorkflowAskRevisionRequest {
  runId: string;
  siteId: string;
  ordinal: number;
  supplement?: string;
  attachments?: Array<{ ref: string; fileName: string; mime: string; bytes: number; previewRef?: string; }>;
}
export type DynamicWorkflowAskRevisionResult =
  | { ok: true; runId: string; invalidatedSites: string[] }
  | { ok: false; reason: "not_found" | "not_completed" | "still_running" | "missing_boundaries" | "not_ready"; };
export interface DynamicWorkflowRunAmendRequest {
  scriptText: string;
  cwd: string;
  predecessorRunId: string;
  name?: string;
  parentSessionId?: SessionId | string;
  toolCallId?: ToolCallId | string;
  phaseNames?: string[];
  maxConcurrency?: number;
  subagentModel?: ModelSelection;
  sessionModelSelection?: ModelSelection;
  actorModelOverrides?: DynamicWorkflowActorModelOverride[];
  scriptPath?: string;
  phaseAlongside?: number[][];
  inheritArgs?: true;
  trace: TraceContext;
}
export type DynamicWorkflowRunAmendRefusalReason = | "run_not_found" | "missing_boundaries";
export type DynamicWorkflowRunAmendResult =
  | { ok: true; runId: string; supersededRunId?: string; }
  | { ok: false; reason: DynamicWorkflowRunAmendRefusalReason };
export type DynamicWorkflowRunCancelInitiator = "user" | "model" | { superseded: string };
export interface DynamicWorkflowRunWaitOptions { signal?: AbortSignal; }
export type DynamicWorkflowRunResumeErrorReason =
  | "not_found"
  | "not_resumable"
  | "superseded"
  | "already_running"
  | "script_missing"
  | "script_mismatch"
  | "compile_failed";
export type DynamicWorkflowRunResumeResult =
  | { ok: true; runId: string; toolCallId?: string }
  | { ok: false; reason: DynamicWorkflowRunResumeErrorReason; message?: string };
