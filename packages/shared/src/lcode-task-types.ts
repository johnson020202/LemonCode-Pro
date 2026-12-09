import { createUuid } from "./uuid.js";
import type { TaskRealtimeReason, TraceId, InputId, QueryId, LCodeTaskGoal, LCodeProvider, LCodeConfigOption, LCodeSlashCommand, LCodeTaskMeta, LCodeTaskRuntimeCommand, LCodeTaskRuntimeCommandStatus, LCodeTaskSnapshotBodyField, LCodeTaskSnapshotToolField, LCodeTaskSnapshotFileContentField, LCodePersistedToolCall } from "./lcode-task-types-core.js";
export function generateTraceId(_taskId: string): TraceId {
    return createUuid();
}
export function createSessionTraceId(): TraceId {
    return createUuid();
}
export function createInputId(): InputId {
    return createUuid();
}
export function createQueryId(): QueryId {
    return createUuid();
}
export const CRON_DEFAULT_GROUP_ID = "lcode-default-group-cron";
export const OFF_PEAK_DEFAULT_GROUP_ID = "lcode-default-group-off-peak";
type CronTaskIdentity = Pick<LCodeTaskMeta, "cronAutomationId"> & { automationId?: string; };
export function isCronTask(task: CronTaskIdentity): boolean {
    return Boolean(task.cronAutomationId || task.automationId);
}
export function isOffPeakTask(task: Pick<LCodeTaskMeta, "offPeakTaskId">): boolean {
    return Boolean(task.offPeakTaskId);
}
export type LCodeTaskTarget = LCodeTaskGoal;
export type LCodeWorkspaceInitStatus = "idle" | "initializing" | "ready" | "failed";
export interface LCodeWorkspacePrepareResult {
    workspacePath: string;
    preparedSessionId: string;
    version?: string;
    provider: LCodeProvider;
    configOptions?: LCodeConfigOption[];
    slashCommands?: LCodeSlashCommand[];
}
export interface LCodeTaskCreateResult extends LCodeTaskMeta { initialSlashCommands?: LCodeSlashCommand[]; }
export type LCodeImportSessionSourceProvider = "claude";
export interface LCodeImportableSessionCandidate {
    provider: LCodeImportSessionSourceProvider;
    sessionId: string;
    workspacePath: string;
    sourcePath: string;
    updatedAt: number;
    createdAt?: number;
    previewTitle?: string;
}
export interface LCodeImportedSessionResultItem {
    provider: LCodeImportSessionSourceProvider;
    sessionId: string;
    taskId: string;
    workspacePath: string;
}
export interface LCodeImportedSessionSkippedItem {
    provider: LCodeImportSessionSourceProvider;
    sessionId: string;
    reason: string;
    workspacePath?: string;
}
export interface LCodeImportSessionsResult {
    imported: LCodeImportedSessionResultItem[];
    skipped: LCodeImportedSessionSkippedItem[];
    failed: LCodeImportedSessionSkippedItem[];
}
export interface LCodeEnqueueTaskCommandResult { accepted: true; command: LCodeTaskRuntimeCommand; }
export interface LCodeCancelTaskCommandResult {
    canceled: boolean;
    commandId: string;
    status?: LCodeTaskRuntimeCommandStatus;
    reason?: "not_found" | "already_running";
}
export type LCodeWorkspaceEvent = LCodeWorkspaceSlashCommandsUpdate | LCodeWorkspaceConfigOptionsUpdate | LCodeWorkspaceTaskListChanged | LCodeWorkspaceSessionMessageSendRequested;
export interface LCodeWorkspaceSlashCommandsUpdate {
    type: "workspace_slash_commands_update";
    workspacePath: string;
    workspaceIdentity?: string;
    commands: LCodeSlashCommand[];
}
export interface LCodeWorkspaceConfigOptionsUpdate {
    type: "workspace_config_options_update";
    workspacePath: string;
    workspaceIdentity?: string;
    configOptions: LCodeConfigOption[];
}
export interface LCodeWorkspaceTaskListChanged {
    type: "workspace_task_list_changed";
    workspacePath: string;
    workspaceIdentity?: string;
    taskId?: string;
    reason: "auto_archive" | "realtime_sync" | TaskRealtimeReason;
    taskMeta?: LCodeTaskMeta;
    unreadSignal?: "background_terminal";
}
export interface LCodeWorkspaceSessionMessageSendRequested {
    type: "workspace_session_message_send_requested";
    workspacePath: string;
    workspaceIdentity?: string;
    request: {
        content: string;
        createdAt: string;
        fromSessionId: string;
        messageId: string;
        requestId: string;
        toSessionId: string;
    };
}
export interface LCodeError { code: string; message: string; traceId?: TraceId; taskId?: string; }
export interface LCodeTaskSnapshotBody {
    refId: string;
    field: LCodeTaskSnapshotBodyField;
    content: string;
    hash: string;
    fullBytes: number;
}
export type LCodeTaskSnapshotRefKind = "tool_field" | "file_change_field";
export interface LCodeTaskSnapshotRefContent {
    kind: LCodeTaskSnapshotRefKind;
    refId: string;
    field: LCodeTaskSnapshotToolField | LCodeTaskSnapshotFileContentField;
    content: unknown;
    hash: string;
    fullBytes: number;
}
export interface LCodeTaskSnapshotToolCallsSlice {
    taskId: string;
    messageIndex: number;
    totalTools: number;
    startToolIndex: number;
    endToolIndexExclusive: number;
    tools: LCodePersistedToolCall[];
}
