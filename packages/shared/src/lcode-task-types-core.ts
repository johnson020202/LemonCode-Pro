import type { LCodeBackgroundTaskControlItem } from "./background-task-controls.js";
import type { ToolCallDisplay } from "./lcode-protocol-v4/toolDisplay.js";
import type { LCodeContextUsageBreakdownItem, LCodeInteractionRequestOrigin, LCodePermissionResponse, LCodeSessionActiveTurnKind } from "./lcode-protocol-legacy-types.js";
import type { ErrorAttribution } from "./lcode-protocol-v4/snapshot.js";
export type TraceId = string;
export type InputId = string;
export type QueryId = string;
export type LCodeProvider = "glm";
export type LCodeGlmAgentModelStateUpdateReason = "session_initialized" | "model_changed" | "thought_level_changed";
export interface LCodeGlmAgentModelStateOption { value: string; name: string; }
export interface LCodeGlmAgentModelStateUpdatePayload {
    version: 1;
    sessionId: string;
    reason: LCodeGlmAgentModelStateUpdateReason;
    model: { currentValue: string; };
    thoughtLevel: { enabled: boolean; currentValue?: string; options: LCodeGlmAgentModelStateOption[]; };
    contextWindow: { tokens: number; };
}
export type LCodeTaskMigrationSource = "claudeCode";
export type LCodeTaskGoalStatus = "active" | "paused" | "budget_limited" | "complete";
export type LCodeTaskTargetChangedAction = "set" | "status_updated" | "cleared" | "usage_accounted" | "run_started" | "run_finished" | "summary_updated";
export type LCodeTaskTargetChangedSource = "command" | "tool" | "runtime";
export interface LCodeTaskGoal {
    sessionID: string;
    targetID: string;
    objective: string;
    summaryTitle: string | null;
    status: LCodeTaskGoalStatus;
    tokenBudget: number | null;
    tokensUsed: number;
    timeUsedSeconds: number;
    activeInputId?: string | null;
    activeRunStartedAtMs?: number | null;
    activeRunLastSeenAtMs?: number | null;
    time: { created: number; updated: number; };
}
export interface LCodeTaskGoalStats {
    timeUsedSeconds: number;
    tokensUsed: number;
    tokenBudget: number | null;
    contextUsed: number;
    contextWindow: number;
    toolCallCount: number;
    iterationCount: number;
}
export interface LCodeGoalVerification { nextAction?: string | null; passed: boolean; reason: string; }
export type LCodeGoalVerificationTimelineStatus = "started" | "completed" | "failed_closed" | "cancelled";
export interface LCodeGoalVerificationTimelineMeta {
    version: 1;
    kind: "synthetic";
    type: "goal_verification";
    display: "separator";
    targetId: string;
    verificationId: string;
    status: LCodeGoalVerificationTimelineStatus;
    verification?: LCodeGoalVerification;
    goalIteration?: number;
    anchorAssistantMessageId?: string;
    anchorTurnId?: string;
    startedAt?: number;
    updatedAt: number;
}
export interface LCodeTodoGroup {
    id: string;
    source: "goal_iteration" | "session";
    goalIteration?: number;
    targetId?: string;
    startedAt?: number;
    updatedAt?: number;
    todos: LCodePlanStep[];
}
export interface LCodeTaskGoalChangedPatch {
    action: LCodeTaskTargetChangedAction;
    source: LCodeTaskTargetChangedSource;
    target: LCodeTaskGoal | null;
    previousTarget?: LCodeTaskGoal | null;
}
export type LCodeTaskMode = "yolo" | "plan" | "edit" | "auto" | "autoEdit" | "build";
export type LCodeOffPeakRunType = "init" | "resume";
export type LCodeBackgroundTurnAttribution = { automationId: string; offPeakTaskId?: never; offPeakRunType?: never; } | { offPeakTaskId: string; offPeakRunType?: LCodeOffPeakRunType; automationId?: never; } | { automationId?: undefined; offPeakTaskId?: undefined; offPeakRunType?: never; };
export type LCodeTaskRuntimeStatus = "idle" | "creating" | "notReady" | "restoring" | "ready" | "streaming" | "completed" | "failed";
export type LCodeTaskPersistStatus = "running" | "completed" | "error";
export interface LCodeTaskLastError { attribution?: ErrorAttribution; code?: string; message: string; traceId?: TraceId; taskId?: string; }
export interface LCodePromptImageAttachment {
    kind: "image";
    filename: string;
    mimeType: string;
    sizeBytes?: number;
    dataBase64?: string;
    localPath?: string;
}
export interface LCodePromptFileAttachment {
    kind: "file";
    filename: string;
    mimeType: string;
    sizeBytes: number;
    sourceKind?: "clipboard-text";
    dataBase64?: string;
    textContent?: string;
    localPath?: string;
}
export interface LCodePromptAudioAttachment { kind: "audio"; filename: string; mimeType: string; dataBase64?: string; localPath?: string; }
export interface LCodePromptVideoAttachment {
    kind: "video";
    filename: string;
    mimeType: string;
    sizeBytes?: number;
    dataBase64?: string;
    localPath?: string;
}
export interface LCodePromptPdfAttachment {
    kind: "pdf";
    filename: string;
    mimeType: string;
    sizeBytes?: number;
    dataBase64?: string;
    localPath?: string;
}
export type LCodePromptAttachment = LCodePromptImageAttachment | LCodePromptAudioAttachment | LCodePromptVideoAttachment | LCodePromptPdfAttachment | LCodePromptFileAttachment;
export type LCodeTaskInteractionAutoResolution = { state: "hiddenGrace" | "visibleCountdown"; startedAt: number; visibleAt: number; deadlineAt: number; } | { state: "snoozed"; startedAt: number; snoozedAt: number; };
export interface LCodeTaskPendingInteraction {
    interactionId: string;
    kind: "permission" | "userInput";
    toolName?: string;
    autoResolution?: LCodeTaskInteractionAutoResolution;
}
export interface LCodeTaskMeta {
    taskId: string;
    executionBindingId?: string;
    traceId: TraceId;
    title: string;
    titleOverridden?: boolean;
    workspacePath: string;
    workspaceIdentity?: string;
    workspacePurpose?: import("./workspacePurpose.js").WorkspacePurpose;
    createdAt: number;
    updatedAt: number;
    mode: LCodeTaskMode;
    model?: string;
    thoughtLevel?: string;
    runtimeEpoch?: number;
    provider?: LCodeProvider;
    migrationSource?: LCodeTaskMigrationSource;
    cronAutomationId?: string;
    offPeakTaskId?: string;
    forkedFromTaskId?: string;
    unreadAt?: number;
    status?: LCodeTaskPersistStatus;
    pendingInteraction?: LCodeTaskPendingInteraction;
    lastError?: LCodeTaskLastError;
    changeSummary?: LCodeTaskChangeSummary;
    target?: LCodeTaskGoal | null;
}
export interface LCodeTaskChangeSummary { fileCount: number; added: number; removed: number; files: LCodeTaskChangedFileSummary[]; }
export interface LCodeTaskChangedFileSummary { path: string; added: number; removed: number; writeCount: number; lastTurnIndex: number; }
export interface LCodeConfigOption {
    id: string;
    name: string;
    description?: string;
    category?: string;
    type: "select" | "boolean";
    currentValue: string | boolean;
    options?: LCodeConfigSelectValue[];
}
export interface LCodeConfigSelectValue {
    value: string;
    name: string;
    description?: string;
    origin?: "native" | "injected";
    modelProviderId?: string;
    modelProviderName?: string;
    modelThoughtLevels?: string[];
    modelDefaultThoughtLevel?: string;
}
export interface LCodeSlashCommand { name: string; description: string; inputHint?: string; source?: "builtin" | "custom"; }
export interface LCodeTaskModeInfo { id: string; name: string; description?: string; }
export type TaskStreamMirrorableEvent = (LCodeAgentMessageChunk | LCodeAgentThoughtChunk | LCodeToolCall | LCodeToolCallUpdate | LCodePlan | LCodePermissionRequest | LCodeTaskPermissionResponse | LCodeElicitationRequest | LCodeElicitationResponse | LCodeTaskComplete | LCodeTaskRunStarted | LCodeTaskWarning | LCodeTaskError | LCodeConfigOptionUpdate | LCodeAvailableCommandsUpdate | LCodeModeUpdate | LCodeSessionInfoUpdate | LCodeGoalVerificationUpdate | LCodeTaskTokenUsageDelta | LCodeTaskNetworkDebugStatus | LCodeUsageUpdate | LCodeBackgroundTaskControlItemsUpdate) & { inputId?: InputId; };
export type LCodeStreamEvent = (TaskStreamMirrorableEvent | LCodeGlmAgentModelStateUpdate | LCodeGoalIterationStarted | LCodeTurnSteerQueued | LCodeTurnSteerStatus | TaskStreamMirrorBatch | LCodeTaskSnapshotUpdated) & { inputId?: InputId; };
export type LCodeTurnSteerSource = "plan_approval_feedback" | "workflow_refine_feedback";
export type LCodeTurnSteerCommandKind = "sendText" | "sendGoalCommand" | "compact";
export interface LCodeTurnSteerQueued {
    type: "turn_steer_queued";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    queryId?: QueryId;
    pendingInputId: string;
    messageId?: string;
    commandKind?: LCodeTurnSteerCommandKind;
    source?: LCodeTurnSteerSource;
    targetTurnId?: string;
    content: string;
    raw?: unknown;
}
export interface LCodeTurnSteerStatus {
    type: "turn_steer_status";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    queryIds?: QueryId[];
    status: "drained" | "discarded" | "rejected";
    pendingInputIds?: string[];
    injectedMessageIds?: string[];
    targetTurnId?: string;
    reason?: string;
    raw?: unknown;
}
export interface LCodeAgentMessageChunk {
    type: "agent_message_chunk";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    parentToolUseId?: string | null;
    messageId?: string;
    content: string;
    lcodeTimeline?: LCodeTimelineMeta;
}
export interface LCodeAgentThoughtChunk {
    type: "agent_thought_chunk";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    parentToolUseId?: string | null;
    content: string;
}
export type LCodeTimelineStatus = "started" | "retrying" | "skipped" | "completed" | "failed" | "interrupted";
export type LCodeTimelineTrigger = "manual" | "auto" | "reactive" | "partial" | "session_memory";
export type LCodeContextCompactionTimelinePhase = "standalone_turn" | "pre_request" | "mid_turn" | "reactive";
export type LCodeTimelineMeta = LCodeContextCompactionTimelineMeta | LCodeGoalVerificationTimelineMeta | LCodeSessionForkTimelineMeta;
export interface LCodeContextCompactionTimelineMeta {
    version: 1;
    kind: "synthetic";
    type: "context_compaction";
    operationId: string;
    status: LCodeTimelineStatus;
    trigger: LCodeTimelineTrigger;
    display: "separator";
    inputId?: InputId;
    command?: string;
    replace?: boolean;
    reason?: string;
    boundaryId?: string;
    summaryMessageId?: string;
    preCompactTokenCount?: number;
    postCompactTokenCount?: number;
    truePostCompactTokenCount?: number;
    attempt?: number;
    maxAttempts?: number;
    phase?: LCodeContextCompactionTimelinePhase;
    startedAt?: number;
    endedAt?: number;
}
export interface LCodeSessionForkTimelineMeta {
    version: 1;
    kind: "synthetic";
    type: "session_fork";
    display: "separator";
    parentSessionId: string;
    targetMessageId: string;
    targetCheckpointId?: string;
    restoredFileCount?: number;
}
export interface LCodeToolCall {
    type: "tool_call";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    toolId: string;
    parentToolUseId?: string | null;
    input: unknown;
    toolName?: string;
    kind: string;
    title: string;
    raw: unknown;
    skillMetadata?: { qualifiedName?: string; pluginId?: string; source?: "agents" | "zcode" | "bundled" | "plugin" | "remote"; };
}
export interface LCodeToolCallUpdate {
    type: "tool_call_update";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    toolId: string;
    parentToolUseId?: string | null;
    status: "pending" | "in_progress" | "completed" | "failed" | "denied" | "stopped";
    title?: string;
    toolName?: string;
    kind?: string;
    input?: unknown;
    content?: unknown;
    error?: string;
    raw: unknown;
    skillMetadata?: { qualifiedName?: string; pluginId?: string; source?: "agents" | "zcode" | "bundled" | "plugin" | "remote"; };
}
export interface LCodePlan { type: "plan"; taskId: string; traceId: TraceId; inputId?: InputId; steps: LCodePlanStep[]; }
export interface LCodePlanStep { id: string; title: string; status: "pending" | "in_progress" | "completed"; }
export interface LCodePermissionRequest {
    type: "permission_request";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    requestId: string;
    description: string;
    kind: string;
    title?: string;
    options: LCodePermissionOption[];
    freeText?: boolean;
    origin?: LCodeInteractionRequestOrigin;
    display?: ToolCallDisplay;
    raw: unknown;
}
export interface LCodeTaskPermissionResponse {
    type: "permission_response";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    requestId: string;
    optionId: string;
    response: LCodePermissionResponse;
}
export interface LCodePermissionOption {
    optionId: string;
    kind: string;
    name: string;
    description?: string;
    response: LCodePermissionResponse;
}
export interface LCodeElicitationRequest {
    type: "elicitation_request";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    requestId: string;
    message: string;
    header?: string;
    options: LCodeElicitationOption[];
    multiSelect?: boolean;
    questions?: LCodeElicitationQuestion[];
    currentQuestionIndex?: number;
    answerDrafts?: Record<string, string[]>;
    origin?: LCodeInteractionRequestOrigin;
    schema?: unknown;
}
export interface LCodeElicitationQuestion { question: string; header: string; options: LCodeElicitationOption[]; multiSelect?: boolean; }
export interface LCodeElicitationOption { value: string; label: string; description?: string; }
export interface LCodeElicitationResponse {
    type: "elicitation_response";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    requestId: string;
    action: "accept" | "decline" | "cancel";
    content?: Record<string, unknown>;
}
export interface LCodeTaskComplete {
    type: "task_complete";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    stopReason: string;
    usage?: LCodeUsage;
}
export interface LCodeTaskRunStarted {
    type: "task_run_started";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    turnId?: string;
    startedAt: number;
}
export interface LCodeGoalIterationStarted {
    type: "goal_iteration_started";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    turnId?: string;
    targetId?: string;
    startedAt: number;
}
export interface LCodeTaskError {
    type: "task_error";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    error: string;
    code?: string;
    detail?: string;
    attribution?: ErrorAttribution;
}
export interface LCodeTaskWarning {
    type: "task_warning";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    warning: string;
    code?: string;
    detail?: string;
}
export interface LCodeUsage {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    reasoningTokens?: number;
    cachedInputTokens?: number;
    cachedWriteInputTokens?: number;
}
export interface LCodeContextCacheUsage {
    inputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    latestHitRate?: number | null;
    hitRateRequestCount?: number;
    totalInputTokens?: number;
    totalCacheReadTokens?: number;
    totalCacheWriteTokens?: number;
    hitRate: number | null;
}
export interface LCodeTaskTokenUsageDelta {
    type: "task_token_usage_delta";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    queryId?: QueryId;
    eventKey: string;
    eventId?: string;
    querySource?: string;
    usage: LCodeUsage;
}
export type LCodeTaskNetworkDebugStatusType = "model_request_started" | "model_request_completed" | "model_request_failed" | "model_retry_scheduled" | "model_stream_stalled";
export interface LCodeTaskNetworkDebugStatus {
    type: "task_network_debug_status";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    queryId?: QueryId;
    eventKey: string;
    eventId?: string;
    statusType: LCodeTaskNetworkDebugStatusType;
    requestId?: string;
    providerId?: string;
    modelId?: string;
    providerKind?: string;
    transport?: string;
    baseURL?: string;
    querySource?: string;
    attempt?: number;
    maxAttempts?: number;
    nextAttempt?: number;
    retryable?: boolean;
    statusCode?: number;
    durationMs?: number;
    delayMs?: number;
    idleMs?: number;
    timeoutMs?: number;
    reason?: string;
    message?: string;
    timestamp?: string;
    requestHeaders: Record<string, string>;
    responseHeaders: Record<string, string>;
    requestHeaderCount: number;
    responseHeaderCount: number;
}
export interface LCodeConfigOptionUpdate {
    type: "config_option_update";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    configOptions: LCodeConfigOption[];
}
export interface LCodeGlmAgentModelStateUpdate extends LCodeGlmAgentModelStateUpdatePayload {
    type: "glm_agent_model_state_update";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
}
export interface LCodeAvailableCommandsUpdate {
    type: "available_commands_update";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    commands: LCodeSlashCommand[];
}
export interface LCodeModeUpdate {
    type: "mode_update";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    currentModeId: string;
    availableModes: LCodeTaskModeInfo[];
}
export interface LCodeApiRetryStatus {
    kind: "api_retry";
    attempt: number;
    maxRetries: number;
    retryDelayMs: number;
    errorStatus: number | null;
    error: string;
}
export interface LCodeSessionInfoUpdate {
    type: "session_info_update";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    title?: string | null;
    apiRetry?: LCodeApiRetryStatus | null;
    target?: LCodeTaskGoalChangedPatch;
}
export interface LCodeGoalVerificationUpdate {
    type: "goal_verification_update";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    verification: LCodeGoalVerification;
}
export interface LCodeUsageUpdate {
    type: "usage_update";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    size: number;
    used: number;
    cost?: { amount: number; currency: string; } | null;
    cache?: LCodeContextCacheUsage;
    breakdown?: LCodeContextUsageBreakdownItem[];
}
export interface LCodeBackgroundTaskControlItemsUpdate {
    type: "background_bash_jobs_update";
    taskId: string;
    traceId: TraceId;
    inputId?: InputId;
    jobs: LCodeBackgroundTaskControlItem[];
}
export interface LCodeTaskSnapshotUpdated {
    type: "task_snapshot_updated";
    workspacePath: string;
    workspaceIdentity?: string;
    workspaceKey: string;
    taskId: string;
    traceId: TraceId;
    reason?: TaskRealtimeReason;
    eventId?: string;
    runId?: string;
    streamWatermark?: TaskStreamWatermark;
}
export type LCodeTaskClientMode = "desktop-continuous" | "web-remote-replayable";
export type LCodeTaskRuntimeCommandStatus = "accepted" | "running" | "failed";
export interface LCodeTaskRuntimeCommandBase {
    commandId: string;
    taskId: string;
    traceId: TraceId;
    queryId?: QueryId;
    workspacePath: string;
    workspaceIdentity?: string;
    workspaceKey: string;
    status: LCodeTaskRuntimeCommandStatus;
    createdAt: number;
    updatedAt: number;
    clientId?: string;
    clientLabel?: string;
    error?: string;
}
export interface LCodeTaskSendPromptCommand extends LCodeTaskRuntimeCommandBase {
    type: "send_prompt";
    content: string;
    attachments?: LCodePromptAttachment[];
    automationId?: string;
}
export type LCodeTaskRuntimeCommand = LCodeTaskSendPromptCommand;
export interface TaskStreamMirrorBatch {
    type: "task_stream_mirror_batch";
    workspacePath: string;
    workspaceIdentity?: string;
    workspaceKey: string;
    taskId: string;
    traceId: TraceId;
    runId: string;
    ownerClientId?: string;
    ownerDeviceLabel?: string;
    batchSeq: number;
    fromSeq: number;
    toSeq: number;
    ops: TaskStreamMirrorOp[];
    terminal: boolean;
}
export interface LCodeSessionFile {
    meta: LCodeTaskMeta;
    messages: LCodePersistedMessage[];
    fileChanges?: LCodePersistedFileChange[];
    turnCheckpoints?: LCodePersistedTurnCheckpoint[];
}
export interface LCodeSessionRuntimeSnapshot {
    pendingPermissions?: LCodePermissionRequest[];
    pendingElicitations?: LCodeElicitationRequest[];
    activeTurnKind?: LCodeSessionActiveTurnKind;
    apiRetry?: LCodeApiRetryStatus | null;
    contextUsage?: {
        used: number;
        size: number;
        cost?: { amount: number; currency: string; } | null;
        cache?: LCodeContextCacheUsage;
        breakdown?: LCodeContextUsageBreakdownItem[];
    };
    streamWatermark?: TaskStreamWatermark;
    pendingCommands?: LCodeTaskRuntimeCommand[];
    plan?: LCodePlanStep[] | null;
    goalStats?: LCodeTaskGoalStats | null;
    goalVerifications?: LCodeGoalVerification[] | null;
    goalVerificationTimeline?: LCodeGoalVerificationTimelineMeta[] | null;
    todoGroups?: LCodeTodoGroup[] | null;
    backgroundBashJobs?: LCodeBackgroundTaskControlItem[];
}
export interface LCodeTaskSnapshotHistory { truncatedBefore: boolean; totalMessages: number; }
export type LCodeTaskSnapshot = LCodeSessionFile & {
    runtime?: LCodeSessionRuntimeSnapshot;
    history?: LCodeTaskSnapshotHistory;
    slashCommands?: LCodeSlashCommand[];
    configOptions?: LCodeConfigOption[];
};
export type LCodeTurnFileState = "applied" | "reverted";
export interface LCodePersistedFileChange { turnIndex: number; snapshots: LCodePersistedFileSnapshot[]; fileState?: LCodeTurnFileState; }
export interface LCodePersistedTurnCheckpoint { turnIndex: number; baseFileCheckpointId: string; resultFileCheckpointId?: string; }
export interface LCodePersistedFileSnapshot {
    path: string;
    beforeContent: string | null;
    afterContent: string;
    writeCount: number;
    contentRefs?: LCodeTaskSnapshotFileContentRef[];
}
export type LCodePersistedMessagePart = { type: "content"; content: string; } | { type: "thought"; content: string; } | { type: "tool-call"; toolIndex: number; };
export type LCodeAssistantMessageFeedback = "like" | "dislike";
export type LCodeAssistantCheckpointState = "partial";
export type LCodeAssistantCheckpointReason = "tool_completed" | "part_boundary" | "periodic";
export interface LCodePersistedMessage {
    id?: string;
    mergedMessageIds?: string[];
    role: "user" | "assistant";
    content: string;
    timestamp: number;
    goalIteration?: number;
    model?: string;
    characterCount?: number;
    durationMs?: number;
    interrupted?: boolean;
    feedback?: LCodeAssistantMessageFeedback;
    attachments?: LCodePromptAttachment[];
    tools?: LCodePersistedToolCall[];
    thought?: string;
    parts?: LCodePersistedMessagePart[];
    checkpointState?: LCodeAssistantCheckpointState;
    checkpointReason?: LCodeAssistantCheckpointReason;
    checkpointUpdatedAt?: number;
    turnIndex?: number;
    bodyRefs?: LCodeTaskSnapshotBodyRef[];
    toolSlice?: LCodeTaskSnapshotToolSlice;
    syntheticTimeline?: LCodeTimelineMeta;
}
export type LCodeTaskSnapshotBodyField = "content" | "thought";
export interface LCodeTaskSnapshotBodyRef {
    field: LCodeTaskSnapshotBodyField;
    refId: string;
    hash: string;
    fullBytes: number;
    previewBytes: number;
}
export type LCodeTaskSnapshotToolField = "input" | "output" | "raw";
export type LCodeTaskSnapshotFileContentField = "beforeContent" | "afterContent";
export interface LCodeTaskSnapshotToolFieldRef {
    field: LCodeTaskSnapshotToolField;
    refId: string;
    hash: string;
    fullBytes: number;
    previewBytes: number;
}
export interface LCodeTaskSnapshotFileContentRef {
    field: LCodeTaskSnapshotFileContentField;
    refId: string;
    hash: string;
    fullBytes: number;
    previewBytes: number;
}
export interface LCodeTaskSnapshotToolSlice {
    persistedMessageIndex: number;
    totalTools: number;
    startToolIndex: number;
    endToolIndexExclusive: number;
}
export interface LCodePersistedToolCall {
    toolName?: string;
    title?: string;
    kind?: string;
    status?: "completed" | "failed" | "denied" | "stopped";
    input: unknown;
    output?: unknown;
    error?: string;
    raw?: unknown;
    snapshotRefs?: LCodeTaskSnapshotToolFieldRef[];
}
export type TaskRealtimeReason = "task_created" | "user_message_saved" | "assistant_message_saved" | "task_status_changed" | "task_meta_changed" | "task_model_changed" | "task_title_changed" | "task_pinned" | "task_unpinned" | "task_archived" | "task_unarchived" | "task_deleted" | "stream_mirror_gap" | "stream_mirror_owner_lost";
export interface TaskStreamMirrorUserMessageOp {
    kind: "user_message";
    messageId: string;
    content: string;
    attachments?: LCodePromptAttachment[];
    timestamp: number;
}
export interface TaskStreamMirrorStreamEventOp { kind: "stream_event"; event: TaskStreamMirrorableEvent; }
export type TaskStreamMirrorOp = (TaskStreamMirrorUserMessageOp & { seq: number; }) | (TaskStreamMirrorStreamEventOp & { seq: number; });
export interface TaskStreamWatermark { runId: string; opSeq: number; }
