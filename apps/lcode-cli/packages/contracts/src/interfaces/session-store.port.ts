import type { LCodeSessionWorktreeRebindParams, LCodeSessionWorktreeRebindResult } from "@lcode/shared";
import type { MessageId, PartId, ProjectId, SessionId } from "./shared.js";
import type { TodoItem } from "../tools/todo.js";
import type { SessionGoal, GoalStatus } from "../tools/target.js";
import type { PermissionRuleset } from "./permission.port.js";
import type { CollaborationMode } from "./session.port.js";
import type { CreateSessionInput, SessionInfo, UpdateSessionInput, ListSessionsInput, ClaimLegacySessionWorkspaceInput, RepairLegacyRemoteSessionWorkspaceInput, RepairRemoteSessionPathsInput, SessionRevert, FileDiff } from "./session-store/session-records.js";
import type { DeviceSyncCommitBundle, ForkChildSessionMetadata, ForkCommitBundle, SharedContextImportCommitBundle, SharedContextImportTransition } from "./session-store/session-transactions.js";
import type { MessageInfo } from "./session-store/messages.js";
import type { MessagePart, MessageWithParts, ReadSessionTranscriptSnapshotInput, ReadSessionTranscriptWindowInput, SessionTranscriptSnapshot, SessionTranscriptWindow } from "./session-store/transcript.js";
import type { SessionEntryInfo, SessionEntryType, SessionInputDelivery, SessionInputStatus, SessionInputRecord } from "./session-store/session-ledger.js";
export interface LocalSettingStorePort {
  getProjectPermissionMode(
    projectID: ProjectId,
  ): CollaborationMode | null | Promise<CollaborationMode | null>;
  saveProjectPermissionMode(input: { mode: CollaborationMode; projectID: ProjectId; }): CollaborationMode | Promise<CollaborationMode>;
}
export interface SessionStorePort {
  worktreeRebind?(
    input: LCodeSessionWorktreeRebindParams & { expectedSessionIds?: readonly string[] },
  ): Promise<LCodeSessionWorktreeRebindResult>;
  worktreeCleanup?(input: {
    executionBindingId: string;
    originWorkspacePath: string;
    originWorkspaceIdentity?: string;
    workspacePath: string;
    workspaceIdentity?: string;
    sessionIds?: string[];
  }): Promise<{ sessionIds: string[] }>;
  createSession(input: CreateSessionInput): Promise<SessionInfo>;
  createForkedSessionWithMetadata?(
    input: CreateSessionInput,
    metadata: ForkChildSessionMetadata,
  ): Promise<SessionInfo>;
  commitForkBundle?(bundle: ForkCommitBundle): Promise<SessionInfo>;
  commitSharedContextImportBundle?(bundle: SharedContextImportCommitBundle): Promise<SessionInfo>;
  commitDeviceSyncBundle?(bundle: DeviceSyncCommitBundle): Promise<SessionInfo>;
  transitionSharedContextImport?(input: SharedContextImportTransition): Promise<boolean>;
  updateSession(input: UpdateSessionInput): Promise<SessionInfo>;
  getSession(sessionID: SessionId): Promise<SessionInfo | null>;
  listSessions(input?: ListSessionsInput): Promise<SessionInfo[]>;
  claimLegacySessionWorkspace?(input: ClaimLegacySessionWorkspaceInput): Promise<number>;
  repairLegacyRemoteSessionWorkspace?(
    input: RepairLegacyRemoteSessionWorkspaceInput,
  ): Promise<boolean>;
  repairRemoteSessionPaths?(input: RepairRemoteSessionPathsInput): Promise<boolean>;
  saveMessage(input: MessageInfo, copyFrom?: { sessionID: SessionId; id: string }): Promise<void>;
  removeMessage(input: { sessionID: SessionId; messageID: MessageId }): Promise<void>;
  savePart(input: MessagePart, copyFrom?: { sessionID: SessionId; id: string }): Promise<void>;
  removePart(input: { sessionID: SessionId; messageID: MessageId; partID: PartId }): Promise<void>;
  messageWithParts(input: { sessionID: SessionId; messageID: MessageId; }): Promise<MessageWithParts | null>;
  messages(input: { sessionID: SessionId }): Promise<MessageWithParts[]>;
  readTranscriptSnapshot?(
    input: ReadSessionTranscriptSnapshotInput,
  ): Promise<SessionTranscriptSnapshot>;
  readTranscriptWindow?(input: ReadSessionTranscriptWindowInput): Promise<SessionTranscriptWindow>;
  saveSessionEntry?(input: SessionEntryInfo): Promise<void>;
  sessionEntries?(input: { sessionID: SessionId; type?: SessionEntryType | string; limit?: number; }): Promise<SessionEntryInfo[]>;
  saveSessionInput?(input: { id: string; sessionID: SessionId; kind: string; delivery: SessionInputDelivery; payload: { text: string; [key: string]: unknown }; }): Promise<void>;
  commitPermissionFullAccess?(input: { sessionID: SessionId; queueItemIds: string[]; execution: SessionEntryInfo; receipt: SessionEntryInfo; signal?: AbortSignal; }): Promise<void>;
  updateSessionInputs?(input: {
    sessionID: SessionId;
    updates: Array<{
      delivery?: SessionInputDelivery;
      id: string;
      intent?: import("./session.port.js").TurnInputIntentMetadata;
      text?: string;
      queuePosition?: number;
    }>;
  }): Promise<void>;
  promoteSessionInput?(input: { id: string; sessionID: SessionId; message: MessageInfo; parts: MessagePart[]; }): Promise<void>;
  markSessionInputPromoted?(input: { id: string; sessionID: SessionId; promotedMessageID: MessageId; }): Promise<void>;
  settleSessionInput?(input: { id: string; sessionID: SessionId; status: "cancelled" | "discarded" | "failed"; reason?: string; }): Promise<void>;
  listSessionInputs?(input: { sessionID: SessionId; status?: SessionInputStatus; }): Promise<SessionInputRecord[]>;
  getSessionInputById?(id: string): Promise<SessionInputRecord | null>;
  readTodos(input: { sessionID: SessionId }): Promise<TodoItem[]>;
  updateTodos(input: { sessionID: SessionId; todos: TodoItem[] }): Promise<void>;
  readTarget(input: { sessionID: SessionId }): Promise<SessionGoal | null>;
  setTarget(input: { objective: string; sessionID: SessionId; status?: GoalStatus; tokenBudget?: number | null; }): Promise<SessionGoal>;
  cloneTargetForFork?(input: { source: SessionGoal; sessionID: SessionId; status?: GoalStatus; }): Promise<SessionGoal>;
  createTarget(input: { objective: string; sessionID: SessionId; tokenBudget?: number | null; }): Promise<SessionGoal | null>;
  updateTargetStatus(input: { sessionID: SessionId; status: GoalStatus; }): Promise<SessionGoal | null>;
  startTargetRun?(input: { sessionID: SessionId; targetID: string; inputID: string; startedAtMs: number; }): Promise<SessionGoal | null>;
  heartbeatTargetRun?(input: { sessionID: SessionId; targetID: string; inputID: string; seenAtMs: number; }): Promise<SessionGoal | null>;
  finishTargetRun?(input: { sessionID: SessionId; targetID: string; inputID: string; endedAtMs: number; status?: GoalStatus; tokensUsedDelta?: number; }): Promise<SessionGoal | null>;
  recoverInterruptedTargetRun?(input: { sessionID: SessionId }): Promise<SessionGoal | null>;
  accountTargetUsage(input: { sessionID: SessionId; targetID: string; tokensUsedDelta?: number; timeUsedSecondsDelta?: number; }): Promise<SessionGoal | null>;
  updateTargetSummaryTitle(input: { sessionID: SessionId; targetID: string; summaryTitle: string; }): Promise<SessionGoal | null>;
  clearTarget(input: { sessionID: SessionId }): Promise<boolean>;
  getProjectPermission(projectID: ProjectId): Promise<PermissionRuleset | null>;
  saveProjectPermission(input: { projectID: ProjectId; permission: PermissionRuleset; }): Promise<PermissionRuleset>;
  setRevert(input: { sessionID: SessionId; revert: SessionRevert; summary?: { additions: number; deletions: number; files: number; diffs?: FileDiff[] }; }): Promise<void>;
  clearRevert(sessionID: SessionId): Promise<void>;
}
export { SESSION_TASK_TYPES, SESSION_TITLE_SOURCES } from "./session-store/session-records.js";
export type { SessionTaskType, SessionTitleSource, SessionInfo, CreateSessionInput, UpdateSessionInput, FileDiff, SessionRevert, ListSessionsInput, ClaimLegacySessionWorkspaceInput, RepairLegacyRemoteSessionWorkspaceInput, RepairRemoteSessionPathsInput } from "./session-store/session-records.js";
export { MESSAGE_VISIBILITIES, SYNTHETIC_USER_MESSAGE_SOURCES, MESSAGE_ANCHOR_ORIGINS } from "./session-store/message-semantics.js";
export type { MessageVisibility, SyntheticUserMessageSource, MessageSemanticsOrigin, MessageSemanticsKind, MessageSemantics, MessageAnchorOrigin, StableForkGoalBoundaryMetadata, MessageProjectionAnchor } from "./session-store/message-semantics.js";
export type { OutputFormat, MessageSummary, MessageContextSnapshot, UserMessageInfo, AssistantErrorInfo, TokenUsageInfo, AssistantMessageInfo, MessageInfo } from "./session-store/messages.js";
export type { TextPart, ReasoningPart, FilePartSource, AttachmentStorageMetadata, FilePart, AgentPart, CompactionPart, SubtaskPart, RetryPart, StepStartPart, StepFinishPart, SnapshotPart, PatchPart } from "./session-store/message-content-parts.js";
export type { TimelinePartDisplay, TimelinePartStatus, TimelineModelSelection, TimelinePartBase, ContextCompactionTimelinePart, GoalVerificationTimelinePart, SessionForkTimelinePart, ModelChangeTimelinePart, TimelinePart, TimelinePartDraft } from "./session-store/message-timeline.js";
export type { ToolStatePending, ToolStateRunning, ToolStateCompleted, ToolStateError, ToolState, ToolPart } from "./session-store/message-tool-parts.js";
export { SESSION_TRANSCRIPT_SNAPSHOT_MAX_MESSAGE_ROWS, SESSION_TRANSCRIPT_SNAPSHOT_MAX_PART_ROWS, SESSION_TRANSCRIPT_SNAPSHOT_MAX_DATA_BYTES } from "./session-store/transcript.js";
export type { SessionTranscriptSnapshotLimits, ReadSessionTranscriptSnapshotInput, ReadSessionTranscriptWindowInput, SessionTranscriptSnapshot, SessionTranscriptWindow, MessagePart, MessageWithParts } from "./session-store/transcript.js";
export type { StableForkTargetMetadata, ForkChildSessionMetadata, ForkCommandResult, DeviceSyncCommitBundle, ForkCommitBundle, SharedContextImportCommitBundle, SharedContextImportStatus, SharedContextImportTransition } from "./session-store/session-transactions.js";
export { SESSION_ENTRY_TARGET_COMPLETION_VERIFICATION, SESSION_ENTRY_BASH_SHELL_SELECTION, SESSION_ENTRY_MODEL_SELECTION, SESSION_ENTRY_EXECUTION_STATE, SESSION_ENTRY_USER_INPUT_AUTO_RESOLUTION, SESSION_ENTRY_WORKSPACE_CHECKPOINT, SESSION_ENTRY_WORKSPACE_FILE_REWIND, SESSION_ENTRY_TYPES } from "./session-store/session-ledger.js";
export type { SessionEntryType, SessionEntryInfo, SessionInputDelivery, SessionInputStatus, SessionInputRecord } from "./session-store/session-ledger.js";
export type { UsageQuerySource, UsageStatus, ModelUsageRecord, TurnUsageRecord, ToolUsageRecord, AppUsageQueryInput, AppUsageTotalsRow, AppUsageTurnTotalsRow, AppUsageToolTotalsRow, AppUsageModelRow, AppUsageToolRow, AppUsageDayRow, AppUsageDayModelRow, AppUsageQueryResult, TaskUsageQueryInput, TaskUsageQueryResult, UsageStorePort } from "./session-store/usage.js";
