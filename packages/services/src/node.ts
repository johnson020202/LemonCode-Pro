import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createNodeProviderRuntimePathEnv, NodeModelSelectionConfigRepository, PERSONAL_PROVIDER_CONFIG_FILE_NAME } from "@lcode/provider-node";
import { getAppConfigDir as resolveAppConfigDir } from "./paths.js";
import { IWorktreeService } from "./worktree/contract.js";
import { createWorktreeService, createCheckoutCoordinator, createPublicWorktreeService } from "./worktree/node.js";
import { IRuntimeEnvironmentService } from "./runtime-environment/contract.js";
import { createRuntimeEnvironmentHost, createPublicRuntimeEnvironmentService, createWorktreeRuntimePorts, prepareBoundRuntime, createRuntimeTerminalEnvironment } from "./runtime-environment/node.js";
export { createPublicRuntimeEnvironmentService } from "./runtime-environment/node.js";
import { coordinateGitCheckoutWrites } from "./git/gitCheckoutCoordination.js";
import { createWorktreeGitPort } from "./git/worktreeGitPort.js";
export { createWorktreeService, createCheckoutCoordinator } from "./worktree/node.js";
import { buildLocalMediaPreviewUrl, isProviderProvisioningAccountCredentialKey, type ProviderProvisioningTrigger } from "@lcode/shared";
export { materializeLCodeBuiltinProviderConfig, LCODE_BUILTIN_PROVIDER_CONFIG_FILE_ENV, getPersonalProviderAutoBackupStatus, restorePersonalProviderAutoBackup, PERSONAL_PROVIDER_CONFIG_FILE_NAME } from "@lcode/provider-node";
export { createFileService } from "./file/fileService.js";
export { createGitBackupService } from "./git-backup/gitBackupService.js";
export { attributeHostProcessTree, createProcessResourceSampler, createProcessResourceTableReader, type HostResourceUsageAgent, type ProcessResourceSample, type ProcessResourceSampler } from "./process/processResourceSampler.js";
export { createMediaPreviewService } from "./media-preview/mediaPreview.js";
export type { CreateFileServiceOptions } from "./file/fileService.js";
export { defaultWorkspaceFileSearchFilter, type WorkspaceFileSearchDecision, type WorkspaceFileSearchEntry, type WorkspaceFileSearchFilter } from "./file/workspaceFileMentionFilter.js";
export { createFsFaultInjector, getProcessFsFaultInjector, maybeThrowInjectedFsFault, parseFsFaultRulesFromEnvValue, resetProcessFsFaultInjectorForTests, setFsFaultInjectorForTests, LCODE_E2E_FS_FAULTS_ALLOW_ENV, LCODE_E2E_FS_FAULTS_ENV } from "./fs/fsFaultInjection.js";
export type { FsFaultCheckInput, FsFaultHit, FsFaultInjector, FsFaultOperation, FsFaultRuleConfig, InjectedFsFaultError } from "./fs/fsFaultInjection.js";
export { setDataBaseDir, getDataBaseDir, getLCodeDataRootDir, getConversationWorkspaceDir, getAppConfigDir, getExportLogStageDir, getExportLogDir, getFeedbackRootDir, getFeedbackAttachmentDir, getFeedbackLogArchiveDir, getGitCheckpointIndexRootDir, copyDataDirectory, validateDataBaseDirTarget, LCODE_WINDOWS_APP_INSTALL_DIR_ENV } from "./paths.js";
export { createGitService } from "./git/gitService.js";
export { GitCommitMessageGenerator } from "./git/gitCommitMessageGenerator.js";
export { createGitCheckpointService } from "./git/gitCheckpointService.js";
export { createSystemService } from "./system/systemService.js";
export { listSSHConfigAliasesFromLocalConfig } from "./system/sshConfigAlias.js";
export { createTerminalService } from "./terminal/terminalService.js";
export { createSettingService, createSettingServiceWithMigrations } from "./setting/settingService.js";
export { createCredentialService } from "./credential/credentialService.js";
export { createBroadcastService } from "./broadcast/broadcastService.js";
export { createLCodeAgentService } from "./lcode-agent/lcodeAgentService.js";
export { createLCodeTaskServiceAdapter } from "./lcode-agent/lcodeTaskServiceAdapter.js";
export { createLCodeSessionService } from "./lcode-session/lcodeSessionService.js";
export { resolveDefaultLCodeAgentCommand, LCodeAgentProcessManager } from "./lcode-agent/lcodeAgentProcessManager.js";
export type { LCodeAgentCommand, LCodeAgentCommandResolver, LCodeAgentCommandResolverContext, LCodeAgentProcessManagerOptions } from "./lcode-agent/lcodeAgentProcessManager.js";
export { LCodeProtocolClient } from "./lcode-agent/lcodeProtocolClient.js";
export type { LCodeProtocolTransport } from "./lcode-agent/lcodeProtocolTransport.js";
export { LCodeStdioTransport } from "./lcode-agent/lcodeStdioTransport.js";
export { getLCodeStdioTapDevLogDir, readLCodeStdioTapDevState, setLCodeStdioTapDevEnabled } from "./lcode-agent/lcodeStdioTapDevConfig.js";
export type { LCodeStdioTapDevState } from "@lcode/shared";
export { createCuaHelperInstaller, requestHelperAccessibilityPermissionViaLaunchServices, requestHelperScreenRecordingPermissionViaLaunchServices } from "./cua-permission-broker/index.js";
export { canonicalizeCuaHelperInstallerOptions, createCanonicalCuaHelperInstaller, normalizeCuaHelperArch, normalizeCuaHelperArchs } from "./cua-permission-broker/cuaHelperInstaller.js";
export type { CuaHelperInstaller, CuaHelperInstallerOptions } from "./cua-permission-broker/index.js";
export { createFileWatcherService } from "./fileWatcher/fileWatcherService.js";
export { createOAuthService } from "./oauth/oauthService.js";
export { createOAuthProviderLogoutHandler } from "./oauth/oauthProviderLogout.js";
export { OAuthCredentialRepo } from "./oauth/repo/oauthCredentialRepo.js";
export { ensureDeviceMid } from "./device/deviceMid.js";
export type { EnsureDeviceMidOptions } from "./device/deviceMid.js";
export { createTelemetryCore, ensureTelemetryDeviceMid } from "./telemetry/telemetryCore.js";
export type { EnsureTelemetryDeviceMidOptions } from "./telemetry/telemetryCore.js";
export type { AccountRequestAuthResolver } from "./model-provider/accountProviderRequestAuthService.js";
export { createAccountProviderCredentialStore } from "./model-provider/accountProviderCredentialStore.js";
export type { AccountProviderCredentialStore, AccountProviderCredentialStoreOptions } from "./model-provider/accountProviderCredentialStore.js";
export { importLegacyPersonalProviderConfig } from "./model-provider/legacyPersonalProviderConfigImporter.js";
export { createAccountProviderConfigSource, createAccountProviderConnectionResolver, createCodingPlanFamilyAvailabilityResolver, resolveCurrentAccountAccess } from "./model-provider/accountProviderConnectionResolver.js";
export { bindAccountProviderInvalidation } from "./model-provider/accountProviderInvalidation.js";
export type { AccountProviderConfigSourceOptions, AccountProviderConnectionResolverOptions, AccountProviderConnectionSettings, AccountProviderFamilyAvailabilityInput, AccountProviderFamilyAvailabilityResolver, CodingPlanFamilyAvailabilityResolverOptions } from "./model-provider/accountProviderConnectionResolver.js";
export { createProviderConfigRuntime, ProviderConfigRuntime } from "./model-provider/providerConfigRuntime.js";
export type { ProviderConfigRuntimeOptions } from "./model-provider/providerConfigRuntime.js";
export { createProviderRuntime, createProviderRuntimeFromConfigRuntime, EmptyAccountProviderConfigSource, ProviderRuntime } from "./model-provider/providerRuntime.js";
export type { ProviderRuntimeDependencies, ProviderRuntimeOptions } from "./model-provider/providerRuntime.js";
export { createProviderProvisioningSource, listProviderProvisioningCredentialKeys, resolveCredentialFilePath, type ProviderProvisioningSource, type ProviderProvisioningSourceOptions } from "./model-provider/providerProvisioningSource.js";
export { createProviderProvisioningTarget, type ProviderProvisioningTargetOptions } from "./model-provider/providerProvisioningTarget.js";
export { createModelSelectionService, createProviderSettingsService, IModelSelectionService, IProviderSettingsService } from "./model-provider/providerFacadeServices.js";
export { createAccountRequestAuthService } from "./model-provider/accountRequestAuthService.js";
export type { IAccountRequestAuthService } from "./model-provider/accountRequestAuthService.js";
export { createAccountProviderRequestAuthService } from "./model-provider/accountProviderRequestAuthService.js";
export { resolveAccountTeamPlanRuntimeApiKey } from "./model-provider/accountProviderTeamPlanRequestKey.js";
export { createAccountProviderCredentialService } from "./model-provider/accountProviderCredentialService.js";
export { createUsageStatsService } from "./usage-stats/usageStatsService.js";
export { createStorageService } from "./storage/app/storageService.js";
export type { FsCleanerPort as StorageFsCleanerPort, RootsResolverPort as StorageRootsResolverPort, ScanRunnerPort as StorageScanRunnerPort, StorageScanProgress, StorageScanRunRequest } from "./storage/app/ports.js";
export { createFsStorageCleaner } from "./storage/adapters/fsCleaner.js";
export { createStorageRootsResolver, resolveStorageRoots } from "./storage/adapters/rootsResolver.js";
export { createFsVolumeProbe } from "./storage/adapters/volumeProbe.js";
export { runStorageScan } from "./storage/adapters/inProcessScanRunner.js";
export { createCodingPlanSubscriptionService } from "./coding-plan-subscription/codingPlanSubscriptionService.js";
export { createClientConfigService } from "./client-config/clientConfigService.js";
export { createClientScenesService } from "./client-scenes/clientScenesService.js";
export { createSkillsService } from "./skills/skillsService.js";
export { createSkillSyncService } from "./skill-sync/skillSyncService.js";
export { createMcpSyncService } from "./mcp-sync/mcpSyncService.js";
export { createPluginSyncService } from "./plugin-sync/pluginSyncService.js";
export { createPluginsService } from "./plugins/pluginsService.js";
export { createPluginManagementService } from "./plugins/pluginManagementService.js";
export { createSubagentsService } from "./subagents/subagentsService.js";
export { createCommandsService } from "./commands/commandsService.js";
export { createHooksService } from "./hooks/hooksService.js";
export { createMemoryService } from "./memory/memoryService.js";
export { createSettingsSyncService } from "./settings-sync/settingsSyncService.js";
export { createFeedbackDiagnosticArchive } from "./feedback/feedbackLogArchive.js";
export { createFeedbackService } from "./feedback/feedbackService.js";
export type { CreateFeedbackServiceOptions } from "./feedback/feedbackService.js";
export { createLocalPromptAttachmentTransferService } from "./prompt-attachment-transfer/promptAttachmentTransferService.js";
export { createLocalConversationShareArtifactSource, createRemoteConversationShareArtifactSource } from "./conversation-share/conversationShareArtifactSource.js";
export { createNodeApiClient, NodeApiClient } from "./providers/api/nodeApiClient.js";
export { createHostApiNetworkTransport, type HostApiNetworkTransport } from "./providers/api/nodeApiNetwork.js";
export { buildRuntimeProcessEnvPatch, captureLoginShellEnvSnapshot, normalizeRuntimeProcessEnv, prepareRuntimeProcessEnvPatch } from "./runtime-tools/runtimeCommandEnv.js";
export { AutomationRepo, DISPATCH_RETRY_BASE_MS, DISPATCH_RETRY_CAP_MS, DISPATCH_MAX_ATTEMPTS, CLAIM_STALE_MS, computeRetryAt } from "./session/automationRepo.js";
export { AutomationService, InvalidCronExprError } from "./session/automationService.js";
export { OffPeakTaskRepo, OFF_PEAK_CLAIM_STALE_MS } from "./session/offPeakTaskRepo.js";
export { buildTaskChangeSummary } from "./session/taskChangeSummary.js";
export { OffPeakTaskService } from "./session/offPeakTaskService.js";
export { IOffPeakTaskService } from "./session/offPeakTask.js";
export { createOffPeakServerClient, OffPeakServerError } from "./session/offPeakServerClient.js";
export { isOffPeakMockEnabled, startOffPeakMockGateway } from "./session/offPeakMockGateway.js";
export { buildOffPeakRequestAuth, createOffPeakOriginResolver, resolveOffPeakCredentials, resolveOffPeakCodingPlanSupport, resolveOffPeakMockUpstream, OffPeakCodingPlanUnavailableError, OffPeakCredentialsUnavailableError, OffPeakModelUnavailableError, OffPeakPermanentDispatchError } from "./session/offPeakRuntimeModel.js";
export { createServiceLogger } from "./logger/serviceLogger.js";
export { buildOfficialMcpAuthHeaders, createOfficialMcpAuthHeadersResolver, resolveOfficialMcpCredentials } from "./official-mcp/officialMcpCredentials.js";
export { computeAutomationNextRunAt, computeNextRunAt, computeScheduleRuleNextRunAt, isOneShotAutomation, isValidCronExpr } from "./session/automationCron.js";
import { ServiceCollection } from "./collection.js";
import { IFileService } from "./file/file.js";
import { IMediaPreviewService } from "./media-preview/mediaPreview.js";
import { IGitService } from "./git/git.js";
import { IGitCheckpointService } from "./git/gitCheckpoint.js";
import { ISystemService } from "./system/system.js";
import { ITerminalService } from "./terminal/terminal.js";
import { ISettingService } from "./setting/setting.js";
import { IOnboardingRecordService } from "./onboarding/onboardingRecord.js";
import { ICredentialService } from "./credential/credential.js";
import { IBroadcastService } from "./broadcast/broadcast.js";
import { ILCodeTaskService } from "./session/lcodeTaskService.js";
import { ILCodeAgentService } from "./lcode-agent/lcodeAgent.js";
import type { CuaOperationStateReporter } from "./lcode-agent/cuaOperationTurnTracker.js";
import { ILCodeSessionService } from "./lcode-session/lcodeSession.js";
import { createUnsupportedConversationShareService, IConversationShareService, type IConversationShareService as IConversationShareServiceType } from "./conversation-share/conversationShare.js";
import { ConversationShareService, conversationShareConnectionScopeFactory } from "./conversation-share/conversationShareService.js";
import { createLocalConversationShareArtifactSource } from "./conversation-share/conversationShareArtifactSource.js";
import { ConversationShareHttpClient } from "./conversation-share/conversationShareHttpClient.js";
import { IFileWatcherService } from "./fileWatcher/fileWatcher.js";
import { IOAuthService } from "./oauth/oauth.js";
import { IUsageStatsService } from "./usage-stats/usageStats.js";
import { ICodingPlanSubscriptionService } from "./coding-plan-subscription/codingPlanSubscription.js";
import { IClientScenesService } from "./client-scenes/clientScenes.js";
import { ISkillsService } from "./skills/skills.js";
import { ISkillSyncService } from "./skill-sync/skillSync.js";
import { IMcpSyncService } from "./mcp-sync/mcpSync.js";
import { IPluginSyncService } from "./plugin-sync/pluginSync.js";
import { IPluginsService } from "./plugins/plugins.js";
import { IPluginManagementService } from "./plugins/pluginManagement.js";
import { ISubagentsService } from "./subagents/subagents.js";
import { ICommandsService } from "./commands/commands.js";
import { IHooksService } from "./hooks/hooks.js";
import { IMemoryService } from "./memory/memory.js";
import { ISettingsSyncService } from "./settings-sync/settingsSync.js";
import { IFeedbackService } from "./feedback/feedback.js";
import { IPromptAttachmentTransferService } from "./prompt-attachment-transfer/promptAttachmentTransfer.js";
import { createFileService } from "./file/fileService.js";
import { createMediaPreviewService } from "./media-preview/mediaPreview.js";
import type { WorkspaceFileSearchFilter } from "./file/workspaceFileMentionFilter.js";
import { createGitService } from "./git/gitService.js";
import { GitCommitMessageGenerator } from "./git/gitCommitMessageGenerator.js";
import { createGitCheckpointService } from "./git/gitCheckpointService.js";
import { IGitBackupService } from "./git-backup/gitBackup.js";
import { createGitBackupService } from "./git-backup/gitBackupService.js";
import { createSystemService } from "./system/systemService.js";
import { createTerminalService, createPublicTerminalService } from "./terminal/terminalService.js";
import { createSettingServiceWithMigrations } from "./setting/settingService.js";
import { createOnboardingRecordService } from "./onboarding/onboardingRecordService.js";
import { createLegacyTeamOrganizationResolver } from "./model-provider/legacyTeamOrganizationResolver.js";
import { createObservableSettingService } from "./setting/observableSettingService.js";
import { createCredentialService } from "./credential/credentialService.js";
import { createBroadcastService } from "./broadcast/broadcastService.js";
import { createLCodeAgentService } from "./lcode-agent/lcodeAgentService.js";
import type { LCodeAgentCommandResolver } from "./lcode-agent/lcodeAgentProcessManager.js";
import { buildAgentTelemetrySpawnEnv } from "./lcode-agent/agentTelemetryEnv.js";
import { resolveLCodeAgentPresentationSurface } from "./lcode-agent/lcodeAgentPresentationSurface.js";
import { createLCodeTaskServiceAdapter } from "./lcode-agent/lcodeTaskServiceAdapter.js";
import { createLCodeSessionService } from "./lcode-session/lcodeSessionService.js";
import { createLCodeTaskIndexSyncer } from "./lcode-agent/lcodeTaskIndexSyncer.js";
import { IWindowControllerService } from "./window-controller/windowController.js";
import { createLocalWindowControllerService } from "./window-controller/createLocalWindowControllerService.js";
import { TaskIndexRepo } from "./session/taskIndexRepo.js";
import type { SessionMessageSendRequested } from "#src/session/sessionMailbox.js";
import { createFileWatcherService } from "./fileWatcher/fileWatcherService.js";
import { createOAuthService } from "./oauth/oauthService.js";
import { isCurrentOAuthCredentialRequest } from "#src/oauth/oauthUnauthorizedRequest.js";
import { createOAuthProviderLogoutHandler } from "./oauth/oauthProviderLogout.js";
import { OAuthCredentialRepo } from "./oauth/repo/oauthCredentialRepo.js";
import { readLegacyLCodeConfigProviders } from "./model-provider/legacyLCodeConfigProviderReader.js";
import { resolveAccountTeamPlanRuntimeApiKey } from "./model-provider/accountProviderTeamPlanRequestKey.js";
import { createAccountProviderCredentialStore } from "./model-provider/accountProviderCredentialStore.js";
import { createAccountProviderCredentialService } from "./model-provider/accountProviderCredentialService.js";
import { createAccountProviderRequestAuthService } from "./model-provider/accountProviderRequestAuthService.js";
import { createAccountProviderConfigSource, createCodingPlanFamilyAvailabilityResolver, resolveCurrentAccountAccess } from "./model-provider/accountProviderConnectionResolver.js";
import { bindAccountProviderInvalidation } from "./model-provider/accountProviderInvalidation.js";
import { AccountProviderApiClient } from "./model-provider/accountProviderApiClient.js";
import { AccountProviderApiKeyResolver } from "./model-provider/accountProviderApiKeyResolver.js";
import { createProviderConfigRuntime } from "./model-provider/providerConfigRuntime.js";
import { fetchLCodeBuiltinRemoteRelease } from "./model-provider/lcodeBuiltinRemoteConfig.js";
import { createProviderRuntimeFromConfigRuntime, type ProviderRuntime } from "./model-provider/providerRuntime.js";
import { IModelSelectionService, IProviderSettingsService } from "./model-provider/providerFacadeServices.js";
import { createProviderSettingsConnectivityTester } from "./model-provider/providerSettingsConnectivity.js";
import { createProviderProvisioningSource, listProviderProvisioningCredentialKeys, PROVIDER_PROVISIONING_OAUTH_CREDENTIAL_KEYS, resolveCredentialFilePath, type ProviderProvisioningSource } from "./model-provider/providerProvisioningSource.js";
import { createProviderProvisioningTarget } from "./model-provider/providerProvisioningTarget.js";
import { IProviderProvisioningTargetService } from "./model-provider/providerProvisioning.js";
import { buildOffPeakModelSelectionView } from "./model-provider/offPeakModelSelectionView.js";
import { resolveClientConfigPlatform } from "./runtime-tools/clientPlatform.js";
import { createAccountRequestAuthService, type IAccountRequestAuthService } from "./model-provider/accountRequestAuthService.js";
import { createUsageStatsService } from "./usage-stats/usageStatsService.js";
import { createCodingPlanSubscriptionService } from "./coding-plan-subscription/codingPlanSubscriptionService.js";
import { createClientConfigService } from "./client-config/clientConfigService.js";
import { IClientConfigService } from "./client-config/clientConfig.js";
import { createClientScenesService } from "./client-scenes/clientScenesService.js";
import { createSkillsService } from "./skills/skillsService.js";
import { createSkillSyncService } from "./skill-sync/skillSyncService.js";
import { createMcpSyncService } from "./mcp-sync/mcpSyncService.js";
import { createPluginSyncService } from "./plugin-sync/pluginSyncService.js";
import { createPluginsService } from "./plugins/pluginsService.js";
import { createPluginManagementService } from "./plugins/pluginManagementService.js";
import { createSubagentsService } from "./subagents/subagentsService.js";
import { createCommandsService } from "./commands/commandsService.js";
import { createHooksService } from "./hooks/hooksService.js";
import { createMemoryService } from "./memory/memoryService.js";
import { createSettingsSyncService } from "./settings-sync/settingsSyncService.js";
import { createFeedbackService, type CreateFeedbackServiceOptions } from "./feedback/feedbackService.js";
import { createLocalPromptAttachmentTransferService } from "./prompt-attachment-transfer/promptAttachmentTransferService.js";
import { createNodeApiClient } from "./providers/api/nodeApiClient.js";
import { createHostApiNetworkTransport, type HostApiNetworkTransport } from "./providers/api/nodeApiNetwork.js";
import type { RuntimeProcessLifecycleReporter, RuntimeTaskReporter } from "#src/process/runtimeProcessLifecycle.js";
import { initializeRuntimeProcessEnv } from "./runtime-tools/runtimeCommandEnv.js";
import { buildAgentEndpointOriginEnv, buildAgentRuntimeEnv } from "./runtime-tools/agentProxyEnv.js";
import { ensureAppCaCert } from "./runtime-tools/appCaCert.js";
import { createServiceLogger, type ServiceLogger } from "#src/logger/serviceLogger.js";
import { IOffPeakTaskService } from "./session/offPeakTask.js";
import { OffPeakTaskService } from "./session/offPeakTaskService.js";
import { OffPeakTaskRepo } from "./session/offPeakTaskRepo.js";
import { createOffPeakServerClient } from "./session/offPeakServerClient.js";
import { buildOffPeakRequestAuth, createOffPeakOriginResolver, resolveOffPeakCredentials, resolveOffPeakCodingPlanSupport, resolveOffPeakMockUpstream } from "./session/offPeakRuntimeModel.js";
import { createOfficialMcpAuthHeadersResolver, resolveOfficialMcpCredentials } from "./official-mcp/officialMcpCredentials.js";
import { createOfficialMcpTrustedOriginRegistry, findLocalProjectForWorkspace, OFFICIAL_MCP_DEV_TRUSTED_ORIGINS_ENV } from "@lcode/shared";
import { BROKER_GENERATION_ENV, BROKER_SOCKET_ENV, BROKER_UNAVAILABLE_ENV, clearCuaProductHelperAgentEnvUnavailable, createCuaPipSessionService, createCuaProductMcpServerResolver, createProductCuaHelperHost, CuaHelperLifecycleManager, CuaProductHelperWorkspaceRegistry, hasCuaProductHelperAgentEnvUnavailable, ICuaPermissionService, ICuaPipSessionService, isCuaHelperError, isOfficialCuaPluginEnabledForWorkspace, isPotentialLCodeCuaAgentMcpServer, isScreenCaptureProbeSuccess, markCuaProductHelperAgentEnvUnavailable, queryHelperScreenRecordingPreflightViaLaunchServices, reapOrphanedHelpers, shouldRunCuaScreenCaptureProbe, waitForCuaHelperStartup, type CuaHelperHost, type CuaHelperTransportHandle, type CuaHelperTransportRestartOptions, type CuaHelperTransportRestartResult, type ManagedCuaProductHelperHost, type CuaProductMcpServerResolver, type CuaProductMcpServerResolverContext, type CuaPermissionRestartOptions, type CuaPermissionRestartResult, type CuaPermissionStatusQueryOptions, type CuaPermissionStatusResult } from "#src/cua-permission-broker/index.js";
import { resolveCuaNodeRuntime, WindowsCuaDevRuntimeResolutionError, type CuaNodeRuntime, type WindowsCuaRuntime } from "#src/cua-permission-broker/windowsCuaDevRuntime.js";
import { createCanonicalCuaHelperInstaller } from "./cua-permission-broker/cuaHelperInstaller.js";
import { WindowsCuaHelperHost } from "#src/cua-permission-broker/windowsCuaDevHelperHost.js";
import { HELPER_APP_NAME } from "@lcode/lcode-cua/broker/helperConstants";
import { DEFAULT_LCODE_MODEL_CONTEXT_BUDGET_STRATEGY, resolveSafeEndpointHostname, LCODE_JWT_INVALID_BROADCAST_CHANNEL, formatLogPrefix, isCredentialDecryptError, isStartPlanModelProviderId, OFF_PEAK_PROVIDER_IDS, BIGMODEL_PROVIDER_ID, type ProviderFamilyDomain, type ServiceAuthorityMode, resolveRuntimeLCodeEndpointOrigin, type BrowserBackendDescriptor, type BrowserClientMode, type BrowserCommand, isLCodeCuaMcpCommand, isLCodeCuaMcpPackageArg, isLCodeCuaInternalFeatureEnabled, LCODE_CUA_PRODUCT_HELPER_ENV_KEY, LCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY, type LCodeAutomation, type LCodeAutomationRun, getCapturedLCodeAgentTelemetryEnv, LCODE_DESKTOP_CONTEXT_PROMPT_ENABLED_ENV, ZAI_PROVIDER_ID, lcodeAccountAccessSchema, lcodeProviderAccountAccessSchema, LCODE_VERSION, buildRuntimeLCodeApiUrl } from "@lcode/shared";
export { ConversationShareService, ConversationShareHttpClient, conversationShareConnectionScopeFactory };
interface ServiceWithDisposeAll { disposeAll: () => void; }
interface ServiceWithDisposeAllAndWait { disposeAllAndWait: () => Promise<void>; }
const CUA_PRODUCT_HELPER_AGENT_ENV_RETRY_MS = 30000;
const CUA_HELPER_HEALTH_TIMEOUT_MS = 30000;
const CUA_PRODUCT_HELPER_SPAWN_READY_DEADLINE_MS = 1000;
type DefaultCuaProductHelper = { host: ManagedCuaProductHelperHost; macPermissionHost?: CuaHelperHost; resolver: CuaProductMcpServerResolver; };
type ManagedDefaultCuaProductHelper = { helper: DefaultCuaProductHelper; seedContext?: CuaProductMcpServerResolverContext; };
const cuaProductHelperAgentEnvRetryAt = new WeakMap<Pick<CuaHelperHost, "start">, number>();
const cuaProductHelperTrackedStart = new WeakMap<Pick<CuaHelperHost, "start">, Promise<unknown>>();
const cuaProductHelperReservedSpawns = new WeakSet<Pick<CuaHelperHost, "start">>();
const cuaProductHelperTransportSpawns = new WeakSet<Pick<CuaHelperHost, "start">>();
function trackCuaProductHelperStartup(host: Pick<CuaHelperHost, "start">, startup: Promise<unknown>): void {
    if (cuaProductHelperTrackedStart.get(host) === startup)
        return;
    cuaProductHelperTrackedStart.set(host, startup);
    void startup.then(() => {
        cuaProductHelperAgentEnvRetryAt.delete(host);
        cuaProductHelperReservedSpawns.delete(host);
        cuaProductHelperTransportSpawns.delete(host);
        if (cuaProductHelperTrackedStart.get(host) === startup) {
            cuaProductHelperTrackedStart.delete(host);
        }
    }, () => {
        cuaProductHelperAgentEnvRetryAt.set(host, Date.now() + CUA_PRODUCT_HELPER_AGENT_ENV_RETRY_MS);
        if (cuaProductHelperReservedSpawns.delete(host)) {
            markCuaProductHelperAgentEnvUnavailable(host);
        }
        if (cuaProductHelperTransportSpawns.delete(host)) {
            markCuaProductHelperAgentEnvUnavailable(host);
        }
        if (cuaProductHelperTrackedStart.get(host) === startup) {
            cuaProductHelperTrackedStart.delete(host);
        }
    });
}
function hasDisposeAll(instance: unknown): instance is ServiceWithDisposeAll {
    return (typeof instance === "object" &&
        instance !== null &&
        "disposeAll" in instance &&
        typeof (instance as { disposeAll?: unknown; }).disposeAll === "function");
}
function hasDisposeAllAndWait(instance: unknown): instance is ServiceWithDisposeAllAndWait {
    return (typeof instance === "object" &&
        instance !== null &&
        typeof (instance as { disposeAllAndWait?: unknown; }).disposeAllAndWait === "function");
}
interface ManagedCuaHelperHostDispose { stop(): Promise<void>; }
const managedCuaHelperHosts = new WeakMap<ServiceCollection, ManagedCuaHelperHostDispose>();
const providerRuntimes = new WeakMap<ServiceCollection, ProviderRuntime>();
const providerProvisioningSources = new WeakMap<ServiceCollection, ProviderProvisioningSource>();
const providerProvisioningTriggerDisposers = new WeakMap<ServiceCollection, readonly (() => void)[]>();
const sharedSqliteRepos = new WeakMap<ServiceCollection, ReadonlyArray<{ close(): void; }>>();
const accountRequestAuthServices = new WeakMap<ServiceCollection, IAccountRequestAuthService>();
export type OffPeakRequestAuthBuilder = (ticketId: string) => Promise<{ apiKey: string; headers: Record<string, string>; }>;
const offPeakRequestAuthBuilders = new WeakMap<ServiceCollection, OffPeakRequestAuthBuilder>();
export function getAccountRequestAuthService(services: ServiceCollection): IAccountRequestAuthService | undefined {
    return accountRequestAuthServices.get(services);
}
export function getProviderProvisioningSource(services: ServiceCollection): ProviderProvisioningSource | undefined {
    return providerProvisioningSources.get(services);
}
export function getOffPeakRequestAuthBuilder(services: ServiceCollection): OffPeakRequestAuthBuilder | undefined {
    return offPeakRequestAuthBuilders.get(services);
}
const managedHostApiNetworkTransports = new WeakMap<ServiceCollection, HostApiNetworkTransport>();
const managedGitBackupDisposers = new WeakMap<ServiceCollection, () => void>();
const managedRuntimeEnvironmentDisposers = new WeakMap<ServiceCollection, () => Promise<void>>();
const managedTerminalOwners = new WeakMap<ServiceCollection, ReturnType<typeof createTerminalService>>();
export function registerManagedCuaHelperHostForDispose(services: ServiceCollection, host: ManagedCuaHelperHostDispose): void {
    managedCuaHelperHosts.set(services, host);
}
export function registerHostApiNetworkTransportForDispose(services: ServiceCollection, transport: HostApiNetworkTransport): void {
    managedHostApiNetworkTransports.set(services, transport);
}
export function shouldEnableDefaultCuaProductHelper(options: { platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv; } = {}): boolean {
    const env = options.env ?? process.env;
    const explicit = env[LCODE_CUA_PRODUCT_HELPER_ENV_KEY]?.trim().toLowerCase();
    if (explicit === "0" || explicit === "false" || explicit === "off")
        return false;
    const platform = options.platform ?? process.platform;
    return platform === "darwin" || platform === "linux" || platform === "win32";
}
export function shouldCreateDefaultCuaProductHelper(opts: {
    serviceAuthorityMode?: ServiceAuthorityMode;
    hasRemoteWorkspaceIdentity?: boolean;
    hasInjectedResolver: boolean;
    hasBuiltInCuaPlugin: boolean;
}): boolean {
    return (opts.hasBuiltInCuaPlugin &&
        opts.serviceAuthorityMode === "desktop-local" &&
        !opts.hasRemoteWorkspaceIdentity &&
        !opts.hasInjectedResolver);
}
export function shouldUseCuaPermissionService(opts: { platform?: NodeJS.Platform; cuaEnabled: boolean; }): boolean {
    return (opts.platform ?? process.platform) === "darwin" && opts.cuaEnabled;
}
export function shouldRetainDefaultCuaProductHelper(): boolean {
    return true;
}
export function shouldEnableCuaOperationStateReporter(opts: { serviceAuthorityMode?: ServiceAuthorityMode; hasReporter: boolean; }): boolean {
    return opts.hasReporter && opts.serviceAuthorityMode === "desktop-local";
}
export async function runCuaScreenCaptureReadinessProbe(host: Pick<CuaHelperHost, "queryScreenCaptureProbe">, screenRecording: "granted" | "denied" | "unknown", queryOptions?: CuaPermissionStatusQueryOptions): Promise<boolean> {
    if (!shouldRunCuaScreenCaptureProbe(screenRecording, queryOptions)) {
        return false;
    }
    try {
        return isScreenCaptureProbeSuccess(await host.queryScreenCaptureProbe());
    }
    catch {
        return false;
    }
}
export async function resolveCuaScreenRecordingState(host: Pick<CuaHelperHost, "queryScreenRecordingPreflight">, reported: "granted" | "denied" | "unknown"): Promise<"granted" | "denied" | "unknown"> {
    if (reported === "unknown")
        return reported;
    try {
        return (await host.queryScreenRecordingPreflight()) ?? reported;
    }
    catch {
        return reported;
    }
}
export function createDynamicCuaProductMcpServerResolver(options: {
    isPluginEnabled: (context?: CuaProductMcpServerResolverContext) => boolean;
    getResolver: (context?: CuaProductMcpServerResolverContext) => CuaProductMcpServerResolver | undefined | Promise<CuaProductMcpServerResolver | undefined>;
    isResolverCurrent?: (resolver: CuaProductMcpServerResolver, context?: CuaProductMcpServerResolverContext) => boolean;
}): CuaProductMcpServerResolver {
    return {
        async resolveMcpServers(servers, context) {
            if (!options.isPluginEnabled(context))
                return servers;
            const resolver = await options.getResolver(context);
            if (!resolver)
                return servers;
            const resolved = await resolver.resolveMcpServers(servers, context);
            return options.isResolverCurrent?.(resolver, context) === false
                ? servers?.filter((server) => !isPotentialLCodeCuaAgentMcpServer(server))
                : resolved;
        },
        async restart() {
            const resolver = await options.getResolver();
            if (!resolver) {
                throw new Error("LCode Computer Use is not enabled (plugin off or not product mode).");
            }
            await resolver.restart();
        },
        async restartAfterPermissionGrant(onboardingSessionId) {
            const resolver = await options.getResolver();
            if (!resolver) {
                throw new Error("LCode Computer Use is not enabled (plugin off or not product mode).");
            }
            await resolver.restartAfterPermissionGrant(onboardingSessionId);
        },
    };
}
let orphanHelperReaperHasRun = false;
type CreateDefaultCuaProductHelperOptions = {
    hasActiveTurn?: () => boolean;
    platform?: NodeJS.Platform;
    env?: NodeJS.ProcessEnv;
    resourcesPath?: string;
    arch?: NodeJS.Architecture;
    electronVersion?: string;
    resolveNodeRuntime?: () => Promise<CuaNodeRuntime>;
    resolveWindowsRuntime?: () => Promise<WindowsCuaRuntime>;
    createMacHost?: () => CuaHelperHost;
    createNodeHost?: (runtime: CuaNodeRuntime) => ManagedCuaProductHelperHost;
    createWindowsHost?: (runtime: WindowsCuaRuntime) => ManagedCuaProductHelperHost;
};
export function createCuaNodeHelperHost(options: {
    resolveRuntime: () => Promise<WindowsCuaRuntime>;
    createHost: (runtime: WindowsCuaRuntime) => ManagedCuaProductHelperHost;
    logger?: ServiceLogger;
}): ManagedCuaProductHelperHost {
    let host: ManagedCuaProductHelperHost | undefined;
    let resolving: Promise<ManagedCuaProductHelperHost> | undefined;
    let stopped = false;
    let lifecycleEpoch = 0;
    let stopDrain: Promise<void> | undefined;
    const logResolutionFailure = (error: unknown): void => {
        if (!options.logger)
            return;
        const resolutionError = error instanceof WindowsCuaDevRuntimeResolutionError ? error : undefined;
        const artifact = resolutionError?.artifact;
        options.logger.error(undefined, "CUA Node Helper runtime resolution failed", {
            reason: resolutionError?.reason ?? "unknown",
            ...(artifact ? { artifact } : {}),
            errorName: error instanceof Error ? error.name : typeof error,
            message: error instanceof Error ? error.message : String(error),
        });
    };
    const assertActive = (epoch: number): void => {
        if (stopped || epoch !== lifecycleEpoch) {
            throw new Error("Computer Use Helper startup stopped");
        }
    };
    const getHost = async (epoch: number): Promise<ManagedCuaProductHelperHost> => {
        assertActive(epoch);
        if (host)
            return host;
        resolving ??= options
            .resolveRuntime()
            .catch((error: unknown) => {
            logResolutionFailure(error);
            throw error;
        })
            .then((runtime) => {
            assertActive(epoch);
            const nextHost = options.createHost(runtime);
            assertActive(epoch);
            host = nextHost;
            return nextHost;
        });
        const resolvedHost = await resolving;
        assertActive(epoch);
        return resolvedHost;
    };
    const withActiveHost = async <T>(operation: (activeHost: ManagedCuaProductHelperHost) => Promise<T>): Promise<T> => {
        const epoch = lifecycleEpoch;
        const activeHost = await getHost(epoch);
        assertActive(epoch);
        return operation(activeHost);
    };
    return {
        get running() {
            return host?.running ?? false;
        },
        get socketPath() {
            return host?.socketPath ?? null;
        },
        get pipSocketPath() {
            return host?.pipSocketPath ?? null;
        },
        get pluginAuthority() {
            return host?.pluginAuthority ?? null;
        },
        get generation() {
            return host?.generation;
        },
        async start() {
            return withActiveHost((activeHost) => activeHost.start());
        },
        async checkHealth(timeoutMs?: number) {
            return withActiveHost((activeHost) => activeHost.checkHealth(timeoutMs));
        },
        async waitForTransport(timeoutMs?: number) {
            return withActiveHost((activeHost) => {
                if (!activeHost.waitForTransport) {
                    return activeHost.start().then((handle) => ({
                        socketPath: handle.socketPath,
                        pipSocketPath: handle.pipSocketPath,
                        pluginAuthority: handle.pluginAuthority,
                        generation: handle.generation,
                    }));
                }
                return activeHost.waitForTransport(timeoutMs);
            });
        },
        async restart() {
            return withActiveHost((activeHost) => activeHost.restart());
        },
        async restartAfterCurrentStart() {
            return withActiveHost((activeHost) => activeHost.restartAfterCurrentStart());
        },
        async restartAfterCurrentStartPreservingTransport(restartOptions?: CuaHelperTransportRestartOptions): Promise<CuaHelperTransportRestartResult> {
            return withActiveHost((activeHost) => {
                if (activeHost.restartAfterCurrentStartPreservingTransport) {
                    return activeHost.restartAfterCurrentStartPreservingTransport(restartOptions);
                }
                restartOptions?.beforeFreshStart?.();
                return activeHost.restartAfterCurrentStart().then((handle) => ({ handle, reused: false }));
            });
        },
        async stop() {
            if (stopDrain)
                return stopDrain;
            stopped = true;
            lifecycleEpoch += 1;
            const pendingResolution = resolving;
            stopDrain = (async () => {
                await pendingResolution?.catch(() => undefined);
                await host?.stop();
            })();
            return stopDrain;
        },
    };
}
export function createWindowsCuaHelperHost(options: Parameters<typeof createCuaNodeHelperHost>[0]): ManagedCuaProductHelperHost {
    return createCuaNodeHelperHost(options);
}
export function createDefaultCuaProductHelper(options: CreateDefaultCuaProductHelperOptions): DefaultCuaProductHelper | undefined {
    const platform = options.platform ?? process.platform;
    const env = options.env ?? process.env;
    if (!shouldEnableDefaultCuaProductHelper({ platform, env })) {
        return undefined;
    }
    const logger = createServiceLogger("cua-product-helper");
    if (platform === "darwin" && !orphanHelperReaperHasRun) {
        orphanHelperReaperHasRun = true;
        reapOrphanedHelpers({ logger, env });
    }
    let macPermissionHost: CuaHelperHost | undefined;
    let host: ManagedCuaProductHelperHost;
    if (platform === "darwin") {
        const bundledHelperAppPath = resolveBundledCuaHelperAppPath();
        if (!bundledHelperAppPath) {
            logger.error(undefined, "CUA product Helper is unavailable: packaged Resources path was not resolved");
            return undefined;
        }
        macPermissionHost =
            options.createMacHost?.() ??
                createProductCuaHelperHost({
                    logger,
                    env,
                    helperInstaller: createCanonicalCuaHelperInstaller({ logger, env, bundledAppPath: bundledHelperAppPath, }),
                    bundledHelperAppPath,
                    healthTimeoutMs: CUA_HELPER_HEALTH_TIMEOUT_MS,
                    queryScreenRecordingPreflight: queryHelperScreenRecordingPreflightViaLaunchServices,
                });
        host = macPermissionHost;
    }
    else {
        host = createCuaNodeHelperHost({
            resolveRuntime: options.resolveNodeRuntime ??
                (platform === "win32" ? options.resolveWindowsRuntime : undefined) ??
                (() => resolveCuaNodeRuntime({
                    platform,
                    env,
                    resourcesPath: options.resourcesPath,
                    arch: options.arch,
                    electronVersion: options.electronVersion,
                })),
            createHost: options.createNodeHost ??
                (platform === "win32" ? options.createWindowsHost : undefined) ??
                ((runtime) => new WindowsCuaHelperHost({ runtime, logger, })),
            logger,
        });
    }
    const resolver = createCuaProductMcpServerResolver(host, { hasActiveTurn: options.hasActiveTurn, });
    return { host, ...(macPermissionHost ? { macPermissionHost } : {}), resolver, };
}
export const LCODE_CUA_BUNDLED_HELPER_APP_PATH_ENV = "LCODE_CUA_BUNDLED_HELPER_APP_PATH";
export function resolveBundledCuaHelperAppPath(env: NodeJS.ProcessEnv = process.env): string | undefined {
    const injectedPath = env[LCODE_CUA_BUNDLED_HELPER_APP_PATH_ENV]?.trim();
    if (injectedPath) {
        return injectedPath;
    }
    const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string; }).resourcesPath?.trim();
    return resourcesPath ? join(resourcesPath, "cua-helper", HELPER_APP_NAME) : undefined;
}
export { isOfficialCuaPluginEnabledForWorkspace };
export function hasGlobalCliLCodeCuaServer(env: NodeJS.ProcessEnv = process.env): boolean {
    const home = env.HOME?.trim() || homedir();
    const configPath = join(home, ".lcode", "cli", "config.json");
    let parsed: unknown;
    try {
        parsed = JSON.parse(readFileSync(configPath, "utf8"));
    }
    catch {
        return false;
    }
    if (!isRecord(parsed))
        return false;
    if (isRecord(parsed.features) && parsed.features.mcp === false)
        return false;
    if (!isRecord(parsed.mcp) || !isRecord(parsed.mcp.servers))
        return false;
    return Object.entries(parsed.mcp.servers).some(([name, config]) => isGlobalCliLCodeCuaServer(name, config));
}
function isGlobalCliLCodeCuaServer(name: string, config: unknown): boolean {
    if (!isRecord(config))
        return false;
    if (config.enabled === false)
        return false;
    if (typeof config.type === "string" && config.type !== "stdio")
        return false;
    if (name === "computer-use")
        return true;
    if (typeof config.command === "string" && isLCodeCuaMcpCommand(config.command)) {
        return true;
    }
    return (Array.isArray(config.args) &&
        config.args.some((arg) => typeof arg === "string" && isLCodeCuaMcpPackageArg(arg)));
}
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function buildCuaBrokerCredentialEnv(transport: Pick<CuaHelperTransportHandle, "socketPath" | "pluginAuthority" | "generation">): Record<string, string> {
    return {
        [BROKER_SOCKET_ENV]: transport.socketPath,
        [LCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY]: transport.pluginAuthority,
        [BROKER_GENERATION_ENV]: String(transport.generation ?? 0),
    };
}
export async function buildCuaProductHelperAgentEnv(host: (Pick<CuaHelperHost, "start"> & Partial<Pick<CuaHelperHost, "running" | "checkHealth" | "reservedTransport"> & { waitForTransport(timeoutMs?: number): Promise<CuaHelperTransportHandle>; }>) | undefined, logger = createServiceLogger("cua-product-helper")): Promise<Record<string, string>> {
    if (!host)
        return {};
    if (hasCuaProductHelperAgentEnvUnavailable(host)) {
        if (host.running && host.checkHealth) {
            try {
                await host.checkHealth(CUA_PRODUCT_HELPER_SPAWN_READY_DEADLINE_MS);
                clearCuaProductHelperAgentEnvUnavailable(host);
            }
            catch {
            }
        }
        if (hasCuaProductHelperAgentEnvUnavailable(host)) {
            return { [BROKER_UNAVAILABLE_ENV]: "broker_unavailable: recovered Helper credentials are waiting for a future spawn", };
        }
    }
    const retryAt = cuaProductHelperAgentEnvRetryAt.get(host);
    try {
        if (host.running && host.checkHealth) {
            await host.checkHealth(1000);
            cuaProductHelperAgentEnvRetryAt.delete(host);
            if (hasCuaProductHelperAgentEnvUnavailable(host)) {
                return { [BROKER_UNAVAILABLE_ENV]: "broker_unavailable: recovered Helper credentials are waiting for a future spawn", };
            }
        }
        else if (retryAt && Date.now() < retryAt) {
            return { [BROKER_UNAVAILABLE_ENV]: "broker_unavailable: helper startup retry is deferred", };
        }
        const startup = host.start();
        trackCuaProductHelperStartup(host, startup);
        if (host.waitForTransport) {
            const transport = await waitForCuaHelperStartup(host.waitForTransport(CUA_PRODUCT_HELPER_SPAWN_READY_DEADLINE_MS), CUA_PRODUCT_HELPER_SPAWN_READY_DEADLINE_MS);
            if (hasCuaProductHelperAgentEnvUnavailable(host)) {
                return { [BROKER_UNAVAILABLE_ENV]: "broker_unavailable: recovered Helper credentials are waiting for a future spawn", };
            }
            cuaProductHelperTransportSpawns.add(host);
            cuaProductHelperAgentEnvRetryAt.delete(host);
            return buildCuaBrokerCredentialEnv(transport);
        }
        const reserved = host.reservedTransport;
        if (reserved && !hasCuaProductHelperAgentEnvUnavailable(host)) {
            cuaProductHelperReservedSpawns.add(host);
            cuaProductHelperAgentEnvRetryAt.delete(host);
            return buildCuaBrokerCredentialEnv(reserved);
        }
        const handle = await waitForCuaHelperStartup(startup, CUA_PRODUCT_HELPER_SPAWN_READY_DEADLINE_MS);
        if (hasCuaProductHelperAgentEnvUnavailable(host)) {
            return { [BROKER_UNAVAILABLE_ENV]: "broker_unavailable: recovered Helper credentials are waiting for a future spawn", };
        }
        cuaProductHelperAgentEnvRetryAt.delete(host);
        return buildCuaBrokerCredentialEnv(handle);
    }
    catch (error) {
        const isCallerTimeout = isCuaHelperError(error) && error.code === "caller_timeout";
        if (isCallerTimeout) {
            const reserved = host.reservedTransport;
            if (reserved && !hasCuaProductHelperAgentEnvUnavailable(host)) {
                cuaProductHelperReservedSpawns.add(host);
                cuaProductHelperAgentEnvRetryAt.delete(host);
                return buildCuaBrokerCredentialEnv(reserved);
            }
        }
        markCuaProductHelperAgentEnvUnavailable(host);
        if (!isCallerTimeout) {
            cuaProductHelperAgentEnvRetryAt.set(host, Date.now() + CUA_PRODUCT_HELPER_AGENT_ENV_RETRY_MS);
        }
        logger.warn(undefined, `Computer Use Helper broker_unavailable; disabling workspace lcode-cua MCP server for this agent spawn (${cuaHelperStartErrorDetail(error)})`);
        return {
            [BROKER_UNAVAILABLE_ENV]: isCallerTimeout
                ?
                    "broker_unavailable: helper broker warming up"
                : `broker_unavailable: ${cuaHelperStartErrorDetail(error)}`,
        };
    }
}
function cuaHelperStartErrorDetail(error: unknown): string {
    return isCuaHelperError(error)
        ? `${error.code}: ${error.message}`
        : error instanceof Error
            ? error.message
            : String(error);
}
export function createLocalServices(options: {
    removeWorktreeDirectory?: (path: string) => Promise<void>;
    parentPort?: Parameters<typeof createBroadcastService>[0];
    settingService?: ISettingService;
    prepareLegacyAccountConnections?: ReturnType<typeof createSettingServiceWithMigrations>["prepareLegacyAccountConnections"];
    hostApiNetworkTransport?: HostApiNetworkTransport;
    authorizeLocalMediaPreviewPath?: (path: string) => Promise<string>;
    feedback?: Partial<Omit<CreateFeedbackServiceOptions, "apiClient" | "credentialService" | "oauthService">>;
    processLifecycleReporter?: RuntimeProcessLifecycleReporter;
    taskRuntimeReporter?: RuntimeTaskReporter;
    workspaceFileSearchFilter?: WorkspaceFileSearchFilter;
    forwardSessionMessageSendRequested?: (request: SessionMessageSendRequested) => Promise<void> | void;
    onAutomationManualRunRequested?: (params: { automation: LCodeAutomation; run: LCodeAutomationRun; }) => Promise<void>;
    onOffPeakSchedulerWakeRequested?: () => void;
    lcodeAgentCommandResolver?: LCodeAgentCommandResolver;
    runtimeProcessEnvPatch?: Record<string, string>;
    lcodeAgentSpawnFallbackCwd?: string;
    remoteAgentNetwork?: { httpProxy?: string; noProxy?: string; };
    lcodeBuiltinProviderConfigFilePath: string;
    providerProvisioningTargetEnabled?: boolean;
    onProviderProvisioningSourceChanged?: (trigger: Exclude<ProviderProvisioningTrigger, "environment-online">) => void;
    serviceAuthorityMode?: ServiceAuthorityMode;
    cuaProductMcpServerResolver?: CuaProductMcpServerResolver;
    agentRuntimeContext?: { getDeviceMid?: () => string | undefined; runtimeSurface?: "desktop_local_host" | "remote_workspace_host"; };
    browserControlExecutor?: {
        list(input: {
            requestId: string;
            sessionId: string;
            turnId?: string;
            workspaceKey: string;
            workspacePath: string;
            workspaceIdentity?: string;
            remoteSessionId?: string;
            clientMode: BrowserClientMode;
            sessionContext: "live" | "cached";
        }): Promise<BrowserBackendDescriptor[]>;
        execute(input: {
            requestId: string;
            browserId?: string;
            browserGeneration?: number;
            sessionId: string;
            turnId?: string;
            workspaceKey: string;
            workspacePath: string;
            workspaceIdentity?: string;
            remoteSessionId?: string;
            clientMode: BrowserClientMode;
            sessionContext: "live" | "cached";
            command: BrowserCommand;
        }): Promise<{ ok: boolean; [k: string]: unknown; }>;
    };
    cuaOperationStateReporter?: CuaOperationStateReporter;
}): ServiceCollection {
    const isDesktopAttachedRemote = options?.serviceAuthorityMode === "desktop-attached-remote";
    initializeRuntimeProcessEnv(options?.runtimeProcessEnvPatch);
    const desktopContextPromptEnabledRaw = process.env[LCODE_DESKTOP_CONTEXT_PROMPT_ENABLED_ENV]?.trim();
    const desktopContextPromptEnabled = desktopContextPromptEnabledRaw === "1"
        ? true
        : desktopContextPromptEnabledRaw === "0"
            ? false
            : undefined;
    try {
        ensureAppCaCert();
    }
    catch (error) {
        console.error(formatLogPrefix("appCaCert", process.pid), "ensure app CA cert failed:", error);
    }
    const localSettings = options?.settingService ? null : createSettingServiceWithMigrations();
    const settingService = createObservableSettingService(options?.settingService ?? localSettings!.service);
    const resolveCurrentLCodeEndpointOrigin = async () => resolveRuntimeLCodeEndpointOrigin(process.env, { overrideOrigin: (await settingService.get()).lcodeEndpointOrigin, });
    const provisioningOAuthKeys = new Set<string>(PROVIDER_PROVISIONING_OAUTH_CREDENTIAL_KEYS);
    const credentialService = createCredentialService({
        onDidMutate: ({ key }) => {
            if (provisioningOAuthKeys.has(key) || isProviderProvisioningAccountCredentialKey(key)) {
                options.onProviderProvisioningSourceChanged?.("credential");
            }
        },
    });
    const accountProviderCredentialStore = createAccountProviderCredentialStore({ credentialService, });
    const broadcastService = createBroadcastService(options?.parentPort ?? null);
    const gitCheckpointService = createGitCheckpointService();
    const hostApiNetworkTransport = options?.hostApiNetworkTransport ??
        createHostApiNetworkTransport(async () => {
            const settings = await settingService.get();
            return {
                httpProxy: settings.httpProxy,
                noProxy: settings.httpProxyNoProxy,
                caCertPath: settings.httpProxyCaCertPath,
            };
        });
    const lcodeJwtLogoutHandlerRef: { current: ((input: string | URL, headers: Headers) => void) | null; } = { current: null };
    const apiClient = createNodeApiClient({
        fetchImpl: hostApiNetworkTransport.fetch,
        onLcodeJwtInvalid: (input, headers) => lcodeJwtLogoutHandlerRef.current?.(input, headers),
        isLcodeJwtRequest: (input, headers) => isCurrentOAuthCredentialRequest({ input, headers, credentialService }),
        resolveLCodeEndpointOrigin: resolveCurrentLCodeEndpointOrigin,
    });
    const systemService = createSystemService();
    const onboardingRecordService = createOnboardingRecordService({ loadUserId: async () => (await oauthCredentialRepo.loadActiveUserProfile())?.id ?? null, });
    let handleOAuthProviderLogout: ReturnType<typeof createOAuthProviderLogoutHandler> | null = null;
    const oauthCredentialRepo = new OAuthCredentialRepo(credentialService, {
        onCorruptOAuthSessionCleared: async (providers) => {
            await Promise.all(providers.map((provider) => handleOAuthProviderLogout?.(provider) ?? Promise.resolve()));
        },
    });
    const accountProviderApiKeyRemoteClient = new AccountProviderApiClient(apiClient);
    const accountProviderApiKeyResolver = new AccountProviderApiKeyResolver(accountProviderApiKeyRemoteClient.fetchRemoteData.bind(accountProviderApiKeyRemoteClient));
    const accountProviderCredentialService = createAccountProviderCredentialService({
        credentialStore: accountProviderCredentialStore,
        async loadOAuthAccessToken(family) {
            const oauthProviderId = family === "zai" ? ZAI_PROVIDER_ID : BIGMODEL_PROVIDER_ID;
            return (await oauthCredentialRepo.loadTokenSet(oauthProviderId))?.accessToken ?? null;
        },
        resolveProviderApiKey: (family, accessToken) => accountProviderApiKeyResolver.resolveProviderApiKey(family === "zai" ? ZAI_PROVIDER_ID : BIGMODEL_PROVIDER_ID, accessToken),
    });
    const resolveLegacyTeamOrganization = createLegacyTeamOrganizationResolver({ apiClient, loadOAuthTokenSet: (family) => oauthCredentialRepo.loadTokenSet(family === "zai" ? ZAI_PROVIDER_ID : BIGMODEL_PROVIDER_ID), });
    const readAccountProviderSettings = async () => {
        const prepare = options?.prepareLegacyAccountConnections ?? localSettings?.prepareLegacyAccountConnections;
        const unresolvedFamilies = (await prepare?.(resolveLegacyTeamOrganization)) ?? [];
        const settings = await settingService.get();
        return {
            providerFamilyDomain: settings.providerFamilyDomain ?? null,
            selections: settings.providerFamilyConnectionSelections ?? {},
            unresolvedFamilies,
        };
    };
    const loadAccountIdentity = async (family: ProviderFamilyDomain) => {
        const oauthProviderId = family === "zai" ? ZAI_PROVIDER_ID : BIGMODEL_PROVIDER_ID;
        return (await oauthCredentialRepo.loadUserProfile(oauthProviderId))?.id ?? null;
    };
    const accountRequestAuthService = createAccountRequestAuthService(createAccountProviderRequestAuthService({
        resolveCurrentAccountAccess: (access) => resolveCurrentAccountAccess({ access, readSettings: readAccountProviderSettings, loadAccountIdentity, }),
        loadOAuthTokenSet: (providerId) => oauthCredentialRepo.loadTokenSet(providerId),
        async loadIndividualPlanApiKey(providerId, family) {
            const oauthProviderId = family === "zai" ? ZAI_PROVIDER_ID : BIGMODEL_PROVIDER_ID;
            const accountIdentity = (await oauthCredentialRepo.loadUserProfile(oauthProviderId))?.id;
            if (!accountIdentity)
                return null;
            return accountProviderCredentialService.loadCodingPlanApiKey({ providerId, family, accountIdentity, });
        },
        resolveTeamPlanApiKey: (access) => resolveAccountTeamPlanRuntimeApiKey({ apiClient, credentialService, access }),
    }));
    const providerConfigLog = createServiceLogger("provider-config");
    const clientConfigPlatform = resolveClientConfigPlatform();
    const providerConfigRuntime = createProviderConfigRuntime({
        lcodeBuiltinFilePath: options.lcodeBuiltinProviderConfigFilePath,
        lcodeBuiltinEnvironment: {
            environmentConfigRoot: resolveAppConfigDir(),
            platform: clientConfigPlatform,
            appVersion: LCODE_VERSION,
            resolveEndpointOrigin: resolveCurrentLCodeEndpointOrigin,
            onRefreshResult: (event) => {
                if (event.result === "updated")
                    providerConfigLog.info(undefined, "LCode Built-in CDN \u914D\u7F6E\u5DF2\u66F4\u65B0", event);
                else
                    providerConfigLog.debug(undefined, "LCode Built-in \u5237\u65B0\u68C0\u67E5", event);
            },
            fetchRelease: (endpointOrigin, signal) => fetchLCodeBuiltinRemoteRelease({
                apiClient,
                endpointOrigin,
                signal,
                appVersion: LCODE_VERSION,
                platform: clientConfigPlatform,
            }),
        },
        onLCodeBuiltinRefreshError: (error) => {
            providerConfigLog.warn(undefined, "LCode Built-in Config \u8FDC\u7AEF\u5237\u65B0\u5931\u8D25", { error });
        },
        onPersonalConfigRecovery: (event) => {
            providerConfigLog.warn(undefined, "Personal Provider Config \u52A0\u8F7D\u5931\u8D25\uFF0C\u5DF2\u4FDD\u7559\u78C1\u76D8\u72B6\u6001\u5E76\u4EE5\u5185\u5B58\u7A7A\u914D\u7F6E\u964D\u7EA7", { error: event.error, });
        },
        onPersonalConfigPollingError: (error) => {
            providerConfigLog.warn(undefined, "Personal Provider Config \u8F6E\u8BE2\u6682\u65F6\u5931\u8D25\uFF0C\u5C06\u7EE7\u7EED\u91CD\u8BD5", { error, });
        },
        readLegacyProviders: () => readLegacyLCodeConfigProviders(),
    });
    const accountProviderConfigSource = createAccountProviderConfigSource({
        configSource: providerConfigRuntime.configService,
        readSettings: readAccountProviderSettings,
        async loadCodingPlanApiKey(providerId, family, accountIdentity, forceRefresh) {
            if (isStartPlanModelProviderId(providerId))
                return null;
            return accountProviderCredentialService.loadCodingPlanApiKey({ providerId, family, accountIdentity, forceRefresh, });
        },
        loadAccountIdentity,
        resolveFamilyAvailability: createCodingPlanFamilyAvailabilityResolver({ apiClient, credentialService, }),
    });
    const accountProviderRuntimeLog = createServiceLogger("account-provider-runtime");
    const modelSelectionConfiguredDefaultSource = new NodeModelSelectionConfigRepository({ personalRepository: providerConfigRuntime.personalRepository, });
    const providerProvisioningSource = createProviderProvisioningSource({
        personalRepository: providerConfigRuntime.personalRepository,
        settingService,
        credentialFilePath: resolveCredentialFilePath(resolveAppConfigDir()),
        personalConfigFilePath: join(resolveAppConfigDir(), PERSONAL_PROVIDER_CONFIG_FILE_NAME),
    });
    const providerProvisioningDisposers = [
        providerConfigRuntime.configService.onDidChange((reason) => {
            if (reason === "personal:updated") {
                options.onProviderProvisioningSourceChanged?.("personal-config");
            }
        }),
        settingService.onDidUpdate((event) => {
            if (event.keys.includes("providerFamilyDomain") ||
                event.keys.includes("providerFamilyConnectionSelections")) {
                options.onProviderProvisioningSourceChanged?.("account-settings");
            }
        }),
    ];
    const disposeAccountProviderInvalidation = bindAccountProviderInvalidation({
        onDidUpdateSetting: (listener) => settingService.onDidUpdate(listener),
        refresh: (reason) => accountProviderConfigSource.refresh(reason),
    });
    const accountProviderRefreshErrorDispose = accountProviderConfigSource.onDidRefreshError((event) => {
        accountProviderRuntimeLog.warn(undefined, "account provider source refresh failed", { error: event.error, reasons: event.reasons, });
    });
    let providerConnectivityAgentService: Pick<ILCodeAgentService, "testModelConnectivity"> | undefined;
    const providerRuntime = createProviderRuntimeFromConfigRuntime({
        configRuntime: providerConfigRuntime,
        accountSource: accountProviderConfigSource,
        modelSelectionConfiguredDefaultSource,
        disposeModelSelectionConfiguredDefaultSource: () => modelSelectionConfiguredDefaultSource.dispose(),
        testConnectivity: createProviderSettingsConnectivityTester({
            testModelConnectivity: async (input) => {
                if (!providerConnectivityAgentService) {
                    throw new Error("Agent Service \u5C1A\u672A\u5B8C\u6210\u6A21\u578B\u8FDE\u901A\u6027\u6D4B\u8BD5\u88C5\u914D");
                }
                return providerConnectivityAgentService.testModelConnectivity(input);
            },
        }),
        disposeAccountSource: () => {
            disposeAccountProviderInvalidation();
            accountProviderRefreshErrorDispose();
            accountProviderConfigSource.dispose();
        },
    });
    handleOAuthProviderLogout = createOAuthProviderLogoutHandler({ accountProviderCredentialStore, refreshAccountProviders: (reason: string) => accountProviderConfigSource.refresh(reason), });
    const officialMcpCredentialSource = {
        resolve: () => resolveOfficialMcpCredentials({ accountRequestAuthService, credentialService, modelSelectionService: providerRuntime.modelSelection, }),
    };
    const skillsService = createSkillsService({ isDesktopRuntime: true });
    const mcpSyncService = createMcpSyncService({ listMcpServerStatuses: (params) => lcodeAgentService.listMcpServerStatuses(params), });
    const pluginSyncService = createPluginSyncService();
    const subagentsService = createSubagentsService({ isDesktopRuntime: true, });
    const modelSelectionReadinessSource = providerRuntime.modelSelection;
    const agentAccountProviderConfigSource = accountProviderConfigSource;
    const cuaProductHelperWorkspaceRegistry = new CuaProductHelperWorkspaceRegistry();
    let hasActiveTurnRef: (() => boolean) | undefined;
    const isCuaEnabledForContext = (context?: CuaProductMcpServerResolverContext): boolean => isLCodeCuaInternalFeatureEnabled(process.env) ||
        isOfficialCuaPluginEnabledForWorkspace({ env: process.env, workingDirectory: context?.workspacePath, });
    const defaultCuaProductHelperLifecycle = new CuaHelperLifecycleManager<ManagedDefaultCuaProductHelper>(async (managed) => {
        await managed.helper.host.stop();
    });
    const createManagedDefaultCuaProductHelper = (context?: CuaProductMcpServerResolverContext): ManagedDefaultCuaProductHelper | undefined => {
        const helper = createDefaultCuaProductHelper({ hasActiveTurn: () => hasActiveTurnRef?.() ?? false, });
        if (!helper)
            return undefined;
        return { helper, ...(context ? { seedContext: context } : {}), };
    };
    const getOrCreateDefaultCuaProductHelper = async (context?: CuaProductMcpServerResolverContext): Promise<DefaultCuaProductHelper | undefined> => {
        const managed = await defaultCuaProductHelperLifecycle.acquire({
            isAdmitted: () => shouldCreateDefaultCuaProductHelper({
                serviceAuthorityMode: options?.serviceAuthorityMode,
                hasRemoteWorkspaceIdentity: Boolean(context?.workspaceIdentity?.trim()),
                hasInjectedResolver: Boolean(options?.cuaProductMcpServerResolver),
                hasBuiltInCuaPlugin: isCuaEnabledForContext(context),
            }),
            shouldRetainCurrent: shouldRetainDefaultCuaProductHelper,
            create: () => createManagedDefaultCuaProductHelper(context),
        });
        return managed?.helper;
    };
    const isDefaultCuaProductHelperCurrent = (helper: DefaultCuaProductHelper): boolean => defaultCuaProductHelperLifecycle.peek()?.helper === helper;
    const cuaPipSessionEnabled = process.platform === "darwin" && options?.serviceAuthorityMode === "desktop-local";
    const cuaPipSessionService = createCuaPipSessionService({
        enabled: cuaPipSessionEnabled,
        resolveCredentials: async () => {
            const helper = defaultCuaProductHelperLifecycle.peek()?.helper;
            if (!helper || !isDefaultCuaProductHelperCurrent(helper))
                return undefined;
            const host = helper.host;
            const transport = host.running && host.pipSocketPath && host.pluginAuthority
                ? {
                    pipSocketPath: host.pipSocketPath,
                    pluginAuthority: host.pluginAuthority,
                    generation: host.generation,
                }
                : host.reservedTransport;
            if (!transport?.pipSocketPath ||
                !transport.pluginAuthority ||
                !Number.isSafeInteger(transport.generation) ||
                (transport.generation ?? -1) < 0) {
                return undefined;
            }
            return {
                pipSocketPath: transport.pipSocketPath,
                capability: transport.pluginAuthority,
                generation: transport.generation!,
            };
        },
    });
    createServiceLogger("cua-pip-session").info(undefined, "[cua-pip-session] wiring resolved", {
        enabled: cuaPipSessionEnabled,
        platform: process.platform,
        serviceAuthorityMode: options?.serviceAuthorityMode ?? null,
        lifecycleWired: options?.serviceAuthorityMode === "desktop-local",
    });
    const cuaPermissionService: ICuaPermissionService = {
        async getStatus(workspacePath: string, workspaceIdentity?: string, queryOptions?: CuaPermissionStatusQueryOptions): Promise<CuaPermissionStatusResult> {
            if (process.platform !== "darwin") {
                return { available: false, reason: "CUA permissions are only available on macOS.", };
            }
            const context = workspacePath ? { workspacePath, workspaceIdentity } : undefined;
            if (!shouldUseCuaPermissionService({ cuaEnabled: isCuaEnabledForContext(context), })) {
                return { available: false, reason: "LCode Computer Use is not enabled (plugin off or not product mode).", };
            }
            const helper = await getOrCreateDefaultCuaProductHelper(context);
            const host = helper?.macPermissionHost;
            if (!helper || !host || !isDefaultCuaProductHelperCurrent(helper)) {
                return { available: false, reason: "LCode Computer Use Helper is unavailable.", };
            }
            try {
                const report = await host.queryPermissionStatus();
                if (!helper || !isDefaultCuaProductHelperCurrent(helper)) {
                    return { available: false, reason: "LCode Computer Use lifecycle is disposed.", };
                }
                const screenRecording = await resolveCuaScreenRecordingState(host, report.screen_recording);
                if (!isDefaultCuaProductHelperCurrent(helper)) {
                    return { available: false, reason: "LCode Computer Use lifecycle is disposed.", };
                }
                const screenCaptureProbeOk = await runCuaScreenCaptureReadinessProbe(host, screenRecording, queryOptions);
                if (!isDefaultCuaProductHelperCurrent(helper)) {
                    return { available: false, reason: "LCode Computer Use lifecycle is disposed.", };
                }
                const reportedOwnerDisplayName = typeof report.owner?.display_name === "string" ? report.owner.display_name : undefined;
                return {
                    grantOwner: report.grant_owner,
                    grantOwnerDisplayName: reportedOwnerDisplayName ?? report.grant_owner,
                    accessibility: report.accessibility,
                    accessibilityProbeOk: report.accessibility_probe?.ok === true &&
                        report.accessibility_probe?.classification === "functional",
                    screenRecording,
                    screenCaptureProbeOk,
                };
            }
            catch (error) {
                return {
                    available: false,
                    reason: `Could not read Computer Use Helper permission status: ${error instanceof Error ? error.message : String(error)}`,
                };
            }
        },
        async restartHelper(workspacePath: string, workspaceIdentity?: string, restartOptions?: CuaPermissionRestartOptions): Promise<CuaPermissionRestartResult> {
            if (process.platform !== "darwin") {
                return { ok: false, reason: "CUA permissions are only available on macOS.", };
            }
            const context = workspacePath ? { workspacePath, workspaceIdentity } : undefined;
            if (!shouldUseCuaPermissionService({ cuaEnabled: isCuaEnabledForContext(context), })) {
                return { ok: false, reason: "LCode Computer Use is not enabled (plugin off or not product mode).", };
            }
            const helper = await getOrCreateDefaultCuaProductHelper(context);
            const resolver = helper && helper.macPermissionHost && isDefaultCuaProductHelperCurrent(helper)
                ? helper.resolver
                : undefined;
            if (!resolver) {
                return { ok: false, reason: "LCode Computer Use is not enabled (plugin off or not product mode).", };
            }
            try {
                if (restartOptions?.reason === "permission_granted") {
                    await resolver.restartAfterPermissionGrant(restartOptions.onboardingSessionId);
                }
                else {
                    await resolver.restart();
                }
                if (!helper || !isDefaultCuaProductHelperCurrent(helper)) {
                    return { ok: false, reason: "LCode Computer Use lifecycle is disposed.", };
                }
                return { ok: true };
            }
            catch (error) {
                return {
                    ok: false,
                    reason: `Failed to restart LCode Computer Use: ${error instanceof Error ? error.message : String(error)}`,
                };
            }
        },
    };
    const codingPlanSubscriptionService = createCodingPlanSubscriptionService({
        apiClient,
        credentialService,
        resolveOffPeakModelSelectionView: async () => {
            await providerRuntime.start();
            return buildOffPeakModelSelectionView(providerRuntime.registryService.getView());
        },
    });
    let offPeakTaskServiceForAgent: OffPeakTaskService | undefined;
    const offPeakToolWiring = options?.serviceAuthorityMode === "desktop-attached-remote"
        ? {}
        : {
            resolveOffPeakClientConfig: () => codingPlanSubscriptionService.getOffPeakClientConfig(),
            resolveOffPeakTaskService: () => offPeakTaskServiceForAgent,
        };
    const worktreeOptions = { dataDir: join(resolveAppConfigDir(), "worktrees"), git: createWorktreeGitPort(), };
    const checkoutCoordinator = createCheckoutCoordinator(worktreeOptions);
    const runtimeEnvironmentHost = createRuntimeEnvironmentHost(join(resolveAppConfigDir(), "runtime-environments"), {
        serverRuntimeRoot: process.env.LCODE_SERVER_RUNTIME_ROOT,
        resolveEnv: async () => {
            const settings = await settingService.get();
            const network = isDesktopAttachedRemote && options.remoteAgentNetwork
                ? options.remoteAgentNetwork
                : { httpProxy: settings.httpProxy, noProxy: settings.httpProxyNoProxy };
            return {
                ...process.env,
                ...buildAgentRuntimeEnv({
                    httpProxy: network.httpProxy,
                    noProxy: network.noProxy,
                    caCertPath: settings.httpProxyCaCertPath,
                }),
                ...(settings.httpProxyCaCertPath ? { SSL_CERT_FILE: settings.httpProxyCaCertPath } : {}),
            };
        },
        acquireWriter: async (params) => {
            const lease = await checkoutCoordinator.acquire({ ...params, mode: "exclusive" });
            return () => checkoutCoordinator.release(lease);
        },
        publishInvalidation: (event) => {
            void broadcastService
                .send({ channel: "state:runtime-environment", payload: event })
                .catch(() => { });
        },
    });
    const { service: runtimeEnvironmentService, consumers: runtimeEnvironmentConsumers } = runtimeEnvironmentHost;
    const runtimeEnvironmentInvalidations = broadcastService.onMessage((message) => {
        if (message.channel === "state:runtime-environment")
            runtimeEnvironmentHost.acceptInvalidation(message.payload);
    });
    const worktreeService = createWorktreeService({
        ...worktreeOptions,
        coordinator: checkoutCoordinator,
        ...createWorktreeRuntimePorts({
            host: runtimeEnvironmentHost,
            coordinator: checkoutCoordinator,
            worktrees: () => worktreeService,
            agents: () => lcodeAgentService,
            stopTerminals: (scope) => terminalService.stopWorkspaceAndWait(scope),
        }),
        commitSource: (request) => rawGitService.commit(request),
        removeDirectory: options.removeWorktreeDirectory,
        collectDiscardSessions: async (binding) => {
            const result = await lcodeAgentService.cleanupWorktreeSessions({
                workspacePath: binding.originalWorkspacePath,
                workspaceIdentity: binding.originalWorkspaceIdentity,
                cleanup: {
                    executionBindingId: binding.id,
                    originWorkspacePath: binding.originalWorkspacePath,
                    originWorkspaceIdentity: binding.originalWorkspaceIdentity,
                    workspacePath: binding.workspacePath,
                    workspaceIdentity: binding.workspaceIdentity,
                    closeSessions: true,
                },
            });
            await lcodeAgentService.disposeWorkspace({ workspacePath: binding.workspacePath, workspaceIdentity: binding.workspaceIdentity, });
            return result.sessionIds;
        },
        discardSessions: async (binding, sessionIds) => {
            await lcodeAgentService.cleanupWorktreeSessions({
                workspacePath: binding.originalWorkspacePath,
                workspaceIdentity: binding.originalWorkspaceIdentity,
                cleanup: {
                    executionBindingId: binding.id,
                    originWorkspacePath: binding.originalWorkspacePath,
                    originWorkspaceIdentity: binding.originalWorkspaceIdentity,
                    workspacePath: binding.workspacePath,
                    workspaceIdentity: binding.workspaceIdentity,
                    sessionIds,
                },
            });
            if (binding.environmentRef) {
                await runtimeEnvironmentConsumers.releaseSessionsAfterDeletion({
                    workspacePath: binding.checkoutPath,
                    environmentId: binding.environmentRef.environmentId,
                    bindingId: binding.id,
                    sessionIds,
                });
            }
            for (const taskId of sessionIds) {
                await lcodeTaskService.deleteTask({
                    taskId,
                    workspacePath: binding.originalWorkspacePath,
                    workspaceIdentity: binding.originalWorkspaceIdentity,
                    purgeHistory: true,
                });
                await lcodeTaskService.deleteTask({
                    taskId,
                    workspacePath: binding.workspacePath,
                    workspaceIdentity: binding.workspaceIdentity,
                    purgeHistory: true,
                });
            }
        },
    });
    const terminalService = createTerminalService({
        settingService,
        runtimeEnvironment: createRuntimeTerminalEnvironment({ worktrees: worktreeService, environments: runtimeEnvironmentService, consumers: runtimeEnvironmentConsumers, }),
    });
    const publicRuntimeEnvironmentService = createPublicRuntimeEnvironmentService(runtimeEnvironmentService, {
        worktrees: worktreeService,
        mapBindingScope: true,
        prepareOverride: (params, binding) => prepareBoundRuntime({ host: runtimeEnvironmentHost, worktrees: worktreeService, params, binding, }),
    });
    const lcodeAgentService = createLCodeAgentService({
        worktreeService,
        runtimeEnvironmentService,
        runtimeEnvironmentPublicService: publicRuntimeEnvironmentService,
        runtimeEnvironmentConsumers,
        ...(agentAccountProviderConfigSource
            ? { accountProviderConfigSource: agentAccountProviderConfigSource }
            : {}),
        accountRequestAuthService,
        ...(modelSelectionReadinessSource ? { modelSelectionReadinessSource } : {}),
        authorizeLocalMediaPreviewPath: options?.authorizeLocalMediaPreviewPath,
        ...offPeakToolWiring,
        resolveDynamicWorkflowClientConfig: () => codingPlanSubscriptionService.getDynamicWorkflowClientConfig(),
        commandResolver: options?.lcodeAgentCommandResolver,
        presentationSurface: resolveLCodeAgentPresentationSurface({
            runtimeSurface: options?.agentRuntimeContext?.runtimeSurface,
            serviceAuthorityMode: options?.serviceAuthorityMode,
            desktopContextPromptEnabled,
        }),
        onAutomationManualRunRequested: options?.onAutomationManualRunRequested,
        processLifecycleReporter: options?.processLifecycleReporter,
        spawnFallbackCwd: options?.lcodeAgentSpawnFallbackCwd,
        browserControlExecutor: options?.browserControlExecutor,
        officialMcpAuthHeadersResolver: createOfficialMcpAuthHeadersResolver({ accountRequestAuthService, credentialService, modelSelectionService: providerRuntime.modelSelection, }),
        officialMcpTrustedOrigins: createOfficialMcpTrustedOriginRegistry({
            devTrustedOriginsRaw: process.env[OFFICIAL_MCP_DEV_TRUSTED_ORIGINS_ENV],
            resolveLCodeApiOrigin: resolveCurrentLCodeEndpointOrigin,
        }),
        cuaOperationStateReporter: shouldEnableCuaOperationStateReporter({ serviceAuthorityMode: options?.serviceAuthorityMode, hasReporter: Boolean(options?.cuaOperationStateReporter), })
            ? options?.cuaOperationStateReporter
            : undefined,
        ...(options?.serviceAuthorityMode === "desktop-local"
            ? {
                onCuaPipSessionLifecycle: (_workspace, event) => {
                    void cuaPipSessionService.publishLifecycle(event);
                },
            }
            : {}),
        resolveSpawnEnv: async (context) => {
            const [settings] = await Promise.all([settingService.get(), providerRuntime.start()]);
            await subagentsService.prepareRuntimeState();
            const agentNetwork = isDesktopAttachedRemote && options?.remoteAgentNetwork
                ? options.remoteAgentNetwork
                : { httpProxy: settings.httpProxy, noProxy: settings.httpProxyNoProxy, };
            const cuaPluginEnabled = isCuaEnabledForContext(context);
            const peekedHelper = defaultCuaProductHelperLifecycle.peek()?.helper;
            const helper = !cuaPluginEnabled
                ? undefined
                : peekedHelper && isDefaultCuaProductHelperCurrent(peekedHelper)
                    ? peekedHelper
                    : await getOrCreateDefaultCuaProductHelper(context);
            const cuaProductHelperHost = helper && isDefaultCuaProductHelperCurrent(helper) ? helper.host : undefined;
            cuaProductHelperWorkspaceRegistry.setEnabled(context, Boolean(cuaProductHelperHost));
            let cuaProductHelperEnv: Record<string, string> = {};
            if (cuaProductHelperHost && helper) {
                const candidateEnv = await buildCuaProductHelperAgentEnv(cuaProductHelperHost, createServiceLogger("cua-product-helper"));
                if (isDefaultCuaProductHelperCurrent(helper)) {
                    cuaProductHelperEnv = candidateEnv;
                }
                else {
                    cuaProductHelperWorkspaceRegistry.setEnabled(context, false);
                    cuaProductHelperEnv = { [BROKER_UNAVAILABLE_ENV]: "broker_unavailable: helper lifecycle is disposed", };
                }
            }
            else if (cuaPluginEnabled) {
                cuaProductHelperEnv = {
                    [BROKER_UNAVAILABLE_ENV]: defaultCuaProductHelperLifecycle.disposed
                        ? "broker_unavailable: helper lifecycle is disposed"
                        : "broker_unavailable: managed Helper host is unavailable",
                };
            }
            const telemetryEnv = getCapturedLCodeAgentTelemetryEnv();
            const telemetryConfigured = Boolean(telemetryEnv.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT || telemetryEnv.OTEL_EXPORTER_OTLP_ENDPOINT);
            const telemetryProfile = telemetryConfigured
                ? await oauthCredentialRepo.loadActiveUserProfile().catch(() => null)
                : null;
            const telemetryDeviceMid = telemetryConfigured
                ? options?.agentRuntimeContext?.getDeviceMid?.()?.trim()
                : undefined;
            await providerConfigRuntime.start();
            return {
                ...buildAgentRuntimeEnv({
                    httpProxy: agentNetwork.httpProxy,
                    noProxy: agentNetwork.noProxy,
                    caCertPath: settings.httpProxyCaCertPath,
                }),
                ...buildAgentEndpointOriginEnv(await resolveCurrentLCodeEndpointOrigin()),
                ...cuaProductHelperEnv,
                ...buildAgentTelemetrySpawnEnv({
                    deviceMid: telemetryDeviceMid,
                    runtimeSurface: options?.agentRuntimeContext?.runtimeSurface ?? "remote_workspace_host",
                    telemetryEnv,
                    userId: telemetryProfile?.id,
                }),
                ...createNodeProviderRuntimePathEnv({
                    lcodeBuiltinFilePath: await providerConfigRuntime.resolveLCodeBuiltinActiveFilePath(),
                    personalFilePath: join(resolveAppConfigDir(), PERSONAL_PROVIDER_CONFIG_FILE_NAME),
                }),
            };
        },
        ...(isDesktopAttachedRemote
            ? { sessionRuntimePreferencesAuthority: "external" as const }
            : {
                sessionRuntimePreferencesAuthority: "local" as const,
                resolveSessionRuntimePreferences: async (scope) => {
                    const settings = await settingService.get();
                    const modelContextBudgetStrategy = DEFAULT_LCODE_MODEL_CONTEXT_BUDGET_STRATEGY;
                    return {
                        askUserQuestionAutoResolutionEnabled: settings.askUserQuestionAutoResolutionEnabled !== false,
                        nativeSearchEnhancementsEnabled: settings.nativeSearchEnhancementsEnabled !== false,
                        memoryEnabled: settings.memoryEnabled === true,
                        sessionRecallEnabled: settings.sessionRecallEnabled === true,
                        modelContextBudgetStrategy,
                        ...(scope === "user-execution" && settings.integratedTerminalShell
                            ? { integratedTerminalShell: settings.integratedTerminalShell }
                            : {}),
                    };
                },
            }),
    });
    providerConnectivityAgentService = lcodeAgentService;
    hasActiveTurnRef = () => lcodeAgentService.hasActiveCuaOperationTurn();
    const taskIndexRepo = new TaskIndexRepo();
    let windowControllerNotifier: (() => void) | null = null;
    const lcodeTaskIndexSyncer = createLCodeTaskIndexSyncer({
        agentService: lcodeAgentService,
        taskIndexRepo,
        onGlobalTaskActivity: (event) => {
            windowControllerNotifier?.();
            void broadcastService.send({
                channel: "lcode:task-activity",
                payload: event,
            }).catch(() => {});
        },
    });
    const defaultCuaProductMcpServerResolver = createDynamicCuaProductMcpServerResolver({
        isPluginEnabled: (context) => isCuaEnabledForContext(context),
        getResolver: async () => {
            const helper = defaultCuaProductHelperLifecycle.peek()?.helper;
            return helper && isDefaultCuaProductHelperCurrent(helper) ? helper.resolver : undefined;
        },
        isResolverCurrent: (resolver) => defaultCuaProductHelperLifecycle.peek()?.helper.resolver === resolver,
    });
    const cuaProductMcpServerResolver = options?.cuaProductMcpServerResolver ?? defaultCuaProductMcpServerResolver;
    const resolveWorkspaceSourceFolders = async (workspacePath: string, workspaceIdentity?: string) => {
        if (workspaceIdentity?.trim()) {
            return [workspacePath];
        }
        const settings = await settingService.get();
        return (findLocalProjectForWorkspace(settings.localProjects, workspacePath)?.sourceFolderPaths ?? [ workspacePath, ]);
    };
    const lcodeSessionService = createLCodeSessionService({
        agentService: lcodeAgentService,
        taskIndexSyncer: lcodeTaskIndexSyncer,
        cuaProductMcpServerResolver,
        resolveWorkspaceSourceFolders,
    });
    const gitCommitMessageGenerator = new GitCommitMessageGenerator({
        currentModelProvider: {
            async readCurrentModel() {
                return (await providerRuntime.modelSelection.getView()).preferredSelection ?? null;
            },
        },
        textGenerator: {
            async generateText(params) {
                return await lcodeAgentService.generateWorkspaceText({
                    workspacePath: params.workspacePath,
                    ...(params.workspaceIdentity ? { workspaceIdentity: params.workspaceIdentity } : {}),
                    selection: params.selection,
                    prompt: params.prompt,
                    querySource: params.querySource,
                });
            },
        },
        logger: createServiceLogger("git-commit-message"),
    });
    const rawGitService = createGitService({
        reviewStateDataDir: join(resolveAppConfigDir(), "git-review-workspaces"),
        commitMessageGenerator: gitCommitMessageGenerator,
        mutationJournalReader: (params) => lcodeAgentService.getWorkspaceFileMutationJournal(params),
    });
    const gitService = coordinateGitCheckoutWrites(rawGitService, checkoutCoordinator);
    const lcodeTaskService = createLCodeTaskServiceAdapter({
        lcodeAgentService,
        taskIndexRepo,
        taskIndexSyncer: lcodeTaskIndexSyncer,
        settingService,
        cuaProductMcpServerResolver,
        resolveWorkspaceSourceFolders,
    });
    const windowControllerService = createLocalWindowControllerService({ lcodeTaskService });
    windowControllerNotifier = windowControllerService.notifyTaskListActivity;
    const oauthService = createOAuthService(credentialService, { apiClient, onProviderLogout: handleOAuthProviderLogout, });
    const lcodeJwtLogoutLogger = createServiceLogger("lcode-jwt-logout");
    lcodeJwtLogoutHandlerRef.current = (input, headers) => {
        void oauthService
            .logoutIfCurrentCredentialRequest(input, headers)
            .then((invalidated) => {
            if (invalidated) {
                void broadcastService.send({ channel: LCODE_JWT_INVALID_BROADCAST_CHANNEL, payload: {}, });
            }
        })
            .catch((error) => {
            lcodeJwtLogoutLogger.warn("LCode JWT logout failed", { error });
        });
    };
    const offPeakCredentialResolverDeps = {
        credentialService,
        accountRequestAuthService,
        resolveAccountProvider: async () => {
            await providerRuntime.start();
            const snapshot = providerRuntime.registryService.getSnapshot()!;
            const providers = snapshot.resolution.registryProviders.filter((candidate) => candidate.config.access.type === "zhipu-account" &&
                (candidate.config.access.mode === "individual-coding-plan" ||
                    candidate.config.access.mode === "team-coding-plan"));
            if (providers.length !== 1)
                return null;
            const provider = providers[0]!;
            const config = provider.config;
            const staticAccess = lcodeProviderAccountAccessSchema.parse(config.access.toJSON());
            const access = await accountRequestAuthService.resolveAccessCurrent(staticAccess);
            if (!access)
                return null;
            return {
                providerId: provider.providerId,
                access: lcodeAccountAccessSchema.parse(access),
                ...(config.api?.baseUrl ? { baseURL: config.api.baseUrl } : {}),
            };
        },
    };
    const buildOffPeakRequestAuthForTicket: OffPeakRequestAuthBuilder = async (ticketId) => buildOffPeakRequestAuth({ credentials: await resolveOffPeakCredentials(offPeakCredentialResolverDeps), ticketId, });
    const fileService = createFileService({ workspaceFileSearchFilter: options?.workspaceFileSearchFilter, });
    const mediaPreviewService = createMediaPreviewService({
        fileService,
        authorizeLocalMediaPreviewPath: options?.authorizeLocalMediaPreviewPath,
        createLocalMediaPreviewUrl: buildLocalMediaPreviewUrl,
    });
    const conversationShareClient = new ConversationShareHttpClient({
        apiClient,
        baseUrl: buildRuntimeLCodeApiUrl(process.env, "/api/v1"),
        tokenProvider: async (): Promise<string | null> => {
            const activeProvider = await oauthCredentialRepo.getActiveProvider();
            if (!activeProvider) {
                return null;
            }
            const tokenSet = await oauthCredentialRepo.loadTokenSet(activeProvider);
            return tokenSet?.lcodeJwtToken ?? tokenSet?.accessToken ?? null;
        },
    });
    const conversationShareService: IConversationShareServiceType = isDesktopAttachedRemote
        ? createUnsupportedConversationShareService({ message: "Conversation publishing is not available for remote workspaces", })
        : new ConversationShareService({
            lcodeAgentService,
            lcodeSessionService,
            client: conversationShareClient,
            artifactSource: createLocalConversationShareArtifactSource(),
        });
    const sqliteReposToClose: Array<{ close(): void; }> = [];
    const services = new ServiceCollection()
        .register(IFileService, fileService)
        .register(IMediaPreviewService, mediaPreviewService)
        .register(IGitService, gitService)
        .register(IWorktreeService, createPublicWorktreeService(worktreeService))
        .register(IRuntimeEnvironmentService, publicRuntimeEnvironmentService)
        .register(IGitCheckpointService, gitCheckpointService)
        .register(ISystemService, systemService)
        .register(ITerminalService, createPublicTerminalService(terminalService))
        .register(ISettingService, settingService)
        .register(IOnboardingRecordService, onboardingRecordService)
        .register(ICredentialService, credentialService)
        .register(IBroadcastService, broadcastService)
        .register(IWindowControllerService, windowControllerService)
        .register(ILCodeTaskService, lcodeTaskService)
        .register(ILCodeAgentService, lcodeAgentService)
        .register(ILCodeSessionService, lcodeSessionService)
        .register(ICuaPermissionService, cuaPermissionService)
        .register(ICuaPipSessionService, cuaPipSessionService)
        .register(IConversationShareService, conversationShareService)
        .register(IFileWatcherService, createFileWatcherService())
        .register(IOAuthService, oauthService)
        .register(IUsageStatsService, createUsageStatsService({ apiClient, accountRequestAuthService, credentialService, lcodeAgentService, officialMcpCredentialSource, }))
        .register(ICodingPlanSubscriptionService, codingPlanSubscriptionService)
        .register(IClientConfigService, createClientConfigService({
        apiClient,
        resolveRequestContext: async () => ({
            endpointOrigin: await resolveCurrentLCodeEndpointOrigin(),
            appVersion: LCODE_VERSION,
            platform: `${process.platform}-${process.arch}`,
        }),
    }))
        .register(IClientScenesService, createClientScenesService({ apiClient }))
        .register(IOffPeakTaskService, (() => {
        const offPeakLogger = createServiceLogger("off-peak");
        const resolveCredentials = () => resolveOffPeakCredentials(offPeakCredentialResolverDeps);
        const originResolver = createOffPeakOriginResolver({ logger: offPeakLogger, resolveUpstream: () => resolveOffPeakMockUpstream(offPeakCredentialResolverDeps), });
        const offPeakTaskRepo = new OffPeakTaskRepo();
        sqliteReposToClose.push(offPeakTaskRepo);
        const offPeakTaskService = new OffPeakTaskService({
            repo: offPeakTaskRepo,
            client: createOffPeakServerClient({ resolveOrigin: originResolver.resolveOrigin, resolveCredentials, logger: offPeakLogger, }),
            resolveCodingPlanSupport: () => resolveOffPeakCodingPlanSupport(offPeakCredentialResolverDeps),
            resolveTelemetryProviderName: async () => resolveSafeEndpointHostname(await originResolver.resolveOrigin()),
            resolveModelSelection: async (input) => {
                await providerRuntime.start();
                const support = await resolveOffPeakCodingPlanSupport(offPeakCredentialResolverDeps);
                const providerId = support.supported
                    ? OFF_PEAK_PROVIDER_IDS[support.providerFamily]
                    : undefined;
                const provider = providerId
                    ? providerRuntime.registryService
                        .getView()
                        .providers.find((candidate) => candidate.providerId === providerId)
                    : undefined;
                const modelId = input.modelId ?? provider?.models[0]?.modelId;
                if (!provider || !modelId) {
                    return {
                        ok: false as const,
                        validation: {
                            ok: false as const,
                            code: "provider-not-found" as const,
                            providerId: OFF_PEAK_PROVIDER_IDS.zai,
                        },
                    };
                }
                const selection = {
                    providerId: provider.providerId,
                    modelId,
                    ...(input.reasoningLevel
                        ? { options: { reasoningLevel: input.reasoningLevel } }
                        : {}),
                };
                const validation = providerRuntime.registryService.validateSelection(selection);
                return validation.ok
                    ? { ok: true as const, selection }
                    : { ok: false as const, validation };
            },
            logger: offPeakLogger,
            requestSchedulerWake: options?.onOffPeakSchedulerWakeRequested,
            stopRunningTask: async (params) => {
                await lcodeTaskService.stopGeneration({
                    taskId: params.conversationId,
                    workspacePath: params.workspacePath,
                    ...(params.workspaceIdentity ? { workspaceIdentity: params.workspaceIdentity } : {}),
                });
            },
            onDispose: () => {
                void originResolver.close().catch(() => undefined);
            },
        });
        offPeakTaskService.startSync();
        offPeakTaskServiceForAgent = offPeakTaskService;
        return offPeakTaskService;
    })())
        .register(ISkillsService, skillsService)
        .register(ISkillSyncService, createSkillSyncService())
        .register(IMcpSyncService, mcpSyncService)
        .register(IPluginSyncService, pluginSyncService)
        .register(IPluginsService, createPluginsService({ isDesktopRuntime: true }))
        .register(IPluginManagementService, createPluginManagementService({ lcodeAgentService }))
        .register(ISubagentsService, subagentsService)
        .register(ICommandsService, createCommandsService({ isDesktopRuntime: true }))
        .register(IHooksService, createHooksService({ grantWorkspaceHookTrust: (params) => lcodeAgentService.grantWorkspaceHookTrust(params), }))
        .register(IMemoryService, createMemoryService())
        .register(ISettingsSyncService, createSettingsSyncService({ settingService }))
        .register(IFeedbackService, createFeedbackService({ ...options?.feedback, apiClient, credentialService, oauthService, }))
        .register(IPromptAttachmentTransferService, createLocalPromptAttachmentTransferService());
    const gitBackupOwner = createGitBackupService(join(resolveAppConfigDir(), "git-backup"), { credentialService, fetch: hostApiNetworkTransport.fetch, });
    const { dispose: disposeGitBackup, ...gitBackupService } = gitBackupOwner;
    services.register(IGitBackupService, gitBackupService);
    managedGitBackupDisposers.set(services, () => disposeGitBackup.call(gitBackupOwner));
    registerManagedCuaHelperHostForDispose(services, { stop: async () => { await defaultCuaProductHelperLifecycle.dispose(); }, });
    registerHostApiNetworkTransportForDispose(services, hostApiNetworkTransport);
    accountRequestAuthServices.set(services, accountRequestAuthService);
    offPeakRequestAuthBuilders.set(services, buildOffPeakRequestAuthForTicket);
    providerRuntimes.set(services, providerRuntime);
    providerProvisioningSources.set(services, providerProvisioningSource);
    providerProvisioningTriggerDisposers.set(services, providerProvisioningDisposers);
    services
        .register(IProviderSettingsService, providerRuntime.providerSettings)
        .register(IModelSelectionService, providerRuntime.modelSelection);
    if (isDesktopAttachedRemote || options.providerProvisioningTargetEnabled === true) {
        services.register(IProviderProvisioningTargetService, createProviderProvisioningTarget({
            providerRuntime,
            personalRepository: providerConfigRuntime.personalRepository,
            accountProviderSource: accountProviderConfigSource,
            credentialService,
            settingService,
            personalConfigFilePath: join(resolveAppConfigDir(), PERSONAL_PROVIDER_CONFIG_FILE_NAME),
            stateFilePath: join(resolveAppConfigDir(), "runtime", "provider", "provisioning.json"),
            listProvisioningCredentialKeys: () => listProviderProvisioningCredentialKeys(resolveCredentialFilePath(resolveAppConfigDir())),
        }));
    }
    const log = createServiceLogger("provider-runtime");
    void providerRuntime.start().then(() => {
        const snapshot = providerRuntime.registryService.getSnapshot()!;
        log.info("Provider Registry \u5DF2\u5C31\u7EEA", { configRevision: snapshot.sourceRevisions.config, providerCount: snapshot.registry.providers.length, });
    }, (error: unknown) => {
        log.error("Provider \u914D\u7F6E\u4E8B\u5B9E\u521D\u59CB\u5316\u5931\u8D25", error);
    });
    sqliteReposToClose.push(taskIndexRepo);
    sharedSqliteRepos.set(services, sqliteReposToClose);
    managedTerminalOwners.set(services, terminalService);
    managedRuntimeEnvironmentDisposers.set(services, async () => {
        await runtimeEnvironmentHost.disposeAndWait();
        runtimeEnvironmentInvalidations.dispose();
    });
    return services;
}
export function createTelemetryUserIdLoader(credentialService: Pick<ICredentialService, "load">): () => Promise<string> {
    const log = createServiceLogger("telemetry-user-id");
    return async () => {
        try {
            const activeProvider = (await credentialService.load("oauth:active_provider"))?.trim() ?? "";
            if (!activeProvider) {
                return "";
            }
            const rawUserInfo = await credentialService.load(`oauth:${activeProvider}:user_info`);
            return readTelemetryOAuthUserId(rawUserInfo);
        }
        catch (error) {
            if (!isCredentialDecryptError(error)) {
                throw error;
            }
            log.warn(undefined, "skip telemetry user id: OAuth credential decrypt failed", error);
            return "";
        }
    };
}
export function createTelemetryAuthorizationLoader(credentialService: Pick<ICredentialService, "load">): (userId: string) => Promise<string | null> {
    return async (userId) => {
        if (!userId)
            return null;
        try {
            const provider = (await credentialService.load("oauth:active_provider"))?.trim();
            if (provider !== "zai" && provider !== "bigmodel")
                return null;
            const readUserId = async () => readTelemetryOAuthUserId(await credentialService.load(`oauth:${provider}:user_info`));
            if ((await readUserId()) !== userId)
                return null;
            const jwt = (await credentialService.load("lcodejwttoken"))?.trim();
            if ((await credentialService.load("oauth:active_provider"))?.trim() !== provider ||
                (await readUserId()) !== userId)
                return null;
            return jwt && /^[\x21-\x7e]+$/.test(jwt) ? `Bearer ${jwt}` : null;
        }
        catch {
            return null;
        }
    };
}
export function createTelemetryMarketingParamsLoader(credentialService: ICredentialService): () => Promise<import("@lcode/shared").OAuthLoginAttribution | null> {
    const repo = new OAuthCredentialRepo(credentialService);
    return () => repo.loadLoginAttribution();
}
function readTelemetryOAuthUserId(rawUserInfo: string | null): string {
    if (!rawUserInfo) {
        return "";
    }
    try {
        const parsed = JSON.parse(rawUserInfo) as { id?: unknown; user_id?: unknown; };
        const id = typeof parsed.id === "string" ? parsed.id : "";
        const userId = typeof parsed.user_id === "string" ? parsed.user_id : "";
        return id.trim() || userId.trim();
    }
    catch {
        return "";
    }
}
export function disposeServiceResources(services: ServiceCollection): void {
    managedTerminalOwners.get(services)?.disposeAll();
    void managedRuntimeEnvironmentDisposers
        .get(services)?.()
        .catch((error) => {
        createServiceLogger("runtime-environment").warn("\u8FD0\u884C\u73AF\u5883\u505C\u6B62\u672A\u786E\u8BA4", error);
    });
    managedGitBackupDisposers.get(services)?.();
    managedGitBackupDisposers.delete(services);
    const disposableServices = [
        services.getOptional(ITerminalService),
        services.getOptional(ILCodeTaskService),
        services.getOptional(ILCodeAgentService),
        services.getOptional(ILCodeSessionService),
        services.getOptional(IFileWatcherService),
        services.getOptional(IOffPeakTaskService),
    ].filter((service) => service !== undefined);
    for (const service of disposableServices) {
        if (hasDisposeAll(service)) {
            service.disposeAll();
        }
    }
    const managedCuaHelperHost = managedCuaHelperHosts.get(services);
    if (managedCuaHelperHost) {
        void managedCuaHelperHost.stop().catch(() => { });
    }
    for (const repo of sharedSqliteRepos.get(services) ?? [])
        repo.close();
    sharedSqliteRepos.delete(services);
    providerRuntimes.get(services)?.dispose();
    for (const dispose of providerProvisioningTriggerDisposers.get(services) ?? [])
        dispose();
    providerProvisioningTriggerDisposers.delete(services);
    providerProvisioningSources.delete(services);
    managedHostApiNetworkTransports.get(services)?.dispose();
}
export async function disposeServiceResourcesAndWait(services: ServiceCollection): Promise<void> {
    await managedTerminalOwners.get(services)?.disposeAllAndWait();
    managedTerminalOwners.delete(services);
    managedGitBackupDisposers.get(services)?.();
    managedGitBackupDisposers.delete(services);
    const disposableServices = [
        services.getOptional(ITerminalService),
        services.getOptional(ILCodeTaskService),
        services.getOptional(ILCodeAgentService),
        services.getOptional(ILCodeSessionService),
        services.getOptional(IFileWatcherService),
        services.getOptional(IOffPeakTaskService),
    ].filter((service) => service !== undefined);
    for (const service of disposableServices) {
        if (hasDisposeAllAndWait(service)) {
            await service.disposeAllAndWait();
        }
        else if (hasDisposeAll(service)) {
            service.disposeAll();
        }
    }
    await managedRuntimeEnvironmentDisposers.get(services)?.();
    managedRuntimeEnvironmentDisposers.delete(services);
    const managedCuaHelperHost = managedCuaHelperHosts.get(services);
    if (managedCuaHelperHost) {
        await managedCuaHelperHost.stop().catch(() => { });
    }
    for (const repo of sharedSqliteRepos.get(services) ?? [])
        repo.close();
    sharedSqliteRepos.delete(services);
    providerRuntimes.get(services)?.dispose();
    for (const dispose of providerProvisioningTriggerDisposers.get(services) ?? [])
        dispose();
    providerProvisioningTriggerDisposers.delete(services);
    providerProvisioningSources.delete(services);
    await managedHostApiNetworkTransports
        .get(services)
        ?.disposeAndWait()
        .catch(() => { });
}
