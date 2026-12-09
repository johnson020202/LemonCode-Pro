import type { BackgroundBashOutputResult } from "@lcode/shared";
import type { AgentRuntime, ResumeSessionResult, TurnResult, WorkspaceCheckpointSummary, WorkspaceForkResult, WorkspaceGenerateTextInput } from "@lcode/core";
import type { LCodeModelOption } from "@lcode/shared";
import type { BackgroundTaskCancelResult, CollaborationMode, GoalStatus, InputHistoryEntry, InputHistoryKind, McpServerStatus, ModelSelection, PluginLoadOutcome, PluginReferenceCatalog, SessionGoal, SessionId, SkillLoadOutcome, ToolArtifactReadResult, TodoItem, TraceContext, TurnSteerResult, TurnInputIntentMetadata, ModelUsage, ModelToolCall, SupportedLocale, UiLocale, UiThemePreference } from "@lcode/contracts";
import type { SessionTranscriptMessage } from "../session-transcript.js";
import type { WorkspaceHookReviewCommandResult } from "./workspace-hook-review-controller.js";
import type { RespondWorkspaceHookReviewInput, ToggleWorkspaceHookReviewItemInput, RevokeWorkspaceHookTrustInput, SubmitPromptOptions, SteerTurnOptions, SendInputOptions, PromptInput, SendInputResult, ResumeOptions, LCodePluginSetResult, LCodePluginUninstallResult, SetLocaleResult } from "./app-options.js";
import type { LCodeAppWorkflow } from "./app-workflow-types.js";
export type { WorkspaceHookReviewHostContext, RespondWorkspaceHookReviewInput, ToggleWorkspaceHookReviewItemInput, RevokeWorkspaceHookTrustInput, LCodeAppRuntimeConfigInput, LCodeAppOptions, SubmitPromptOptionsBase, SubmitPromptOptions, PrepareUserExecutionBoundary, SteerTurnOptions, SendInputOptions, UserPromptInput, PromptInput, SendInputResult, ResumeOptions, LCodePluginSetResult, LCodePluginUninstallResult, SetLocaleResult, ResolveLatestSessionOptions, RunLCodeProtocolAgentOptions, ListLCodeSessionsOptions } from "./app-options.js";
export type { LCodeModelOption } from "@lcode/shared";
export type { WorkflowAgentRunner } from "@lcode/core";
export interface LCodeApp extends LCodeAppWorkflow {
  readonly sessionId: SessionId;
  readonly traceId: string;
  readonly runtime: AgentRuntime;
  respondWorkspaceHookReview(
    input: RespondWorkspaceHookReviewInput,
  ): Promise<WorkspaceHookReviewCommandResult>;
  toggleWorkspaceHookReviewItem(
    input: ToggleWorkspaceHookReviewItemInput,
  ): Promise<WorkspaceHookReviewCommandResult & { request?: unknown }>;
  revokeWorkspaceHookTrust(
    input: RevokeWorkspaceHookTrustInput,
  ): Promise<WorkspaceHookReviewCommandResult>;
  requestWorkspaceHookReview(input: { workspaceIdentity: string; bundleDigest: string; }): Promise<WorkspaceHookReviewCommandResult>;
  reloadWorkspaceHookTrust(): Promise<void>;
  close?(): Promise<void>;
  getMode(): CollaborationMode;
  getModel(): string;
  getCurrentModelOption?(): LCodeModelOption | undefined;
  getModelOption?(selection: ModelSelection): LCodeModelOption | undefined;
  getLocale(): SupportedLocale;
  getTheme(): UiThemePreference;
  getDefaultThoughtLevel(): string | undefined;
  getThoughtLevel(): string | undefined;
  loadSessionTranscript(): Promise<SessionTranscriptMessage[]>;
  readSubagents(input?: { endedCursor?: string; endedLimit?: number; }): Promise<import("@lcode/shared").LCodeSessionSubagentsResult>;
  readSubagentTranscript(
    childSessionId: string,
  ): Promise<import("./subagent-observation.js").SubagentTranscriptSnapshot>;
  readTodos(): Promise<TodoItem[]>;
  readTarget(): Promise<SessionGoal | null>;
  setCustomSessionTitle(input: { title: string; traceContext?: TraceContext }): Promise<void>;
  readToolResultArtifact(uri: string): Promise<ToolArtifactReadResult>;
  writePromptAttachment(input: { fileName: string; mime: string; bytes: Uint8Array; }): Promise<{ ref: string }>;
  readPromptAttachment(input: { ref: string; mime: string; maxBytes: number; messageId?: string; attachmentIndex?: number; }): Promise<{ bytes: Uint8Array; mediaType: string }>;
  statPromptAttachment?(input: { ref: string; mime: string; messageId?: string; attachmentIndex?: number; }): Promise<{ totalBytes: number; mediaType: string; mtimeMs?: number }>;
  resolvePromptAttachmentPreviewSource(input: { ref: string; mime: string; messageId?: string; attachmentIndex?: number; }): Promise<{ kind: "local_path"; path: string; mediaType: string } | { kind: "chunked" }>;
  setTarget(input: { objective: string; displayText?: string; status?: GoalStatus; tokenBudget?: number | null; intent?: TurnInputIntentMetadata; }): Promise<SessionGoal>;
  updateTargetStatus(status: GoalStatus): Promise<SessionGoal | null>;
  clearTarget(): Promise<boolean>;
  continueActiveTarget(options?: SubmitPromptOptions): Promise<TurnResult | null>;
  recordInputHistory(
    input: PromptInput,
    kind?: InputHistoryKind,
  ): Promise<InputHistoryEntry | null>;
  recallPreviousInputHistory(skip?: number): Promise<InputHistoryEntry | null>;
  listModels(): LCodeModelOption[];
  listThoughtLevels(): string[];
  listPlugins(): Promise<PluginLoadOutcome>;
  setPluginEnabled(plugin: string, enabled: boolean): Promise<LCodePluginSetResult>;
  uninstallPlugin(plugin: string): Promise<LCodePluginUninstallResult>;
  getPluginReferenceCatalog(): PluginReferenceCatalog;
  getSkillCatalog(): Promise<SkillLoadOutcome>;
  listMcpServers(): Promise<Record<string, McpServerStatus>>;
  connectMcpServer(name: string): Promise<McpServerStatus>;
  readBackgroundBashOutput(workId: string, sessionId?: string): Promise<BackgroundBashOutputResult>;
  cancelBackgroundTask?(
    taskId: string,
    options?: { traceContext?: TraceContext },
  ): Promise<BackgroundTaskCancelResult>;
  disconnectMcpServer(name: string): Promise<McpServerStatus | undefined>;
  listCheckpoints(options?: { limit?: number }): Promise<WorkspaceCheckpointSummary[]>;
  forkFromCheckpoint(options?: { targetCheckpointId?: string; targetMessageId?: string; traceContext?: TraceContext; }): Promise<WorkspaceForkResult>;
  generateWorkspaceText(
    input: WorkspaceGenerateTextInput,
    options?: { abortSignal?: AbortSignal; traceContext?: TraceContext },
  ): Promise<{
    text: string;
    selection: WorkspaceGenerateTextInput["selection"];
    finishReason: string;
    usage?: ModelUsage;
    toolCalls?: ModelToolCall[];
  }>;
  testModelConnectivity(
    input: { selection: ModelSelection; mode?: "temporary" },
    options?: { abortSignal?: AbortSignal; traceContext?: TraceContext },
  ): Promise<void>;
  resume(options?: ResumeOptions): Promise<ResumeSessionResult>;
  sendInput(input: PromptInput, options?: SendInputOptions): Promise<SendInputResult>;
  setMode(mode: CollaborationMode): Promise<{ mode: CollaborationMode; previousMode: CollaborationMode; traceId: TraceContext["traceId"]; }>;
  setModelIoFullRetentionEnabled?(enabled: boolean): void;
  setModel(
    modelId: string | ModelSelection,
    options?: { transient?: boolean; },
  ): Promise<{ model: string; previousModel: string; thoughtLevel?: string; traceId: TraceContext["traceId"]; }>;
  setThoughtLevel(level: string): Promise<{ previousThoughtLevel?: string; thoughtLevel: string; traceId: TraceContext["traceId"]; }>;
  setLocale(locale: UiLocale): Promise<SetLocaleResult>;
  enqueueDeferredInput?(input: string, options?: SteerTurnOptions): Promise<TurnSteerResult>;
  steerTurn(input: string, options?: SteerTurnOptions): Promise<TurnSteerResult>;
  removeQueueItem(
    pendingInputId: string,
    options?: { reason?: "user_removed" | "promoted"; reservationId?: string; traceContext?: TraceContext; },
  ): Promise<boolean>;
  reserveQueueItem(
    pendingInputId: string,
    reservationId: string,
    options?: { traceContext?: TraceContext },
  ): Promise<boolean>;
  markQueueItemPromoting(
    pendingInputId: string,
    reservationId: string,
    options?: { traceContext?: TraceContext },
  ): Promise<boolean>;
  releaseQueueItemReservation(
    pendingInputId: string,
    reservationId: string,
    options?: { traceContext?: TraceContext },
  ): Promise<boolean>;
  editQueueItem(
    pendingInputId: string,
    newText: string,
    options?: { traceContext?: TraceContext },
  ): Promise<boolean>;
  reorderQueueItem(
    pendingInputId: string,
    beforePendingInputId: string | null,
    options?: { traceContext?: TraceContext },
  ): Promise<boolean>;
  clearQueueItems(options?: { traceContext?: TraceContext }): Promise<number>;
  setQueueAutoDrain(autoDrain: boolean, options?: { traceContext?: TraceContext }): Promise<void>;
  completeExternalQueueDrain(): void;
  setFollowupMode(
    mode: "queue" | "guide",
    options?: { traceContext?: TraceContext },
  ): Promise<void>;
  submitPrompt(prompt: PromptInput, options?: SubmitPromptOptions): Promise<TurnResult>;
}
