import type { Event } from "@lcode/rpc";
import { ServiceChannels } from "@lcode/shared";
import type { CommandPayloadMap } from "@lcode/shared/lcode-protocol-v4";
import { createServiceDescriptor } from "#src/descriptors.js";
import type { LCodeImportSessionsResult, LCodeImportableSessionCandidate, LCodeSessionCompactResult, LCodeSessionGoalAction, LCodeSessionGoalResult, LCodeTaskCreateResult, LCodeTaskMeta, LCodeStreamEvent, LCodeTaskMode, LCodeConfigOption, LCodeError, LCodeAssistantMessageFeedback, LCodePromptAttachment, LCodeProvider, LCodeWorkspaceEvent, TraceId, LCodeSessionFile, LCodeAgentMcpServer, LCodeTaskSnapshot, LCodeTaskSnapshotBody, LCodeTaskSnapshotToolCallsSlice, LCodeTaskSnapshotRefContent, LCodeEnqueueTaskCommandResult, LCodeCancelTaskCommandResult, LCodeTaskClientMode, LCodeTaskTokenUsageResult, LCodePermissionResponse, ModelSelection, LCodeBackgroundTurnAttribution } from "@lcode/shared";
import type { SessionMessageDeliveryResult, SessionMessageSendRequested } from "#src/session/sessionMailbox.js";
import type { LCodeTaskListQuery, LCodeTaskListResult, LCodeTaskListWorkspaceScope, LCodeWorkspaceEventSubscriptionParams, LCodeGroupedTaskView, LCodeGroupedTaskViewOrderInput, LCodeGroupedTaskViewStructure, LCodeTaskGroup, LCodeTaskGroupColor } from "#src/session/lcodeTaskListTypes.js";
export interface LCodeTaskSnapshotWithEtagResult { snapshot: LCodeTaskSnapshot | null; etag?: string; notModified?: boolean; }
export interface LCodeArchivedTaskDeletionResult { deletedTaskIds: string[]; skippedTaskIds: string[]; failedTaskIds: string[]; }
export type LCodeModelTrajectoryContentPart =
  | { kind: "text"; text: string }
  | { kind: "reasoning"; text: string }
  | { kind: "tool-call"; toolCallId?: string; toolName: string; input?: unknown }
  | { kind: "tool-result"; toolCallId?: string; toolName?: string; output?: unknown }
  | { kind: "image"; mediaType?: string }
  | { kind: "unknown"; raw: unknown };
