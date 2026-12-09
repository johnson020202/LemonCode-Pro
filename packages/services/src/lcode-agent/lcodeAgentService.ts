import { requestPluginReferenceCatalog } from "#src/lcode-agent/pluginReferenceCatalogRequest.js";
import { handleWorktreeRequest, isWorktreeRequest } from "./worktreeRequests.js";
import { createRuntimeEnvironmentClient, readRuntimeEnvironmentProtocolCapability, handleRuntimeEnvironmentPublicRequest, isRuntimeEnvironmentPublicRequest, isRuntimeEnvironmentRequest } from "./runtimeEnvironmentRequests.js";
import { createWorktreeClientLeases } from "./worktreeClientLeases.js";
import { sameRuntimeWorkspacePath } from "./runtimeEnvironmentAuthorization.js";
import { gitFileMutationJournalSchema } from "@lcode/shared";
import { localTtftFactsSchema, sessionDebugSnapshotSchema, type LocalTtftFacts } from "@lcode/shared";
import { randomUUID } from "node:crypto";
import { ensureIndependentPlanSupport } from "./independentPlanSupport.js";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { Emitter } from "@lcode/rpc";
import type { IDisposable } from "@lcode/rpc";
import type { AccountProviderConfigSnapshot, ModelSelectionView, ProviderSource } from "@lcode/provider";
import { completeNewModelSelection } from "@lcode/provider";
import type { OffPeakClientConfig } from "#src/coding-plan-subscription/codingPlanSubscription.js";
import { LCODE_SESSION_RUNTIME_PREFERENCES_REQUEST_TIMEOUT_MS, formatLogPrefix, resolveWorkspaceKey, type TraceId, type LCodeSessionImportDeviceSyncParams, LCODE_AGENT_PROVIDER, LCODE_AGENT_PROVIDER_NOT_READY_CODE, LCODE_AGENT_PROVIDER_NOT_READY_REASON, LCODE_MODEL_REASONING_SEPARATOR, isRemoteWorkspaceIdentity, LCODE_PROTOCOL_NAME, LCODE_PROTOCOL_VERSION, lcodeMcpListResultSchema, lcodePermissionRequestParamsSchema, lcodeBrowserListParamsSchema, lcodeBrowserExecuteParamsSchema, lcodePluginsConfigureResultSchema, lcodePluginsInstallResultSchema, lcodePluginsListResultSchema, lcodePluginsMarketplaceMutationResultSchema, lcodePluginsOverviewResultSchema, lcodeProcessChildProcessesResultSchema, type LCodeProcessChildProcess, lcodeSkillsReferenceCatalogResultSchema, lcodeWorkflowsDeleteResultSchema, lcodeWorkflowsGetResultSchema, lcodeWorkflowsListResultSchema, lcodeWorkflowsMoveResultSchema, lcodeWorkflowsRunsResultSchema, lcodeWorkflowsUpdateMetaResultSchema, lcodePluginsResolveSuggestedReferenceResultSchema, lcodePluginOperationProgressNotificationSchema, lcodePluginsRestoreBuiltinResultSchema, lcodePluginsSetEnabledResultSchema, lcodePluginsCancelOperationResultSchema, lcodePluginsUninstallResultSchema, lcodePluginsValidateResultSchema, lcodePluginsDescribeResultSchema, lcodeAutomationCheckTaskBindingParamsSchema, lcodeAutomationCreateParamsSchema, lcodeAutomationDeleteParamsSchema, lcodeAutomationListParamsSchema, lcodeAutomationUpdateParamsSchema, lcodeOffPeakCreateParamsSchema, lcodeOffPeakListParamsSchema, OFF_PEAK_PROVIDER_IDS, lcodeComputerUseOperationEventSchema, lcodeProviderRuntimeHeadersCancelledSchema, lcodeProviderRuntimeHeadersRequestParamsSchema, lcodeProviderTestModelConnectivityResultSchema, lcodeOfficialMcpAuthHeadersRequestParamsSchema, summarizeOfficialMcpIdentityHeaders, lcodeProtocolEmptyResultSchema, lcodeProtocolMethods, lcodeProtocolNotifications, lcodeMcpTelemetryEventSchema, lcodeMcpResourceSamplesSchema, lcodeToolExecResourceSchema, lcodeProcessResourceSampleSchema, lcodeSessionCloseResultSchema, lcodeSessionWorktreeCleanupResultSchema, lcodeSessionWorktreeRebindParamsSchema, lcodeSessionWorktreeRebindResultSchema, lcodeSessionCompactResultSchema, lcodeSessionSyncStartResultSchema, lcodeSessionSyncStopResultSchema, lcodeSessionEventsResultSchema, lcodeSessionImportDeviceSyncResultSchema, lcodeSessionGoalResultSchema, lcodeSessionListResultSchema, lcodeSessionSubagentsResultSchema, lcodeSessionMessagesResultSchema, lcodeSessionEventSchema, lcodeSessionSendResultSchema, lcodeSessionRequestRuntimePreferencesParamsSchema, lcodeSessionRuntimePreferencesResultSchema, lcodeSessionStateSnapshotSchema, lcodeSessionSubscribeResultSchema, lcodeStateUpdatedNotificationSchema, lcodeUserInputRequestParamsSchema, lcodeWorkspacePresentationSchema, lcodeWorkspaceCancelGenerateTextResultSchema, lcodeWorkspaceGenerateTextResultSchema, lcodeWorkspaceHookTrustGrantResultSchema, lcodeWorkspaceUpdateInteractionPreferencesResultSchema, lcodeWorkspaceUpdateModelIoPreferencesResultSchema, lcodeProviderUpdateAccountConfigResultSchema, type LCodeSessionStateSnapshot, type LCodeAutomation, type LCodeAutomationRun, lcodeWorkspaceUpdateOffPeakToolPolicyResultSchema, lcodeWorkspaceUpdateDynamicWorkflowPolicyResultSchema, type DynamicWorkflowClientConfig, type AgentLaneResourceSample, type ProcessResourceCliLane, type LCodeMcpTelemetryEvent, type LCodeMcpResourceSample, type LCodeToolExecResource, type LCodePluginOperationProgressNotification, type LCodeTaskMode } from "@lcode/shared";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import { createOfficialMcpIssuanceAudit } from "#src/official-mcp/officialMcpIssuanceAudit.js";
import type { AccountRequestAuthMaterial, IAccountRequestAuthService } from "#src/model-provider/accountRequestAuthService.js";
import { mergeAutomationMutationToolDenylist, mergeOffPeakMutationToolDenylist } from "#src/lcode-agent/automationToolPolicy.js";
import { LCODE_AGENT_RUNTIME_UNAVAILABLE_CODE } from "./lcodeAgent.js";
import type { LCodeProtocolRequestId, ModelSelection, LCodeProviderRuntimeHeadersRequestParams, LCodeSessionEvent, LCodeSessionRuntimePreferencesScope, LCodeSavedWorkflowScope, LCodeStateUpdatedNotification, LCodeWorkspacePresentation, LCodeWorkspaceRef, LCodeSessionRuntimePreferencesResult } from "@lcode/shared";
import type { ILCodeAgentService, LCodeAgentBackgroundBashOutputParams, LCodeAgentAppRuntimePreferences, LCodeAgentRuntimeLifecycleEvent, LCodeAgentAddPluginMarketplaceParams, LCodeAgentAppUsageParams, LCodeAgentCancelPluginOperationParams, LCodeAgentCompactParams, LCodeAgentConfigurePluginParams, LCodeAgentResetPluginConfigParams, LCodeAgentCreateSessionParams, LCodeAgentInstallPluginParams, LCodeAgentGenerateWorkspaceTextParams, LCodeAgentTestModelConnectivityParams, LCodeAgentGoalParams, LCodeAgentGrantWorkspaceHookTrustParams, LCodeAgentInitializeResult, LCodeAgentListSessionsParams, LCodeAgentListSessionSubagentsParams, LCodeAgentReadWorkspacePresentationParams, LCodeAgentReadSessionEventsParams, LCodeAgentReadSessionMessagesParams, LCodeAgentReadSessionParams, LCodeAgentRemovePluginMarketplaceParams, LCodeAgentRespondSessionRuntimePreferencesParams, LCodeAgentResumeSessionParams, LCodeAgentSendPromptParams, LCodeAgentServiceEvent, LCodeAgentSessionSubscribeParams, LCodeAgentSessionTarget, LCodeAgentSessionRuntimePreferencesRequest, LCodeAgentTaskTokenUsageParams, LCodeAgentSetModeParams, LCodeAgentSetModelParams, LCodeAgentSetPluginEnabledParams, LCodeAgentSetThoughtLevelParams, LCodeAgentPluginReferenceCatalogParams, LCodeAgentSkillReferenceCatalogParams, LCodeAgentDeleteSavedWorkflowParams, LCodeAgentGetSavedWorkflowParams, LCodeAgentListSavedWorkflowRunsParams, LCodeAgentListSavedWorkflowsParams, LCodeAgentMoveSavedWorkflowParams, LCodeAgentSavedWorkflowTarget, LCodeAgentUpdateSavedWorkflowMetaParams, LCodeAgentResolveSuggestedPluginReferenceParams, LCodeAgentPluginViewParams, LCodeAgentUninstallPluginParams, LCodeAgentUpdatePluginParams, LCodeAgentRestoreBuiltinPluginParams, LCodeAgentUpdatePluginMarketplaceParams, LCodeAgentValidatePluginParams, LCodeAgentDescribePluginParams, LCodeAgentListMcpServerStatusesParams, LCodeAgentWorkspaceTarget, LCodeAgentCuaPermissionObservation, LCodeAgentCreateAutomationParams, LCodeAgentUpdateAutomationParams, LCodeAgentAutomationIdParams, LCodeAgentSetAutomationEnabledParams, LCodeAgentDeleteAutomationRunParams, LCodeAgentAttachmentBeginParams, LCodeAgentAttachmentChunkParams, LCodeAgentAttachmentReadParams, LCodeAgentConversationAttachmentReadParams, LCodeAgentConversationAttachmentStatParams, LCodeAgentAttachmentPreviewSourceParams, LCodeAgentAttachmentTerminalParams, LCodeAgentConversationCommandParams, LCodeAgentCommandsQueryParams, LCodeAgentConversationFileChangesParams, LCodeAgentConversationFileRewindPreviewParams, LCodeAgentConversationRowsRangeParams, LCodeAgentConversationPlansParams, LCodeAgentConversationWorkflowRunEventsParams, LCodeAgentConversationWorkflowRunArtifactDataParams, LCodeAgentConversationWorkflowRunArtifactReadParams, LCodeAgentConversationWorkflowRunArtifactsParams, LCodeAgentConversationWorkflowRunNodeResultParams, LCodeAgentConversationWorkflowRunWorkspaceParams, LCodeAgentConversationWorkflowRunsParams, LCodeAgentConversationResyncParams, LCodeAgentConversationSubscribeParams, LCodeAgentConversationUnsubscribeParams, LCodeAgentConnectionFlowParams, LCodeAgentSessionsIndexSubscribeParams, LCodeAgentWorkspaceConfigSubscribeParams } from "./lcodeAgent.js";
import { backgroundBashOutputResultSchema, v4BackgroundBashOutputParamsSchema, V4_WIRE_PROTOCOL_VERSION, PROTOCOL_V4_LIMITS, clientHelloSchema, commandAckSchema, commandPayloadSchemas, commandsQueryParamsSchema, commandsQueryResultSchema, conversationTopic, conversationTopicWireCandidateSchema, conversationTelemetryFactSchema, cuaPermissionObservationSchema, sessionsIndexTopic, sessionsIndexTopicWireCandidateSchema, MAX_LEGACY_TASK_IDS_PER_SUBSCRIBE, V4_METHODS, V4_NOTIFICATIONS, v4AttachmentAbortResultSchema, v4AttachmentBeginResultSchema, v4AttachmentChunkResultSchema, v4AttachmentCommitResultSchema, v4AttachmentPreviewSourceParamsSchema, v4AttachmentPreviewSourceResultSchema, v4AttachmentReadParamsSchema, v4AttachmentReadResultSchema, v4ConversationAttachmentReadParamsSchema, v4ConversationAttachmentReadResultSchema, v4ConversationAttachmentStatParamsSchema, v4ConversationAttachmentStatResultSchema, v4ConnectionFlowResultSchema, v4ConversationFileChangesResultSchema, v4ConversationFileRewindPreviewResultSchema, v4ConversationRowsRangeResultSchema, v4ConversationPlansResultSchema, v4ConversationWorkflowRunEventsResultSchema, v4ConversationWorkflowRunArtifactDataResultSchema, v4ConversationWorkflowRunArtifactReadResultSchema, v4ConversationWorkflowRunArtifactsResultSchema, v4ConversationWorkflowRunNodeResultResultSchema, v4ConversationWorkflowRunWorkspaceResultSchema, v4ConversationWorkflowRunsResultSchema, v4ConversationResyncResultSchema, v4ConversationSubscribeResultSchema, v4ConversationUsageResultSchema, v4SessionsIndexSubscribeResultSchema, v4UsageStatsResultSchema, v4WorkspaceConfigSubscribeResultSchema, workspaceConfigTopic, workspaceConfigTopicWireCandidateSchema, utf8JsonByteLength, LCODE_ATTACHMENT_FAULT_CODES, LCodeAttachmentFaultError, type CommandAck, type ConversationTopicWireCandidate, type ConversationTelemetryFact, type SessionsIndexTopicWireCandidate, type WorkspaceConfigTopicWireCandidate, type CommandEnvelope } from "@lcode/shared/lcode-protocol-v4";
import { readTrustedLCodeAgentV4Connection, readTrustedLCodeAgentV4UnsubscribeRoute } from "./lcodeAgentConnectionScope.js";
import { createBackgroundSessionEventCoalescer } from "#src/lcode-agent/lcodeSessionEventCoalescer.js";
import { AutomationService } from "#src/session/automationService.js";
import { AutomationRepo } from "#src/session/automationRepo.js";
import { TaskIndexRepo } from "#src/session/taskIndexRepo.js";
import { LCodeAgentMcpStatusModeUnsupportedError } from "#src/lcode-agent/lcodeAgentErrors.js";
import { LCodeAgentProcessManager } from "./lcodeAgentProcessManager.js";
import type { LCodeAgentProcessManagerOptions } from "./lcodeAgentProcessManager.js";
import type { IOffPeakTaskService } from "#src/session/offPeakTask.js";
import { LCodeProtocolRequestTimeoutError, type LCodeProtocolClient } from "./lcodeProtocolClient.js";
import { getDataBaseDir } from "../paths.js";
import { collectBrowserAmbientContext, type BrowserAmbientContextExecutor } from "./lcodeAgentBrowserAmbientContext.js";
import { createCuaOperationTurnTracker, type CuaOperationWorkspaceTarget, type CuaOperationStateReporter } from "./cuaOperationTurnTracker.js";
import type { PipSessionEvent } from "@lcode/lcode-cua/pip-session";
import { registerMemoryDiagnosticsProvider } from "#src/memoryDiagnostics.js";
const logger = createServiceLogger("lcode-agent-service");
const cuaOperationLogger = createServiceLogger("cua-operation-turn");
const PLUGIN_MANAGEMENT_WORKSPACE_DIR_NAME = "plugin-workspace";
const MCP_STATUS_LANE_IDLE_TIMEOUT_MS = 5 * 60000;
const PLUGIN_MANAGEMENT_REQUEST_TIMEOUT_MS = 5 * 60000;
const CHILD_PROCESSES_REQUEST_TIMEOUT_MS = 800;
const PLUGIN_OPERATION_CANCEL_REQUEST_TIMEOUT_MS = 5000;
const SESSION_COMPACT_REQUEST_TIMEOUT_MS = 5 * 60000;
interface PendingPermissionRequest { client: LCodeProtocolClient; protocolRequestId: LCodeProtocolRequestId; }
interface PendingProviderRuntimeHeadersRequest extends PendingPermissionRequest {
    request: LCodeProviderRuntimeHeadersRequestParams;
    responding?: boolean;
}
interface PendingSessionRuntimePreferencesRequest extends PendingPermissionRequest {
    request: LCodeAgentSessionRuntimePreferencesRequest;
    timeout: ReturnType<typeof setTimeout>;
    workspaceKey: string;
}
type SessionCreateCompatField = "persistence" | "thoughtLevel" | "mcpServers" | "toolAllowlist" | "toolDenylist" | "offPeakToolEnabled" | "dynamicWorkflowEnabled";
type SessionResumeCompatField = "thoughtLevel" | "mcpServers" | "toolAllowlist" | "toolDenylist" | "offPeakToolEnabled" | "dynamicWorkflowEnabled";
type SessionSendCompatField = "browserAmbientContext" | "automationId" | "offPeakTaskId" | "offPeakRunType" | "toolDenylist";
const SESSION_CREATE_OPTIONAL_COMPAT_FIELDS = new Set<SessionCreateCompatField>([ "persistence", "thoughtLevel", "mcpServers", "toolAllowlist", "toolDenylist", "offPeakToolEnabled", "dynamicWorkflowEnabled", ]);
const SESSION_RESUME_OPTIONAL_COMPAT_FIELDS = new Set<SessionResumeCompatField>([ "thoughtLevel", "mcpServers", "toolAllowlist", "toolDenylist", "offPeakToolEnabled", "dynamicWorkflowEnabled", ]);
const SESSION_SEND_OPTIONAL_COMPAT_FIELDS = new Set<SessionSendCompatField>([ "browserAmbientContext", "automationId", "offPeakTaskId", "offPeakRunType", "toolDenylist", ]);
const SESSION_SUBSCRIBE_RETRY_BASE_DELAY_MS = 500;
const SESSION_SUBSCRIBE_RETRY_MAX_DELAY_MS = 5000;
const SESSION_SUBSCRIBE_MAX_ATTEMPTS = 8;
const MAX_TRACKED_SESSION_EVENT_IDS = 10000;
const SSH_REMOTE_WORKSPACE_IDENTITY_PREFIX = "remote:ssh:";
const WSL_REMOTE_WORKSPACE_IDENTITY_PREFIX = "remote:wsl:";
function supportsLegacyRemoteTaskAllowlist(workspaceIdentity: string | undefined): boolean {
    return Boolean(workspaceIdentity?.startsWith(SSH_REMOTE_WORKSPACE_IDENTITY_PREFIX) ||
        workspaceIdentity?.startsWith(WSL_REMOTE_WORKSPACE_IDENTITY_PREFIX));
}
function isClosedStdioTransportError(error: unknown): boolean {
    return error instanceof Error && error.message === "LCode agent stdio transport is closed";
}
interface SessionEventSequenceState {
    assignedSeqByEventId: Map<string, number>;
    assignedSeqEventIds: string[];
    liveEventIds: Set<string>;
    liveEventIdOrder: string[];
    lastAssignedSeq: number;
}
function isProtocolMethodNotFoundError(error: unknown): boolean {
    return (typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: unknown; }).code === -32601);
}
function buildWorkspaceRef(params: LCodeAgentWorkspaceTarget): LCodeWorkspaceRef {
    return {
        workspacePath: params.workspacePath,
        workspaceIdentity: params.workspaceIdentity,
        remoteSessionId: params.remoteSessionId,
        workspaceKey: resolveWorkspaceKey(params),
    };
}
function savedWorkflowTargetHasWorkspace(params: LCodeAgentSavedWorkflowTarget): params is LCodeAgentWorkspaceTarget & { scope?: LCodeSavedWorkflowScope; } {
    return typeof (params as Partial<LCodeAgentWorkspaceTarget>).workspacePath === "string";
}
function savedWorkflowScopeParam(params: LCodeAgentSavedWorkflowTarget): { scope?: LCodeSavedWorkflowScope; } {
    return params.scope === undefined ? {} : { scope: params.scope };
}
function ensurePluginManagementWorkspacePath(): string {
    const workspacePath = join(getDataBaseDir(), ".lcode", PLUGIN_MANAGEMENT_WORKSPACE_DIR_NAME);
    mkdirSync(workspacePath, { recursive: true });
    return workspacePath;
}
function getMcpServerCount(params: { mcpServers?: readonly unknown[]; }): number {
    return params.mcpServers?.length ?? 0;
}
function getMcpServerNames(params: { mcpServers?: readonly { name: string; }[]; }): string[] {
    return params.mcpServers?.map((server) => server.name) ?? [];
}
function parseInvalidParamsIssues(error: unknown): unknown[] {
    const errorLike = error as { code?: unknown; data?: unknown; message?: unknown; };
    const message = errorLike.message;
    if (errorLike.code !== -32602 ||
        typeof message !== "string" ||
        (message !== "Invalid params" && !message.startsWith("Invalid params \u2014 "))) {
        return [];
    }
    const data = errorLike.data;
    if (!data || typeof data !== "object") {
        return [];
    }
    const serializedIssues = (data as { message?: unknown; }).message;
    if (typeof serializedIssues !== "string") {
        return [];
    }
    try {
        const parsed = JSON.parse(serializedIssues) as unknown;
        return Array.isArray(parsed) ? parsed : [];
    }
    catch {
        return [];
    }
}
function getUnrecognizedTopLevelKeys(error: unknown): string[] {
    const keys = new Set<string>();
    for (const issue of parseInvalidParamsIssues(error)) {
        if (!issue || typeof issue !== "object") {
            continue;
        }
        const issueLike = issue as { code?: unknown; keys?: unknown; path?: unknown; };
        if (issueLike.code !== "unrecognized_keys" ||
            (Array.isArray(issueLike.path) && issueLike.path.length > 0) ||
            !Array.isArray(issueLike.keys)) {
            continue;
        }
        for (const key of issueLike.keys) {
            if (typeof key === "string") {
                keys.add(key);
            }
        }
    }
    return [...keys];
}
function getSessionCreateCompatFields(error: unknown): SessionCreateCompatField[] {
    const keys = getUnrecognizedTopLevelKeys(error);
    if (keys.length === 0) {
        return [];
    }
    if (!keys.every((key): key is SessionCreateCompatField => SESSION_CREATE_OPTIONAL_COMPAT_FIELDS.has(key as SessionCreateCompatField))) {
        return [];
    }
    return keys;
}
function getSessionResumeCompatFields(error: unknown): SessionResumeCompatField[] {
    const keys = getUnrecognizedTopLevelKeys(error);
    if (keys.length === 0) {
        return [];
    }
    if (!keys.every((key): key is SessionResumeCompatField => SESSION_RESUME_OPTIONAL_COMPAT_FIELDS.has(key as SessionResumeCompatField))) {
        return [];
    }
    return keys;
}
function getSessionSendCompatFields(error: unknown): SessionSendCompatField[] {
    const keys = getUnrecognizedTopLevelKeys(error);
    if (keys.length === 0) {
        return [];
    }
    if (!keys.every((key): key is SessionSendCompatField => SESSION_SEND_OPTIONAL_COMPAT_FIELDS.has(key as SessionSendCompatField))) {
        return [];
    }
    return keys;
}
function isProtocolRequestTimeout(error: unknown, method: string): boolean {
    if (error instanceof LCodeProtocolRequestTimeoutError) {
        return error.method === method;
    }
    return error instanceof Error && error.message === `LCode Protocol request timed out: ${method}`;
}
function assertV4AttachmentNdjsonEnvelope(method: string, params: unknown): void {
    const bytes = utf8JsonByteLength({ id: "9".repeat(32), method, params }) + 1;
    if (bytes > PROTOCOL_V4_LIMITS.maxFrameBytes) {
        throw new Error("proto.frameTooLarge");
    }
}
function buildSessionCreateParams(params: LCodeAgentCreateSessionParams & { offPeakToolEnabled?: boolean; dynamicWorkflowEnabled?: boolean; }, omittedFields: ReadonlySet<SessionCreateCompatField> = new Set()) {
    return {
        sessionId: params.sessionId,
        workspace: buildWorkspaceRef(params),
        parentSessionId: params.parentSessionId,
        mode: params.mode,
        model: params.model,
        ...(params.persistence !== undefined && !omittedFields.has("persistence")
            ? { persistence: params.persistence }
            : {}),
        ...(params.thoughtLevel !== undefined && !omittedFields.has("thoughtLevel")
            ? { thoughtLevel: params.thoughtLevel }
            : {}),
        ...(params.titleGenerationEnabled !== undefined
            ? { titleGenerationEnabled: params.titleGenerationEnabled }
            : {}),
        ...(params.mcpServers !== undefined && !omittedFields.has("mcpServers")
            ? { mcpServers: params.mcpServers }
            : {}),
        ...(params.toolAllowlist !== undefined && !omittedFields.has("toolAllowlist")
            ? { toolAllowlist: params.toolAllowlist }
            : {}),
        ...(params.toolDenylist !== undefined && !omittedFields.has("toolDenylist")
            ? { toolDenylist: params.toolDenylist }
            : {}),
        ...(params.importedHistory !== undefined ? { importedHistory: params.importedHistory } : {}),
        ...(params.offPeakToolEnabled === true && !omittedFields.has("offPeakToolEnabled")
            ? { offPeakToolEnabled: true }
            : {}),
        ...(params.dynamicWorkflowEnabled === true && !omittedFields.has("dynamicWorkflowEnabled")
            ? { dynamicWorkflowEnabled: true }
            : {}),
    };
}
function buildSessionResumeParams(params: LCodeAgentResumeSessionParams & { offPeakToolEnabled?: boolean; dynamicWorkflowEnabled?: boolean; }, omittedFields: ReadonlySet<SessionResumeCompatField> = new Set()) {
    return {
        sessionId: params.sessionId,
        workspace: buildWorkspaceRef(params),
        ...(params.thoughtLevel !== undefined && !omittedFields.has("thoughtLevel")
            ? { thoughtLevel: params.thoughtLevel }
            : {}),
        ...(params.mcpServers !== undefined && !omittedFields.has("mcpServers")
            ? { mcpServers: params.mcpServers }
            : {}),
        ...(params.toolAllowlist !== undefined && !omittedFields.has("toolAllowlist")
            ? { toolAllowlist: params.toolAllowlist }
            : {}),
        ...(params.toolDenylist !== undefined && !omittedFields.has("toolDenylist")
            ? { toolDenylist: params.toolDenylist }
            : {}),
        ...(params.offPeakToolEnabled === true && !omittedFields.has("offPeakToolEnabled")
            ? { offPeakToolEnabled: true }
            : {}),
        ...(params.dynamicWorkflowEnabled === true && !omittedFields.has("dynamicWorkflowEnabled")
            ? { dynamicWorkflowEnabled: true }
            : {}),
    };
}
function buildSessionSendParams(params: LCodeAgentSendPromptParams, omittedFields: ReadonlySet<SessionSendCompatField> = new Set()) {
    return {
        sessionId: params.sessionId,
        ...(params.modelSelection ? { modelSelection: params.modelSelection } : {}),
        ...(params.modelExecution ? { modelExecution: params.modelExecution } : {}),
        inputId: params.inputId,
        queryId: params.queryId,
        content: params.content,
        attachments: params.attachments,
        ...(params.browserAmbientContext !== undefined && !omittedFields.has("browserAmbientContext")
            ? { browserAmbientContext: params.browserAmbientContext }
            : {}),
        expectedRevision: params.expectedRevision,
        expectedProviderRevision: params.expectedProviderRevision,
        ...(params.automationId !== undefined && !omittedFields.has("automationId")
            ? { automationId: params.automationId }
            : {}),
        ...(params.offPeakTaskId !== undefined && !omittedFields.has("offPeakTaskId")
            ? { offPeakTaskId: params.offPeakTaskId }
            : {}),
        ...(params.offPeakRunType !== undefined && !omittedFields.has("offPeakRunType")
            ? { offPeakRunType: params.offPeakRunType }
            : {}),
        ...(params.toolDenylist !== undefined && !omittedFields.has("toolDenylist")
            ? { toolDenylist: params.toolDenylist }
            : {}),
    };
}
function buildSessionCompactParams(params: LCodeAgentCompactParams) {
    return {
        sessionId: params.sessionId,
        inputId: params.inputId,
        instructions: params.instructions,
        expectedRevision: params.expectedRevision,
    };
}
function formatModelSelectionForLog(ref: ModelSelection | undefined): string | null {
    if (!ref) {
        return null;
    }
    const base = `${ref.providerId}/${ref.modelId}`;
    const reasoningLevel = ref.options?.reasoningLevel;
    return reasoningLevel ? `${base}${LCODE_MODEL_REASONING_SEPARATOR}${reasoningLevel}` : base;
}
function sessionEventKey(params: LCodeAgentSessionTarget): string {
    return `${resolveWorkspaceKey(params)}\u0000${params.sessionId}`;
}
function rememberBoundedEventId(ids: Set<string>, order: string[], eventId: string): boolean {
    if (ids.has(eventId)) {
        return false;
    }
    ids.add(eventId);
    order.push(eventId);
    while (order.length > MAX_TRACKED_SESSION_EVENT_IDS) {
        const removed = order.shift();
        if (removed) {
            ids.delete(removed);
        }
    }
    return true;
}
function permissionRequestKey(params: LCodeAgentSessionTarget & { requestId: string; }): string {
    return `${sessionEventKey(params)}\u0000${params.requestId}`;
}
function userInputRequestKey(params: LCodeAgentSessionTarget & { requestId: string; }): string {
    return `${sessionEventKey(params)}\u0000${params.requestId}`;
}
function providerRuntimeHeadersRequestKey(params: LCodeAgentSessionTarget & { requestId: string; }): string {
    return `${sessionEventKey(params)}\u0000${params.requestId}`;
}
interface ModelSelectionReadinessSource {
    getView(): Promise<ModelSelectionView>;
    onDidChange?: (listener: (view: ModelSelectionView) => void) => IDisposable;
}
interface LCodeAgentProviderReadinessSnapshot {
    readonly providerCount: number;
    readonly revision: string;
    readonly readiness: { readonly ready: boolean; readonly providerId?: string; readonly modelId?: string; };
}
function createProviderReadinessSnapshotFromSelectionView(view: ModelSelectionView): LCodeAgentProviderReadinessSnapshot {
    for (const provider of view.providers) {
        const model = provider.models[0];
        if (!model)
            continue;
        return {
            providerCount: view.providers.length,
            revision: `model-selection:${view.revision}`,
            readiness: { ready: true, providerId: provider.providerId, modelId: model.modelId, },
        };
    }
    return { providerCount: view.providers.length, revision: `model-selection:${view.revision}`, readiness: { ready: false }, };
}
interface WaitingWorkspaceStartup { cancelled: boolean; lastLoggedRevision?: string; workspace: LCodeAgentWorkspaceTarget; }
interface ActiveWorkspaceClient {
    client: LCodeProtocolClient;
    interactionPreferencesReady?: Promise<void>;
    modelExecutionEnabled: boolean;
    workspace: LCodeAgentWorkspaceTarget;
}
function createRuntimeUnavailableError(params: LCodeAgentWorkspaceTarget): Error & { code: typeof LCODE_AGENT_RUNTIME_UNAVAILABLE_CODE; workspaceKey: string; } {
    const error = new Error("LCode Agent runtime is not running.") as Error & { code: typeof LCODE_AGENT_RUNTIME_UNAVAILABLE_CODE; workspaceKey: string; };
    error.code = LCODE_AGENT_RUNTIME_UNAVAILABLE_CODE;
    error.workspaceKey = resolveWorkspaceKey(params);
    return error;
}
interface CreateLCodeAgentServiceOptions extends Omit<LCodeAgentProcessManagerOptions, "idleTimeoutMs"> {
    mcpStatusIdleTimeoutMs?: number;
    worktreeService?: import("../worktree/contract.js").IWorktreeService;
    runtimeEnvironmentService?: import("../runtime-environment/contract.js").IRuntimeEnvironmentHostService;
    runtimeEnvironmentPublicService?: import("../runtime-environment/contract.js").IRuntimeEnvironmentService;
    runtimeEnvironmentConsumers?: import("../runtime-environment/contract.js").RuntimeEnvironmentConsumerAuthority;
    accountProviderConfigSource?: ProviderSource<AccountProviderConfigSnapshot>;
    accountRequestAuthService?: IAccountRequestAuthService;
    authorizeLocalMediaPreviewPath?: (path: string) => Promise<string>;
    modelSelectionReadinessSource?: ModelSelectionReadinessSource;
    sessionRuntimePreferencesAuthority?: "local" | "external";
    resolveSessionRuntimePreferences?: (scope: LCodeSessionRuntimePreferencesScope) => Promise<LCodeSessionRuntimePreferencesResult>;
    onAutomationManualRunRequested?: (params: { automation: LCodeAutomation; run: LCodeAutomationRun; }) => Promise<void>;
    resolveOffPeakClientConfig?: () => Promise<OffPeakClientConfig | undefined>;
    resolveDynamicWorkflowClientConfig?: () => Promise<DynamicWorkflowClientConfig | undefined>;
    resolveOffPeakTaskService?: () => Pick<IOffPeakTaskService, "createTask" | "list" | "getCodingPlanSupport"> | undefined;
    browserControlExecutor?: BrowserAmbientContextExecutor;
    officialMcpAuthHeadersResolver?: {
        resolveHeaders(request: {
            mcpKey: string;
            pluginId: string;
            targetOrigin: string;
            workspace: { workspaceIdentity?: string; workspaceKey: string; workspacePath: string; };
        }): Promise<{ ok: true; headers: Record<string, string>; } | { ok: false; reason: "official_auth_unavailable" | "official_auth_plan_required"; }>;
    };
    officialMcpTrustedOrigins?: {
        isTrusted(input: { pluginId: string; mcpKey: string; origin: string; }): Promise<{ detail?: string; trusted: boolean; }>;
    };
    cuaOperationStateReporter?: CuaOperationStateReporter;
    onCuaPipSessionLifecycle?: (workspace: CuaOperationWorkspaceTarget, event: Exclude<PipSessionEvent, { kind: "focus-changed"; }>) => void;
}
function toProtocolAutomation(automation: LCodeAutomation) {
    return {
        automationId: automation.automationId,
        title: automation.title,
        cronExpr: automation.cronExpr,
        prompt: automation.prompt,
        modelSelection: automation.modelSelection,
        mode: automation.mode,
        targetTaskId: automation.targetTaskId,
        enabled: automation.enabled,
        lifecycleStatus: automation.lifecycleStatus,
        nextRunAt: automation.nextRunAt,
        lastRunAt: automation.lastRunAt,
        runCount: automation.runCount,
        recurring: automation.recurring,
        maxRuns: automation.maxRuns,
        scheduleRule: automation.scheduleRule,
    };
}
function toProtocolOffPeakTaskSnapshot(task: {
    offPeakTaskId: string;
    title: string;
    status: "queued" | "paused" | "running" | "completed" | "failed" | "cancelled";
    queuePosition?: number;
    sessionId?: string;
    createdAt: number;
}) {
    return {
        offPeakTaskId: task.offPeakTaskId,
        title: task.title,
        status: task.status,
        ...(typeof task.queuePosition === "number" && task.queuePosition > 0
            ? { queuePosition: task.queuePosition }
            : {}),
        ...(task.sessionId ? { sessionId: task.sessionId } : {}),
        createdAt: task.createdAt,
    };
}
const OFF_PEAK_INTERNAL_ERROR_CODE = "offpeak_internal_error";
const OFF_PEAK_INTERNAL_ERROR_MESSAGE = "Internal off-peak service error";
async function respondOffPeakInternalError(client: Pick<LCodeProtocolClient, "respondError">, request: { id: LCodeProtocolRequestId; method: string; }, workspace: LCodeAgentWorkspaceTarget, error: unknown): Promise<void> {
    logger.warn(undefined, "Off-peak \u534F\u8BAE\u8BF7\u6C42\u5904\u7406\u5931\u8D25", {
        method: request.method,
        workspaceKey: resolveWorkspaceKey(workspace),
        errorName: error instanceof Error ? error.name : typeof error,
        message: error instanceof Error ? error.message : String(error),
    });
    await client.respondError(request.id, { code: -32603, message: OFF_PEAK_INTERNAL_ERROR_MESSAGE, data: { errorCode: OFF_PEAK_INTERNAL_ERROR_CODE }, });
}
function resolveOffPeakAllowedModels(grayConfig: OffPeakClientConfig | undefined, providerId?: string): readonly string[] {
    if (grayConfig?.enabled !== true)
        return [];
    return grayConfig.modelSelectionView.providers
        .filter((provider) => providerId === undefined || provider.providerId === providerId)
        .flatMap((provider) => provider.models.map((model) => model.modelId));
}
function resolveOffPeakCreateModel(allowedModels: readonly string[], requested: string | undefined): string | null {
    const wanted = requested?.trim();
    if (!wanted)
        return allowedModels[allowedModels.length - 1] ?? null;
    const lower = wanted.toLowerCase();
    return allowedModels.find((model) => model.trim().toLowerCase() === lower) ?? null;
}
function resolveOffPeakToolSelection(view: ModelSelectionView, providerId: string, modelId: string, thoughtLevel?: string): ModelSelection | undefined {
    const selection = completeNewModelSelection(view, { providerId, modelId });
    if (!selection)
        return undefined;
    return thoughtLevel === undefined
        ? selection
        : { ...selection, options: { reasoningLevel: thoughtLevel } };
}
export function createLCodeAgentService(options?: CreateLCodeAgentServiceOptions): ILCodeAgentService & { disposeAllAndWait(): Promise<void>; } {
    const worktreeLeases = new WeakMap<LCodeProtocolClient, ReturnType<typeof createWorktreeClientLeases>>();
    const runtimeClients = new WeakMap<LCodeProtocolClient, ReturnType<typeof createRuntimeEnvironmentClient>>();
    const exitedWorktreeClients = new WeakSet<LCodeProtocolClient>();
    const settleWorktreeClient = async (client: LCodeProtocolClient) => {
        exitedWorktreeClients.add(client);
        try {
            await worktreeLeases.get(client)?.disposeAfterProcessExit();
        }
        finally {
            await runtimeClients.get(client)?.disposeAfterProcessExit();
        }
    };
    const processManager = new LCodeAgentProcessManager({ ...options, onProcessCleanupCompleted: settleWorktreeClient, });
    const cuaOperationTurnTracker = options?.cuaOperationStateReporter || options?.onCuaPipSessionLifecycle
        ? createCuaOperationTurnTracker({
            ...(options?.cuaOperationStateReporter
                ? { reporter: options.cuaOperationStateReporter }
                : {}),
            ...(options?.onCuaPipSessionLifecycle
                ? { onPipSessionLifecycle: options.onCuaPipSessionLifecycle }
                : {}),
            logger: {
                debug: (message) => cuaOperationLogger.debug(undefined, message),
                info: (message) => cuaOperationLogger.info(undefined, message),
                warn: (message) => cuaOperationLogger.warn(undefined, message),
            },
        })
        : undefined;
    const automationRepo = new AutomationRepo();
    const automationService = new AutomationService(automationRepo);
    const automationTaskIndexRepo = new TaskIndexRepo();
    const pluginProcessManager = new LCodeAgentProcessManager({
        commandResolver: options?.commandResolver,
        presentationSurface: options?.presentationSurface,
        requestTimeoutMs: options?.requestTimeoutMs,
        resolveSpawnEnv: options?.resolveSpawnEnv,
        waitForSpawnAdmission: options?.waitForSpawnAdmission,
    });
    const mcpStatusProcessManager = new LCodeAgentProcessManager({
        commandResolver: options?.commandResolver,
        presentationSurface: options?.presentationSurface,
        processLifecycleReporter: options?.processLifecycleReporter,
        requestTimeoutMs: options?.requestTimeoutMs,
        resolveSpawnEnv: options?.resolveSpawnEnv,
        waitForSpawnAdmission: options?.waitForSpawnAdmission,
        lane: "mcp-status",
        idleTimeoutMs: options?.mcpStatusIdleTimeoutMs ?? MCP_STATUS_LANE_IDLE_TIMEOUT_MS,
    });
    const sessionEmitters = new Map<string, Emitter<LCodeAgentServiceEvent>>();
    const officialMcpIssuanceAudit = createOfficialMcpIssuanceAudit();
    function cancelProviderRuntimeHeaders(key: string, pending: PendingProviderRuntimeHeadersRequest): void {
        pendingProviderRuntimeHeaders.delete(key);
        const { requestId, sessionId, workspace } = pending.request;
        logger.info(undefined, "Provider runtime headers \u8BF7\u6C42\u5DF2\u53D6\u6D88", { requestId, sessionId, workspaceKey: resolveWorkspaceKey(workspace), });
    }
    const sessionRuntimePreferencesRequestEmitter = new Emitter<LCodeAgentSessionRuntimePreferencesRequest>();
    const processResourceSampleEmitter = new Emitter<AgentLaneResourceSample>();
    const toolExecResourceEmitter = new Emitter<LCodeToolExecResource>();
    const mcpResourceSamplesEmitter = new Emitter<LCodeMcpResourceSample[]>();
    const mcpTelemetryEmitter = new Emitter<LCodeMcpTelemetryEvent>();
    const pluginOperationProgressEmitters = new Map<string, Emitter<LCodePluginOperationProgressNotification>>();
    const conversationFrameEmitters = new Map<string, Emitter<ConversationTopicWireCandidate>>();
    const localTtftFactsEmitter = new Emitter<{ workspaceKey: string; facts: LocalTtftFacts; }>();
    const conversationTelemetryFactEmitters = new Map<string, Emitter<ConversationTelemetryFact>>();
    const cuaPermissionObservationEmitter = new Emitter<LCodeAgentCuaPermissionObservation>();
    const sessionsIndexFrameEmitters = new Map<string, Emitter<SessionsIndexTopicWireCandidate>>();
    const workspaceConfigFrameEmitters = new Map<string, Emitter<WorkspaceConfigTopicWireCandidate>>();
    const v4ConnectionId = `host-${randomUUID()}`;
    interface V4SubscriptionRoute { workspaceKey: string; topic: string; subscriptionId: string; connectionId: string; }
    const v4SubscriptionRoutes = new Map<string, V4SubscriptionRoute>();
    const v4RouteKeyByOwnership = new Map<string, string>();
    const v4RouteRuntimeRestartDisposable = processManager.onRuntimeRestarted(({ workspaceKey }) => {
        clearV4SubscriptionRoutes(workspaceKey);
        cuaOperationTurnTracker?.clearWorkspaceKey(workspaceKey);
    });
    const sessionEventSequenceStates = new Map<string, SessionEventSequenceState>();
    const wiredClients = new WeakSet<LCodeProtocolClient>();
    const clientDisposables = new WeakMap<LCodeProtocolClient, IDisposable[]>();
    const pendingPermissions = new Map<string, PendingPermissionRequest>();
    const pendingUserInputs = new Map<string, PendingPermissionRequest>();
    const memoryDiagnostics = registerMemoryDiagnosticsProvider("agent", () => ({
        sessionEmitters: sessionEmitters.size,
        seqStates: sessionEventSequenceStates.size,
        pendingPermissions: pendingPermissions.size,
        pendingUserInputs: pendingUserInputs.size,
    }));
    const pendingProviderRuntimeHeaders = new Map<string, PendingProviderRuntimeHeadersRequest>();
    const pendingSessionRuntimePreferences = new Map<string, PendingSessionRuntimePreferencesRequest>();
    const activeClientsByWorkspaceKey = new Map<string, ActiveWorkspaceClient>();
    const interactionPreferenceSyncByWorkspaceKey = new Map<string, Promise<void>>();
    let latestAppRuntimePreferences: LCodeAgentAppRuntimePreferences | undefined;
    let dynamicWorkflowGate: Promise<boolean> | undefined;
    const waitingWorkspaceStartups = new Map<string, WaitingWorkspaceStartup>();
    function cancelWaitingWorkspaceStartup(workspaceKey: string): void {
        const waiting = waitingWorkspaceStartups.get(workspaceKey);
        if (waiting) {
            waiting.cancelled = true;
            waitingWorkspaceStartups.delete(workspaceKey);
        }
    }
    function cancelAllWaitingWorkspaceStartups(): void {
        for (const waiting of waitingWorkspaceStartups.values()) {
            waiting.cancelled = true;
        }
        waitingWorkspaceStartups.clear();
    }
    const accountConfigSyncByClient = new WeakMap<LCodeProtocolClient, Promise<void>>();
    const accountConfigReceivedRevisionByClient = new WeakMap<LCodeProtocolClient, string>();
    const sessionTraceIdBySessionKey = new Map<string, TraceId>();
    const accountRequestAuthService = options?.accountRequestAuthService;
    const accountProviderConfigSource = options?.accountProviderConfigSource;
    const modelSelectionReadinessSource = options?.modelSelectionReadinessSource;
    const sessionRuntimePreferencesAuthority = options?.sessionRuntimePreferencesAuthority ?? "local";
    const resolveSessionRuntimePreferences = options?.resolveSessionRuntimePreferences;
    function invalidateWorkspaceClient(workspaceKey: string, client: LCodeProtocolClient): void {
        for (const [key, pending] of pendingPermissions) {
            if (pending.client === client) {
                pendingPermissions.delete(key);
            }
        }
        for (const [key, pending] of pendingUserInputs) {
            if (pending.client === client) {
                pendingUserInputs.delete(key);
            }
        }
        for (const [key, pending] of pendingProviderRuntimeHeaders) {
            if (pending.client === client) {
                cancelProviderRuntimeHeaders(key, pending);
            }
        }
        for (const [key, pending] of pendingSessionRuntimePreferences) {
            if (pending.client === client) {
                clearTimeout(pending.timeout);
                pendingSessionRuntimePreferences.delete(key);
            }
        }
        for (const disposable of clientDisposables.get(client) ?? []) {
            disposable.dispose();
        }
        clientDisposables.delete(client);
        const active = activeClientsByWorkspaceKey.get(workspaceKey);
        if (active?.client !== client) {
            return;
        }
        activeClientsByWorkspaceKey.delete(workspaceKey);
        interactionPreferenceSyncByWorkspaceKey.delete(workspaceKey);
    }
    const runtimeLifecycleDisposable = processManager.onRuntimeLifecycle((event) => {
        if (event.state !== "unavailable")
            return;
        cuaOperationTurnTracker?.clearWorkspaceKey(event.workspaceKey);
        const active = activeClientsByWorkspaceKey.get(event.workspaceKey);
        if (!active)
            return;
        invalidateWorkspaceClient(event.workspaceKey, active.client);
    });
    async function resolveAccountRequestAuth(request: LCodeProviderRuntimeHeadersRequestParams): Promise<AccountRequestAuthMaterial | undefined> {
        if (!request.accountAccess || !accountRequestAuthService) {
            return undefined;
        }
        return accountRequestAuthService.resolveCurrent({
            providerId: request.providerId,
            modelId: request.modelSelection.modelId,
            accountAccess: request.accountAccess,
            reason: request.reason,
        });
    }
    async function respondAccountRequestAuthWithoutInteraction(params: { key: string; pending: PendingProviderRuntimeHeadersRequest; }): Promise<void> {
        params.pending.responding = true;
        try {
            const requestAuth = await resolveAccountRequestAuth(params.pending.request);
            if (pendingProviderRuntimeHeaders.get(params.key) !== params.pending)
                return;
            if (!requestAuth) {
                throw new Error("Account request auth resolver returned no material");
            }
            await params.pending.client.respond(params.pending.protocolRequestId, { headersApplied: true, requestAuth, });
            logger.info(undefined, "LCode provider runtime headers \u5DF2\u5E94\u7528", {
                modelId: params.pending.request.modelSelection.modelId,
                providerId: params.pending.request.providerId,
                requestId: params.pending.request.requestId,
                sessionId: params.pending.request.sessionId,
                workspaceKey: resolveWorkspaceKey(params.pending.request.workspace),
            });
        }
        catch (error) {
            if (pendingProviderRuntimeHeaders.get(params.key) !== params.pending)
                return;
            logger.warn(undefined, "LCode provider runtime headers \u5E94\u7528\u5931\u8D25", {
                modelId: params.pending.request.modelSelection.modelId,
                providerId: params.pending.request.providerId,
                requestId: params.pending.request.requestId,
                sessionId: params.pending.request.sessionId,
                error: error instanceof Error ? error.message : String(error),
                workspaceKey: resolveWorkspaceKey(params.pending.request.workspace),
            });
            await params.pending.client.respond(params.pending.protocolRequestId, { headersApplied: false, errorMessage: error instanceof Error ? error.message : String(error), });
        }
        finally {
            if (pendingProviderRuntimeHeaders.get(params.key) === params.pending) {
                pendingProviderRuntimeHeaders.delete(params.key);
            }
        }
    }
    function takePendingSessionRuntimePreferences(requestId: string): PendingSessionRuntimePreferencesRequest | undefined {
        const pending = pendingSessionRuntimePreferences.get(requestId);
        if (!pending) {
            return undefined;
        }
        pendingSessionRuntimePreferences.delete(requestId);
        clearTimeout(pending.timeout);
        return pending;
    }
    function expireSessionRuntimePreferencesRequest(requestId: string): void {
        const pending = takePendingSessionRuntimePreferences(requestId);
        if (!pending) {
            return;
        }
        logger.warn(undefined, "\u8FD0\u884C\u65F6\u504F\u597D\u8BF7\u6C42\u7B49\u5F85 Host \u54CD\u5E94\u8D85\u65F6", {
            event: "lcode_agent.runtime_preferences.host_response_timeout",
            module: "services.lcode_agent",
            requestId,
            scope: pending.request.scope,
            sessionId: pending.request.sessionId,
            timeoutMs: LCODE_SESSION_RUNTIME_PREFERENCES_REQUEST_TIMEOUT_MS,
            workspaceKey: pending.workspaceKey,
        });
        void pending.client
            .respondError(pending.protocolRequestId, {
            code: -32022,
            message: "Session runtime preferences request timed out",
            data: { timeoutMs: LCODE_SESSION_RUNTIME_PREFERENCES_REQUEST_TIMEOUT_MS, },
        })
            .catch((error: unknown) => {
            logger.debug(undefined, "\u8FD0\u884C\u65F6\u504F\u597D\u8D85\u65F6\u54CD\u5E94\u53D1\u9001\u5931\u8D25", {
                error: error instanceof Error ? error.message : String(error),
                requestId,
                scope: pending.request.scope,
                sessionId: pending.request.sessionId,
            });
        });
    }
    let modelSelectionSubscription = modelSelectionReadinessSource?.onDidChange?.((view) => {
        void handleProviderReadinessChanged({ reason: "model_selection_changed", snapshot: createProviderReadinessSnapshotFromSelectionView(view), }).catch((error) => {
            logger.warn(undefined, "model selection readiness \u70ED\u540C\u6B65\u5931\u8D25", { message: error instanceof Error ? error.message : String(error), });
        });
    });
    let accountProviderConfigUnsubscribe = accountProviderConfigSource?.onDidChange((reason) => {
        void handleAccountProviderConfigChanged(reason).catch((error) => {
            logger.warn(undefined, "account provider config \u70ED\u540C\u6B65\u5931\u8D25", { message: error instanceof Error ? error.message : String(error), reason, });
        });
    });
    async function syncAccountProviderConfigToClient(params: { client: LCodeProtocolClient; reason: string; }): Promise<void> {
        if (!accountProviderConfigSource)
            return;
        const previous = accountConfigSyncByClient.get(params.client) ?? Promise.resolve();
        const current = previous
            .catch(() => {
        })
            .then(async () => {
            const snapshot = await accountProviderConfigSource.read();
            if (accountConfigReceivedRevisionByClient.get(params.client) === snapshot.revision)
                return;
            const result = await params.client.request(lcodeProtocolMethods.providerUpdateAccountConfig, {
                revision: snapshot.revision,
                basedOnLCodeBuiltinRevision: snapshot.basedOnLCodeBuiltinRevision,
                providers: Object.fromEntries([...snapshot.providers.entries()].map(([providerId, config]) => [ providerId, config.toJSON(), ])),
                states: snapshot.states ?? {},
            }, lcodeProviderUpdateAccountConfigResultSchema);
            if (result.receivedRevision !== snapshot.revision) {
                throw new Error("Account Config \u63A5\u6536\u56DE\u6267\u7248\u672C\u4E0E\u4EA4\u4ED8\u7248\u672C\u4E0D\u4E00\u81F4");
            }
            accountConfigReceivedRevisionByClient.set(params.client, result.receivedRevision);
            logger.info(undefined, "account provider config \u5DF2\u4EA4\u4ED8\u5230 LCode agent", {
                providerCount: result.providerCount,
                reason: params.reason,
                receivedRevision: result.receivedRevision,
                status: result.status,
            });
        });
        accountConfigSyncByClient.set(params.client, current);
        try {
            await current;
        }
        finally {
            if (accountConfigSyncByClient.get(params.client) === current) {
                accountConfigSyncByClient.delete(params.client);
            }
        }
    }
    async function ensureAccountProviderConfigSynced(params: { client: LCodeProtocolClient; reason: string; workspace: LCodeAgentWorkspaceTarget; }): Promise<void> {
        await syncAccountProviderConfigToClient({ client: params.client, reason: params.reason, });
    }
    async function handleAccountProviderConfigChanged(reason: string): Promise<void> {
        await Promise.all(Array.from(activeClientsByWorkspaceKey.values()).map(async (active) => {
            await syncAccountProviderConfigToClient({ client: active.client, reason, });
        }));
    }
    function enqueueInteractionPreferenceSync(params: { client: LCodeProtocolClient; preferences: LCodeAgentAppRuntimePreferences; workspace: LCodeAgentWorkspaceTarget; }): Promise<void> {
        const workspaceKey = resolveWorkspaceKey(params.workspace);
        const previous = interactionPreferenceSyncByWorkspaceKey.get(workspaceKey) ?? Promise.resolve();
        const current = previous
            .catch(() => {
        })
            .then(async () => {
            await params.client.request(lcodeProtocolMethods.workspaceUpdateInteractionPreferences, {
                workspace: buildWorkspaceRef(params.workspace),
                preferences: { askUserQuestionAutoResolutionEnabled: params.preferences.askUserQuestionAutoResolutionEnabled, },
            }, lcodeWorkspaceUpdateInteractionPreferencesResultSchema);
            try {
                await params.client.request(lcodeProtocolMethods.workspaceUpdateModelIoPreferences, {
                    workspace: buildWorkspaceRef(params.workspace),
                    preferences: { fullRetentionEnabled: params.preferences.modelIoFullRetentionEnabled === true, },
                }, lcodeWorkspaceUpdateModelIoPreferencesResultSchema);
            }
            catch (error) {
                if (!isProtocolMethodNotFoundError(error))
                    throw error;
            }
        });
        interactionPreferenceSyncByWorkspaceKey.set(workspaceKey, current);
        void current.then(() => {
            if (interactionPreferenceSyncByWorkspaceKey.get(workspaceKey) === current) {
                interactionPreferenceSyncByWorkspaceKey.delete(workspaceKey);
            }
        }, () => {
            if (interactionPreferenceSyncByWorkspaceKey.get(workspaceKey) === current) {
                interactionPreferenceSyncByWorkspaceKey.delete(workspaceKey);
            }
        });
        return current;
    }
    async function handleProviderReadinessChanged(event: { reason: string; snapshot: LCodeAgentProviderReadinessSnapshot; }): Promise<void> {
        if (event.snapshot.readiness.ready) {
            await Promise.allSettled(Array.from(waitingWorkspaceStartups.entries()).map(async ([workspaceKey, waiting]) => {
                if (waiting.cancelled || waitingWorkspaceStartups.get(workspaceKey) !== waiting) {
                    return;
                }
                const { workspace } = waiting;
                const client = await getClient(workspace);
                await ensureAccountProviderConfigSynced({ client, reason: `startup_ready:${event.reason}`, workspace, });
                logger.info(undefined, "provider/model \u5C31\u7EEA\u540E\u5DF2\u542F\u52A8\u7B49\u5F85\u4E2D\u7684 LCode agent", {
                    providerCount: event.snapshot.providerCount,
                    reason: event.reason,
                    revision: event.snapshot.revision,
                    workspaceKey: resolveWorkspaceKey(workspace),
                    workspacePath: workspace.workspacePath,
                });
            }));
        }
    }
    function getSessionEmitter(params: LCodeAgentSessionTarget) {
        const key = sessionEventKey(params);
        const existing = sessionEmitters.get(key);
        if (existing) {
            return existing;
        }
        const created = new Emitter<LCodeAgentServiceEvent>();
        sessionEmitters.set(key, created);
        return created;
    }
    function getPluginOperationProgressEmitter(operationId: string) {
        const existing = pluginOperationProgressEmitters.get(operationId);
        if (existing)
            return existing;
        let created: Emitter<LCodePluginOperationProgressNotification>;
        created = new Emitter({
            onDidRemoveLastListener: () => {
                if (pluginOperationProgressEmitters.get(operationId) !== created)
                    return;
                pluginOperationProgressEmitters.delete(operationId);
                created.dispose();
            },
        });
        pluginOperationProgressEmitters.set(operationId, created);
        return created;
    }
    function getConversationFrameEmitter(workspace: LCodeAgentWorkspaceTarget) {
        const key = resolveWorkspaceKey(workspace);
        const existing = conversationFrameEmitters.get(key);
        if (existing) {
            return existing;
        }
        const created = new Emitter<ConversationTopicWireCandidate>();
        conversationFrameEmitters.set(key, created);
        return created;
    }
    function getConversationTelemetryFactEmitter(workspace: LCodeAgentWorkspaceTarget) {
        const key = resolveWorkspaceKey(workspace);
        const existing = conversationTelemetryFactEmitters.get(key);
        if (existing)
            return existing;
        const created = new Emitter<ConversationTelemetryFact>();
        conversationTelemetryFactEmitters.set(key, created);
        return created;
    }
    function getSessionsIndexFrameEmitter(workspace: LCodeAgentWorkspaceTarget) {
        const key = resolveWorkspaceKey(workspace);
        const existing = sessionsIndexFrameEmitters.get(key);
        if (existing) {
            return existing;
        }
        const created = new Emitter<SessionsIndexTopicWireCandidate>();
        sessionsIndexFrameEmitters.set(key, created);
        return created;
    }
    function getWorkspaceConfigFrameEmitter(workspace: LCodeAgentWorkspaceTarget) {
        const key = resolveWorkspaceKey(workspace);
        const existing = workspaceConfigFrameEmitters.get(key);
        if (existing) {
            return existing;
        }
        const created = new Emitter<WorkspaceConfigTopicWireCandidate>();
        workspaceConfigFrameEmitters.set(key, created);
        return created;
    }
    function v4ConnectionIdFor(subscriberScope?: string): string {
        return subscriberScope ? `${v4ConnectionId}#${subscriberScope}` : v4ConnectionId;
    }
    function resolveV4Connection(params: unknown, fallbackConnectionId: string = v4ConnectionId) {
        return (readTrustedLCodeAgentV4Connection(params) ?? { connectionId: fallbackConnectionId, clientMode: "desktop-continuous" as const, });
    }
    function v4SubscriptionRouteKey(route: V4SubscriptionRoute): string {
        return `${route.workspaceKey}\0${route.topic}\0${route.subscriptionId}\0${route.connectionId}`;
    }
    function v4SubscriptionOwnershipKey(route: V4SubscriptionRoute): string {
        return `${route.workspaceKey}\0${route.topic}\0${route.connectionId}`;
    }
    function rememberV4SubscriptionRoute(workspace: LCodeAgentWorkspaceTarget, topic: string, subscriptionId: string, connectionId: string): void {
        const route: V4SubscriptionRoute = { workspaceKey: resolveWorkspaceKey(workspace), topic, subscriptionId, connectionId, };
        const ownershipKey = v4SubscriptionOwnershipKey(route);
        const previous = v4RouteKeyByOwnership.get(ownershipKey);
        if (previous)
            v4SubscriptionRoutes.delete(previous);
        const routeKey = v4SubscriptionRouteKey(route);
        v4RouteKeyByOwnership.set(ownershipKey, routeKey);
        v4SubscriptionRoutes.set(routeKey, route);
    }
    function forgetV4SubscriptionRoute(route: V4SubscriptionRoute): void {
        const routeKey = v4SubscriptionRouteKey(route);
        v4SubscriptionRoutes.delete(routeKey);
        const ownershipKey = v4SubscriptionOwnershipKey(route);
        if (v4RouteKeyByOwnership.get(ownershipKey) === routeKey) {
            v4RouteKeyByOwnership.delete(ownershipKey);
        }
    }
    function isCurrentV4SubscriptionRoute(route: V4SubscriptionRoute): boolean {
        return v4SubscriptionRoutes.get(v4SubscriptionRouteKey(route)) === route;
    }
    function clearV4SubscriptionRoutes(workspaceKey?: string): void {
        for (const route of v4SubscriptionRoutes.values()) {
            if (workspaceKey !== undefined && route.workspaceKey !== workspaceKey) {
                continue;
            }
            forgetV4SubscriptionRoute(route);
        }
    }
    function resolveV4UnsubscribeRoute(params: LCodeAgentConversationUnsubscribeParams | LCodeAgentConversationResyncParams, topicPrefix: string): V4SubscriptionRoute | null {
        const expectedWorkspaceKey = resolveWorkspaceKey(params);
        const trusted = readTrustedLCodeAgentV4UnsubscribeRoute(params);
        if (trusted) {
            if (!trusted.topic.startsWith(topicPrefix))
                return null;
            const route: V4SubscriptionRoute = {
                workspaceKey: expectedWorkspaceKey,
                topic: trusted.topic,
                subscriptionId: params.subscriptionId,
                connectionId: trusted.connectionId,
            };
            return v4SubscriptionRoutes.get(v4SubscriptionRouteKey(route)) ?? null;
        }
        const matches = [...v4SubscriptionRoutes.values()].filter((route) => route.workspaceKey === expectedWorkspaceKey &&
            route.subscriptionId === params.subscriptionId &&
            route.topic.startsWith(topicPrefix));
        return matches.length === 1 ? matches[0]! : null;
    }
    async function unsubscribeV4Route(params: LCodeAgentConversationUnsubscribeParams, topicPrefix: string): Promise<void> {
        const route = resolveV4UnsubscribeRoute(params, topicPrefix);
        if (!route)
            return;
        const client = await getReadOnlyClient(params, params.runtimePolicy);
        if (!isCurrentV4SubscriptionRoute(route))
            return;
        await client.request(V4_METHODS.conversationUnsubscribe, { topic: route.topic, subscriptionId: route.subscriptionId, connectionId: route.connectionId, }, lcodeProtocolEmptyResultSchema);
        if (isCurrentV4SubscriptionRoute(route))
            forgetV4SubscriptionRoute(route);
    }
    async function resyncV4Route(params: LCodeAgentConversationResyncParams, topicPrefix: string) {
        const route = resolveV4UnsubscribeRoute(params, topicPrefix);
        if (!route)
            throw new Error("fault.subscription.notOwned");
        const client = await getReadOnlyClient(params, params.runtimePolicy);
        if (!isCurrentV4SubscriptionRoute(route)) {
            throw new Error("fault.subscription.notOwned");
        }
        const result = await client.request(V4_METHODS.conversationResync, {
            topic: route.topic,
            connectionId: route.connectionId,
            subscriptionId: route.subscriptionId,
            base: params.base,
            ...(params.forceSnapshot !== undefined ? { forceSnapshot: params.forceSnapshot } : {}),
        }, v4ConversationResyncResultSchema);
        if (!isCurrentV4SubscriptionRoute(route)) {
            throw new Error("fault.subscription.notOwned");
        }
        return result;
    }
    function emitSessionEvent(workspace: LCodeAgentWorkspaceTarget, sessionId: string, event: LCodeAgentServiceEvent): void {
        sessionEmitters.get(sessionEventKey({ ...workspace, sessionId }))?.fire(event);
    }
    function emitWorkspaceEvent(workspace: LCodeAgentWorkspaceTarget, event: LCodeAgentServiceEvent): void {
        const workspaceKey = resolveWorkspaceKey(workspace);
        for (const [key, emitter] of sessionEmitters) {
            if (key.startsWith(`${workspaceKey}\u0000`)) {
                emitter.fire(event);
            }
        }
    }
    function getSessionEventSequenceState(workspace: LCodeAgentWorkspaceTarget, sessionId: string): SessionEventSequenceState {
        const key = sessionEventKey({ ...workspace, sessionId });
        const existing = sessionEventSequenceStates.get(key);
        if (existing) {
            return existing;
        }
        const created: SessionEventSequenceState = {
            assignedSeqByEventId: new Map<string, number>(),
            assignedSeqEventIds: [],
            liveEventIds: new Set<string>(),
            liveEventIdOrder: [],
            lastAssignedSeq: 0,
        };
        sessionEventSequenceStates.set(key, created);
        return created;
    }
    function normalizeSessionEventSeq(workspace: LCodeAgentWorkspaceTarget, event: LCodeSessionEvent): LCodeSessionEvent {
        const state = getSessionEventSequenceState(workspace, event.sessionId);
        if (event.seq > 0) {
            state.lastAssignedSeq = Math.max(state.lastAssignedSeq, event.seq);
            return event;
        }
        const assignedSeq = state.assignedSeqByEventId.get(event.eventId);
        if (assignedSeq !== undefined) {
            return { ...event, seq: assignedSeq };
        }
        const nextSeq = state.lastAssignedSeq + 1;
        state.lastAssignedSeq = nextSeq;
        state.assignedSeqByEventId.set(event.eventId, nextSeq);
        state.assignedSeqEventIds.push(event.eventId);
        while (state.assignedSeqEventIds.length > MAX_TRACKED_SESSION_EVENT_IDS) {
            const removed = state.assignedSeqEventIds.shift();
            if (removed) {
                state.assignedSeqByEventId.delete(removed);
            }
        }
        return { ...event, seq: nextSeq };
    }
    function shouldDeliverLiveSessionEvent(workspace: LCodeAgentWorkspaceTarget, event: LCodeSessionEvent): boolean {
        const state = getSessionEventSequenceState(workspace, event.sessionId);
        return rememberBoundedEventId(state.liveEventIds, state.liveEventIdOrder, event.eventId);
    }
    function handleSessionEvent(workspace: LCodeAgentWorkspaceTarget, event: LCodeSessionEvent): void {
        const normalizedEvent = normalizeSessionEventSeq(workspace, event);
        if (!shouldDeliverLiveSessionEvent(workspace, normalizedEvent)) {
            return;
        }
        emitSessionEvent(workspace, normalizedEvent.sessionId, { type: "session.event", event: normalizedEvent, });
    }
    function handleStateUpdated(workspace: LCodeAgentWorkspaceTarget, notification: LCodeStateUpdatedNotification): void {
        if (notification.sessionId) {
            emitSessionEvent(workspace, notification.sessionId, { type: "state.updated", notification, });
            return;
        }
        emitWorkspaceEvent(workspace, { type: "state.updated", notification });
    }
    function wireClient(client: LCodeProtocolClient, workspace: LCodeAgentWorkspaceTarget, lane: ProcessResourceCliLane): void {
        if (wiredClients.has(client)) {
            return;
        }
        wiredClients.add(client);
        const disposables = [
            client.onNotification((message) => {
                if (message.method === lcodeProtocolNotifications.providerRuntimeHeadersCancelled) {
                    const parsed = lcodeProviderRuntimeHeadersCancelledSchema.safeParse(message.params);
                    if (!parsed.success ||
                        resolveWorkspaceKey(parsed.data.workspace) !== resolveWorkspaceKey(workspace))
                        return;
                    const key = providerRuntimeHeadersRequestKey({
                        ...workspace,
                        sessionId: parsed.data.sessionId,
                        requestId: parsed.data.requestId,
                    });
                    const pending = pendingProviderRuntimeHeaders.get(key);
                    if (pending?.client === client)
                        cancelProviderRuntimeHeaders(key, pending);
                    return;
                }
                if (message.method === lcodeProtocolNotifications.processResourceSample) {
                    const parsed = lcodeProcessResourceSampleSchema.safeParse(message.params);
                    if (parsed.success) {
                        processResourceSampleEmitter.fire({ ...parsed.data, lane });
                    }
                    else {
                        logger.debug(undefined, "\u4E22\u5F03\u65E0\u6548 LCode CLI \u8D44\u6E90\u6837\u672C", {
                            issues: parsed.error.issues.map((issue) => ({ code: issue.code, path: issue.path.join("."), })),
                        });
                    }
                    return;
                }
                if (message.method === lcodeProtocolNotifications.toolExecResource) {
                    const parsed = lcodeToolExecResourceSchema.safeParse(message.params);
                    if (parsed.success)
                        toolExecResourceEmitter.fire(parsed.data);
                    return;
                }
                if (message.method === lcodeProtocolNotifications.mcpResourceSamples) {
                    const parsed = lcodeMcpResourceSamplesSchema.safeParse(message.params);
                    if (parsed.success)
                        mcpResourceSamplesEmitter.fire(parsed.data);
                    else
                        logger.debug(undefined, "\u4E22\u5F03\u65E0\u6548 MCP \u8D44\u6E90\u6837\u672C");
                    return;
                }
                if (message.method === lcodeProtocolNotifications.mcpTelemetry) {
                    const parsed = lcodeMcpTelemetryEventSchema.safeParse(message.params);
                    if (parsed.success) {
                        mcpTelemetryEmitter.fire(parsed.data);
                    }
                    else {
                        logger.debug(undefined, "\u4E22\u5F03\u65E0\u6548 LCode CLI MCP \u9065\u6D4B\u4E8B\u4EF6", {
                            issues: parsed.error.issues.map((issue) => ({ code: issue.code, path: issue.path.join("."), })),
                        });
                    }
                    return;
                }
                if (message.method === lcodeProtocolNotifications.pluginOperationProgress) {
                    const parsed = lcodePluginOperationProgressNotificationSchema.safeParse(message.params);
                    if (parsed.success) {
                        pluginOperationProgressEmitters.get(parsed.data.operationId)?.fire(parsed.data);
                    }
                    else {
                        logger.warn(undefined, "\u4E22\u5F03\u65E0\u6548 LCode Protocol \u63D2\u4EF6\u64CD\u4F5C\u8FDB\u5EA6", {
                            issues: parsed.error.issues.map((issue) => ({
                                code: issue.code,
                                message: issue.message,
                                path: issue.path.join("."),
                            })),
                        });
                    }
                    return;
                }
                if (message.method === lcodeProtocolMethods.computerUseOperationEvent) {
                    const parsed = lcodeComputerUseOperationEventSchema.safeParse(message.params);
                    if (parsed.success) {
                        cuaOperationTurnTracker?.accept(workspace, parsed.data);
                    }
                    else {
                        logger.warn(undefined, "\u4E22\u5F03\u65E0\u6548 LCode Protocol Computer Use operation event", {
                            issues: parsed.error.issues.map((issue) => ({
                                code: issue.code,
                                message: issue.message,
                                path: issue.path.join("."),
                            })),
                            workspaceKey: resolveWorkspaceKey(workspace),
                        });
                    }
                    return;
                }
                if (message.method === "session/event") {
                    const parsed = lcodeSessionEventSchema.safeParse(message.params);
                    if (parsed.success) {
                        handleSessionEvent(workspace, parsed.data);
                    }
                    else {
                        const rawParams = typeof message.params === "object" && message.params !== null
                            ? (message.params as Record<string, unknown>)
                            : {};
                        logger.warn(typeof rawParams.traceId === "string" ? rawParams.traceId : undefined, "\u4E22\u5F03\u65E0\u6548 LCode Protocol session event", {
                            eventId: rawParams.eventId,
                            issues: parsed.error.issues.map((issue) => ({
                                code: issue.code,
                                message: issue.message,
                                path: issue.path.join("."),
                            })),
                            sessionId: rawParams.sessionId,
                            type: rawParams.type,
                        });
                    }
                    return;
                }
                if (message.method === "state.updated") {
                    const parsed = lcodeStateUpdatedNotificationSchema.safeParse(message.params);
                    if (parsed.success) {
                        handleStateUpdated(workspace, parsed.data);
                    }
                    return;
                }
                if (message.method === V4_NOTIFICATIONS.localTtftFacts) {
                    const parsed = localTtftFactsSchema.safeParse(message.params);
                    if (parsed.success && !workspace.remoteSessionId && !workspace.workspaceIdentity?.trim())
                        localTtftFactsEmitter.fire({ workspaceKey: resolveWorkspaceKey(workspace), facts: parsed.data, });
                    return;
                }
                if (message.method === V4_NOTIFICATIONS.conversationTelemetryFact) {
                    const parsed = conversationTelemetryFactSchema.safeParse(message.params);
                    if (parsed.success) {
                        getConversationTelemetryFactEmitter(workspace).fire(parsed.data);
                    }
                    else {
                        logger.warn(undefined, "\u4E22\u5F03\u65E0\u6548 v4 conversation telemetry fact", {
                            issues: parsed.error.issues.map((issue) => ({
                                code: issue.code,
                                message: issue.message,
                                path: issue.path.join("."),
                            })),
                            workspaceKey: resolveWorkspaceKey(workspace),
                        });
                    }
                    return;
                }
                if (message.method === V4_NOTIFICATIONS.cuaPermissionObservation) {
                    const parsed = cuaPermissionObservationSchema.safeParse(message.params);
                    if (parsed.success &&
                        !workspace.remoteSessionId &&
                        !(workspace.workspaceIdentity && isRemoteWorkspaceIdentity(workspace.workspaceIdentity))) {
                        cuaPermissionObservationEmitter.fire({
                            ...parsed.data,
                            workspacePath: workspace.workspacePath,
                            ...(workspace.workspaceIdentity
                                ? { workspaceIdentity: workspace.workspaceIdentity }
                                : {}),
                        });
                    }
                    else if (!parsed.success) {
                        logger.warn(undefined, "\u4E22\u5F03\u65E0\u6548 v4 CUA \u6743\u9650\u89C2\u5BDF", {
                            issues: parsed.error.issues.map((issue) => ({
                                code: issue.code,
                                message: issue.message,
                                path: issue.path.join("."),
                            })),
                            workspaceKey: resolveWorkspaceKey(workspace),
                        });
                    }
                    return;
                }
                if (message.method === V4_NOTIFICATIONS.conversationFrame) {
                    const topic = (message.params as { topic?: unknown; } | null)?.topic;
                    if (typeof topic === "string" && topic.startsWith("sessions-index/")) {
                        const indexParsed = sessionsIndexTopicWireCandidateSchema.safeParse(message.params);
                        if (indexParsed.success) {
                            getSessionsIndexFrameEmitter(workspace).fire(indexParsed.data);
                        }
                        else {
                            logger.warn(undefined, "\u4E22\u5F03\u65E0\u6548 v4 sessions-index frame", {
                                issues: indexParsed.error.issues.map((issue) => ({
                                    code: issue.code,
                                    message: issue.message,
                                    path: issue.path.join("."),
                                })),
                                workspaceKey: resolveWorkspaceKey(workspace),
                            });
                        }
                        return;
                    }
                    if (typeof topic === "string" && topic.startsWith("workspace-config/")) {
                        const configParsed = workspaceConfigTopicWireCandidateSchema.safeParse(message.params);
                        if (configParsed.success) {
                            getWorkspaceConfigFrameEmitter(workspace).fire(configParsed.data);
                        }
                        else {
                            logger.warn(undefined, "\u4E22\u5F03\u65E0\u6548 v4 workspace-config frame", {
                                issues: configParsed.error.issues.map((issue) => ({
                                    code: issue.code,
                                    message: issue.message,
                                    path: issue.path.join("."),
                                })),
                                workspaceKey: resolveWorkspaceKey(workspace),
                            });
                        }
                        return;
                    }
                    const parsed = conversationTopicWireCandidateSchema.safeParse(message.params);
                    if (parsed.success) {
                        getConversationFrameEmitter(workspace).fire(parsed.data);
                    }
                    else {
                        logger.warn(undefined, "\u4E22\u5F03\u65E0\u6548 v4 conversation frame", {
                            issues: parsed.error.issues.map((issue) => ({
                                code: issue.code,
                                message: issue.message,
                                path: issue.path.join("."),
                            })),
                            workspaceKey: resolveWorkspaceKey(workspace),
                        });
                    }
                    return;
                }
            }),
            client.onRequest((request) => {
                if (isWorktreeRequest(request.method)) {
                    if (lane !== "chat") {
                        client.respondError(request.id, { code: -32603, message: "Checkout execution requires the task runtime lane", });
                        return;
                    }
                    if (exitedWorktreeClients.has(client))
                        return;
                    let clientWorktree = worktreeLeases.get(client);
                    if (!clientWorktree && options?.worktreeService) {
                        clientWorktree = createWorktreeClientLeases(options.worktreeService, `agent-${randomUUID()}`);
                        worktreeLeases.set(client, clientWorktree);
                    }
                    void handleWorktreeRequest(request.method, request.params, workspace, clientWorktree?.service)
                        .then((result) => client.respond(request.id, result), (error: unknown) => client.respondError(request.id, { code: -32603, message: error instanceof Error ? error.message : String(error), }))
                        .catch((error: unknown) => logger.debug(undefined, "\u5DE5\u4F5C\u6811\u54CD\u5E94\u53D1\u9001\u5931\u8D25", { error: error instanceof Error ? error.message : String(error), }));
                    return;
                }
                if (isRuntimeEnvironmentRequest(request.method)) {
                    if (lane !== "chat") {
                        client.respondError(request.id, {
                            code: -32603,
                            message: "Runtime environment resolution requires the task runtime lane",
                        });
                        return;
                    }
                    if (exitedWorktreeClients.has(client))
                        return;
                    if (isRuntimeEnvironmentPublicRequest(request.method)) {
                        const publicService = options?.runtimeEnvironmentPublicService ??
                            (request.method === lcodeProtocolMethods.runtimeEnvironmentCapabilities
                                ? options?.runtimeEnvironmentService
                                : undefined);
                        void handleRuntimeEnvironmentPublicRequest(request.method, request.params, workspace, publicService, options?.worktreeService)
                            .then((result) => client.respond(request.id, result), (error: unknown) => client.respondError(request.id, {
                            code: publicService ? -32603 : -32601,
                            message: error instanceof Error ? error.message : String(error),
                        }))
                            .catch((error: unknown) => logger.debug(undefined, "\u8FD0\u884C\u73AF\u5883\u7BA1\u7406\u54CD\u5E94\u53D1\u9001\u5931\u8D25", { error: error instanceof Error ? error.message : String(error), }));
                        return;
                    }
                    let runtimeClient = runtimeClients.get(client);
                    if (!runtimeClient &&
                        options?.runtimeEnvironmentService &&
                        options.runtimeEnvironmentConsumers &&
                        options.worktreeService) {
                        runtimeClient = createRuntimeEnvironmentClient({
                            workspace,
                            clientId: `runtime-agent-${randomUUID()}`,
                            service: options.runtimeEnvironmentService,
                            consumers: options.runtimeEnvironmentConsumers,
                            worktrees: options.worktreeService,
                        });
                        runtimeClients.set(client, runtimeClient);
                    }
                    if (!runtimeClient) {
                        void client.respondError(request.id, {
                            code: -32601,
                            message: "Managed runtime environments are unavailable on this Host",
                        });
                        return;
                    }
                    void runtimeClient
                        .handle(request.method, request.params)
                        .then((result) => client.respond(request.id, result), (error: unknown) => client.respondError(request.id, { code: -32603, message: error instanceof Error ? error.message : String(error), }))
                        .catch((error: unknown) => logger.debug(undefined, "\u8FD0\u884C\u73AF\u5883\u54CD\u5E94\u53D1\u9001\u5931\u8D25", { error: error instanceof Error ? error.message : String(error), }));
                    return;
                }
                if (request.method === lcodeProtocolMethods.sessionRequestRuntimePreferences) {
                    const reportResponseFailure = (error: unknown): void => {
                        logger.debug(undefined, "\u8FD0\u884C\u65F6\u504F\u597D\u54CD\u5E94\u53D1\u9001\u5931\u8D25", {
                            error: error instanceof Error ? error.message : String(error),
                            workspaceKey: resolveWorkspaceKey(workspace),
                        });
                    };
                    const parsed = lcodeSessionRequestRuntimePreferencesParamsSchema.safeParse(request.params);
                    if (!parsed.success) {
                        void client
                            .respondError(request.id, {
                            code: -32602,
                            message: "Invalid session runtime preferences request params",
                            data: parsed.error.flatten(),
                        })
                            .catch(reportResponseFailure);
                        return;
                    }
                    if (sessionRuntimePreferencesAuthority === "local") {
                        void (async () => {
                            let preferences: LCodeSessionRuntimePreferencesResult;
                            try {
                                preferences = lcodeSessionRuntimePreferencesResultSchema.parse((await resolveSessionRuntimePreferences?.(parsed.data.scope)) ?? {
                                    askUserQuestionAutoResolutionEnabled: true,
                                    nativeSearchEnhancementsEnabled: true,
                                    memoryEnabled: false,
                                    sessionRecallEnabled: false,
                                });
                            }
                            catch (error) {
                                await client.respondError(request.id, {
                                    code: -32603,
                                    message: error instanceof Error ? error.message : String(error),
                                });
                                return;
                            }
                            await client.respond(request.id, preferences);
                        })().catch(reportResponseFailure);
                        return;
                    }
                    const requestId = randomUUID();
                    const dynamicRequest: LCodeAgentSessionRuntimePreferencesRequest = { ...parsed.data, requestId, };
                    pendingSessionRuntimePreferences.set(requestId, {
                        client,
                        protocolRequestId: request.id,
                        request: dynamicRequest,
                        timeout: setTimeout(() => expireSessionRuntimePreferencesRequest(requestId), LCODE_SESSION_RUNTIME_PREFERENCES_REQUEST_TIMEOUT_MS),
                        workspaceKey: resolveWorkspaceKey(workspace),
                    });
                    logger.info(undefined, "\u8FD0\u884C\u65F6\u504F\u597D\u8BF7\u6C42\u5DF2\u8F6C\u53D1\u7ED9 Host", {
                        event: "lcode_agent.runtime_preferences.host_request_dispatched",
                        module: "services.lcode_agent",
                        requestId,
                        scope: dynamicRequest.scope,
                        sessionId: dynamicRequest.sessionId,
                        workspaceKey: resolveWorkspaceKey(workspace),
                    });
                    sessionRuntimePreferencesRequestEmitter.fire(dynamicRequest);
                    return;
                }
                if (request.method === lcodeProtocolMethods.interactionRequestPermission) {
                    const parsed = lcodePermissionRequestParamsSchema.safeParse(request.params);
                    if (!parsed.success) {
                        void client.respondError(request.id, {
                            code: -32602,
                            message: "Invalid permission request params",
                            data: parsed.error.flatten(),
                        });
                        return;
                    }
                    const key = permissionRequestKey({
                        ...workspace,
                        sessionId: parsed.data.sessionId,
                        requestId: parsed.data.requestId,
                    });
                    const wasPending = pendingPermissions.has(key);
                    pendingPermissions.set(key, { client, protocolRequestId: request.id, });
                    if (!wasPending) {
                        emitSessionEvent(workspace, parsed.data.sessionId, { type: "permission.request", request: parsed.data, });
                    }
                    return;
                }
                if (request.method === lcodeProtocolMethods.interactionRequestUserInput) {
                    const parsed = lcodeUserInputRequestParamsSchema.safeParse(request.params);
                    if (!parsed.success) {
                        void client.respondError(request.id, {
                            code: -32602,
                            message: "Invalid user input request params",
                            data: parsed.error.flatten(),
                        });
                        return;
                    }
                    const key = userInputRequestKey({
                        ...workspace,
                        sessionId: parsed.data.sessionId,
                        requestId: parsed.data.requestId,
                    });
                    const wasPending = pendingUserInputs.has(key);
                    pendingUserInputs.set(key, { client, protocolRequestId: request.id });
                    if (!wasPending) {
                        emitSessionEvent(workspace, parsed.data.sessionId, { type: "userInput.request", request: parsed.data, });
                    }
                    return;
                }
                if (request.method === lcodeProtocolMethods.interactionRequestProviderRuntimeHeaders) {
                    const parsed = lcodeProviderRuntimeHeadersRequestParamsSchema.safeParse(request.params);
                    if (!parsed.success) {
                        void client.respondError(request.id, {
                            code: -32602,
                            message: "Invalid provider runtime headers request params",
                            data: parsed.error.flatten(),
                        });
                        return;
                    }
                    const pendingKey = providerRuntimeHeadersRequestKey({
                        ...workspace,
                        sessionId: parsed.data.sessionId,
                        requestId: parsed.data.requestId,
                    });
                    const pending = { client, protocolRequestId: request.id, request: parsed.data, };
                    pendingProviderRuntimeHeaders.set(pendingKey, pending);
                    logger.info(request.trace?.traceId, "\u6536\u5230 LCode provider runtime headers \u8BF7\u6C42", {
                        modelId: parsed.data.modelSelection.modelId,
                        providerId: parsed.data.providerId,
                        requestId: parsed.data.requestId,
                        sessionId: parsed.data.sessionId,
                        turnId: parsed.data.turnId ?? null,
                        workspaceKey: resolveWorkspaceKey(workspace),
                        workspacePath: workspace.workspacePath,
                    });
                    const accountAccess = parsed.data.accountAccess;
                    if (accountRequestAuthService && accountAccess) {
                        void respondAccountRequestAuthWithoutInteraction({ key: pendingKey, pending, });
                        return;
                    }
                    pendingProviderRuntimeHeaders.delete(pendingKey);
                    void pending.client.respond(pending.protocolRequestId, { headersApplied: false, errorMessage: "Provider request auth is unavailable", });
                    return;
                }
                if (request.method === lcodeProtocolMethods.interactionRequestOfficialMcpAuthHeaders) {
                    const parsed = lcodeOfficialMcpAuthHeadersRequestParamsSchema.safeParse(request.params);
                    if (!parsed.success) {
                        void client.respondError(request.id, {
                            code: -32602,
                            message: "Invalid interaction/requestOfficialMcpAuthHeaders params",
                            data: parsed.error.flatten(),
                        });
                        return;
                    }
                    void (async () => {
                        const trustedOrigins = options?.officialMcpTrustedOrigins;
                        const trust = trustedOrigins
                            ? await trustedOrigins
                                .isTrusted({
                                mcpKey: parsed.data.mcpKey,
                                origin: parsed.data.targetOrigin,
                                pluginId: parsed.data.pluginId,
                            })
                                .catch(() => ({ detail: "validator_error", trusted: false }))
                            : { detail: "validator_missing", trusted: false };
                        if (!trust.trusted) {
                            logger.warn(request.trace?.traceId, "\u5B98\u65B9 MCP \u8EAB\u4EFD\u5934\u8BF7\u6C42\u672A\u901A\u8FC7 host \u4FA7\u53EF\u4FE1\u6821\u9A8C", {
                                detail: trust.detail ?? "unknown",
                                mcpKey: parsed.data.mcpKey,
                                pluginId: parsed.data.pluginId,
                                requestId: parsed.data.requestId,
                                targetOrigin: parsed.data.targetOrigin,
                                workspaceKey: parsed.data.workspace.workspaceKey,
                            });
                            void client.respond(request.id, { ok: false, reason: "official_mcp_origin_untrusted", });
                            return;
                        }
                        const resolver = options?.officialMcpAuthHeadersResolver;
                        if (!resolver) {
                            void client.respond(request.id, { ok: false, reason: "official_auth_unavailable", });
                            return;
                        }
                        try {
                            const resolveStartedAt = Date.now();
                            const result = await resolver.resolveHeaders({
                                mcpKey: parsed.data.mcpKey,
                                pluginId: parsed.data.pluginId,
                                targetOrigin: parsed.data.targetOrigin,
                                workspace: parsed.data.workspace,
                            });
                            if (result.ok) {
                                const firstIssuance = officialMcpIssuanceAudit.markFirst(parsed.data.pluginId, parsed.data.mcpKey, parsed.data.workspace.workspaceKey);
                                const logIssuance = firstIssuance ? logger.info : logger.debug;
                                logIssuance(request.trace?.traceId, "\u5B98\u65B9 MCP \u8EAB\u4EFD\u5934\u5DF2\u89E3\u6790", {
                                    firstIssuance,
                                    ...summarizeOfficialMcpIdentityHeaders(result.headers),
                                    mcpKey: parsed.data.mcpKey,
                                    pluginId: parsed.data.pluginId,
                                    requestId: parsed.data.requestId,
                                    resolveDurationMs: Date.now() - resolveStartedAt,
                                    targetOrigin: parsed.data.targetOrigin,
                                });
                            }
                            else {
                                logger.info(request.trace?.traceId, "\u5B98\u65B9 MCP \u8EAB\u4EFD\u5934\u4E0D\u53EF\u7528", {
                                    mcpKey: parsed.data.mcpKey,
                                    pluginId: parsed.data.pluginId,
                                    reason: result.reason,
                                    requestId: parsed.data.requestId,
                                    resolveDurationMs: Date.now() - resolveStartedAt,
                                    targetOrigin: parsed.data.targetOrigin,
                                });
                            }
                            void client.respond(request.id, result);
                        }
                        catch (error: unknown) {
                            logger.warn(request.trace?.traceId, "\u5B98\u65B9 MCP \u8EAB\u4EFD\u5934\u89E3\u6790\u5931\u8D25", {
                                error: error instanceof Error ? error.message : String(error),
                                mcpKey: parsed.data.mcpKey,
                                pluginId: parsed.data.pluginId,
                                requestId: parsed.data.requestId,
                                targetOrigin: parsed.data.targetOrigin,
                            });
                            void client.respond(request.id, { ok: false, reason: "official_auth_unavailable", });
                        }
                    })();
                    return;
                }
                if (request.method === lcodeProtocolMethods.interactionBrowserList) {
                    const parsed = lcodeBrowserListParamsSchema.safeParse(request.params);
                    if (!parsed.success) {
                        void client.respondError(request.id, {
                            code: -32602,
                            message: "Invalid interaction/browserList params",
                            data: parsed.error.flatten(),
                        });
                        return;
                    }
                    const executor = options?.browserControlExecutor;
                    if (!executor) {
                        void client.respond(request.id, { browsers: [] });
                        return;
                    }
                    void executor
                        .list(parsed.data)
                        .then((browsers) => client.respond(request.id, { browsers }))
                        .catch((error: unknown) => {
                        void client.respondError(request.id, {
                            code: -32603,
                            message: error instanceof Error ? error.message : String(error),
                        });
                    });
                    return;
                }
                if (request.method === lcodeProtocolMethods.interactionBrowserExecute) {
                    const parsed = lcodeBrowserExecuteParamsSchema.safeParse(request.params);
                    if (!parsed.success) {
                        void client.respondError(request.id, {
                            code: -32602,
                            message: "Invalid interaction/browserExecute params",
                            data: parsed.error.flatten(),
                        });
                        return;
                    }
                    const executor = options?.browserControlExecutor;
                    if (!executor) {
                        void client.respond(request.id, {
                            ok: false,
                            error: {
                                code: "backend_unavailable",
                                message: "browser control not available",
                            },
                            elapsedMs: 0,
                        });
                        return;
                    }
                    void executor
                        .execute({
                        requestId: parsed.data.requestId,
                        ...(parsed.data.browserId ? { browserId: parsed.data.browserId } : {}),
                        ...(parsed.data.browserGeneration !== undefined
                            ? { browserGeneration: parsed.data.browserGeneration }
                            : {}),
                        sessionId: parsed.data.sessionId,
                        ...(parsed.data.turnId ? { turnId: parsed.data.turnId } : {}),
                        workspaceKey: parsed.data.workspaceKey ?? resolveWorkspaceKey(workspace),
                        workspacePath: parsed.data.workspacePath ?? workspace.workspacePath,
                        ...((parsed.data.workspaceIdentity ?? workspace.workspaceIdentity)
                            ? { workspaceIdentity: parsed.data.workspaceIdentity ?? workspace.workspaceIdentity, }
                            : {}),
                        ...(parsed.data.remoteSessionId
                            ? { remoteSessionId: parsed.data.remoteSessionId }
                            : {}),
                        clientMode: parsed.data.clientMode ?? "desktop-continuous",
                        sessionContext: parsed.data.sessionContext ?? "live",
                        command: parsed.data.command,
                    })
                        .then((result) => client.respond(request.id, result))
                        .catch((error: unknown) => {
                        void client.respond(request.id, {
                            ok: false,
                            error: {
                                code: "execution_error",
                                message: error instanceof Error ? error.message : String(error),
                            },
                            elapsedMs: 0,
                        });
                    });
                    return;
                }
                if (request.method === lcodeProtocolMethods.automationCreate) {
                    const parsed = lcodeAutomationCreateParamsSchema.safeParse(request.params);
                    if (!parsed.success) {
                        void client.respondError(request.id, {
                            code: -32602,
                            message: "Invalid automation create params",
                            data: parsed.error.flatten(),
                        });
                        return;
                    }
                    void (async () => {
                        try {
                            const automation = await automationService.create({
                                title: parsed.data.title ?? "",
                                cronExpr: parsed.data.cronExpr,
                                relativeDelayMinutes: parsed.data.relativeDelayMinutes,
                                intervalUnit: parsed.data.intervalUnit,
                                interval: parsed.data.interval,
                                prompt: parsed.data.prompt,
                                modelSelection: parsed.data.modelSelection,
                                mode: parsed.data.mode,
                                targetTaskId: parsed.data.targetTaskId,
                                workspacePath: workspace.workspacePath,
                                workspaceIdentity: workspace.workspaceIdentity,
                                recurring: parsed.data.recurring ?? true,
                                maxRuns: parsed.data.maxRuns,
                            });
                            if (automation.targetTaskId) {
                                const taskMeta = await automationTaskIndexRepo
                                    .getTaskMeta({
                                    workspacePath: automation.workspacePath,
                                    workspaceIdentity: automation.workspaceIdentity,
                                    taskId: automation.targetTaskId,
                                })
                                    .catch(() => null);
                                if (taskMeta) {
                                    await automationTaskIndexRepo.syncTaskMeta({
                                        meta: {
                                            ...taskMeta,
                                            cronAutomationId: automation.automationId,
                                            updatedAt: Math.max(taskMeta.updatedAt, Date.now()),
                                        },
                                    });
                                }
                            }
                            await client.respond(request.id, { automation: toProtocolAutomation(automation), });
                        }
                        catch (error) {
                            await client.respondError(request.id, {
                                code: -32603,
                                message: error instanceof Error ? error.message : String(error),
                            });
                        }
                    })();
                    return;
                }
                if (request.method === lcodeProtocolMethods.offPeakCreate) {
                    const parsed = lcodeOffPeakCreateParamsSchema.safeParse(request.params);
                    if (!parsed.success) {
                        void client.respondError(request.id, {
                            code: -32602,
                            message: "Invalid off-peak create params",
                            data: parsed.error.flatten(),
                        });
                        return;
                    }
                    void (async () => {
                        try {
                            const offPeakTaskService = options?.resolveOffPeakTaskService?.();
                            if (!offPeakTaskService) {
                                await client.respondError(request.id, {
                                    code: -32601,
                                    message: "Off-peak task service is unavailable on this host",
                                });
                                return;
                            }
                            const grayConfig = await options
                                ?.resolveOffPeakClientConfig?.()
                                .catch(() => undefined);
                            const support = resolveOffPeakAllowedModels(grayConfig).length > 0
                                ? await offPeakTaskService.getCodingPlanSupport()
                                : undefined;
                            const providerId = support?.supported
                                ? OFF_PEAK_PROVIDER_IDS[support.providerFamily]
                                : undefined;
                            const allowedModels = providerId
                                ? resolveOffPeakAllowedModels(grayConfig, providerId)
                                : [];
                            if (allowedModels.length === 0) {
                                await client.respond(request.id, {
                                    ok: false,
                                    failureStage: "client_validation",
                                    errorCategory: "client_validation",
                                    errorCode: "offpeak_disabled",
                                });
                                return;
                            }
                            const model = resolveOffPeakCreateModel(allowedModels, parsed.data.model);
                            if (model === null) {
                                await client.respond(request.id, {
                                    ok: false,
                                    failureStage: "client_validation",
                                    errorCategory: "client_validation",
                                    errorCode: "model_not_allowed",
                                });
                                return;
                            }
                            const modelSelection = grayConfig && providerId
                                ? resolveOffPeakToolSelection(grayConfig.modelSelectionView, providerId, model, parsed.data.thoughtLevel)
                                : undefined;
                            if (!modelSelection) {
                                await client.respond(request.id, {
                                    ok: false,
                                    failureStage: "client_validation",
                                    errorCategory: "client_validation",
                                    errorCode: "model_not_allowed",
                                });
                                return;
                            }
                            const result = await offPeakTaskService.createTask({
                                title: parsed.data.title,
                                prompt: parsed.data.prompt,
                                permissionMode: parsed.data.permissionMode ?? "yolo",
                                modelSelection,
                                ...(parsed.data.boundSessionId
                                    ? { boundSessionId: parsed.data.boundSessionId }
                                    : {}),
                                workspacePath: workspace.workspacePath,
                                ...(workspace.workspaceIdentity
                                    ? { workspaceIdentity: workspace.workspaceIdentity }
                                    : {}),
                            });
                            if (!result.ok) {
                                await client.respond(request.id, {
                                    ok: false,
                                    failureStage: result.failureStage,
                                    errorCategory: result.errorCategory,
                                    errorCode: result.errorCode,
                                });
                                return;
                            }
                            await client.respond(request.id, { ok: true, task: toProtocolOffPeakTaskSnapshot(result.task), });
                        }
                        catch (error) {
                            await respondOffPeakInternalError(client, request, workspace, error);
                        }
                    })();
                    return;
                }
                if (request.method === lcodeProtocolMethods.offPeakList) {
                    const parsed = lcodeOffPeakListParamsSchema.safeParse(request.params ?? {});
                    if (!parsed.success) {
                        void client.respondError(request.id, {
                            code: -32602,
                            message: "Invalid off-peak list params",
                            data: parsed.error.flatten(),
                        });
                        return;
                    }
                    void (async () => {
                        try {
                            const offPeakTaskService = options?.resolveOffPeakTaskService?.();
                            if (!offPeakTaskService) {
                                await client.respondError(request.id, {
                                    code: -32601,
                                    message: "Off-peak task service is unavailable on this host",
                                });
                                return;
                            }
                            const workspaceKey = resolveWorkspaceKey(workspace);
                            const tasks = (await offPeakTaskService.list())
                                .filter((task) => task.workspaceKey === workspaceKey)
                                .sort((a, b) => b.createdAt - a.createdAt)
                                .slice(0, 20);
                            await client.respond(request.id, { tasks: tasks.map(toProtocolOffPeakTaskSnapshot), });
                        }
                        catch (error) {
                            await respondOffPeakInternalError(client, request, workspace, error);
                        }
                    })();
                    return;
                }
                if (request.method === lcodeProtocolMethods.automationList) {
                    const parsed = lcodeAutomationListParamsSchema.safeParse(request.params ?? {});
                    if (!parsed.success) {
                        void client.respondError(request.id, {
                            code: -32602,
                            message: "Invalid automation list params",
                            data: parsed.error.flatten(),
                        });
                        return;
                    }
                    void (async () => {
                        try {
                            const automations = await automationService.list(workspace);
                            await client.respond(request.id, { automations: automations.map(toProtocolAutomation), });
                        }
                        catch (error) {
                            await client.respondError(request.id, {
                                code: -32603,
                                message: error instanceof Error ? error.message : String(error),
                            });
                        }
                    })();
                    return;
                }
                if (request.method === lcodeProtocolMethods.automationCheckTaskBinding) {
                    const parsed = lcodeAutomationCheckTaskBindingParamsSchema.safeParse(request.params);
                    if (!parsed.success) {
                        void client.respondError(request.id, {
                            code: -32602,
                            message: "Invalid automation task binding params",
                            data: parsed.error.flatten(),
                        });
                        return;
                    }
                    void (async () => {
                        try {
                            const bound = await automationService.hasTaskBinding({
                                workspacePath: workspace.workspacePath,
                                workspaceIdentity: workspace.workspaceIdentity,
                                targetTaskId: parsed.data.targetTaskId,
                            });
                            await client.respond(request.id, { bound });
                        }
                        catch (error) {
                            await client.respondError(request.id, {
                                code: -32603,
                                message: error instanceof Error ? error.message : String(error),
                            });
                        }
                    })();
                    return;
                }
                if (request.method === lcodeProtocolMethods.automationUpdate) {
                    const parsed = lcodeAutomationUpdateParamsSchema.safeParse(request.params);
                    if (!parsed.success) {
                        void client.respondError(request.id, {
                            code: -32602,
                            message: "Invalid automation update params",
                            data: parsed.error.flatten(),
                        });
                        return;
                    }
                    void (async () => {
                        try {
                            const automation = await automationService.update(parsed.data.automationId, {
                                title: parsed.data.title,
                                cronExpr: parsed.data.cronExpr,
                                prompt: parsed.data.prompt,
                                recurring: parsed.data.recurring,
                                maxRuns: parsed.data.maxRuns,
                                intervalUnit: parsed.data.intervalUnit,
                                interval: parsed.data.interval,
                            }, workspace);
                            if (!automation) {
                                throw new Error("Scheduled task not found in the current workspace.");
                            }
                            await client.respond(request.id, { automation: toProtocolAutomation(automation), });
                        }
                        catch (error) {
                            await client.respondError(request.id, {
                                code: -32603,
                                message: error instanceof Error ? error.message : String(error),
                            });
                        }
                    })();
                    return;
                }
                if (request.method === lcodeProtocolMethods.automationDelete) {
                    const parsed = lcodeAutomationDeleteParamsSchema.safeParse(request.params);
                    if (!parsed.success) {
                        void client.respondError(request.id, {
                            code: -32602,
                            message: "Invalid automation delete params",
                            data: parsed.error.flatten(),
                        });
                        return;
                    }
                    void (async () => {
                        try {
                            const deleted = await automationService.delete(parsed.data.automationId, workspace);
                            await client.respond(request.id, { deleted });
                        }
                        catch (error) {
                            await client.respondError(request.id, {
                                code: -32603,
                                message: error instanceof Error ? error.message : String(error),
                            });
                        }
                    })();
                    return;
                }
                void client.respondError(request.id, { code: -32601, message: `Unsupported LCode Protocol request: ${request.method}`, });
            }),
            client.onClose(() => {
                invalidateWorkspaceClient(resolveWorkspaceKey(workspace), client);
            }),
        ];
        clientDisposables.set(client, disposables);
    }
    function rememberSessionTrace(target: LCodeAgentSessionTarget, snapshot: LCodeSessionStateSnapshot): TraceId | undefined {
        const traceId = snapshot.session.traceId as TraceId | undefined;
        if (traceId) {
            sessionTraceIdBySessionKey.set(sessionEventKey(target), traceId);
        }
        return traceId;
    }
    function getSessionTraceId(target: LCodeAgentSessionTarget): TraceId | undefined {
        return sessionTraceIdBySessionKey.get(sessionEventKey(target));
    }
    function createProviderNotReadyError(params: { snapshot?: LCodeAgentProviderReadinessSnapshot; workspace: LCodeAgentWorkspaceTarget; }): Error & {
        code: typeof LCODE_AGENT_PROVIDER_NOT_READY_CODE;
        data: {
            providerCount: number;
            reason: typeof LCODE_AGENT_PROVIDER_NOT_READY_REASON;
            revision: string | null;
            workspaceKey: string;
            workspacePath: string;
        };
    } {
        const workspaceKey = resolveWorkspaceKey(params.workspace);
        const error = new Error("\u5F53\u524D\u6CA1\u6709\u53EF\u7528\u7684\u6A21\u578B\u4F9B\u5E94\u5546\u548C\u6A21\u578B\uFF0C\u8BF7\u5148\u767B\u5F55\u6216\u914D\u7F6E API Key\u3002") as Error & {
            code: typeof LCODE_AGENT_PROVIDER_NOT_READY_CODE;
            data: {
                providerCount: number;
                reason: typeof LCODE_AGENT_PROVIDER_NOT_READY_REASON;
                revision: string | null;
                workspaceKey: string;
                workspacePath: string;
            };
        };
        error.code = LCODE_AGENT_PROVIDER_NOT_READY_CODE;
        error.data = {
            providerCount: params.snapshot?.providerCount ?? 0,
            reason: LCODE_AGENT_PROVIDER_NOT_READY_REASON,
            revision: params.snapshot?.revision ?? null,
            workspaceKey,
            workspacePath: params.workspace.workspacePath,
        };
        return error;
    }
    function isProviderNotReadyError(error: unknown): error is Error & { code: typeof LCODE_AGENT_PROVIDER_NOT_READY_CODE; } {
        return (error instanceof Error &&
            (error as { code?: unknown; }).code === LCODE_AGENT_PROVIDER_NOT_READY_CODE);
    }
    async function resolveStartupReadiness(): Promise<LCodeAgentProviderReadinessSnapshot | undefined> {
        if (modelSelectionReadinessSource) {
            return createProviderReadinessSnapshotFromSelectionView(await modelSelectionReadinessSource.getView());
        }
        return undefined;
    }
    function isReusableActiveClientEntry(params: LCodeAgentWorkspaceTarget, active: ActiveWorkspaceClient | undefined): boolean {
        if (!active) {
            return false;
        }
        if (!active.client.isDisposed) {
            return true;
        }
        const workspaceKey = resolveWorkspaceKey(params);
        activeClientsByWorkspaceKey.delete(workspaceKey);
        interactionPreferenceSyncByWorkspaceKey.delete(workspaceKey);
        logger.warn(undefined, "\u590D\u7528\u7684 LCode Protocol client \u5DF2 disposed\uFF0C\u6E05\u7406 stale entry", { workspaceKey, workspacePath: params.workspacePath, });
        return false;
    }
    async function getOrStartReadOnlyClient(params: LCodeAgentWorkspaceTarget): Promise<ActiveWorkspaceClient> {
        const workspaceKey = resolveWorkspaceKey(params);
        const active = activeClientsByWorkspaceKey.get(workspaceKey);
        if (active && isReusableActiveClientEntry(params, active)) {
            active.workspace = params;
            await active.interactionPreferencesReady;
            return active;
        }
        const client = await processManager.getClient(params);
        wireClient(client, params, "chat");
        const concurrent = activeClientsByWorkspaceKey.get(workspaceKey);
        if (concurrent && isReusableActiveClientEntry(params, concurrent)) {
            concurrent.workspace = params;
            await concurrent.interactionPreferencesReady;
            return concurrent;
        }
        const entry: ActiveWorkspaceClient = { client, modelExecutionEnabled: false, workspace: params, };
        activeClientsByWorkspaceKey.set(workspaceKey, entry);
        const interactionPreferencesReady = (async () => {
            let appliedSnapshot: LCodeAgentAppRuntimePreferences | undefined;
            while (latestAppRuntimePreferences && latestAppRuntimePreferences !== appliedSnapshot) {
                const snapshot = latestAppRuntimePreferences;
                await enqueueInteractionPreferenceSync({ client, preferences: { ...snapshot }, workspace: params, });
                appliedSnapshot = snapshot;
            }
        })();
        const offPeakToolPolicyReady = (async () => {
            if (!isOffPeakToolSupported(params))
                return;
            try {
                await client.request(lcodeProtocolMethods.workspaceUpdateOffPeakToolPolicy, { workspace: buildWorkspaceRef(params), enabled: true }, lcodeWorkspaceUpdateOffPeakToolPolicyResultSchema);
            }
            catch (error) {
                if (!isProtocolMethodNotFoundError(error)) {
                    logger.warn(undefined, "Off-Peak \u5DE5\u5177\u7B56\u7565\u540C\u6B65\u5931\u8D25\uFF0CCLI \u7EF4\u6301\u7F3A\u7701\u5173\u95ED", { workspaceKey, errorMessage: error instanceof Error ? error.message : String(error), });
                }
            }
        })();
        const dynamicWorkflowPolicyReady = (async () => {
            if (!(await resolveDynamicWorkflowGate()))
                return;
            try {
                await client.request(lcodeProtocolMethods.workspaceUpdateDynamicWorkflowPolicy, { workspace: buildWorkspaceRef(params), enabled: true }, lcodeWorkspaceUpdateDynamicWorkflowPolicyResultSchema);
            }
            catch (error) {
                if (!isProtocolMethodNotFoundError(error)) {
                    logger.warn(undefined, "\u52A8\u6001\u5DE5\u4F5C\u6D41\u7B56\u7565\u540C\u6B65\u5931\u8D25\uFF0CCLI \u7EF4\u6301\u7F3A\u7701\u5173\u95ED", { workspaceKey, errorMessage: error instanceof Error ? error.message : String(error), });
                }
            }
        })();
        entry.interactionPreferencesReady = Promise.all([ interactionPreferencesReady, offPeakToolPolicyReady, dynamicWorkflowPolicyReady, ]).then(() => undefined);
        try {
            await entry.interactionPreferencesReady;
        }
        catch (error) {
            if (activeClientsByWorkspaceKey.get(workspaceKey) === entry) {
                activeClientsByWorkspaceKey.delete(workspaceKey);
            }
            throw error;
        }
        finally {
            delete entry.interactionPreferencesReady;
        }
        logger.info(undefined, "\u4E3A\u53EA\u8BFB\u4F1A\u8BDD\u63A7\u5236\u9762\u542F\u52A8 LCode agent", { workspaceKey, workspacePath: params.workspacePath, });
        return entry;
    }
    async function getClient(params: LCodeAgentWorkspaceTarget) {
        const workspaceKey = resolveWorkspaceKey(params);
        const active = activeClientsByWorkspaceKey.get(workspaceKey);
        if (active?.modelExecutionEnabled && isReusableActiveClientEntry(params, active)) {
            active.workspace = params;
            return active.client;
        }
        const waiting = waitingWorkspaceStartups.get(workspaceKey) ?? { cancelled: false, workspace: params, };
        waiting.workspace = params;
        waitingWorkspaceStartups.set(workspaceKey, waiting);
        const readinessSnapshot = await resolveStartupReadiness();
        if (waiting.cancelled || waitingWorkspaceStartups.get(workspaceKey) !== waiting) {
            throw createRuntimeUnavailableError(params);
        }
        const readiness = readinessSnapshot?.readiness;
        if (!readinessSnapshot || !readiness?.ready) {
            const revision = readinessSnapshot?.revision ?? "missing";
            if (waiting.lastLoggedRevision !== revision) {
                waiting.lastLoggedRevision = revision;
                logger.info(undefined, active
                    ? "provider/model \u5C1A\u672A\u5C31\u7EEA\uFF0CLCode agent \u4FDD\u6301\u53EA\u8BFB"
                    : "provider/model \u5C1A\u672A\u5C31\u7EEA\uFF0CLCode agent \u4FDD\u6301\u672A\u542F\u52A8", {
                    providerCount: readinessSnapshot?.providerCount ?? 0,
                    revision: readinessSnapshot?.revision ?? null,
                    workspaceKey,
                    workspacePath: params.workspacePath,
                });
            }
            throw createProviderNotReadyError({ snapshot: readinessSnapshot, workspace: params });
        }
        const entry = await getOrStartReadOnlyClient(params);
        if (waiting.cancelled) {
            throw createRuntimeUnavailableError(params);
        }
        entry.modelExecutionEnabled = true;
        processManager.markReady(params, entry.client);
        entry.workspace = params;
        waitingWorkspaceStartups.delete(workspaceKey);
        logger.info(undefined, "provider/model \u5C31\u7EEA\uFF0C\u5141\u8BB8 LCode agent \u6A21\u578B\u6267\u884C", {
            modelId: readiness.modelId,
            providerId: readiness.providerId,
            revision: readinessSnapshot.revision,
            workspaceKey,
            workspacePath: params.workspacePath,
        });
        return entry.client;
    }
    async function getReadOnlyClient(params: LCodeAgentWorkspaceTarget, runtimePolicy: "start-if-needed" | "existing-only" = "start-if-needed") {
        if (runtimePolicy === "existing-only") {
            const workspaceKey = resolveWorkspaceKey(params);
            const active = activeClientsByWorkspaceKey.get(workspaceKey);
            if (active && isReusableActiveClientEntry(params, active)) {
                active.workspace = params;
                return active.client;
            }
            const existingClient = processManager.getExistingClient(params);
            if (!existingClient) {
                throw createRuntimeUnavailableError(params);
            }
            wireClient(existingClient, params, "chat");
            activeClientsByWorkspaceKey.set(workspaceKey, { client: existingClient, modelExecutionEnabled: false, workspace: params, });
            return existingClient;
        }
        return (await getOrStartReadOnlyClient(params)).client;
    }
    async function getPluginManagementClient(): Promise<LCodeProtocolClient> {
        const workspace = { workspacePath: ensurePluginManagementWorkspacePath() };
        const client = await pluginProcessManager.getClient(workspace);
        wireClient(client, workspace, "plugin");
        return client;
    }
    function isLocalActiveWorkspaceClient(workspace: LCodeAgentWorkspaceTarget): boolean {
        return (!workspace.remoteSessionId &&
            !(workspace.workspaceIdentity && isRemoteWorkspaceIdentity(workspace.workspaceIdentity)));
    }
    async function resolveGlobalSavedWorkflowCarrier(): Promise<{ client: LCodeProtocolClient; workspace: LCodeWorkspaceRef; }> {
        for (const active of activeClientsByWorkspaceKey.values()) {
            if (!isLocalActiveWorkspaceClient(active.workspace)) {
                continue;
            }
            if (!isReusableActiveClientEntry(active.workspace, active)) {
                continue;
            }
            return { client: active.client, workspace: buildWorkspaceRef(active.workspace) };
        }
        const managementWorkspace = { workspacePath: ensurePluginManagementWorkspacePath() };
        const client = await getPluginManagementClient();
        return { client, workspace: buildWorkspaceRef(managementWorkspace) };
    }
    async function resolveSavedWorkflowCarrier(params: LCodeAgentSavedWorkflowTarget): Promise<{ client: LCodeProtocolClient; workspace: LCodeWorkspaceRef; }> {
        if (savedWorkflowTargetHasWorkspace(params)) {
            return { client: await getReadOnlyClient(params), workspace: buildWorkspaceRef(params) };
        }
        return resolveGlobalSavedWorkflowCarrier();
    }
    async function getMcpStatusClient(): Promise<LCodeProtocolClient> {
        const workspace = { workspacePath: ensurePluginManagementWorkspacePath() };
        const client = await mcpStatusProcessManager.getClient(workspace);
        wireClient(client, workspace, "mcp-status");
        return client;
    }
    function disposeLocalState(): void {
        accountProviderConfigUnsubscribe?.();
        accountProviderConfigUnsubscribe = undefined;
        modelSelectionSubscription?.dispose();
        modelSelectionSubscription = undefined;
        memoryDiagnostics.dispose();
        for (const emitter of sessionEmitters.values()) {
            emitter.dispose();
        }
        sessionEmitters.clear();
        sessionRuntimePreferencesRequestEmitter.dispose();
        processResourceSampleEmitter.dispose();
        mcpTelemetryEmitter.dispose();
        toolExecResourceEmitter.dispose();
        mcpResourceSamplesEmitter.dispose();
        for (const emitter of pluginOperationProgressEmitters.values()) {
            emitter.dispose();
        }
        pluginOperationProgressEmitters.clear();
        for (const emitter of conversationFrameEmitters.values()) {
            emitter.dispose();
        }
        conversationFrameEmitters.clear();
        for (const emitter of conversationTelemetryFactEmitters.values()) {
            emitter.dispose();
        }
        conversationTelemetryFactEmitters.clear();
        localTtftFactsEmitter.dispose();
        cuaPermissionObservationEmitter.dispose();
        for (const emitter of workspaceConfigFrameEmitters.values()) {
            emitter.dispose();
        }
        workspaceConfigFrameEmitters.clear();
        for (const emitter of sessionsIndexFrameEmitters.values()) {
            emitter.dispose();
        }
        sessionsIndexFrameEmitters.clear();
        sessionEventSequenceStates.clear();
        pendingPermissions.clear();
        pendingUserInputs.clear();
        pendingProviderRuntimeHeaders.clear();
        for (const pending of pendingSessionRuntimePreferences.values()) {
            clearTimeout(pending.timeout);
        }
        pendingSessionRuntimePreferences.clear();
        activeClientsByWorkspaceKey.clear();
        cancelAllWaitingWorkspaceStartups();
        interactionPreferenceSyncByWorkspaceKey.clear();
        cuaOperationTurnTracker?.clearAll();
        clearV4SubscriptionRoutes();
        v4RouteRuntimeRestartDisposable.dispose();
        runtimeLifecycleDisposable.dispose();
    }
    function isOffPeakToolSupported(params: { workspaceIdentity?: string; remoteSessionId?: string; }): boolean {
        if (!options?.resolveOffPeakClientConfig || !options.resolveOffPeakTaskService)
            return false;
        if (params.remoteSessionId)
            return false;
        return !params.workspaceIdentity || !isRemoteWorkspaceIdentity(params.workspaceIdentity);
    }
    function resolveDynamicWorkflowGate(): Promise<boolean> {
        const resolve = options?.resolveDynamicWorkflowClientConfig;
        if (!resolve)
            return Promise.resolve(false);
        dynamicWorkflowGate ??= (async () => {
            try {
                return (await resolve())?.enabled === true;
            }
            catch (error) {
                logger.warn(undefined, "\u52A8\u6001\u5DE5\u4F5C\u6D41\u7070\u5EA6\u8BFB\u53D6\u5931\u8D25\uFF0C\u6309\u5173\u95ED\u5904\u7406", { errorMessage: error instanceof Error ? error.message : String(error), });
                return false;
            }
        })();
        return dynamicWorkflowGate;
    }
    async function buildConversationCommandEnvelope(params: LCodeAgentConversationCommandParams): Promise<CommandEnvelope> {
        const envelope = params.envelope;
        if (envelope.type === "createSession") {
            const dynamicWorkflowEnabled = await resolveDynamicWorkflowGate();
            const offPeakToolEnabled = isOffPeakToolSupported(params);
            if (!offPeakToolEnabled && !dynamicWorkflowEnabled)
                return envelope;
            const payload = commandPayloadSchemas.createSession.parse(envelope.payload);
            return {
                ...envelope,
                payload: {
                    ...payload,
                    ...(offPeakToolEnabled ? { offPeakToolEnabled: true } : {}),
                    ...(dynamicWorkflowEnabled ? { dynamicWorkflowEnabled: true } : {}),
                },
            };
        }
        if (envelope.type !== "sendText")
            return envelope;
        const payload = commandPayloadSchemas.sendText.parse(envelope.payload);
        if (payload.automationId) {
            return {
                ...envelope,
                payload: { ...payload, toolDisallowlist: mergeAutomationMutationToolDenylist(payload.toolDisallowlist ?? []), },
            };
        }
        if (payload.offPeakTaskId) {
            return {
                ...envelope,
                payload: { ...payload, toolDisallowlist: mergeOffPeakMutationToolDenylist(payload.toolDisallowlist ?? []), },
            };
        }
        return envelope;
    }
    return {
        async prepareStorage(params) {
            const client = await processManager.getClient(params);
            wireClient(client, params, "chat");
            await client.storageStartup.wait();
        },
        async getStorageStartupState(params) {
            return processManager.getStorageStartupState(params);
        },
        onDynamicStorageStartupState(params) {
            const workspaceKey = resolveWorkspaceKey(params);
            return (listener) => processManager.onStorageStartupChanged((event) => {
                if (event.workspaceKey === workspaceKey)
                    listener(event.snapshot);
            });
        },
        hasActiveCuaOperationTurn(): boolean {
            return cuaOperationTurnTracker?.hasActiveTurn() ?? false;
        },
        async initialize(params: LCodeAgentWorkspaceTarget): Promise<LCodeAgentInitializeResult> {
            const workspaceKey = resolveWorkspaceKey(params);
            const startedAt = Date.now();
            logger.info(undefined, "\u5F00\u59CB\u521D\u59CB\u5316 LCode agent", { workspaceKey, workspacePath: params.workspacePath, });
            try {
                const client = await getClient(params);
                logger.info(undefined, "LCode agent \u521D\u59CB\u5316\u5B8C\u6210", {
                    durationMs: Date.now() - startedAt,
                    transportKind: client.transportKind === "websocket" ? "websocket" : "stdio",
                    workspaceKey,
                    workspacePath: params.workspacePath,
                });
                return {
                    available: true,
                    workspaceKey,
                    protocolName: LCODE_PROTOCOL_NAME,
                    protocolVersion: LCODE_PROTOCOL_VERSION,
                    transportKind: client.transportKind === "websocket" ? "websocket" : "stdio",
                };
            }
            catch (error) {
                const providerNotReady = isProviderNotReadyError(error);
                logger[providerNotReady ? "info" : "warn"](undefined, providerNotReady ? "LCode agent \u7B49\u5F85 provider/model \u5C31\u7EEA" : "LCode agent \u521D\u59CB\u5316\u5931\u8D25", {
                    durationMs: Date.now() - startedAt,
                    message: error instanceof Error ? error.message : String(error),
                    workspaceKey,
                    workspacePath: params.workspacePath,
                });
                return {
                    available: false,
                    workspaceKey,
                    protocolName: LCODE_PROTOCOL_NAME,
                    protocolVersion: LCODE_PROTOCOL_VERSION,
                    reason: error instanceof Error ? error.message : String(error),
                    ...(providerNotReady ? { reasonCode: LCODE_AGENT_PROVIDER_NOT_READY_REASON } : {}),
                };
            }
        },
        async syncAppRuntimePreferences(preferences: LCodeAgentAppRuntimePreferences): Promise<void> {
            const normalizedPreferences: LCodeAgentAppRuntimePreferences = { ...preferences, modelIoFullRetentionEnabled: preferences.modelIoFullRetentionEnabled === true, };
            latestAppRuntimePreferences = normalizedPreferences;
            const activeClients = [...activeClientsByWorkspaceKey.values()];
            await Promise.all(activeClients.map((entry) => enqueueInteractionPreferenceSync({ client: entry.client, preferences: { ...normalizedPreferences }, workspace: entry.workspace, })));
        },
        async getWorkspaceRuntimeIdentity(params: LCodeAgentWorkspaceTarget) {
            await getReadOnlyClient(params, "existing-only");
            return await processManager.getRuntimeIdentity(params);
        },
        async createSession(params: LCodeAgentCreateSessionParams) {
            const startedAt = Date.now();
            const client = await getClient(params);
            await ensureAccountProviderConfigSynced({ client, reason: "session_create", workspace: params, });
            const sessionTraceId = params.sessionTraceId;
            logger.info(sessionTraceId, "\u5F00\u59CB\u8BF7\u6C42 LCode Protocol session/create", {
                hasInitialModel: params.model !== undefined,
                hasInitialThoughtLevel: params.thoughtLevel !== undefined,
                initialModel: formatModelSelectionForLog(params.model),
                mcpServerCount: getMcpServerCount(params),
                mcpServerNames: getMcpServerNames(params),
                persistence: params.persistence,
                workspaceKey: resolveWorkspaceKey(params),
                workspacePath: params.workspacePath,
            });
            const offPeakToolEnabled = isOffPeakToolSupported(params);
            const dynamicWorkflowEnabled = await resolveDynamicWorkflowGate();
            try {
                const snapshot = await client.request(lcodeProtocolMethods.sessionCreate, buildSessionCreateParams({ ...params, offPeakToolEnabled, dynamicWorkflowEnabled }), lcodeSessionStateSnapshotSchema, sessionTraceId ? { trace: { traceId: sessionTraceId } } : undefined);
                rememberSessionTrace({ ...params, sessionId: snapshot.session.sessionId }, snapshot);
                logger.info(sessionTraceId, "LCode Protocol session/create \u5B8C\u6210", {
                    durationMs: Date.now() - startedAt,
                    messageCount: snapshot.messages.length,
                    modelCurrent: formatModelSelectionForLog(snapshot.settings.model.current),
                    mcpServerCount: getMcpServerCount(params),
                    persistence: params.persistence,
                    sessionId: snapshot.session.sessionId,
                    snapshotTraceId: snapshot.session.traceId ?? null,
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                });
                return snapshot;
            }
            catch (error) {
                const compatFields = getSessionCreateCompatFields(error);
                if (compatFields.length === 0) {
                    logger.warn(sessionTraceId, "LCode Protocol session/create \u5931\u8D25", {
                        durationMs: Date.now() - startedAt,
                        message: error instanceof Error ? error.message : String(error),
                        persistence: params.persistence,
                        workspaceKey: resolveWorkspaceKey(params),
                        workspacePath: params.workspacePath,
                    });
                    throw error;
                }
                logger.warn(sessionTraceId, "LCode Protocol session/create \u547D\u4E2D\u65B0\u65E7\u534F\u8BAE\u517C\u5BB9\u91CD\u8BD5", {
                    compatFields,
                    durationMs: Date.now() - startedAt,
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                });
                const snapshot = await client.request(lcodeProtocolMethods.sessionCreate, buildSessionCreateParams({ ...params, offPeakToolEnabled, dynamicWorkflowEnabled }, new Set(compatFields)), lcodeSessionStateSnapshotSchema, sessionTraceId ? { trace: { traceId: sessionTraceId } } : undefined);
                rememberSessionTrace({ ...params, sessionId: snapshot.session.sessionId }, snapshot);
                if (!compatFields.includes("thoughtLevel") || !params.thoughtLevel) {
                    logger.info(sessionTraceId, "LCode Protocol session/create \u517C\u5BB9\u91CD\u8BD5\u5B8C\u6210", {
                        durationMs: Date.now() - startedAt,
                        sessionId: snapshot.session.sessionId,
                        snapshotTraceId: snapshot.session.traceId ?? null,
                        workspaceKey: resolveWorkspaceKey(params),
                        workspacePath: params.workspacePath,
                    });
                    return snapshot;
                }
                const snapshotWithThoughtLevel = await client.request(lcodeProtocolMethods.sessionSetThoughtLevel, {
                    sessionId: snapshot.session.sessionId,
                    thoughtLevel: params.thoughtLevel,
                    persistAsWorkspaceLastUsed: true,
                }, lcodeSessionStateSnapshotSchema, sessionTraceId ? { trace: { traceId: sessionTraceId } } : undefined);
                rememberSessionTrace({ ...params, sessionId: snapshotWithThoughtLevel.session.sessionId }, snapshotWithThoughtLevel);
                logger.info(sessionTraceId, "LCode Protocol session/create \u517C\u5BB9\u91CD\u8BD5\u540E\u8BBE\u7F6E thoughtLevel \u5B8C\u6210", {
                    durationMs: Date.now() - startedAt,
                    sessionId: snapshot.session.sessionId,
                    snapshotTraceId: snapshotWithThoughtLevel.session.traceId ?? null,
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                });
                return snapshotWithThoughtLevel;
            }
        },
        async resumeSession(params: LCodeAgentResumeSessionParams) {
            const startedAt = Date.now();
            const client = await getClient(params);
            await ensureAccountProviderConfigSynced({ client, reason: "session_resume", workspace: params, });
            const cachedTraceId = getSessionTraceId(params);
            const offPeakToolEnabled = isOffPeakToolSupported(params);
            const dynamicWorkflowEnabled = await resolveDynamicWorkflowGate();
            logger.info(cachedTraceId, "\u5F00\u59CB\u8BF7\u6C42 LCode Protocol session/resume", {
                mcpServerCount: getMcpServerCount(params),
                mcpServerNames: getMcpServerNames(params),
                modelHint: params.model ?? null,
                sessionId: params.sessionId,
                workspaceKey: resolveWorkspaceKey(params),
                workspacePath: params.workspacePath,
            });
            try {
                const snapshot = await client.request(lcodeProtocolMethods.sessionResume, buildSessionResumeParams({ ...params, offPeakToolEnabled, dynamicWorkflowEnabled }), lcodeSessionStateSnapshotSchema);
                const sessionTraceId = rememberSessionTrace(params, snapshot) ?? cachedTraceId;
                logger.info(sessionTraceId, "LCode Protocol session/resume \u5B8C\u6210", {
                    durationMs: Date.now() - startedAt,
                    messageCount: snapshot.messages.length,
                    modelCurrent: formatModelSelectionForLog(snapshot.settings.model.current),
                    mcpServerCount: getMcpServerCount(params),
                    sessionId: params.sessionId,
                    snapshotTraceId: snapshot.session.traceId ?? null,
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                });
                return snapshot;
            }
            catch (error) {
                const compatFields = getSessionResumeCompatFields(error);
                if (compatFields.length === 0) {
                    logger.warn(cachedTraceId, "LCode Protocol session/resume \u5931\u8D25", {
                        durationMs: Date.now() - startedAt,
                        message: error instanceof Error ? error.message : String(error),
                        sessionId: params.sessionId,
                        workspaceKey: resolveWorkspaceKey(params),
                        workspacePath: params.workspacePath,
                    });
                    throw error;
                }
                logger.warn(cachedTraceId, "LCode Protocol session/resume \u547D\u4E2D\u65B0\u65E7\u534F\u8BAE\u517C\u5BB9\u91CD\u8BD5", {
                    compatFields,
                    durationMs: Date.now() - startedAt,
                    sessionId: params.sessionId,
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                });
                const snapshot = await client.request(lcodeProtocolMethods.sessionResume, buildSessionResumeParams({ ...params, offPeakToolEnabled, dynamicWorkflowEnabled }, new Set(compatFields)), lcodeSessionStateSnapshotSchema);
                const sessionTraceId = rememberSessionTrace(params, snapshot) ?? cachedTraceId;
                logger.info(sessionTraceId, "LCode Protocol session/resume \u517C\u5BB9\u91CD\u8BD5\u5B8C\u6210", {
                    durationMs: Date.now() - startedAt,
                    sessionId: params.sessionId,
                    snapshotTraceId: snapshot.session.traceId ?? null,
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                });
                return snapshot;
            }
        },
        async listSessions(params: LCodeAgentListSessionsParams) {
            const client = await getReadOnlyClient(params, params.runtimePolicy);
            const result = await client.request(lcodeProtocolMethods.sessionList, {
                workspace: buildWorkspaceRef(params),
                includeArchived: params.includeArchived ?? false,
                limit: params.limit,
                ...(params.sessionIds ? { sessionIds: params.sessionIds } : {}),
            }, lcodeSessionListResultSchema);
            for (const session of result.sessions) {
                if (session.traceId) {
                    sessionTraceIdBySessionKey.set(sessionEventKey({ ...params, sessionId: session.sessionId }), session.traceId as TraceId);
                }
            }
            return result.sessions;
        },
        async listSessionSubagents(params: LCodeAgentListSessionSubagentsParams) {
            const client = await getReadOnlyClient(params);
            return client.request(lcodeProtocolMethods.sessionSubagents, {
                sessionId: params.sessionId,
                endedCursor: params.endedCursor,
                endedLimit: params.endedLimit ?? 20,
            }, lcodeSessionSubagentsResultSchema);
        },
        async getAppUsageStats(params: LCodeAgentAppUsageParams) {
            const active = activeClientsByWorkspaceKey.values().next().value;
            if (!active) {
                throw new Error("no_active_workspace");
            }
            return active.client.request(V4_METHODS.usageStats, { range: params.range, timeZone: params.timeZone }, v4UsageStatsResultSchema);
        },
        async getTaskTokenUsage(params: LCodeAgentTaskTokenUsageParams) {
            const client = await getReadOnlyClient(params);
            return client.request(V4_METHODS.conversationUsage, { sessionId: params.sessionId }, v4ConversationUsageResultSchema);
        },
        async readSession(params: LCodeAgentReadSessionParams) {
            const client = await getReadOnlyClient(params, params.runtimePolicy);
            if (params.runtimePolicy !== "existing-only") {
                await ensureAccountProviderConfigSynced({ client, reason: "session_read", workspace: params, });
            }
            const snapshot = await client.request(lcodeProtocolMethods.sessionRead, {
                sessionId: params.sessionId,
                deliveryKind: params.deliveryKind,
                messageLimit: params.messageLimit,
                afterSeq: params.afterSeq,
            }, lcodeSessionStateSnapshotSchema);
            rememberSessionTrace(params, snapshot);
            return snapshot;
        },
        async readSessionMessages(params: LCodeAgentReadSessionMessagesParams) {
            const client = await getReadOnlyClient(params);
            const result = await client.request(lcodeProtocolMethods.sessionMessages, { sessionId: params.sessionId, afterMessageId: params.afterMessageId, limit: params.limit, }, lcodeSessionMessagesResultSchema);
            return result.messages;
        },
        async importDeviceSync(params: LCodeAgentWorkspaceTarget & { snapshot: LCodeSessionImportDeviceSyncParams["snapshot"]; }) {
            const client = await getReadOnlyClient(params);
            return client.request(lcodeProtocolMethods.sessionImportDeviceSync, { workspace: buildWorkspaceRef(params), snapshot: params.snapshot, }, lcodeSessionImportDeviceSyncResultSchema);
        },
        async startDeviceSync(params: LCodeAgentSessionTarget & { workspaceKey: string; }) {
            const client = await getReadOnlyClient(params);
            return client.request(lcodeProtocolMethods.sessionSyncStart, { sessionId: params.sessionId, workspaceKey: params.workspaceKey }, lcodeSessionSyncStartResultSchema);
        },
        async stopDeviceSync(params: LCodeAgentSessionTarget) {
            const client = await getReadOnlyClient(params);
            await client.request(lcodeProtocolMethods.sessionSyncStop, { sessionId: params.sessionId }, lcodeSessionSyncStopResultSchema);
        },
        async readSessionDebug(params) {
            const client = await getReadOnlyClient(params, "existing-only");
            return client.request(lcodeProtocolMethods.sessionDebug, { sessionId: params.sessionId }, sessionDebugSnapshotSchema);
        },
        async readSessionEvents(params: LCodeAgentReadSessionEventsParams) {
            const client = await getReadOnlyClient(params);
            const result = await client.request(lcodeProtocolMethods.sessionEvents, { sessionId: params.sessionId, afterSeq: params.afterSeq, limit: params.limit, }, lcodeSessionEventsResultSchema);
            return result.events;
        },
        async readWorkspacePresentation(params: LCodeAgentReadWorkspacePresentationParams) {
            const startedAt = Date.now();
            logger.info(undefined, "\u5F00\u59CB\u8BF7\u6C42 LCode Protocol workspace/readPresentation", { workspaceKey: resolveWorkspaceKey(params), workspacePath: params.workspacePath, });
            try {
                let presentation: LCodeWorkspacePresentation | undefined;
                for (let attempt = 0; attempt < 2; attempt += 1) {
                    const client = await getReadOnlyClient(params);
                    try {
                        await ensureAccountProviderConfigSynced({
                            client,
                            reason: "workspace_read_presentation",
                            workspace: params,
                        });
                        presentation = await client.request(lcodeProtocolMethods.workspaceReadPresentation, { workspace: buildWorkspaceRef(params) }, lcodeWorkspacePresentationSchema);
                        break;
                    }
                    catch (error) {
                        if (attempt > 0 || !isClosedStdioTransportError(error)) {
                            throw error;
                        }
                        logger.warn(undefined, "workspace/readPresentation \u547D\u4E2D\u5DF2\u5173\u95ED transport\uFF0C\u91CD\u65B0\u83B7\u53D6 Agent", {
                            workspaceKey: resolveWorkspaceKey(params),
                            workspacePath: params.workspacePath,
                        });
                        const workspaceKey = resolveWorkspaceKey(params);
                        if (activeClientsByWorkspaceKey.get(workspaceKey)?.client === client) {
                            invalidateWorkspaceClient(workspaceKey, client);
                        }
                    }
                }
                if (!presentation) {
                    throw new Error("LCode Protocol workspace/readPresentation did not return a result");
                }
                logger.info(undefined, "LCode Protocol workspace/readPresentation \u5B8C\u6210", {
                    durationMs: Date.now() - startedAt,
                    slashCommandCount: presentation.slashCommands.length,
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                });
                return presentation;
            }
            catch (error) {
                logger.warn(undefined, "LCode Protocol workspace/readPresentation \u5931\u8D25", {
                    durationMs: Date.now() - startedAt,
                    message: error instanceof Error ? error.message : String(error),
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                });
                throw error;
            }
        },
        async grantWorkspaceHookTrust(params: LCodeAgentGrantWorkspaceHookTrustParams) {
            const client = await getReadOnlyClient(params);
            return client.request(lcodeProtocolMethods.workspaceHookTrustGrant, {
                workspace: buildWorkspaceRef(params),
                bundleDigest: params.bundleDigest,
                hookDeclarationDigest: params.hookDeclarationDigest,
            }, lcodeWorkspaceHookTrustGrantResultSchema);
        },
        async listMcpServerStatuses(params: LCodeAgentListMcpServerStatusesParams) {
            const requestMcpList = async (options?: { omitMcpServers?: boolean; omitMode?: boolean; }) => {
                const client = await getMcpStatusClient();
                return client.request(lcodeProtocolMethods.mcpList, {
                    workspace: buildWorkspaceRef(params),
                    ...(params.mcpServers !== undefined && !options?.omitMcpServers
                        ? { mcpServers: params.mcpServers }
                        : {}),
                    ...(params.mode !== undefined && !options?.omitMode ? { mode: params.mode } : {}),
                }, lcodeMcpListResultSchema);
            };
            try {
                return await requestMcpList();
            }
            catch (error) {
                const unrecognizedKeys = getUnrecognizedTopLevelKeys(error);
                if (params.mode === "status" && unrecognizedKeys.includes("mode")) {
                    logger.warn(undefined, "\u65E7 Agent \u4E0D\u652F\u6301 MCP status-only\uFF0C\u8DF3\u8FC7\u4F1A\u6539\u53D8\u8FDE\u63A5\u96C6\u5408\u7684\u517C\u5BB9\u91CD\u8BD5", { workspaceKey: resolveWorkspaceKey(params), workspacePath: params.workspacePath, });
                    throw new LCodeAgentMcpStatusModeUnsupportedError();
                }
                if ((params.mode !== undefined && unrecognizedKeys.includes("mode")) ||
                    (params.mcpServers !== undefined && unrecognizedKeys.includes("mcpServers"))) {
                    const omitMode = unrecognizedKeys.includes("mode");
                    const omitMcpServers = unrecognizedKeys.includes("mcpServers");
                    logger.warn(undefined, "MCP \u72B6\u6001\u5217\u8868\u547D\u4E2D\u65B0\u65E7\u534F\u8BAE\u517C\u5BB9\u91CD\u8BD5", {
                        omittedKeys: [...(omitMode ? ["mode"] : []), ...(omitMcpServers ? ["mcpServers"] : [])],
                        workspaceKey: resolveWorkspaceKey(params),
                        workspacePath: params.workspacePath,
                    });
                    return await requestMcpList({ omitMcpServers, omitMode, });
                }
                if (!isProtocolRequestTimeout(error, lcodeProtocolMethods.mcpList)) {
                    throw error;
                }
                logger.warn(undefined, "MCP \u72B6\u6001\u5217\u8868\u8BF7\u6C42\u8D85\u65F6\uFF0C\u91CD\u542F\u65E0\u54CD\u5E94 agent \u540E\u91CD\u8BD5\u4E00\u6B21", {
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                    message: error instanceof Error ? error.message : String(error),
                });
                return await requestMcpList();
            }
        },
        async listPlugins(params: LCodeAgentPluginViewParams) {
            const requestPluginsList = async () => {
                const client = await getPluginManagementClient();
                return client.request(lcodeProtocolMethods.pluginsList, {
                    workspace: buildWorkspaceRef(params),
                    ...(params.configScope ? { configScope: params.configScope } : {}),
                }, lcodePluginsListResultSchema);
            };
            try {
                return await requestPluginsList();
            }
            catch (error) {
                if (!isProtocolRequestTimeout(error, lcodeProtocolMethods.pluginsList)) {
                    throw error;
                }
                logger.warn(undefined, "\u63D2\u4EF6\u5217\u8868\u8BF7\u6C42\u8D85\u65F6\uFF0C\u91CD\u542F\u65E0\u54CD\u5E94 agent \u540E\u91CD\u8BD5\u4E00\u6B21", {
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                    message: error instanceof Error ? error.message : String(error),
                });
                return await requestPluginsList();
            }
        },
        async getPluginReferenceCatalog(params: LCodeAgentPluginReferenceCatalogParams) {
            const client = await getReadOnlyClient(params);
            return requestPluginReferenceCatalog(client, { workspace: buildWorkspaceRef(params), ...(params.sessionId ? { sessionId: params.sessionId } : {}), });
        },
        async getSkillReferenceCatalog(params: LCodeAgentSkillReferenceCatalogParams) {
            const client = await getReadOnlyClient(params);
            return client.request(lcodeProtocolMethods.skillsReferenceCatalog, { workspace: buildWorkspaceRef(params), ...(params.sessionId ? { sessionId: params.sessionId } : {}), }, lcodeSkillsReferenceCatalogResultSchema);
        },
        async listSavedWorkflows(params: LCodeAgentListSavedWorkflowsParams) {
            const { client, workspace } = await resolveSavedWorkflowCarrier(params);
            return client.request(lcodeProtocolMethods.workflowsList, { workspace, ...savedWorkflowScopeParam(params) }, lcodeWorkflowsListResultSchema);
        },
        async getSavedWorkflow(params: LCodeAgentGetSavedWorkflowParams) {
            const { client, workspace } = await resolveSavedWorkflowCarrier(params);
            return client.request(lcodeProtocolMethods.workflowsGet, { workspace, name: params.name, ...savedWorkflowScopeParam(params) }, lcodeWorkflowsGetResultSchema);
        },
        async updateSavedWorkflowMeta(params: LCodeAgentUpdateSavedWorkflowMetaParams) {
            const { client, workspace } = await resolveSavedWorkflowCarrier(params);
            return client.request(lcodeProtocolMethods.workflowsUpdateMeta, { workspace, name: params.name, meta: params.meta, ...savedWorkflowScopeParam(params) }, lcodeWorkflowsUpdateMetaResultSchema);
        },
        async deleteSavedWorkflow(params: LCodeAgentDeleteSavedWorkflowParams) {
            const { client, workspace } = await resolveSavedWorkflowCarrier(params);
            return client.request(lcodeProtocolMethods.workflowsDelete, { workspace, name: params.name, ...savedWorkflowScopeParam(params) }, lcodeWorkflowsDeleteResultSchema);
        },
        async listSavedWorkflowRuns(params: LCodeAgentListSavedWorkflowRunsParams) {
            const { client, workspace } = await resolveSavedWorkflowCarrier(params);
            return client.request(lcodeProtocolMethods.workflowsRuns, {
                workspace,
                ...(params.name === undefined ? {} : { name: params.name }),
                limit: params.limit,
                ...savedWorkflowScopeParam(params),
            }, lcodeWorkflowsRunsResultSchema);
        },
        async moveSavedWorkflow(params: LCodeAgentMoveSavedWorkflowParams) {
            const client = await getReadOnlyClient(params);
            return client.request(lcodeProtocolMethods.workflowsMove, { workspace: buildWorkspaceRef(params), name: params.name }, lcodeWorkflowsMoveResultSchema);
        },
        async resolveSuggestedPluginReference(params: LCodeAgentResolveSuggestedPluginReferenceParams) {
            const client = await getPluginManagementClient();
            return client.request(lcodeProtocolMethods.pluginsResolveSuggestedReference, {
                workspace: buildWorkspaceRef(params),
                stableId: params.stableId,
                operationId: params.operationId,
                clientMode: params.clientMode,
                deliveryKind: params.deliveryKind,
            }, lcodePluginsResolveSuggestedReferenceResultSchema, { timeoutMs: PLUGIN_MANAGEMENT_REQUEST_TIMEOUT_MS });
        },
        onDynamicPluginOperationProgress(operationId: string) {
            return getPluginOperationProgressEmitter(operationId).event;
        },
        async collectLocalRuntimeChildProcesses(signal?: AbortSignal) {
            const managed = [processManager, pluginProcessManager, mcpStatusProcessManager]
                .flatMap((manager) => manager.listManagedProcesses())
                .filter((runtime) => !runtime.client.isDisposed && !runtime.client.storageStartup.isWaiting);
            return Promise.all(managed.map(async (runtime) => {
                let children: LCodeProcessChildProcess[] = [];
                try {
                    const result = await runtime.client.request(lcodeProtocolMethods.processChildProcesses, {}, lcodeProcessChildProcessesResultSchema, { timeoutMs: CHILD_PROCESSES_REQUEST_TIMEOUT_MS, lifecycle: "observation", signal });
                    children = result.processes;
                }
                catch {
                }
                return {
                    pid: runtime.pid,
                    provider: LCODE_AGENT_PROVIDER,
                    workspacePath: runtime.workspacePath,
                    ...(runtime.lane ? { lane: runtime.lane } : {}),
                    children,
                };
            }));
        },
        async getPluginsOverview(params: LCodeAgentPluginViewParams) {
            const client = await getPluginManagementClient();
            return client.request(lcodeProtocolMethods.pluginsOverview, { workspace: buildWorkspaceRef(params), ...(params.configScope ? { configScope: params.configScope } : {}), }, lcodePluginsOverviewResultSchema, { timeoutMs: PLUGIN_MANAGEMENT_REQUEST_TIMEOUT_MS });
        },
        async addPluginMarketplace(params: LCodeAgentAddPluginMarketplaceParams) {
            const client = await getPluginManagementClient();
            return client.request(lcodeProtocolMethods.pluginsMarketplaceAdd, {
                workspace: buildWorkspaceRef(params),
                source: params.source,
                ...(params.dryRun !== undefined ? { dryRun: params.dryRun } : {}),
                ...(params.operationId ? { operationId: params.operationId } : {}),
            }, lcodePluginsMarketplaceMutationResultSchema, { timeoutMs: PLUGIN_MANAGEMENT_REQUEST_TIMEOUT_MS });
        },
        async removePluginMarketplace(params: LCodeAgentRemovePluginMarketplaceParams) {
            const client = await getPluginManagementClient();
            return client.request(lcodeProtocolMethods.pluginsMarketplaceRemove, { workspace: buildWorkspaceRef(params), marketplace: params.marketplace, }, lcodePluginsMarketplaceMutationResultSchema, { timeoutMs: PLUGIN_MANAGEMENT_REQUEST_TIMEOUT_MS });
        },
        async updatePluginMarketplace(params: LCodeAgentUpdatePluginMarketplaceParams) {
            const client = await getPluginManagementClient();
            return client.request(lcodeProtocolMethods.pluginsMarketplaceUpdate, {
                workspace: buildWorkspaceRef(params),
                ...(params.marketplace ? { marketplace: params.marketplace } : {}),
                ...(params.operationId ? { operationId: params.operationId } : {}),
            }, lcodePluginsMarketplaceMutationResultSchema, { timeoutMs: PLUGIN_MANAGEMENT_REQUEST_TIMEOUT_MS });
        },
        async installPlugin(params: LCodeAgentInstallPluginParams) {
            const client = await getPluginManagementClient();
            return client.request(lcodeProtocolMethods.pluginsInstall, {
                workspace: buildWorkspaceRef(params),
                pluginName: params.pluginName,
                marketplace: params.marketplace,
                ...(params.scope ? { scope: params.scope } : {}),
                ...(params.dryRun !== undefined ? { dryRun: params.dryRun } : {}),
                ...(params.operationId ? { operationId: params.operationId } : {}),
            }, lcodePluginsInstallResultSchema, { timeoutMs: PLUGIN_MANAGEMENT_REQUEST_TIMEOUT_MS });
        },
        async cancelPluginOperation(params: LCodeAgentCancelPluginOperationParams) {
            const client = await getPluginManagementClient();
            return client.request(lcodeProtocolMethods.pluginsCancelOperation, { operationId: params.operationId }, lcodePluginsCancelOperationResultSchema, { timeoutMs: PLUGIN_OPERATION_CANCEL_REQUEST_TIMEOUT_MS });
        },
        async uninstallPlugin(params: LCodeAgentUninstallPluginParams) {
            const client = await getPluginManagementClient();
            return client.request(lcodeProtocolMethods.pluginsUninstall, {
                workspace: buildWorkspaceRef(params),
                ...(params.pluginId ? { pluginId: params.pluginId } : {}),
                ...(params.pluginName ? { pluginName: params.pluginName } : {}),
                ...(params.marketplace ? { marketplace: params.marketplace } : {}),
                ...(params.removeCache !== undefined ? { removeCache: params.removeCache } : {}),
            }, lcodePluginsUninstallResultSchema, { timeoutMs: PLUGIN_MANAGEMENT_REQUEST_TIMEOUT_MS });
        },
        async updatePlugin(params: LCodeAgentUpdatePluginParams) {
            const client = await getPluginManagementClient();
            return client.request(lcodeProtocolMethods.pluginsUpdate, {
                workspace: buildWorkspaceRef(params),
                ...(params.pluginId ? { pluginId: params.pluginId } : {}),
                ...(params.marketplace ? { marketplace: params.marketplace } : {}),
            }, lcodePluginsInstallResultSchema, { timeoutMs: PLUGIN_MANAGEMENT_REQUEST_TIMEOUT_MS });
        },
        async restoreBuiltinPlugin(params: LCodeAgentRestoreBuiltinPluginParams) {
            const client = await getPluginManagementClient();
            return client.request(lcodeProtocolMethods.pluginsRestoreBuiltin, { workspace: buildWorkspaceRef(params), pluginId: params.pluginId, }, lcodePluginsRestoreBuiltinResultSchema, { timeoutMs: PLUGIN_MANAGEMENT_REQUEST_TIMEOUT_MS });
        },
        async configurePlugin(params: LCodeAgentConfigurePluginParams) {
            const client = await getPluginManagementClient();
            return client.request(lcodeProtocolMethods.pluginsConfigure, {
                workspace: buildWorkspaceRef(params),
                pluginId: params.pluginId,
                options: params.options,
                ...(params.clearOptionKeys?.length ? { clearOptionKeys: params.clearOptionKeys } : {}),
                ...(params.scope ? { scope: params.scope } : {}),
                ...(params.dryRun !== undefined ? { dryRun: params.dryRun } : {}),
            }, lcodePluginsConfigureResultSchema, { timeoutMs: PLUGIN_MANAGEMENT_REQUEST_TIMEOUT_MS });
        },
        async resetPluginConfig(params: LCodeAgentResetPluginConfigParams) {
            const client = await getPluginManagementClient();
            return client.request(lcodeProtocolMethods.pluginsResetConfig, {
                workspace: buildWorkspaceRef(params),
                pluginId: params.pluginId,
                ...(params.scope ? { scope: params.scope } : {}),
            }, lcodePluginsConfigureResultSchema, { timeoutMs: PLUGIN_MANAGEMENT_REQUEST_TIMEOUT_MS });
        },
        async validatePlugin(params: LCodeAgentValidatePluginParams) {
            const client = await getPluginManagementClient();
            return client.request(lcodeProtocolMethods.pluginsValidate, {
                workspace: buildWorkspaceRef(params),
                ...(params.pluginName ? { pluginName: params.pluginName } : {}),
                ...(params.marketplace ? { marketplace: params.marketplace } : {}),
                ...(params.source ? { source: params.source } : {}),
            }, lcodePluginsValidateResultSchema, { timeoutMs: PLUGIN_MANAGEMENT_REQUEST_TIMEOUT_MS });
        },
        async describePlugin(params: LCodeAgentDescribePluginParams) {
            const client = await getPluginManagementClient();
            return client.request(lcodeProtocolMethods.pluginsDescribe, {
                workspace: buildWorkspaceRef(params),
                marketplace: params.marketplace,
                pluginName: params.pluginName,
            }, lcodePluginsDescribeResultSchema, { timeoutMs: PLUGIN_MANAGEMENT_REQUEST_TIMEOUT_MS });
        },
        async setPluginEnabled(params: LCodeAgentSetPluginEnabledParams) {
            const client = await getPluginManagementClient();
            return client.request(lcodeProtocolMethods.pluginsSetEnabled, {
                workspace: buildWorkspaceRef(params),
                pluginId: params.pluginId,
                enabled: params.enabled,
                ...(params.operationId ? { operationId: params.operationId } : {}),
                ...(params.scope ? { scope: params.scope } : {}),
            }, lcodePluginsSetEnabledResultSchema, { timeoutMs: PLUGIN_MANAGEMENT_REQUEST_TIMEOUT_MS });
        },
        async listAutomations(params: LCodeAgentWorkspaceTarget) {
            return automationService.list(params);
        },
        async listAllAutomations() {
            return automationService.list();
        },
        async createAutomation(params: LCodeAgentCreateAutomationParams) {
            return automationService.create({
                title: params.title,
                cronExpr: params.cronExpr,
                relativeDelayMinutes: params.relativeDelayMinutes,
                prompt: params.prompt,
                modelSelection: params.modelSelection,
                mode: params.mode as LCodeTaskMode | undefined,
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                recurring: params.recurring ?? true,
                maxRuns: params.maxRuns,
                endAt: params.endAt,
                scheduleRule: params.scheduleRule,
            });
        },
        async updateAutomation(params: LCodeAgentUpdateAutomationParams) {
            return automationService.update(params.automationId, {
                title: params.title,
                cronExpr: params.cronExpr,
                prompt: params.prompt,
                modelSelection: params.modelSelection,
                mode: params.mode === null ? null : (params.mode as LCodeTaskMode | undefined),
                recurring: params.recurring,
                maxRuns: params.maxRuns,
                endAt: params.endAt,
                scheduleRule: params.scheduleRule,
                scheduleEditedByUser: params.scheduleEditedByUser,
            }, { workspacePath: params.workspacePath, workspaceIdentity: params.workspaceIdentity, });
        },
        async deleteAutomation(params: LCodeAgentAutomationIdParams) {
            await automationService.delete(params.automationId, { workspacePath: params.workspacePath, workspaceIdentity: params.workspaceIdentity, });
        },
        async setAutomationEnabled(params: LCodeAgentSetAutomationEnabledParams) {
            return automationService.setEnabled(params.automationId, params.enabled, { workspacePath: params.workspacePath, workspaceIdentity: params.workspaceIdentity, });
        },
        async restartAutomation(params: LCodeAgentAutomationIdParams) {
            return automationService.restart(params.automationId, { workspacePath: params.workspacePath, workspaceIdentity: params.workspaceIdentity, });
        },
        async runAutomationNow(params: LCodeAgentAutomationIdParams) {
            const dispatch = options?.onAutomationManualRunRequested;
            if (!dispatch) {
                throw new Error("Automation immediate dispatcher is unavailable.");
            }
            const claimed = await automationService.runNow(params.automationId, { workspacePath: params.workspacePath, workspaceIdentity: params.workspaceIdentity, });
            if (!claimed) {
                return { status: "duplicate" as const };
            }
            await dispatch(claimed);
            return { status: "queued" as const };
        },
        async listAutomationRuns(params: LCodeAgentAutomationIdParams) {
            return automationService.listRuns(params.automationId, { workspacePath: params.workspacePath, workspaceIdentity: params.workspaceIdentity, });
        },
        async deleteAutomationRun(params: LCodeAgentDeleteAutomationRunParams) {
            return automationService.deleteRun(params.runId, { workspacePath: params.workspacePath, workspaceIdentity: params.workspaceIdentity, });
        },
        async getWorkspaceFileMutationJournal(params) {
            const client = await getClient(params);
            return await client.request(lcodeProtocolMethods.workspaceFileMutationJournal, { workspace: buildWorkspaceRef(params), paths: params.paths }, gitFileMutationJournalSchema);
        },
        async generateWorkspaceText(params: LCodeAgentGenerateWorkspaceTextParams) {
            const client = await getClient(params);
            await ensureAccountProviderConfigSynced({ client, reason: "workspace_generate_text", workspace: params, });
            const operationId = params.signal ? randomUUID() : undefined;
            const cancel = () => {
                if (!operationId)
                    return;
                void client
                    .request(lcodeProtocolMethods.workspaceCancelGenerateText, { operationId }, lcodeWorkspaceCancelGenerateTextResultSchema, { timeoutMs: 5000 })
                    .catch((error: unknown) => {
                    logger.debug(undefined, "workspace \u6A21\u578B\u8BF7\u6C42\u53D6\u6D88\u901A\u77E5\u5931\u8D25", {
                        operationId,
                        workspaceKey: resolveWorkspaceKey(params),
                        error: error instanceof Error ? error.message : String(error),
                    });
                });
            };
            params.signal?.addEventListener("abort", cancel, { once: true });
            try {
                return await client.request(lcodeProtocolMethods.workspaceGenerateText, {
                    workspace: buildWorkspaceRef(params),
                    selection: params.selection,
                    ...(params.prompt ? { prompt: params.prompt } : {}),
                    ...(params.messages ? { messages: params.messages } : {}),
                    ...(params.tools ? { tools: params.tools } : {}),
                    querySource: params.querySource,
                    ...(params.maxOutputTokens ? { maxOutputTokens: params.maxOutputTokens } : {}),
                    ...(operationId ? { operationId } : {}),
                }, lcodeWorkspaceGenerateTextResultSchema, { signal: params.signal, ...(params.requestTimeoutMs ? { timeoutMs: params.requestTimeoutMs } : {}), });
            }
            finally {
                params.signal?.removeEventListener("abort", cancel);
            }
        },
        async testModelConnectivity(params: LCodeAgentTestModelConnectivityParams) {
            const client = await getReadOnlyClient(params);
            await ensureAccountProviderConfigSynced({ client, reason: "provider_test_model_connectivity", workspace: params, });
            return client.request(lcodeProtocolMethods.providerTestModelConnectivity, {
                workspace: buildWorkspaceRef(params),
                selection: params.selection,
                ...(params.mode ? { mode: params.mode } : {}),
            }, lcodeProviderTestModelConnectivityResultSchema, { signal: params.signal });
        },
        async sendPrompt(params: LCodeAgentSendPromptParams) {
            const startedAt = Date.now();
            const client = await getClient(params);
            const sessionTraceId = params.sessionTraceId?.trim() || getSessionTraceId(params);
            const logTraceId = sessionTraceId ?? params.inputId;
            const browserAmbientContext = params.browserAmbientContext ??
                (await collectBrowserAmbientContext(options?.browserControlExecutor, {
                    sessionId: params.sessionId,
                    workspacePath: params.workspacePath,
                    ...(params.workspaceIdentity ? { workspaceIdentity: params.workspaceIdentity } : {}),
                    ...(params.remoteSessionId ? { remoteSessionId: params.remoteSessionId } : {}),
                    ...(params.clientMode ? { clientMode: params.clientMode } : {}),
                }));
            const protocolParams: LCodeAgentSendPromptParams = { ...params, ...(browserAmbientContext ? { browserAmbientContext } : {}), };
            logger.info(logTraceId, "LCode Agent session/send \u5F00\u59CB", {
                attachmentCount: params.attachments?.length ?? 0,
                hasBrowserAmbientContext: browserAmbientContext !== undefined,
                inputId: params.inputId,
                queryId: params.queryId ?? null,
                sessionId: params.sessionId,
                sessionTraceId: sessionTraceId ?? null,
                textLength: params.content.length,
                workspaceKey: resolveWorkspaceKey(params),
                workspacePath: params.workspacePath,
            });
            try {
                const result = await client.request(lcodeProtocolMethods.sessionSend, buildSessionSendParams(protocolParams), lcodeSessionSendResultSchema);
                logger.info(logTraceId, "LCode Agent session/send ACK", {
                    durationMs: Date.now() - startedAt,
                    inputId: params.inputId,
                    queryId: params.queryId ?? null,
                    sessionId: params.sessionId,
                    sessionTraceId: sessionTraceId ?? null,
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                });
                return result;
            }
            catch (error) {
                const compatFields = getSessionSendCompatFields(error);
                if (compatFields.length > 0) {
                    logger.warn(logTraceId, "LCode Agent session/send \u547D\u4E2D\u65B0\u65E7\u534F\u8BAE\u517C\u5BB9\u91CD\u8BD5", {
                        compatFields,
                        durationMs: Date.now() - startedAt,
                        sessionId: params.sessionId,
                        workspaceKey: resolveWorkspaceKey(params),
                        workspacePath: params.workspacePath,
                    });
                    const result = await client.request(lcodeProtocolMethods.sessionSend, buildSessionSendParams(protocolParams, new Set(compatFields)), lcodeSessionSendResultSchema);
                    return result;
                }
                logger.warn(logTraceId, "LCode Agent session/send \u5931\u8D25", {
                    durationMs: Date.now() - startedAt,
                    error: error instanceof Error ? error.message : String(error),
                    inputId: params.inputId,
                    queryId: params.queryId ?? null,
                    sessionId: params.sessionId,
                    sessionTraceId: sessionTraceId ?? null,
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                });
                throw error;
            }
        },
        async compactSession(params: LCodeAgentCompactParams) {
            const startedAt = Date.now();
            const client = await getClient(params);
            const sessionTraceId = getSessionTraceId(params);
            logger.info(sessionTraceId ?? params.inputId, "LCode Protocol session/compact \u5F00\u59CB", {
                inputId: params.inputId,
                sessionId: params.sessionId,
                workspaceKey: resolveWorkspaceKey(params),
                workspacePath: params.workspacePath,
            });
            try {
                const result = await client.request(lcodeProtocolMethods.sessionCompact, buildSessionCompactParams(params), lcodeSessionCompactResultSchema, { timeoutMs: SESSION_COMPACT_REQUEST_TIMEOUT_MS, });
                logger.info(sessionTraceId ?? params.inputId, "LCode Protocol session/compact ACK", {
                    durationMs: Date.now() - startedAt,
                    inputId: params.inputId,
                    sessionId: params.sessionId,
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                });
                return result;
            }
            catch (error) {
                logger.warn(sessionTraceId ?? params.inputId, "LCode Protocol session/compact \u5931\u8D25", {
                    durationMs: Date.now() - startedAt,
                    error: error instanceof Error ? error.message : String(error),
                    inputId: params.inputId,
                    sessionId: params.sessionId,
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                });
                throw error;
            }
        },
        async goalSession(params: LCodeAgentGoalParams) {
            const startedAt = Date.now();
            const client = await getClient(params);
            logger.info(params.inputId, "\u5F00\u59CB\u8BF7\u6C42 LCode Protocol session/goal", {
                action: params.action,
                hasObjective: Boolean(params.objective?.trim()),
                sessionId: params.sessionId,
                workspaceKey: resolveWorkspaceKey(params),
                workspacePath: params.workspacePath,
            });
            try {
                const result = await client.request(lcodeProtocolMethods.sessionGoal, {
                    sessionId: params.sessionId,
                    inputId: params.inputId,
                    action: params.action,
                    objective: params.objective,
                    expectedRevision: params.expectedRevision,
                }, lcodeSessionGoalResultSchema);
                logger.info(params.inputId, "LCode Protocol session/goal \u5B8C\u6210", {
                    action: params.action,
                    durationMs: Date.now() - startedAt,
                    messageCount: result.snapshot.messages.length,
                    responseLength: result.response?.length ?? 0,
                    sessionId: params.sessionId,
                    startedTurn: result.startedTurn,
                    status: result.snapshot.session.status,
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                });
                return result;
            }
            catch (error) {
                logger.warn(params.inputId, "LCode Protocol session/goal \u5931\u8D25", {
                    action: params.action,
                    durationMs: Date.now() - startedAt,
                    message: error instanceof Error ? error.message : String(error),
                    sessionId: params.sessionId,
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                });
                throw error;
            }
        },
        async closeSession(params: LCodeAgentSessionTarget & { expectedPersistence?: "deferred" | "immediate"; }): Promise<boolean> {
            const client = await getClient(params);
            const result = await client.request(lcodeProtocolMethods.sessionClose, {
                sessionId: params.sessionId,
                ...(params.expectedPersistence
                    ? { expectedPersistence: params.expectedPersistence }
                    : {}),
            }, lcodeSessionCloseResultSchema);
            return result.closed ?? true;
        },
        async cleanupWorktreeSessions(params) {
            const client = await getReadOnlyClient(params);
            return client.request(lcodeProtocolMethods.sessionWorktreeCleanup, params.cleanup, lcodeSessionWorktreeCleanupResultSchema);
        },
        async rebindWorktreeSessions(params) {
            const rebind = lcodeSessionWorktreeRebindParamsSchema.parse(params.rebind);
            if (!sameRuntimeWorkspacePath(params.workspacePath, rebind.originWorkspacePath) ||
                (params.workspaceIdentity?.trim() || "") !== (rebind.originWorkspaceIdentity?.trim() || ""))
                throw new Error("scope-mismatch: runtime rebind must use the origin workspace maintenance lane");
            const client = await getReadOnlyClient(params);
            return client.request(lcodeProtocolMethods.sessionWorktreeRebind, rebind, lcodeSessionWorktreeRebindResultSchema);
        },
        async setModel(params: LCodeAgentSetModelParams) {
            const startedAt = Date.now();
            const client = await getClient(params);
            logger.info(undefined, "\u5F00\u59CB\u8BF7\u6C42 LCode Protocol session/setModel", {
                expectedRevision: params.expectedRevision ?? null,
                persistAsWorkspaceLastUsed: params.persistAsWorkspaceLastUsed ?? null,
                requestedModel: formatModelSelectionForLog(params.model),
                sessionId: params.sessionId,
                workspaceKey: resolveWorkspaceKey(params),
                workspacePath: params.workspacePath,
            });
            try {
                const snapshot = await client.request(lcodeProtocolMethods.sessionSetModel, {
                    sessionId: params.sessionId,
                    model: params.model,
                    expectedRevision: params.expectedRevision,
                    persistAsWorkspaceLastUsed: params.persistAsWorkspaceLastUsed,
                }, lcodeSessionStateSnapshotSchema);
                logger.info(undefined, "LCode Protocol session/setModel \u5B8C\u6210", {
                    durationMs: Date.now() - startedAt,
                    requestedModel: formatModelSelectionForLog(params.model),
                    sessionId: params.sessionId,
                    snapshotModel: formatModelSelectionForLog(snapshot.settings.model.current),
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                });
                return snapshot;
            }
            catch (error) {
                logger.warn(undefined, "LCode Protocol session/setModel \u5931\u8D25", {
                    durationMs: Date.now() - startedAt,
                    message: error instanceof Error ? error.message : String(error),
                    requestedModel: formatModelSelectionForLog(params.model),
                    sessionId: params.sessionId,
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                });
                throw error;
            }
        },
        async setThoughtLevel(params: LCodeAgentSetThoughtLevelParams) {
            const client = await getClient(params);
            const snapshot = await client.request(lcodeProtocolMethods.sessionSetThoughtLevel, {
                sessionId: params.sessionId,
                thoughtLevel: params.thoughtLevel,
                expectedRevision: params.expectedRevision,
                persistAsWorkspaceLastUsed: params.persistAsWorkspaceLastUsed,
            }, lcodeSessionStateSnapshotSchema);
            return snapshot;
        },
        async setMode(params: LCodeAgentSetModeParams) {
            const client = await getClient(params);
            return client.request(lcodeProtocolMethods.sessionSetMode, { sessionId: params.sessionId, mode: params.mode, expectedRevision: params.expectedRevision, }, lcodeSessionStateSnapshotSchema);
        },
        async respondSessionRuntimePreferences(params: LCodeAgentRespondSessionRuntimePreferencesParams): Promise<void> {
            const pending = takePendingSessionRuntimePreferences(params.requestId);
            if (!pending) {
                logger.warn(undefined, "\u8FD0\u884C\u65F6\u504F\u597D\u54CD\u5E94\u627E\u4E0D\u5230 pending \u8BF7\u6C42", {
                    event: "lcode_agent.runtime_preferences.response_without_pending",
                    module: "services.lcode_agent",
                    requestId: params.requestId,
                });
                throw new Error(`LCode session runtime preferences request not found: ${params.requestId}`);
            }
            const responseContext = {
                event: "lcode_agent.runtime_preferences.host_response_received",
                module: "services.lcode_agent",
                requestId: params.requestId,
                scope: pending.request.scope,
                sessionId: pending.request.sessionId,
                workspaceKey: pending.workspaceKey,
            };
            if (params.resolution.status === "failed") {
                logger.warn(undefined, "Host \u8FD4\u56DE\u8FD0\u884C\u65F6\u504F\u597D\u5931\u8D25", { ...responseContext, error: params.resolution.message, });
                await pending.client.respondError(pending.protocolRequestId, { code: -32603, message: params.resolution.message, });
                return;
            }
            let preferences: LCodeSessionRuntimePreferencesResult;
            try {
                preferences = lcodeSessionRuntimePreferencesResultSchema.parse(params.resolution.preferences);
            }
            catch (error) {
                logger.warn(undefined, "Host \u8FD4\u56DE\u8FD0\u884C\u65F6\u504F\u597D\u683C\u5F0F\u975E\u6CD5", { ...responseContext, error: error instanceof Error ? error.message : String(error), });
                await pending.client.respondError(pending.protocolRequestId, { code: -32603, message: error instanceof Error ? error.message : String(error), });
                return;
            }
            await pending.client.respond(pending.protocolRequestId, preferences);
            logger.info(undefined, "\u8FD0\u884C\u65F6\u504F\u597D\u54CD\u5E94\u5DF2\u56DE\u4F20 Agent", responseContext);
        },
        onDynamicSessionRuntimePreferencesRequest() {
            return (listener) => {
                const disposable = sessionRuntimePreferencesRequestEmitter.event(listener);
                for (const pending of pendingSessionRuntimePreferences.values()) {
                    listener(pending.request);
                }
                return disposable;
            };
        },
        onDynamicSessionEvent(params: LCodeAgentSessionSubscribeParams) {
            const emitter = getSessionEmitter(params);
            return (listener) => {
                let cancelled = false;
                let retryTimer: ReturnType<typeof setTimeout> | undefined;
                let subscriptionReady = false;
                const pendingLiveEvents: LCodeAgentServiceEvent[] = [];
                const deliveredEventIds = new Set<string>();
                const deliveredEventIdOrder: string[] = [];
                const eventCoalescer = params.eventCoalescing?.mode === "background-summary"
                    ? createBackgroundSessionEventCoalescer({ emit: listener, flushDelayMs: params.eventCoalescing.intervalMs, })
                    : null;
                const deliverToListener = (event: LCodeAgentServiceEvent): void => {
                    if (cancelled) {
                        return;
                    }
                    if (event.type === "session.event") {
                        const firstDelivery = rememberBoundedEventId(deliveredEventIds, deliveredEventIdOrder, event.event.eventId);
                        if (!firstDelivery) {
                            return;
                        }
                    }
                    if (eventCoalescer) {
                        eventCoalescer.accept(event);
                        return;
                    }
                    listener(event);
                };
                const releaseBufferedLiveEvents = (): void => {
                    if (subscriptionReady) {
                        return;
                    }
                    subscriptionReady = true;
                    const bufferedEvents = pendingLiveEvents.splice(0);
                    for (const event of bufferedEvents) {
                        deliverToListener(event);
                    }
                };
                const subscription = emitter.event((event) => {
                    if (cancelled) {
                        return;
                    }
                    if (!subscriptionReady) {
                        pendingLiveEvents.push(event);
                        return;
                    }
                    deliverToListener(event);
                });
                const establishSubscription = async (attempt: number): Promise<void> => {
                    if (cancelled) {
                        return;
                    }
                    try {
                        const client = await getReadOnlyClient(params);
                        if (cancelled) {
                            return;
                        }
                        const result = await client.request(lcodeProtocolMethods.sessionSubscribe, {
                            sessionId: params.sessionId,
                            deliveryKind: params.deliveryKind,
                            afterSeq: params.afterSeq,
                            includeSnapshot: params.includeSnapshot ?? false,
                        }, lcodeSessionSubscribeResultSchema);
                        if (cancelled) {
                            return;
                        }
                        const replayEvents = result.events
                            .map((event) => normalizeSessionEventSeq(params, event))
                            .sort((left, right) => left.seq - right.seq || left.timestamp - right.timestamp);
                        for (const event of replayEvents) {
                            deliverToListener({ type: "session.event", event });
                        }
                        if (result.snapshot) {
                            deliverToListener({ type: "snapshot", snapshot: result.snapshot, });
                        }
                        releaseBufferedLiveEvents();
                    }
                    catch (error) {
                        if (cancelled) {
                            return;
                        }
                        if (attempt >= SESSION_SUBSCRIBE_MAX_ATTEMPTS - 1) {
                            console.warn(formatLogPrefix("lcode-agent", process.pid), "session \u8BA2\u9605\u5EFA\u7ACB\u5931\u8D25\uFF0C\u5DF2\u8FBE\u6700\u5927\u91CD\u8BD5\u6B21\u6570\uFF0C\u653E\u5F03", {
                                sessionId: params.sessionId,
                                workspaceKey: resolveWorkspaceKey(params),
                                attempts: attempt + 1,
                                message: error instanceof Error ? error.message : String(error),
                            });
                            releaseBufferedLiveEvents();
                            return;
                        }
                        const delay = Math.min(SESSION_SUBSCRIBE_RETRY_BASE_DELAY_MS * 2 ** attempt, SESSION_SUBSCRIBE_RETRY_MAX_DELAY_MS);
                        retryTimer = setTimeout(() => {
                            retryTimer = undefined;
                            void establishSubscription(attempt + 1);
                        }, delay);
                    }
                };
                void establishSubscription(0);
                return {
                    dispose() {
                        cancelled = true;
                        if (retryTimer) {
                            clearTimeout(retryTimer);
                            retryTimer = undefined;
                        }
                        pendingLiveEvents.length = 0;
                        eventCoalescer?.dispose();
                        subscription.dispose();
                    },
                };
            };
        },
        async helloConversationV4() {
            const runtimeEnvironment = await readRuntimeEnvironmentProtocolCapability(options?.runtimeEnvironmentService, { workspacePath: process.cwd() });
            return {
                kind: "hello" as const,
                protocolVersion: V4_WIRE_PROTOCOL_VERSION,
                connectionId: v4ConnectionId,
                clientMode: "desktop-continuous" as const,
                deliveryProfile: "continuous" as const,
                serverTime: Date.now(),
                capabilities: {
                    nativeDialogs: true,
                    localTerminal: true,
                    binaryFrames: false,
                    compression: "none" as const,
                    workspaceHookReview: true,
                    independentPlanState: true,
                    ...(runtimeEnvironment ? { runtimeEnvironment } : {}),
                },
                auth: {},
            };
        },
        async initializeConversationV4(rawClientHello) {
            clientHelloSchema.parse(rawClientHello);
        },
        async setConnectionFlowStateV4(params: LCodeAgentConnectionFlowParams) {
            const trusted = readTrustedLCodeAgentV4Connection(params);
            if (!trusted)
                throw new Error("fault.connection.flowControlUntrusted");
            const client = await getReadOnlyClient(params);
            await client.request(V4_METHODS.connectionFlow, { connectionId: trusted.connectionId, state: params.state }, v4ConnectionFlowResultSchema);
        },
        async subscribeConversationV4(params: LCodeAgentConversationSubscribeParams) {
            const subscribeStartedAt = performance.now();
            const existingClient = processManager.getExistingClient(params);
            const cliProcessState: "reused" | "spawned" = existingClient && !existingClient.isDisposed ? "reused" : "spawned";
            const cliBootstrapStartedAt = performance.now();
            const client = await getReadOnlyClient(params);
            const cliBootstrapMs = cliProcessState === "spawned"
                ? Math.max(0, Math.round(performance.now() - cliBootstrapStartedAt))
                : undefined;
            const providerRegistryStartedAt = performance.now();
            await ensureAccountProviderConfigSynced({ client, reason: "conversation_subscribe", workspace: params, });
            const providerRegistrySyncMs = Math.max(0, Math.round(performance.now() - providerRegistryStartedAt));
            const connection = resolveV4Connection(params);
            const topic = conversationTopic(params.sessionId);
            const taskMetaStartedAt = performance.now();
            const resumeThoughtLevel = await automationTaskIndexRepo
                .getTaskMeta({
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                taskId: params.sessionId,
            })
                .then((meta) => meta?.thoughtLevel?.trim() || undefined)
                .catch((error) => {
                logger.warn(undefined, "\u8BFB\u53D6 V4 cold resume thought hint \u5931\u8D25\uFF0C\u7EE7\u7EED\u65E0 hint \u8BA2\u9605", {
                    error: error instanceof Error ? error.message : String(error),
                    event: "v4.conversation.subscribe.resume_thought_hint_failed",
                    sessionId: params.sessionId,
                    workspaceIdentity: params.workspaceIdentity ?? null,
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                });
                return undefined;
            });
            const taskMetaReadMs = Math.max(0, Math.round(performance.now() - taskMetaStartedAt));
            const cliRequestStartedAt = performance.now();
            const result = await client.request(V4_METHODS.conversationSubscribe, {
                topic,
                connectionId: connection.connectionId,
                clientMode: connection.clientMode,
                workspace: buildWorkspaceRef(params),
                ...(resumeThoughtLevel ? { resumeThoughtLevel } : {}),
                ...(params.base ? { base: params.base } : {}),
                ...(params.visibility ? { visibility: params.visibility } : {}),
            }, v4ConversationSubscribeResultSchema);
            const cliRequestMs = Math.max(0, Math.round(performance.now() - cliRequestStartedAt));
            const hostPrepareMs = Math.max(0, Math.round(cliRequestStartedAt - subscribeStartedAt));
            const openTiming = {
                ...(result.ack.openTiming ? result.ack.openTiming : {}),
                version: 1 as const,
                hostPrepareMs,
                ...(cliBootstrapMs !== undefined ? { cliBootstrapMs } : {}),
                cliProcessState,
                providerRegistrySyncMs,
                taskMetaReadMs,
                cliRequestMs,
            };
            rememberV4SubscriptionRoute(params, topic, result.ack.subscriptionId, connection.connectionId);
            return { ...result, ack: { ...result.ack, openTiming, }, };
        },
        async unsubscribeConversationV4(params: LCodeAgentConversationUnsubscribeParams) {
            await unsubscribeV4Route(params, "conversation/");
        },
        async resyncConversationV4(params: LCodeAgentConversationResyncParams) {
            return resyncV4Route(params, "conversation/");
        },
        async sendConversationCommandV4(params: LCodeAgentConversationCommandParams) {
            const client = await getClient(params);
            const planPayload = params.envelope.payload as {
                planEnabled?: boolean;
                config?: { planEnabled?: boolean; };
                firstInput?: { planEnabled?: boolean; };
            };
            if (planPayload.planEnabled ||
                planPayload.config?.planEnabled ||
                planPayload.firstInput?.planEnabled) {
                await ensureIndependentPlanSupport(client);
            }
            const commandClientMode = readTrustedLCodeAgentV4Connection(params)?.clientMode ??
                params.clientMode ??
                "desktop-continuous";
            if (params.envelope.type === "createSession") {
                await ensureAccountProviderConfigSynced({ client, reason: "v4_command_create_session", workspace: params, });
            }
            let envelope = await buildConversationCommandEnvelope(params);
            if (commandClientMode !== "desktop-continuous" ||
                params.workspaceIdentity?.trim() ||
                params.remoteSessionId) {
                const { ttft: _ttft, ...withoutTtft } = envelope;
                envelope = withoutTtft;
            }
            if (envelope.type === "sendText" && envelope.sessionId) {
                const payload = commandPayloadSchemas.sendText.parse(envelope.payload);
                const browserAmbientContext = await collectBrowserAmbientContext(options?.browserControlExecutor, {
                    sessionId: envelope.sessionId,
                    workspacePath: params.workspacePath,
                    ...(params.workspaceIdentity ? { workspaceIdentity: params.workspaceIdentity } : {}),
                    ...(params.remoteSessionId ? { remoteSessionId: params.remoteSessionId } : {}),
                    clientMode: commandClientMode,
                });
                if (browserAmbientContext) {
                    envelope = { ...envelope, payload: { ...payload, browserAmbientContext }, };
                }
            }
            const ack: CommandAck = await client.request(V4_METHODS.command, envelope, commandAckSchema);
            return ack;
        },
        async queryConversationCommandsV4(params: LCodeAgentCommandsQueryParams) {
            if (!readTrustedLCodeAgentV4Connection(params)) {
                throw new Error("fault.command.queryConnectionUntrusted");
            }
            const query = commandsQueryParamsSchema.parse({ commands: params.commands, ...(params.clock ? { clock: true } : {}), });
            const client = await getReadOnlyClient(params);
            return client.request(V4_METHODS.commandsQuery, query, commandsQueryResultSchema);
        },
        async attachmentBeginV4(params: LCodeAgentAttachmentBeginParams) {
            const trusted = readTrustedLCodeAgentV4Connection(params);
            if (!trusted)
                throw new Error("fault.attachment.connectionUntrusted");
            const client = await getClient(params);
            const wireParams = {
                connectionId: trusted.connectionId,
                uploadId: params.uploadId,
                ...(params.sessionId ? { sessionId: params.sessionId } : {}),
                ...(params.draftId ? { draftId: params.draftId } : {}),
                fileName: params.fileName,
                mime: params.mime,
                totalBytes: params.totalBytes,
                totalChunks: params.totalChunks,
                checksum: params.checksum,
            };
            assertV4AttachmentNdjsonEnvelope(V4_METHODS.attachmentBegin, wireParams);
            return client.request(V4_METHODS.attachmentBegin, wireParams, v4AttachmentBeginResultSchema);
        },
        async attachmentChunkV4(params: LCodeAgentAttachmentChunkParams) {
            const trusted = readTrustedLCodeAgentV4Connection(params);
            if (!trusted)
                throw new Error("fault.attachment.connectionUntrusted");
            const client = await getClient(params);
            const wireParams = {
                connectionId: trusted.connectionId,
                uploadId: params.uploadId,
                ...(params.sessionId ? { sessionId: params.sessionId } : {}),
                ...(params.draftId ? { draftId: params.draftId } : {}),
                chunkIndex: params.chunkIndex,
                dataBase64: params.dataBase64,
            };
            assertV4AttachmentNdjsonEnvelope(V4_METHODS.attachmentChunk, wireParams);
            return client.request(V4_METHODS.attachmentChunk, wireParams, v4AttachmentChunkResultSchema);
        },
        async attachmentCommitV4(params: LCodeAgentAttachmentTerminalParams) {
            const trusted = readTrustedLCodeAgentV4Connection(params);
            if (!trusted)
                throw new Error("fault.attachment.connectionUntrusted");
            const client = await getClient(params);
            const wireParams = {
                connectionId: trusted.connectionId,
                uploadId: params.uploadId,
                ...(params.sessionId ? { sessionId: params.sessionId } : {}),
                ...(params.draftId ? { draftId: params.draftId } : {}),
            };
            assertV4AttachmentNdjsonEnvelope(V4_METHODS.attachmentCommit, wireParams);
            return client.request(V4_METHODS.attachmentCommit, wireParams, v4AttachmentCommitResultSchema);
        },
        async attachmentAbortV4(params: LCodeAgentAttachmentTerminalParams) {
            const trusted = readTrustedLCodeAgentV4Connection(params);
            if (!trusted)
                throw new Error("fault.attachment.connectionUntrusted");
            const client = await getClient(params);
            const wireParams = {
                connectionId: trusted.connectionId,
                uploadId: params.uploadId,
                ...(params.sessionId ? { sessionId: params.sessionId } : {}),
                ...(params.draftId ? { draftId: params.draftId } : {}),
            };
            assertV4AttachmentNdjsonEnvelope(V4_METHODS.attachmentAbort, wireParams);
            await client.request(V4_METHODS.attachmentAbort, wireParams, v4AttachmentAbortResultSchema);
        },
        async attachmentReadV4(params: LCodeAgentAttachmentReadParams) {
            if (!readTrustedLCodeAgentV4Connection(params)) {
                throw new Error("fault.attachment.readConnectionUntrusted");
            }
            const wireParams = v4AttachmentReadParamsSchema.parse({
                sessionId: params.sessionId,
                ref: params.ref,
                ...(params.target ? { target: params.target } : {}),
                ...(params.attachmentIndex !== undefined
                    ? { attachmentIndex: params.attachmentIndex }
                    : {}),
                offset: params.offset,
                limit: params.limit,
            });
            const client = await getReadOnlyClient(params);
            return client.request(V4_METHODS.attachmentRead, wireParams, v4AttachmentReadResultSchema);
        },
        async conversationAttachmentReadV4(params: LCodeAgentConversationAttachmentReadParams) {
            if (!readTrustedLCodeAgentV4Connection(params)) {
                throw new LCodeAttachmentFaultError(LCODE_ATTACHMENT_FAULT_CODES.shareReadConnectionUntrusted);
            }
            const wireParams = v4ConversationAttachmentReadParamsSchema.parse({
                sessionId: params.sessionId,
                ref: params.ref,
                target: params.target,
                attachmentIndex: params.attachmentIndex,
                offset: params.offset,
                limit: params.limit,
            });
            const client = await getReadOnlyClient(params);
            return client.request(V4_METHODS.conversationAttachmentRead, wireParams, v4ConversationAttachmentReadResultSchema);
        },
        async conversationAttachmentStatV4(params: LCodeAgentConversationAttachmentStatParams) {
            if (!readTrustedLCodeAgentV4Connection(params)) {
                throw new LCodeAttachmentFaultError(LCODE_ATTACHMENT_FAULT_CODES.shareStatConnectionUntrusted);
            }
            const wireParams = v4ConversationAttachmentStatParamsSchema.parse({
                sessionId: params.sessionId,
                ref: params.ref,
                target: params.target,
                attachmentIndex: params.attachmentIndex,
            });
            const client = await getReadOnlyClient(params);
            return client.request(V4_METHODS.conversationAttachmentStat, wireParams, v4ConversationAttachmentStatResultSchema);
        },
        async attachmentPreviewSourceV4(params: LCodeAgentAttachmentPreviewSourceParams) {
            const trusted = readTrustedLCodeAgentV4Connection(params);
            if (!trusted)
                throw new Error("fault.attachment.previewSourceConnectionUntrusted");
            if (trusted.clientMode !== "desktop-continuous" || params.remoteSessionId) {
                return { kind: "chunked" } as const;
            }
            const wireParams = v4AttachmentPreviewSourceParamsSchema.parse({
                sessionId: params.sessionId,
                ref: params.ref,
                ...(params.target ? { target: params.target } : {}),
                ...(params.attachmentIndex !== undefined
                    ? { attachmentIndex: params.attachmentIndex }
                    : {}),
                clientMode: trusted.clientMode,
            });
            const client = await getReadOnlyClient(params);
            const source = await client.request(V4_METHODS.attachmentPreviewSource, wireParams, v4AttachmentPreviewSourceResultSchema);
            if (source.kind !== "local_path")
                return source;
            if (!options?.authorizeLocalMediaPreviewPath) {
                throw new Error("fault.attachment.previewPathAuthorizationUnavailable");
            }
            return { ...source, path: await options.authorizeLocalMediaPreviewPath(source.path), };
        },
        async conversationRowsRangeV4(params: LCodeAgentConversationRowsRangeParams) {
            const trusted = readTrustedLCodeAgentV4Connection(params);
            if (!trusted)
                throw new Error("fault.conversation.rowsRangeConnectionUntrusted");
            const client = await getReadOnlyClient(params);
            return client.request(V4_METHODS.conversationRowsRange, {
                sessionId: params.sessionId,
                clientMode: trusted.clientMode,
                ...(params.beforeRowId !== undefined ? { beforeRowId: params.beforeRowId } : {}),
                limit: params.limit,
            }, v4ConversationRowsRangeResultSchema);
        },
        async conversationPlansV4(params: LCodeAgentConversationPlansParams) {
            const client = await getReadOnlyClient(params);
            return client.request(V4_METHODS.conversationPlans, { sessionId: params.sessionId }, v4ConversationPlansResultSchema);
        },
        async conversationWorkflowRunEventsV4(params: LCodeAgentConversationWorkflowRunEventsParams) {
            const client = await getReadOnlyClient(params);
            return client.request(V4_METHODS.conversationWorkflowRunEvents, {
                sessionId: params.sessionId,
                runId: params.runId,
                ...(params.afterSequence !== undefined ? { afterSequence: params.afterSequence } : {}),
                ...(params.limit !== undefined ? { limit: params.limit } : {}),
            }, v4ConversationWorkflowRunEventsResultSchema);
        },
        async conversationWorkflowRunsV4(params: LCodeAgentConversationWorkflowRunsParams) {
            const client = await getReadOnlyClient(params);
            return client.request(V4_METHODS.conversationWorkflowRuns, { sessionId: params.sessionId, ...(params.limit !== undefined ? { limit: params.limit } : {}), }, v4ConversationWorkflowRunsResultSchema);
        },
        async conversationWorkflowRunArtifactsV4(params: LCodeAgentConversationWorkflowRunArtifactsParams) {
            const client = await getReadOnlyClient(params);
            return client.request(V4_METHODS.conversationWorkflowRunArtifacts, { sessionId: params.sessionId, runId: params.runId }, v4ConversationWorkflowRunArtifactsResultSchema);
        },
        async conversationWorkflowRunArtifactDataV4(params: LCodeAgentConversationWorkflowRunArtifactDataParams) {
            const client = await getReadOnlyClient(params);
            return client.request(V4_METHODS.conversationWorkflowRunArtifactData, {
                sessionId: params.sessionId,
                runId: params.runId,
                artifactId: params.artifactId,
                ...(params.afterSequence !== undefined ? { afterSequence: params.afterSequence } : {}),
                ...(params.limit !== undefined ? { limit: params.limit } : {}),
            }, v4ConversationWorkflowRunArtifactDataResultSchema);
        },
        async conversationWorkflowRunArtifactReadV4(params: LCodeAgentConversationWorkflowRunArtifactReadParams) {
            const client = await getReadOnlyClient(params);
            return client.request(V4_METHODS.conversationWorkflowRunArtifactRead, {
                sessionId: params.sessionId,
                runId: params.runId,
                artifactId: params.artifactId,
                version: params.version,
                offset: params.offset,
                limit: params.limit,
            }, v4ConversationWorkflowRunArtifactReadResultSchema);
        },
        async conversationWorkflowRunWorkspaceV4(params: LCodeAgentConversationWorkflowRunWorkspaceParams) {
            const client = await getReadOnlyClient(params);
            return client.request(V4_METHODS.conversationWorkflowRunWorkspace, { sessionId: params.sessionId, runId: params.runId }, v4ConversationWorkflowRunWorkspaceResultSchema);
        },
        async conversationWorkflowRunNodeResultV4(params: LCodeAgentConversationWorkflowRunNodeResultParams) {
            const client = await getReadOnlyClient(params);
            return client.request(V4_METHODS.conversationWorkflowRunNodeResult, {
                sessionId: params.sessionId,
                runId: params.runId,
                siteId: params.siteId,
                ordinal: params.ordinal,
                ...(params.maxBytes !== undefined ? { maxBytes: params.maxBytes } : {}),
            }, v4ConversationWorkflowRunNodeResultResultSchema);
        },
        async backgroundBashOutputV4(params: LCodeAgentBackgroundBashOutputParams) {
            if (!readTrustedLCodeAgentV4Connection(params))
                throw new Error("fault.bashOutput.connectionUntrusted");
            const wireParams = v4BackgroundBashOutputParamsSchema.parse({ sessionId: params.sessionId, workId: params.workId, });
            try {
                const client = await getReadOnlyClient(params, "existing-only");
                return await client.request(V4_METHODS.backgroundBashOutput, wireParams, backgroundBashOutputResultSchema);
            }
            catch (error) {
                if (isProtocolMethodNotFoundError(error))
                    return { kind: "unsupported", workId: params.workId };
                if (error instanceof Error &&
                    "code" in error &&
                    error.code === LCODE_AGENT_RUNTIME_UNAVAILABLE_CODE) {
                    return { kind: "unavailable", workId: params.workId };
                }
                throw error;
            }
        },
        async conversationFileChangesV4(params: LCodeAgentConversationFileChangesParams) {
            const client = await getReadOnlyClient(params);
            return client.request(V4_METHODS.conversationFileChanges, {
                sessionId: params.sessionId,
                target: params.target,
                baseRevision: params.baseRevision,
                baseLogEpoch: params.baseLogEpoch,
            }, v4ConversationFileChangesResultSchema);
        },
        async conversationFileRewindPreviewV4(params: LCodeAgentConversationFileRewindPreviewParams) {
            const client = await getReadOnlyClient(params);
            return client.request(V4_METHODS.conversationFileRewindPreview, {
                sessionId: params.sessionId,
                target: params.target,
                baseRevision: params.baseRevision,
                baseLogEpoch: params.baseLogEpoch,
            }, v4ConversationFileRewindPreviewResultSchema);
        },
        onDynamicConversationFrame(params: LCodeAgentWorkspaceTarget) {
            return getConversationFrameEmitter(params).event;
        },
        onDynamicLocalTtftFacts(params: LCodeAgentWorkspaceTarget) {
            return (listener: (facts: LocalTtftFacts) => void) => localTtftFactsEmitter.event((event) => {
                if (event.workspaceKey === resolveWorkspaceKey(params))
                    listener(event.facts);
            });
        },
        onDynamicConversationTelemetryFact(params: LCodeAgentWorkspaceTarget) {
            return getConversationTelemetryFactEmitter(params).event;
        },
        onDynamicCuaPermissionObservation() {
            return cuaPermissionObservationEmitter.event;
        },
        async subscribeSessionsIndexV4(params: LCodeAgentSessionsIndexSubscribeParams) {
            const client = await getReadOnlyClient(params, params.runtimePolicy);
            const connection = resolveV4Connection(params, v4ConnectionIdFor(params.subscriberScope));
            const topic = sessionsIndexTopic(resolveWorkspaceKey(params));
            let legacyTaskIds: string[] = [];
            if (supportsLegacyRemoteTaskAllowlist(params.workspaceIdentity)) {
                try {
                    legacyTaskIds = (await automationTaskIndexRepo.listTaskMetas({
                        workspacePath: params.workspacePath,
                        workspaceIdentity: params.workspaceIdentity,
                        provider: "glm",
                    }))
                        .slice(0, MAX_LEGACY_TASK_IDS_PER_SUBSCRIBE)
                        .map((task) => task.taskId);
                }
                catch (error) {
                    logger.warn(undefined, "\u8BFB\u53D6\u8FDC\u7AEF\u5386\u53F2\u4EFB\u52A1\u5F52\u5C5E\u8BC1\u660E\u5931\u8D25\uFF0C\u7EE7\u7EED\u6309\u4E25\u683C identity \u8BA2\u9605", {
                        error: error instanceof Error ? error.message : String(error),
                        event: "sessions_index.legacy_remote_allowlist_read_failed",
                        workspaceIdentity: params.workspaceIdentity,
                        workspacePath: params.workspacePath,
                    });
                }
            }
            const result = await client.request(V4_METHODS.conversationSubscribe, {
                topic,
                connectionId: connection.connectionId,
                clientMode: connection.clientMode,
                ...(legacyTaskIds.length > 0 ? { legacyTaskIds } : {}),
                ...(params.base ? { base: params.base } : {}),
                ...(params.visibility ? { visibility: params.visibility } : {}),
            }, v4SessionsIndexSubscribeResultSchema);
            rememberV4SubscriptionRoute(params, topic, result.ack.subscriptionId, connection.connectionId);
            return result;
        },
        async unsubscribeSessionsIndexV4(params: LCodeAgentConversationUnsubscribeParams) {
            await unsubscribeV4Route(params, "sessions-index/");
        },
        async resyncSessionsIndexV4(params: LCodeAgentConversationResyncParams) {
            return resyncV4Route(params, "sessions-index/");
        },
        onDynamicSessionsIndexFrame(params: LCodeAgentWorkspaceTarget) {
            return getSessionsIndexFrameEmitter(params).event;
        },
        async subscribeWorkspaceConfigV4(params: LCodeAgentWorkspaceConfigSubscribeParams) {
            const client = await getReadOnlyClient(params, params.runtimePolicy);
            const connection = resolveV4Connection(params, v4ConnectionIdFor(params.subscriberScope));
            const topic = workspaceConfigTopic(resolveWorkspaceKey(params));
            const result = await client.request(V4_METHODS.conversationSubscribe, {
                topic,
                connectionId: connection.connectionId,
                clientMode: connection.clientMode,
                ...(params.base ? { base: params.base } : {}),
                ...(params.visibility ? { visibility: params.visibility } : {}),
            }, v4WorkspaceConfigSubscribeResultSchema);
            rememberV4SubscriptionRoute(params, topic, result.ack.subscriptionId, connection.connectionId);
            return result;
        },
        async unsubscribeWorkspaceConfigV4(params: LCodeAgentConversationUnsubscribeParams) {
            await unsubscribeV4Route(params, "workspace-config/");
        },
        async resyncWorkspaceConfigV4(params: LCodeAgentConversationResyncParams) {
            return resyncV4Route(params, "workspace-config/");
        },
        onDynamicWorkspaceConfigFrame(params: LCodeAgentWorkspaceTarget) {
            return getWorkspaceConfigFrameEmitter(params).event;
        },
        onDynamicProcessResourceSample() {
            return processResourceSampleEmitter.event;
        },
        onDynamicToolExecResource() {
            return toolExecResourceEmitter.event;
        },
        onDynamicMcpResourceSamples() {
            return mcpResourceSamplesEmitter.event;
        },
        onDynamicMcpTelemetry() {
            return mcpTelemetryEmitter.event;
        },
        onAgentRuntimeRestarted(listener) {
            return processManager.onRuntimeRestarted(listener);
        },
        onAgentRuntimeLifecycle(listener: (event: LCodeAgentRuntimeLifecycleEvent) => void) {
            return processManager.onRuntimeLifecycle(listener);
        },
        async disposeWorkspace(params): Promise<void> {
            const workspaceKey = resolveWorkspaceKey(params);
            cancelWaitingWorkspaceStartup(workspaceKey);
            clearV4SubscriptionRoutes(workspaceKey);
            cuaOperationTurnTracker?.clearWorkspaceKey(workspaceKey);
            const active = activeClientsByWorkspaceKey.get(workspaceKey);
            if (active) {
                invalidateWorkspaceClient(workspaceKey, active.client);
            }
            else {
                interactionPreferenceSyncByWorkspaceKey.delete(workspaceKey);
            }
            await processManager.disposeWorkspace(params);
        },
        disposeAll(): void {
            processManager.disposeAll();
            pluginProcessManager.disposeAll();
            mcpStatusProcessManager.disposeAll();
            automationRepo.close();
            automationTaskIndexRepo.close();
            disposeLocalState();
        },
        async disposeAllAndWait(): Promise<void> {
            await Promise.all([
                processManager.disposeAllAndWait(),
                pluginProcessManager.disposeAllAndWait(),
                mcpStatusProcessManager.disposeAllAndWait(),
            ]);
            automationRepo.close();
            automationTaskIndexRepo.close();
            disposeLocalState();
        },
    };
}
