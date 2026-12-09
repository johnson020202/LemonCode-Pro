import type { BackgroundBashOutputResult, SessionDebugSnapshot } from "@lcode/shared";
import type { GitFileMutationJournal } from "@lcode/shared";
import type { Event, IDisposable } from "@lcode/rpc";
import { ServiceChannels } from "@lcode/shared";
import type { AppUsageRange, AppUsageSnapshot, LCodeTaskTokenUsageResult } from "@lcode/shared";
import type { LCodeAutomation, LCodeAutomationRun } from "@lcode/shared";
import type { LCodeStorageStartupState, LCodeDeliveryKind, LCodeAgentMcpServer, LCodeBackgroundTurnAttribution, TraceId, LCodeSessionCompactResult, LCodeSessionGoalAction, LCodeSessionGoalResult, LCodeMessageWithParts, LCodeSessionImportDeviceSyncParams, LCodeSessionImportDeviceSyncResult, LCodeSessionSyncStartResult, ModelSelection, LCodeSessionImportHistory, LCodePermissionRequestParams, AgentLaneResourceSample, LCodeMcpTelemetryEvent, LCodeMcpResourceSample, LCodeToolExecResource, LCodeProcessChildProcess, LCodeMcpListResult, LCodePluginsListResult, LCodePluginsOverviewResult, LCodePluginsMarketplaceMutationResult, LCodePluginsInstallResult, LCodePluginsReferenceCatalogResult, LCodeSkillsReferenceCatalogResult, LCodeWorkflowsDeleteResult, LCodeWorkflowsGetResult, LCodeWorkflowsListResult, LCodeWorkflowsMoveResult, LCodeWorkflowsRunsResult, LCodeWorkflowsUpdateMetaResult, LCodePluginsUninstallResult, LCodePluginsRestoreBuiltinResult, LCodePluginsConfigureResult, LCodePluginsDescribeResult, LCodePluginsValidateResult, LCodePluginsSetEnabledResult, LCodePluginsCancelOperationResult, LCodePluginOperationProgressNotification, LCodeProviderTestModelConnectivityParams, LCodeProviderTestModelConnectivityResult, LCodeUserInputRequestParams, LCodeUserInputResponse, LCodeSessionEvent, LCodeSessionInfo, LCodeSessionMode, LCodeSessionPersistence, LCodeSessionSendResult, LCodeSessionRequestRuntimePreferencesParams, LCodeSessionRuntimePreferencesResult, LCodeSessionStateSnapshot, LCodeSessionSubagentsResult, LCodeStateUpdatedNotification, LCodeTaskClientMode, LCodeBrowserAmbientContext, LCodeWorkspacePresentation, LCodeWorkspaceGenerateTextResult, LCodeWorkspaceGenerateTextParams, LCodeWorkspaceHookTrustGrantResult } from "@lcode/shared";
import type { ClientHello, CommandAck, CommandEnvelope, CommandKey, CommandsQueryResult, ConversationTopicWireCandidate, ConversationTelemetryFact, CuaPermissionObservation, ConversationRowTarget, HelloMessage, SessionsIndexTopicWireCandidate, V4AttachmentBeginResult, V4AttachmentChunkResult, V4AttachmentCommitResult, V4AttachmentPreviewSourceResult, V4AttachmentReadResult, V4ConversationAttachmentReadResult, V4ConversationAttachmentStatResult, V4ConnectionFlowState, V4ConversationFileChangesResult, V4ConversationFileRewindPreviewResult, V4ConversationPlansResult, V4ConversationWorkflowRunEventsResult, V4ConversationWorkflowRunArtifactDataResult, V4ConversationWorkflowRunArtifactReadResult, V4ConversationWorkflowRunArtifactsResult, V4ConversationWorkflowRunNodeResultResult, V4ConversationWorkflowRunWorkspaceResult, V4ConversationWorkflowRunsResult, V4ConversationRowsRangeResult, V4ConversationResyncResult, V4ConversationSubscribeResult, V4SessionsIndexSubscribeResult, V4WorkspaceConfigSubscribeResult, WorkspaceConfigTopicWireCandidate } from "@lcode/shared/lcode-protocol-v4";
import { createServiceDescriptor } from "../descriptors.js";
export * from "./lcodeAgentPluginParams.js";
export * from "./lcodeAgentWorkflowParams.js";
import type { LCodeAgentAddPluginMarketplaceParams, LCodeAgentAutomationIdParams, LCodeAgentCancelPluginOperationParams, LCodeAgentConfigurePluginParams, LCodeAgentResetPluginConfigParams, LCodeAgentCreateAutomationParams, LCodeAgentDeleteAutomationRunParams, LCodeAgentDescribePluginParams, LCodeAgentInstallPluginParams, LCodeAgentListMcpServerStatusesParams, LCodeAgentPluginViewParams, LCodeAgentPluginReferenceCatalogParams, LCodeAgentSkillReferenceCatalogParams, LCodeAgentResolveSuggestedPluginReferenceParams, LCodeAgentRemovePluginMarketplaceParams, LCodeAgentRestoreBuiltinPluginParams, LCodeAgentSetPluginEnabledParams, LCodeAgentSetAutomationEnabledParams, LCodeAgentUninstallPluginParams, LCodeAgentUpdatePluginMarketplaceParams, LCodeAgentUpdatePluginParams, LCodeAgentUpdateAutomationParams, LCodeAgentValidatePluginParams, LCodeAgentWorkspaceTarget } from "./lcodeAgentPluginParams.js";
import type { LCodeAgentDeleteSavedWorkflowParams, LCodeAgentGetSavedWorkflowParams, LCodeAgentListSavedWorkflowRunsParams, LCodeAgentListSavedWorkflowsParams, LCodeAgentMoveSavedWorkflowParams, LCodeAgentUpdateSavedWorkflowMetaParams } from "./lcodeAgentWorkflowParams.js";
export interface LCodeAgentSessionTarget extends LCodeAgentWorkspaceTarget { sessionId: string; }
export interface LCodeAgentResumeSessionParams extends LCodeAgentSessionTarget {
    model?: ModelSelection;
    thoughtLevel?: string;
    mcpServers?: LCodeAgentMcpServer[];
    toolAllowlist?: string[];
    toolDenylist?: string[];
}
export interface LCodeAgentInitializeResult {
    available: boolean;
    workspaceKey: string;
    protocolName?: string;
    protocolVersion?: number;
    transportKind?: "stdio" | "websocket";
    reason?: string;
    reasonCode?: "provider_not_ready";
}
export interface LCodeAgentRunAutomationNowResult { status: "queued" | "duplicate"; }
export interface LCodeAgentWorkspaceRuntimeIdentity { generation: number; identity: string; processId?: number; workspaceKey: string; }
export const LCODE_AGENT_RUNTIME_UNAVAILABLE_CODE = "LCODE_AGENT_RUNTIME_UNAVAILABLE";
export type LCodeAgentRuntimePolicy = "start-if-needed" | "existing-only";
export interface LCodeAgentRuntimeLifecycleEvent extends LCodeAgentWorkspaceTarget {
    workspaceKey: string;
    runtimeIdentity: LCodeAgentWorkspaceRuntimeIdentity;
    state: "available" | "unavailable";
}
export type LCodeAgentCuaPermissionObservation = CuaPermissionObservation & LCodeAgentWorkspaceTarget;
export interface LCodeAgentCreateSessionParams extends LCodeAgentWorkspaceTarget {
    sessionId?: string;
    sessionTraceId?: TraceId;
    parentSessionId?: string;
    mode?: LCodeSessionMode;
    model?: ModelSelection;
    persistence?: LCodeSessionPersistence;
    thoughtLevel?: string;
    titleGenerationEnabled?: boolean;
    mcpServers?: LCodeAgentMcpServer[];
    toolAllowlist?: string[];
    toolDenylist?: string[];
    importedHistory?: LCodeSessionImportHistory;
}
export interface LCodeAgentListSessionsParams extends LCodeAgentWorkspaceTarget {
    sessionIds?: string[];
    runtimePolicy?: LCodeAgentRuntimePolicy;
    includeArchived?: boolean;
    limit?: number;
}
export interface LCodeAgentListSessionSubagentsParams extends LCodeAgentSessionTarget {
    endedCursor?: string;
    endedLimit?: number;
    remoteSessionId?: string;
}
export interface LCodeAgentAppUsageParams { range: AppUsageRange; timeZone?: string; }
export interface LCodeAgentTaskTokenUsageParams extends LCodeAgentSessionTarget { }
export interface LCodeAgentReadSessionParams extends LCodeAgentSessionTarget {
    deliveryKind?: LCodeDeliveryKind;
    messageLimit?: number;
    afterSeq?: number;
    runtimePolicy?: LCodeAgentRuntimePolicy;
}
export interface LCodeAgentReadSessionMessagesParams extends LCodeAgentSessionTarget { afterMessageId?: string; limit?: number; }
export interface LCodeAgentReadSessionEventsParams extends LCodeAgentSessionTarget { afterSeq?: number; limit?: number; }
export type LCodeAgentReadWorkspacePresentationParams = LCodeAgentWorkspaceTarget;
export interface LCodeAgentGrantWorkspaceHookTrustParams extends LCodeAgentWorkspaceTarget {
    bundleDigest: string;
    hookDeclarationDigest: string;
}
export interface LCodeAgentSendPromptParamsBase extends LCodeAgentSessionTarget {
    modelSelection?: ModelSelection;
    modelExecution?: import("@lcode/shared/lcode-protocol-v4").CommandPayloadMap["sendText"]["modelExecution"];
    inputId?: string;
    queryId?: string;
    messageId?: string;
    sessionTraceId?: TraceId;
    content: string;
    attachments?: Record<string, unknown>[];
    browserAmbientContext?: LCodeBrowserAmbientContext;
    clientMode?: LCodeTaskClientMode;
    expectedRevision?: number;
    expectedProviderRevision?: string;
    runtimeProviderHeaders?: Record<string, string>;
    toolDenylist?: string[];
}
export type LCodeAgentSendPromptParams = LCodeAgentSendPromptParamsBase & LCodeBackgroundTurnAttribution;
export interface LCodeAgentCompactParams extends LCodeAgentSessionTarget { inputId?: string; instructions?: string; expectedRevision?: number; }
export interface LCodeAgentGoalParams extends LCodeAgentSessionTarget {
    inputId?: string;
    action: LCodeSessionGoalAction;
    objective?: string;
    expectedRevision?: number;
}
export interface LCodeAgentSetModelParams extends LCodeAgentSessionTarget {
    model: ModelSelection;
    expectedRevision?: number;
    persistAsWorkspaceLastUsed?: boolean;
}
export interface LCodeAgentSetThoughtLevelParams extends LCodeAgentSessionTarget {
    thoughtLevel?: string;
    expectedRevision?: number;
    persistAsWorkspaceLastUsed?: boolean;
}
export interface LCodeAgentSetModeParams extends LCodeAgentSessionTarget { mode: LCodeSessionMode; expectedRevision?: number; }
export interface LCodeAgentGenerateWorkspaceTextParams extends LCodeAgentWorkspaceTarget {
    selection: LCodeWorkspaceGenerateTextParams["selection"];
    prompt?: string;
    messages?: LCodeWorkspaceGenerateTextParams["messages"];
    tools?: LCodeWorkspaceGenerateTextParams["tools"];
    querySource: string;
    maxOutputTokens?: number;
    signal?: AbortSignal;
    requestTimeoutMs?: number;
}
export interface LCodeAgentTestModelConnectivityParams extends LCodeAgentWorkspaceTarget {
    selection: LCodeProviderTestModelConnectivityParams["selection"];
    mode?: LCodeProviderTestModelConnectivityParams["mode"];
    signal?: AbortSignal;
}
export interface LCodeAgentSessionRuntimePreferencesRequest extends LCodeSessionRequestRuntimePreferencesParams { requestId: string; }
export interface LCodeAgentRespondSessionRuntimePreferencesParams {
    requestId: string;
    resolution: { status: "resolved"; preferences: LCodeSessionRuntimePreferencesResult; } | { status: "failed"; message: string; };
}
export interface LCodeAgentSessionSubscribeParams extends LCodeAgentSessionTarget {
    deliveryKind: LCodeDeliveryKind;
    afterSeq?: number;
    includeSnapshot?: boolean;
    eventCoalescing?: { mode: "background-summary"; intervalMs?: number; };
}
export interface LCodeAgentConversationSubscribeParams extends LCodeAgentSessionTarget {
    base?: { logEpoch: string; seq: number; };
    visibility?: "foreground" | "background";
}
export interface LCodeAgentConversationUnsubscribeParams extends LCodeAgentWorkspaceTarget {
    subscriptionId: string;
    runtimePolicy?: LCodeAgentRuntimePolicy;
}
export interface LCodeAgentConversationResyncParams extends LCodeAgentWorkspaceTarget {
    subscriptionId: string;
    base: { logEpoch: string; seq: number; } | null;
    forceSnapshot?: boolean;
    runtimePolicy?: LCodeAgentRuntimePolicy;
}
export interface LCodeAgentConversationRowsRangeParams extends LCodeAgentSessionTarget { beforeRowId?: number; limit: number; }
export type LCodeAgentConversationPlansParams = LCodeAgentSessionTarget;
export interface LCodeAgentConversationWorkflowRunEventsParams extends LCodeAgentSessionTarget {
    runId: string;
    afterSequence?: number;
    limit?: number;
}
export interface LCodeAgentConversationWorkflowRunsParams extends LCodeAgentSessionTarget { limit?: number; }
export interface LCodeAgentConversationWorkflowRunArtifactsParams extends LCodeAgentSessionTarget { runId: string; }
export interface LCodeAgentConversationWorkflowRunArtifactDataParams extends LCodeAgentSessionTarget {
    runId: string;
    artifactId: string;
    afterSequence?: number;
    limit?: number;
}
export interface LCodeAgentConversationWorkflowRunArtifactReadParams extends LCodeAgentSessionTarget {
    runId: string;
    artifactId: string;
    version: number;
    offset: number;
    limit: number;
}
export interface LCodeAgentConversationWorkflowRunWorkspaceParams extends LCodeAgentSessionTarget { runId: string; }
export interface LCodeAgentConversationWorkflowRunNodeResultParams extends LCodeAgentSessionTarget {
    runId: string;
    siteId: string;
    ordinal: number;
    maxBytes?: number;
}
export interface LCodeAgentBackgroundBashOutputParams extends LCodeAgentSessionTarget { workId: string; }
export interface LCodeAgentConversationFileChangesParams extends LCodeAgentSessionTarget {
    target: ConversationRowTarget;
    baseRevision: number;
    baseLogEpoch: string;
}
export interface LCodeAgentConversationFileRewindPreviewParams extends LCodeAgentSessionTarget {
    target: ConversationRowTarget;
    baseRevision: number;
    baseLogEpoch: string;
}
export interface LCodeAgentConversationCommandParams extends LCodeAgentWorkspaceTarget {
    envelope: CommandEnvelope;
    clientMode?: LCodeTaskClientMode;
}
export interface LCodeAgentCommandsQueryParams extends LCodeAgentWorkspaceTarget { clock?: true; commands: CommandKey[]; }
export interface LCodeAgentAttachmentBeginParams extends LCodeAgentWorkspaceTarget {
    sessionId?: string;
    draftId?: string;
    uploadId: string;
    fileName: string;
    mime: string;
    totalBytes: number;
    totalChunks: number;
    checksum: string;
}
export interface LCodeAgentAttachmentChunkParams extends LCodeAgentWorkspaceTarget {
    sessionId?: string;
    draftId?: string;
    uploadId: string;
    chunkIndex: number;
    dataBase64: string;
}
export interface LCodeAgentAttachmentTerminalParams extends LCodeAgentWorkspaceTarget { sessionId?: string; draftId?: string; uploadId: string; }
export interface LCodeAgentAttachmentReadParams extends LCodeAgentSessionTarget {
    ref: string;
    target?: ConversationRowTarget;
    attachmentIndex?: number;
    offset: number;
    limit: number;
}
export interface LCodeAgentConversationAttachmentReadParams extends LCodeAgentSessionTarget {
    ref: string;
    target: ConversationRowTarget;
    attachmentIndex: number;
    offset: number;
    limit: number;
}
export interface LCodeAgentConversationAttachmentStatParams extends LCodeAgentSessionTarget {
    ref: string;
    target: ConversationRowTarget;
    attachmentIndex: number;
}
export interface LCodeAgentAttachmentPreviewSourceParams extends LCodeAgentSessionTarget {
    ref: string;
    target?: ConversationRowTarget;
    attachmentIndex?: number;
}
export interface LCodeAgentConnectionFlowParams extends LCodeAgentWorkspaceTarget { state: V4ConnectionFlowState; }
export interface LCodeAgentSessionsIndexSubscribeParams extends LCodeAgentWorkspaceTarget {
    base?: { logEpoch: string; seq: number; };
    visibility?: "foreground" | "background";
    subscriberScope?: string;
    runtimePolicy?: LCodeAgentRuntimePolicy;
}
export interface LCodeAgentWorkspaceConfigSubscribeParams extends LCodeAgentWorkspaceTarget {
    base?: { logEpoch: string; seq: number; };
    visibility?: "foreground" | "background";
    subscriberScope?: string;
    runtimePolicy?: LCodeAgentRuntimePolicy;
}
export type LCodeAgentServiceEvent = { type: "session.event"; event: LCodeSessionEvent; } | { type: "state.updated"; notification: LCodeStateUpdatedNotification; } | { type: "permission.request"; request: LCodePermissionRequestParams; } | { type: "userInput.request"; request: LCodeUserInputRequestParams; } | { type: "userInput.response"; requestId: string; response: LCodeUserInputResponse; } | { type: "snapshot"; snapshot: LCodeSessionStateSnapshot; };
export interface LCodeAgentAppRuntimePreferences { askUserQuestionAutoResolutionEnabled: boolean; modelIoFullRetentionEnabled?: boolean; }
export interface LCodeAgentLocalRuntimeChildProcesses {
    pid: number;
    provider: string;
    workspacePath: string;
    lane?: string;
    children: LCodeProcessChildProcess[];
}
export interface LCodeAgentStorageStartupSnapshot { generation: number; state: LCodeStorageStartupState | null; }
export interface ILCodeAgentService {
    prepareStorage(params: LCodeAgentWorkspaceTarget): Promise<void>;
    getStorageStartupState(params: LCodeAgentWorkspaceTarget): Promise<LCodeAgentStorageStartupSnapshot | null>;
    onDynamicStorageStartupState(params: LCodeAgentWorkspaceTarget): Event<LCodeAgentStorageStartupSnapshot>;
    initialize(params: LCodeAgentWorkspaceTarget): Promise<LCodeAgentInitializeResult>;
    syncAppRuntimePreferences(preferences: LCodeAgentAppRuntimePreferences): Promise<void>;
    getWorkspaceRuntimeIdentity(params: LCodeAgentWorkspaceTarget): Promise<LCodeAgentWorkspaceRuntimeIdentity>;
    createSession(params: LCodeAgentCreateSessionParams): Promise<LCodeSessionStateSnapshot>;
    resumeSession(params: LCodeAgentResumeSessionParams): Promise<LCodeSessionStateSnapshot>;
    listSessions(params: LCodeAgentListSessionsParams): Promise<LCodeSessionInfo[]>;
    listSessionSubagents(params: LCodeAgentListSessionSubagentsParams): Promise<LCodeSessionSubagentsResult>;
    getAppUsageStats(params: LCodeAgentAppUsageParams): Promise<AppUsageSnapshot>;
    getTaskTokenUsage(params: LCodeAgentTaskTokenUsageParams): Promise<LCodeTaskTokenUsageResult>;
    readSession(params: LCodeAgentReadSessionParams): Promise<LCodeSessionStateSnapshot>;
    readSessionMessages(params: LCodeAgentReadSessionMessagesParams): Promise<LCodeMessageWithParts[]>;
    importDeviceSync(params: LCodeAgentWorkspaceTarget & { snapshot: LCodeSessionImportDeviceSyncParams["snapshot"]; }): Promise<LCodeSessionImportDeviceSyncResult>;
    startDeviceSync(params: LCodeAgentSessionTarget & { workspaceKey: string; }): Promise<LCodeSessionSyncStartResult>;
    stopDeviceSync(params: LCodeAgentSessionTarget): Promise<void>;
    readSessionDebug(params: LCodeAgentSessionTarget): Promise<SessionDebugSnapshot>;
    readSessionEvents(params: LCodeAgentReadSessionEventsParams): Promise<LCodeSessionEvent[]>;
    readWorkspacePresentation(params: LCodeAgentReadWorkspacePresentationParams): Promise<LCodeWorkspacePresentation>;
    grantWorkspaceHookTrust(params: LCodeAgentGrantWorkspaceHookTrustParams): Promise<LCodeWorkspaceHookTrustGrantResult>;
    listMcpServerStatuses(params: LCodeAgentListMcpServerStatusesParams): Promise<LCodeMcpListResult>;
    listPlugins(params: LCodeAgentPluginViewParams): Promise<LCodePluginsListResult>;
    getPluginReferenceCatalog(params: LCodeAgentPluginReferenceCatalogParams): Promise<LCodePluginsReferenceCatalogResult>;
    getSkillReferenceCatalog(params: LCodeAgentSkillReferenceCatalogParams): Promise<LCodeSkillsReferenceCatalogResult>;
    listSavedWorkflows(params: LCodeAgentListSavedWorkflowsParams): Promise<LCodeWorkflowsListResult>;
    getSavedWorkflow(params: LCodeAgentGetSavedWorkflowParams): Promise<LCodeWorkflowsGetResult>;
    updateSavedWorkflowMeta(params: LCodeAgentUpdateSavedWorkflowMetaParams): Promise<LCodeWorkflowsUpdateMetaResult>;
    deleteSavedWorkflow(params: LCodeAgentDeleteSavedWorkflowParams): Promise<LCodeWorkflowsDeleteResult>;
    listSavedWorkflowRuns(params: LCodeAgentListSavedWorkflowRunsParams): Promise<LCodeWorkflowsRunsResult>;
    moveSavedWorkflow(params: LCodeAgentMoveSavedWorkflowParams): Promise<LCodeWorkflowsMoveResult>;
    resolveSuggestedPluginReference(params: LCodeAgentResolveSuggestedPluginReferenceParams): Promise<import("@lcode/shared").LCodePluginsResolveSuggestedReferenceResult>;
    onDynamicPluginOperationProgress(operationId: string): Event<LCodePluginOperationProgressNotification>;
    getPluginsOverview(params: LCodeAgentPluginViewParams): Promise<LCodePluginsOverviewResult>;
    collectLocalRuntimeChildProcesses(signal?: AbortSignal): Promise<LCodeAgentLocalRuntimeChildProcesses[]>;
    addPluginMarketplace(params: LCodeAgentAddPluginMarketplaceParams): Promise<LCodePluginsMarketplaceMutationResult>;
    removePluginMarketplace(params: LCodeAgentRemovePluginMarketplaceParams): Promise<LCodePluginsMarketplaceMutationResult>;
    updatePluginMarketplace(params: LCodeAgentUpdatePluginMarketplaceParams): Promise<LCodePluginsMarketplaceMutationResult>;
    installPlugin(params: LCodeAgentInstallPluginParams): Promise<LCodePluginsInstallResult>;
    cancelPluginOperation(params: LCodeAgentCancelPluginOperationParams): Promise<LCodePluginsCancelOperationResult>;
    uninstallPlugin(params: LCodeAgentUninstallPluginParams): Promise<LCodePluginsUninstallResult>;
    updatePlugin(params: LCodeAgentUpdatePluginParams): Promise<LCodePluginsInstallResult>;
    restoreBuiltinPlugin(params: LCodeAgentRestoreBuiltinPluginParams): Promise<LCodePluginsRestoreBuiltinResult>;
    configurePlugin(params: LCodeAgentConfigurePluginParams): Promise<LCodePluginsConfigureResult>;
    resetPluginConfig(params: LCodeAgentResetPluginConfigParams): Promise<LCodePluginsConfigureResult>;
    validatePlugin(params: LCodeAgentValidatePluginParams): Promise<LCodePluginsValidateResult>;
    describePlugin(params: LCodeAgentDescribePluginParams): Promise<LCodePluginsDescribeResult>;
    setPluginEnabled(params: LCodeAgentSetPluginEnabledParams): Promise<LCodePluginsSetEnabledResult>;
    listAutomations(params: LCodeAgentWorkspaceTarget): Promise<LCodeAutomation[]>;
    listAllAutomations(): Promise<LCodeAutomation[]>;
    createAutomation(params: LCodeAgentCreateAutomationParams): Promise<LCodeAutomation>;
    updateAutomation(params: LCodeAgentUpdateAutomationParams): Promise<LCodeAutomation | null>;
    deleteAutomation(params: LCodeAgentAutomationIdParams): Promise<void>;
    setAutomationEnabled(params: LCodeAgentSetAutomationEnabledParams): Promise<void>;
    restartAutomation(params: LCodeAgentAutomationIdParams): Promise<void>;
    runAutomationNow(params: LCodeAgentAutomationIdParams): Promise<LCodeAgentRunAutomationNowResult>;
    listAutomationRuns(params: LCodeAgentAutomationIdParams): Promise<LCodeAutomationRun[]>;
    deleteAutomationRun(params: LCodeAgentDeleteAutomationRunParams): Promise<void>;
    generateWorkspaceText(params: LCodeAgentGenerateWorkspaceTextParams): Promise<LCodeWorkspaceGenerateTextResult>;
    getWorkspaceFileMutationJournal(params: LCodeAgentWorkspaceTarget & { paths: string[]; }): Promise<GitFileMutationJournal>;
    testModelConnectivity(params: LCodeAgentTestModelConnectivityParams): Promise<LCodeProviderTestModelConnectivityResult>;
    sendPrompt(params: LCodeAgentSendPromptParams): Promise<LCodeSessionSendResult>;
    compactSession(params: LCodeAgentCompactParams): Promise<LCodeSessionCompactResult>;
    goalSession(params: LCodeAgentGoalParams): Promise<LCodeSessionGoalResult>;
    closeSession(params: LCodeAgentSessionTarget & { expectedPersistence?: "deferred" | "immediate"; }): Promise<boolean>;
    cleanupWorktreeSessions(params: LCodeAgentWorkspaceTarget & { cleanup: import("@lcode/shared").LCodeSessionWorktreeCleanupParams; }): Promise<{ sessionIds: string[]; }>;
    rebindWorktreeSessions(params: LCodeAgentWorkspaceTarget & { rebind: import("@lcode/shared").LCodeSessionWorktreeRebindParams; }): Promise<import("@lcode/shared").LCodeSessionWorktreeRebindResult>;
    setModel(params: LCodeAgentSetModelParams): Promise<LCodeSessionStateSnapshot>;
    setThoughtLevel(params: LCodeAgentSetThoughtLevelParams): Promise<LCodeSessionStateSnapshot>;
    setMode(params: LCodeAgentSetModeParams): Promise<LCodeSessionStateSnapshot>;
    respondSessionRuntimePreferences(params: LCodeAgentRespondSessionRuntimePreferencesParams): Promise<void>;
    onDynamicSessionRuntimePreferencesRequest(): Event<LCodeAgentSessionRuntimePreferencesRequest>;
    onDynamicProcessResourceSample(): Event<AgentLaneResourceSample>;
    onDynamicMcpTelemetry(): Event<LCodeMcpTelemetryEvent>;
    onDynamicMcpResourceSamples(): Event<LCodeMcpResourceSample[]>;
    onDynamicToolExecResource(): Event<LCodeToolExecResource>;
    onDynamicSessionEvent(params: LCodeAgentSessionSubscribeParams): Event<LCodeAgentServiceEvent>;
    helloConversationV4(): Promise<HelloMessage>;
    initializeConversationV4(clientHello: ClientHello): Promise<void>;
    setConnectionFlowStateV4(params: LCodeAgentConnectionFlowParams): Promise<void>;
    subscribeConversationV4(params: LCodeAgentConversationSubscribeParams): Promise<V4ConversationSubscribeResult>;
    resyncConversationV4(params: LCodeAgentConversationResyncParams): Promise<V4ConversationResyncResult>;
    unsubscribeConversationV4(params: LCodeAgentConversationUnsubscribeParams): Promise<void>;
    conversationRowsRangeV4(params: LCodeAgentConversationRowsRangeParams): Promise<V4ConversationRowsRangeResult>;
    conversationPlansV4(params: LCodeAgentConversationPlansParams): Promise<V4ConversationPlansResult>;
    conversationWorkflowRunEventsV4(params: LCodeAgentConversationWorkflowRunEventsParams): Promise<V4ConversationWorkflowRunEventsResult>;
    conversationWorkflowRunsV4(params: LCodeAgentConversationWorkflowRunsParams): Promise<V4ConversationWorkflowRunsResult>;
    conversationWorkflowRunArtifactsV4(params: LCodeAgentConversationWorkflowRunArtifactsParams): Promise<V4ConversationWorkflowRunArtifactsResult>;
    conversationWorkflowRunArtifactDataV4(params: LCodeAgentConversationWorkflowRunArtifactDataParams): Promise<V4ConversationWorkflowRunArtifactDataResult>;
    conversationWorkflowRunArtifactReadV4(params: LCodeAgentConversationWorkflowRunArtifactReadParams): Promise<V4ConversationWorkflowRunArtifactReadResult>;
    conversationWorkflowRunWorkspaceV4(params: LCodeAgentConversationWorkflowRunWorkspaceParams): Promise<V4ConversationWorkflowRunWorkspaceResult>;
    conversationWorkflowRunNodeResultV4(params: LCodeAgentConversationWorkflowRunNodeResultParams): Promise<V4ConversationWorkflowRunNodeResultResult>;
    backgroundBashOutputV4(params: LCodeAgentBackgroundBashOutputParams): Promise<BackgroundBashOutputResult>;
    conversationFileChangesV4(params: LCodeAgentConversationFileChangesParams): Promise<V4ConversationFileChangesResult>;
    conversationFileRewindPreviewV4(params: LCodeAgentConversationFileRewindPreviewParams): Promise<V4ConversationFileRewindPreviewResult>;
    sendConversationCommandV4(params: LCodeAgentConversationCommandParams): Promise<CommandAck>;
    queryConversationCommandsV4(params: LCodeAgentCommandsQueryParams): Promise<CommandsQueryResult>;
    attachmentBeginV4(params: LCodeAgentAttachmentBeginParams): Promise<V4AttachmentBeginResult>;
    attachmentChunkV4(params: LCodeAgentAttachmentChunkParams): Promise<V4AttachmentChunkResult>;
    attachmentCommitV4(params: LCodeAgentAttachmentTerminalParams): Promise<V4AttachmentCommitResult>;
    attachmentAbortV4(params: LCodeAgentAttachmentTerminalParams): Promise<void>;
    attachmentPreviewSourceV4(params: LCodeAgentAttachmentPreviewSourceParams): Promise<V4AttachmentPreviewSourceResult>;
    attachmentReadV4(params: LCodeAgentAttachmentReadParams): Promise<V4AttachmentReadResult>;
    conversationAttachmentReadV4(params: LCodeAgentConversationAttachmentReadParams): Promise<V4ConversationAttachmentReadResult>;
    conversationAttachmentStatV4(params: LCodeAgentConversationAttachmentStatParams): Promise<V4ConversationAttachmentStatResult>;
    onDynamicConversationFrame(params: LCodeAgentWorkspaceTarget): Event<ConversationTopicWireCandidate>;
    onDynamicLocalTtftFacts(params: LCodeAgentWorkspaceTarget): Event<import("@lcode/shared").LocalTtftFacts>;
    onDynamicConversationTelemetryFact(params: LCodeAgentWorkspaceTarget): Event<ConversationTelemetryFact>;
    onDynamicCuaPermissionObservation(): Event<LCodeAgentCuaPermissionObservation>;
    subscribeSessionsIndexV4(params: LCodeAgentSessionsIndexSubscribeParams): Promise<V4SessionsIndexSubscribeResult>;
    resyncSessionsIndexV4(params: LCodeAgentConversationResyncParams): Promise<V4ConversationResyncResult>;
    unsubscribeSessionsIndexV4(params: LCodeAgentConversationUnsubscribeParams): Promise<void>;
    onDynamicSessionsIndexFrame(params: LCodeAgentWorkspaceTarget): Event<SessionsIndexTopicWireCandidate>;
    subscribeWorkspaceConfigV4(params: LCodeAgentWorkspaceConfigSubscribeParams): Promise<V4WorkspaceConfigSubscribeResult>;
    resyncWorkspaceConfigV4(params: LCodeAgentConversationResyncParams): Promise<V4ConversationResyncResult>;
    unsubscribeWorkspaceConfigV4(params: LCodeAgentConversationUnsubscribeParams): Promise<void>;
    onDynamicWorkspaceConfigFrame(params: LCodeAgentWorkspaceTarget): Event<WorkspaceConfigTopicWireCandidate>;
    onAgentRuntimeRestarted(listener: (event: { workspaceKey: string; }) => void): IDisposable;
    onAgentRuntimeLifecycle?: (listener: (event: LCodeAgentRuntimeLifecycleEvent) => void) => IDisposable;
    hasActiveCuaOperationTurn(): boolean;
    disposeWorkspace(params: LCodeAgentWorkspaceTarget): Promise<void>;
    disposeAll(): void;
}
export const ILCodeAgentService = createServiceDescriptor<ILCodeAgentService>(ServiceChannels.LCodeAgent);