export interface LCodeModelTrajectoryMessage { role: string; parts: LCodeModelTrajectoryContentPart[]; }
export interface LCodeModelTrajectoryUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  cacheReadTokens?: number;
  reasoningTokens?: number;
}
export type LCodeModelTrajectoryCallSourceKind = | "main" | "sidecar" | "subagent" | "compact" | "unknown";
export interface LCodeModelTrajectoryCallSource { kind: LCodeModelTrajectoryCallSourceKind; querySource?: string; }
export interface LCodeModelTrajectoryRecord {
  requestId: string;
  attempt: number;
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  turnId?: string;
  traceId?: string;
  callSource?: LCodeModelTrajectoryCallSource;
  model: { modelId?: string; providerId?: string; role?: string; source?: string; };
  request: { messages: LCodeModelTrajectoryMessage[]; toolNames: string[]; };
  response?: {
    finishReason?: string;
    text?: string;
    reasoningText?: string;
    toolCalls: LCodeModelTrajectoryContentPart[];
    usage?: LCodeModelTrajectoryUsage;
    responseId?: string;
    modelId?: string;
  };
  error?: { name: string; message: string; stack?: string; };
}
export interface LCodeModelTrajectory {
  taskId: string;
  available: boolean;
  records: LCodeModelTrajectoryRecord[];
  sourceFiles: string[];
  truncated: boolean;
}
export type { LCodeTaskListKind, LCodeTaskListQuery, LCodeTaskListResult, LCodeTaskListSortBy, LCodeTaskListWorkspaceScope, LCodeWorkspaceEventSubscriptionParams, LCodeGroupedTaskRef, LCodeGroupedTaskView, LCodeGroupedTaskViewNode, LCodeGroupedTaskViewOrderInput, LCodeGroupedTaskViewQuery, LCodeGroupedTaskViewStructure, LCodeGroupedTaskViewStructureMember, LCodeGroupedTaskViewStructureTopOrder, LCodeGroupedTaskViewTopLevelNodeRef, LCodeTaskGroup, LCodeTaskGroupColor } from "#src/session/lcodeTaskListTypes.js";
export interface LCodeTaskTerminalOutcome { taskId: string; inputId?: string; outcome: "succeeded" | "failed" | "stopped"; error?: string; }
export interface LCodeTaskReadyOutcome { taskId: string; reason: "prompt_completed" | "prompt_failed"; }
export interface ILCodeTaskService {
  initialize(params: { workspacePath: string }): Promise<{ available: boolean; version?: string }>;
  releaseWorkspacePreparation(params: { workspacePath: string; workspaceIdentity?: string; provider?: LCodeProvider; }): Promise<void>;
  createTask(params: {
    workspacePath: string;
    workspaceIdentity?: string;
    provider?: LCodeProvider;
    mode?: LCodeTaskMode;
    modelSelection?: ModelSelection;
    model?: string;
    thoughtLevel?: string;
    draftSessionId?: string;
    forkedFromTaskId?: string;
    mcpServers?: LCodeAgentMcpServer[];
    automationId?: string;
    offPeakTaskId?: string;
    deferPersistenceUntilFirstPrompt?: boolean;
  }): Promise<LCodeTaskCreateResult>;
  sendPrompt(
    params: {
      taskId: string;
      remoteSessionId?: string;
      traceId: TraceId;
      queryId?: string;
      messageId?: string;
      content: string;
      attachments?: LCodePromptAttachment[];
      clientId?: string;
      clientLabel?: string;
      clientMode?: LCodeTaskClientMode;
      toolDenylist?: string[];
      modelSelection?: CommandPayloadMap["sendText"]["modelSelection"];
      modelExecution?: CommandPayloadMap["sendText"]["modelExecution"];
    } & LCodeBackgroundTurnAttribution,
  ): Promise<void>;
  deliverSessionMessage(
    request: SessionMessageSendRequested,
  ): Promise<SessionMessageDeliveryResult>;
  sendSessionMessageDeliveryResult(result: SessionMessageDeliveryResult): Promise<void>;
  enqueueTaskCommand(params: {
    workspacePath: string;
    workspaceIdentity?: string;
    taskId: string;
    commandId: string;
    traceId: TraceId;
    queryId?: string;
    type: "send_prompt";
    content: string;
    attachments?: LCodePromptAttachment[];
    clientId?: string;
    clientLabel?: string;
    automationId?: string;
    ownerRunId?: TraceId;
  }): Promise<LCodeEnqueueTaskCommandResult>;
  promoteTaskCommand(params: {
    workspacePath: string;
    workspaceIdentity?: string;
    taskId: string;
    commandId: string;
    ownerRunId: TraceId;
    clientMode: LCodeTaskClientMode;
  }): Promise<LCodeEnqueueTaskCommandResult>;
  cancelTaskCommand(params: {
    workspacePath: string;
    workspaceIdentity?: string;
    taskId: string;
    commandId: string;
    ownerRunId?: TraceId;
    clientMode: LCodeTaskClientMode;
  }): Promise<LCodeCancelTaskCommandResult>;
  stopGeneration(params: { taskId: string; workspacePath?: string; workspaceIdentity?: string; runId?: TraceId; }): Promise<void>;
  compactSession(params: {
    taskId: string;
    workspacePath?: string;
    workspaceIdentity?: string;
    inputId?: string;
    instructions?: string;
    expectedRevision?: number;
  }): Promise<LCodeSessionCompactResult>;
  goalSession(params: {
    taskId: string;
    workspacePath?: string;
    workspaceIdentity?: string;
    inputId?: string;
    action: LCodeSessionGoalAction;
    objective?: string;
    expectedRevision?: number;
  }): Promise<LCodeSessionGoalResult>;
  respondPermission(params: {
    taskId: string;
    workspacePath?: string;
    workspaceIdentity?: string;
    runId?: TraceId;
    requestId: string;
    optionId: string;
    response: LCodePermissionResponse;
  }): Promise<boolean>;
  respondElicitation(params: {
    taskId: string;
    workspacePath?: string;
    workspaceIdentity?: string;
    runId?: TraceId;
    requestId: string;
    action: "accept" | "decline" | "cancel";
    content?: Record<string, unknown>;
    clientMode?: LCodeTaskClientMode;
  }): Promise<boolean>;
  closeTask(params: { taskId: string }): Promise<void>;
  resumeTask(params: {
    taskId: string;
    workspacePath: string;
    workspaceIdentity?: string;
    mode?: LCodeTaskMode;
    model?: string;
    thoughtLevel?: string;
    automationId?: string;
    offPeakTaskId?: string;
    mcpServers?: LCodeAgentMcpServer[];
  }): Promise<LCodeTaskMeta>;
  listTasks(params: { workspacePath: string; workspaceIdentity?: string; }): Promise<LCodeTaskMeta[]>;
  listPinnedTaskIds(): Promise<string[]>;
  listPinnedTasks(params: { workspacePath: string; workspaceIdentity?: string; }): Promise<LCodeTaskMeta[]>;
  listDeletedTaskIds(params: { workspacePath: string; workspaceIdentity?: string; }): Promise<string[]>;
  listTaskList(params: LCodeTaskListQuery): Promise<LCodeTaskListResult>;
  createTaskGroup(params?: { title?: string; color?: LCodeTaskGroupColor; }): Promise<LCodeTaskGroup>;
  renameTaskGroup(params: { groupId: string; title: string; workspaceScopes?: LCodeTaskListWorkspaceScope[]; }): Promise<LCodeTaskGroup>;
  updateTaskGroupColor(params: { groupId: string; color: LCodeTaskGroupColor; workspaceScopes?: LCodeTaskListWorkspaceScope[]; }): Promise<LCodeTaskGroup>;
  deleteTaskGroup(params: { groupId: string; workspaceScopes?: LCodeTaskListWorkspaceScope[]; }): Promise<void>;
  listGroupedTaskViewStructure(params: { workspaceScopes: LCodeTaskListWorkspaceScope[]; }): Promise<LCodeGroupedTaskViewStructure>;
  applyGroupedTaskViewOrder(params: LCodeGroupedTaskViewOrderInput): Promise<LCodeGroupedTaskView>;
  listArchivedTasks(params: { workspacePath: string; workspaceIdentity?: string; }): Promise<LCodeTaskMeta[]>;
  archiveStaleTasks(params: { workspacePath: string; workspaceIdentity?: string; olderThanDays: number; }): Promise<LCodeTaskMeta[]>;
  archiveWorkspaceTasks(params: { workspacePath: string; workspaceIdentity?: string; }): Promise<LCodeTaskMeta[]>;
  getTaskSnapshot(params: {
    taskId: string;
    workspacePath: string;
    workspaceIdentity?: string;
    messageLimit?: number;
    byteBudget?: number;
    toolLimit?: number;
    clientMode?: LCodeTaskClientMode;
    resumeModelPolicy?: "task-index" | "ui-resolved-only";
    model?: string;
    thoughtLevel?: string;
  }): Promise<LCodeTaskSnapshot | null>;
  getTaskSnapshotWithEtag(params: {
    taskId: string;
    workspacePath: string;
    workspaceIdentity?: string;
    messageLimit?: number;
    ifNoneMatch?: string;
    byteBudget?: number;
    toolLimit?: number;
    clientMode?: LCodeTaskClientMode;
    resumeModelPolicy?: "task-index" | "ui-resolved-only";
    model?: string;
    thoughtLevel?: string;
  }): Promise<LCodeTaskSnapshotWithEtagResult>;
  getTaskSnapshotBody(params: { taskId: string; workspacePath: string; workspaceIdentity?: string; refId: string; }): Promise<LCodeTaskSnapshotBody | null>;
  getTaskSnapshotRef(params: { taskId: string; workspacePath: string; workspaceIdentity?: string; refId: string; }): Promise<LCodeTaskSnapshotRefContent | null>;
  getTaskSnapshotToolCallsSlice(params: { taskId: string; workspacePath: string; workspaceIdentity?: string; messageIndex: number; startToolIndex: number; limit: number; }): Promise<LCodeTaskSnapshotToolCallsSlice | null>;
  getTaskMeta(params: { taskId: string; workspacePath: string; workspaceIdentity?: string; }): Promise<LCodeTaskMeta | null>;
  getTaskConfigOptions(params: { taskId: string }): Promise<LCodeConfigOption[]>;
  getTaskModelSelection(params: { taskId: string }): Promise<ModelSelection | null>;
  setAssistantMessageFeedback(params: { taskId: string; workspacePath: string; workspaceIdentity?: string; turnIndex: number; feedback: LCodeAssistantMessageFeedback | null; }): Promise<LCodeSessionFile>;
  scanImportableClaudeSessions(params: { workspacePath?: string; workspaceIdentity?: string; modifiedSince?: number; limit?: number; }): Promise<LCodeImportableSessionCandidate[]>;
  importClaudeSessions(params: { workspacePath?: string; workspaceIdentity?: string; sessionIds: string[]; }): Promise<LCodeImportSessionsResult>;
  setMode(params: { taskId: string; mode: LCodeTaskMode }): Promise<void>;
  setConfigOption(params: { taskId: string; traceId: TraceId; configId: string; value: string; }): Promise<LCodeConfigOption[]>;
  setModel(params: { taskId: string; traceId: TraceId; modelSelection: ModelSelection; }): Promise<LCodeConfigOption[]>;
  setAutomationSessionConfig(params: { taskId: string; traceId: TraceId; modelSelection: ModelSelection; thoughtLevel?: string; mode?: LCodeTaskMode; }): Promise<LCodeConfigOption[]>;
  getTaskNativeSessionLogFile(params: { taskId: string; workspacePath: string; workspaceIdentity?: string; }): Promise<{ provider: LCodeProvider | null; path: string | null; exists: boolean; }>;
  getModelTrajectory(params: { taskId: string; limit?: number; }): Promise<LCodeModelTrajectory>;
  getTaskTokenUsage(params: { taskId: string; workspacePath: string; workspaceIdentity?: string; }): Promise<LCodeTaskTokenUsageResult>;
  getTaskSessionFilePath(params: { taskId: string; workspacePath: string; workspaceIdentity?: string; }): Promise<{ path: string; exists: boolean; }>;
  restartWorkspaceProcess(params: { workspacePath: string; workspaceIdentity?: string; provider?: LCodeProvider; resumeTaskId?: string; bumpRuntimeEpoch?: boolean; }): Promise<void>;
  deleteTask(params: { taskId: string; workspacePath: string; workspaceIdentity?: string; purgeHistory?: boolean; }): Promise<void>;
  deleteArchivedTask(params: { taskId: string; workspacePath: string; workspaceIdentity?: string; }): Promise<boolean>;
  deleteArchivedTasks(params: { workspacePath: string; workspaceIdentity?: string; taskIds: string[]; }): Promise<LCodeArchivedTaskDeletionResult>;
  renameTask(params: { taskId: string; workspacePath: string; workspaceIdentity?: string; title: string; }): Promise<LCodeTaskMeta>;
  setTaskPinned(params: { taskId: string; workspacePath: string; workspaceIdentity?: string; pinned: boolean; }): Promise<LCodeTaskMeta>;
  setTaskUnread(params: { taskId: string; workspacePath: string; workspaceIdentity?: string; unread: boolean; expectedUnreadAt?: number; }): Promise<LCodeTaskMeta>;
  archiveTask(params: { taskId: string; workspacePath: string; workspaceIdentity?: string; }): Promise<LCodeTaskMeta>;
  unarchiveTask(params: { taskId: string; workspacePath: string; workspaceIdentity?: string; }): Promise<LCodeTaskMeta>;
  branchTaskFromPrompt(params: { workspacePath: string; workspaceIdentity?: string; sourceTaskId: string; }): Promise<LCodeTaskCreateResult>;
  onDynamicStreamEvent(taskId: string): Event<LCodeStreamEvent>;
  onDynamicTaskTerminalOutcome(taskId: string): Event<LCodeTaskTerminalOutcome>;
  onDynamicTaskReady(taskId: string): Event<LCodeTaskReadyOutcome>;
  onDynamicTaskEvent(params: {
    workspacePath: string;
    workspaceIdentity?: string;
    taskId: string;
    clientId?: string;
    deliveryKind?: "continuous" | "replayable" | "mixed";
  }): Event<LCodeStreamEvent>;
  onDynamicWorkspaceEvent(
    workspace: string | LCodeWorkspaceEventSubscriptionParams,
  ): Event<LCodeWorkspaceEvent>;
  onError: Event<LCodeError>;
}
export const ILCodeTaskService = createServiceDescriptor<ILCodeTaskService>(
  ServiceChannels.LCodeTask,
);
