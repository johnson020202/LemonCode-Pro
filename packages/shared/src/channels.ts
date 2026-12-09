import type { ResourceUsageSnapshot, LoadCliMcpFromUserDirectoryRequest, LoadCliMcpFromUserDirectoryResult, MigrateLegacyCommonMcpRequest, MigrateLegacyCommonMcpResult, SaveCliMcpToUserDirectoryRequest } from "./index.js";
import type { OAuthStateRegistration } from "./oauth.js";
import type { AppSettings, Locale } from "./protocol.js";
import type { StorageCleanRequest, StorageCleanResult, StorageUsageSnapshot } from "./storage.js";
import type { ArmsCustomEventPayload, ConfigureFinalArmsCustomEventE2ERequest, FinalArmsCustomEventE2EEntry, RendererTelemetryEventPayload, TelemetryRendererContext } from "./telemetry.js";
import type { RendererActionTraceBatchV1, RendererActionTraceConfigV1 } from "./rendererActionTrace.js";
import type { RendererHeapSample } from "./validation.js";
import type { CancelPendingRemoteConnectionRequest, BindRemoteWorkspaceSessionContextRequest, BrowserViewScreenshotSurfacePreparePayload, BrowserViewScreenshotSurfaceReadyPayload, BrowserViewScreenshotSurfaceReleasePayload, BrowserViewCloseTabNotification, BrowserViewCloseTabRequest, BrowserViewResidencyReportPayload, BrowserViewResidencyTransitionPayload, BrowserViewRestoredTabShell, BrowserViewRestoreTabsRequest, BrowserViewViewportChangedPayload, ConnectRemoteRequest, DesktopCommandId, DesktopTitleBarTheme, DockerContainerInfo, EmbeddedBrowserOpenUrlRequest, EditorInfo, CreateTempTextAttachmentRequest, CreateTempTextAttachmentResult, SaveFileRequest, SaveFileResult, PrintPageToPdfResult, OpenInEditorOptions, PostUpdateReleaseNotesPayload, RemoteSessionClosedEvent, SSHConfigAliasOption, TaskNotificationPayload, WSLDistro, UpdateCheckResultPayload, UpdateStatePayload, DesktopZoomState, DesktopWindowChromeState, WindowControlsOverlayMetrics, WindowControlsOverlayReadyPayload } from "./platform.js";
import type { BrowserViewportSize } from "./browser-use/command-metadata.js";
import type { RemoteControlConfigSnapshot, RemoteControlConfigSetRequest, RemoteControlConfigSetResult, RemoteControlTestResult, RemoteDeviceRevokeRequest, RemoteDevicesRefreshResult, RemotePairingDecideRequest, RemotePairingStartRequest, RemotePairingStartResult, RemotePairingStatePush } from "./remoteControl.js";
import type { CuaAccessibilitySettingsResult, OpenCuaPermissionOnboardingOptions, PrepareCuaHelperPermissionDragResult } from "./cuaAccessibilitySettings.js";
export const ServiceChannels = {
  File: "file",
  MediaPreview: "media-preview",
  System: "system",
  Terminal: "terminal",
  Git: "git",
  Worktree: "worktree",
  GitCheckpoint: "git-checkpoint",
  Setting: "setting",
  Credential: "credential",
  CuaPermission: "cua-permission",
  CuaPipSession: "cua-pip-session",
  Broadcast: "broadcast",
  LCodeTask: "lcode-task",
  WindowController: "window-controller",
  LCodeAgent: "lcode-agent",
  LCodeSession: "lcode-session",
  ConversationShare: "conversation-share",
  FileWatcher: "file-watcher",
  OAuth: "oauth",
  ProviderSettings: "provider-settings",
  ModelSelection: "model-selection",
  ProviderProvisioningTarget: "provider-provisioning-target",
  UsageStats: "usage-stats",
  CodingPlanSubscription: "coding-plan-subscription",
  ClientConfig: "client-config",
  ClientScenes: "client-scenes",
  Skills: "skills",
  SkillSync: "skill-sync",
  McpSync: "mcp-sync",
  PluginSync: "plugin-sync",
  Plugins: "plugins",
  PluginManagement: "plugin-management",
  Subagents: "subagents",
  Commands: "commands",
  Hooks: "hooks",
  Memory: "memory",
  SettingsSync: "settings-sync",
  Feedback: "feedback",
  PromptAttachmentTransfer: "prompt-attachment-transfer",
  OffPeakTask: "off-peak-task",
  OnboardingRecord: "onboarding-record",
  GitBackup: "git-backup",
} as const;
export type ServiceChannelName = (typeof ServiceChannels)[keyof typeof ServiceChannels];
export const PlatformChannels = {
  SelectDirectory: "lcode:select-directory",
  SelectFile: "lcode:select-file",
  SelectFiles: "lcode:select-files",
  CreateTempTextAttachment: "lcode:create-temp-text-attachment",
  SaveFile: "lcode:save-file",
  PrintToPdf: "lcode:print-to-pdf",
  RemoteConnectionLog: "lcode:remote-connection-log",
  RemoteSessionClosed: "lcode:remote-session-closed",
  ActivateOrSetWorkspace: "lcode:activate-or-set-workspace",
  RemotePairingStart: "lcode:remote-pairing-start",
  RemotePairingStop: "lcode:remote-pairing-stop",
  RemotePairingDecide: "lcode:remote-pairing-decide",
  RemotePairingState: "lcode:remote-pairing-state",
  RemoteDevicesRefresh: "lcode:remote-devices-refresh",
  RemoteDeviceRevoke: "lcode:remote-device-revoke",
  RemoteControlConfigGet: "lcode:remote-control-config-get",
  RemoteControlConfigSet: "lcode:remote-control-config-set",
  RemoteControlTest: "lcode:remote-control-test",
  ConnectRemote: "lcode:connect-remote",
  CancelPendingRemoteConnection: "lcode:cancel-pending-remote-connection",
  BindRemoteWorkspaceSessionContext: "lcode:bind-remote-workspace-session-context",
  DisposeRemoteSession: "lcode:dispose-remote-session",
  IsDockerAvailable: "lcode:is-docker-available",
  ListWSLDistros: "lcode:list-wsl-distros",
  ListDockerContainers: "lcode:list-docker-containers",
  ListSSHConfigAliases: "lcode:list-ssh-config-aliases",
  LoadMcpFromUserDirectory: "lcode:load-mcp-from-user-directory",
  SaveMcpToUserDirectory: "lcode:save-mcp-to-user-directory",
  Log: "lcode:log",
  SyncWindowTabs: "lcode:sync-window-tabs",
  SyncWindowUnreadCount: "lcode:sync-window-unread-count",
  SyncActiveTaskSession: "lcode:sync-active-task-session",
  SyncAppSettings: "lcode:sync-app-settings",
  SetShortcutRecordingActive: "lcode:set-shortcut-recording-active",
  FocusTab: "lcode:focus-tab",
  NewTab: "lcode:new-tab",
  CloseActiveContextRequest: "lcode:close-active-context-request",
  OpenBrowserUrl: "lcode:open-browser-url",
  BrowserViewReady: "lcode:browser-view-ready",
  BrowserViewOperation: "lcode:browser-view-operation",
  BrowserViewVisibility: "lcode:browser-view-visibility",
  BrowserViewViewportChanged: "lcode:browser-view-viewport-changed",
  BrowserViewScreenshotSurfacePrepare: "lcode:browser-view-screenshot-surface-prepare",
  BrowserViewScreenshotSurfaceReady: "lcode:browser-view-screenshot-surface-ready",
  BrowserViewScreenshotSurfaceRelease: "lcode:browser-view-screenshot-surface-release",
  BrowserViewCloseTab: "lcode:browser-view-close-tab",
  BrowserViewSuspend: "lcode:browser-view-suspend",
  BrowserViewRestore: "lcode:browser-view-restore",
  NewTask: "lcode:new-task",
  OpenWorkspace: "lcode:open-workspace",
  OpenWorkspacePath: "lcode:open-workspace-path",
  OpenFeedbackDialog: "lcode:open-feedback-dialog",
  OpenTicketsPanel: "lcode:open-tickets-panel",
  WindowFullscreenChanged: "lcode:window-fullscreen-changed",
  GetDesktopWindowChromeState: "lcode:get-desktop-window-chrome-state",
  DesktopWindowChromeStateChanged: "lcode:desktop-window-chrome-state-changed",
  WindowControlsOverlayChanged: "lcode:window-controls-overlay-changed",
  WindowControlsOverlayReady: "lcode:window-controls-overlay-ready",
  GetResourceUsageSnapshot: "lcode:get-resource-usage-snapshot",
  SetResourceUsageSamplingActive: "lcode:set-resource-usage-sampling-active",
  OpenResourceManager: "lcode:open-resource-manager",
  StorageStartScan: "lcode:storage-start-scan",
  StorageCancelScan: "lcode:storage-cancel-scan",
  StorageGetSnapshot: "lcode:storage-get-snapshot",
  StorageClean: "lcode:storage-clean",
  StorageRevealPath: "lcode:storage-reveal-path",
  StorageScanProgress: "lcode:storage-scan-progress",
  OpenExternal: "lcode:open-external",
  CanOpenCommunity: "lcode:can-open-community",
  OpenInFileManager: "lcode:open-in-file-manager",
  OpenExternalFile: "lcode:open-external-file",
  OpenCuaPermissionOnboarding: "lcode:open-cua-permission-onboarding",
  CancelCuaPermissionOnboarding: "lcode:cancel-cua-permission-onboarding",
  PrepareCuaHelperPermissionDrag: "lcode:prepare-cua-helper-permission-drag",
  StartCuaHelperPermissionDrag: "lcode:start-cua-helper-permission-drag",
  NotifyCuaHelperPermissionDragEnded: "lcode:notify-cua-helper-permission-drag-ended",
  OAuthRegisterState: "lcode:oauth-register-state",
  OAuthCallback: "lcode:oauth-callback",
  PaymentCallback: "lcode:payment-callback",
  ShareImport: "lcode:share-import",
  OAuthCallbackHandled: "lcode:oauth-callback-handled",
  RendererReady: "lcode:renderer-ready",
  SyncTelemetryContext: "lcode:sync-telemetry-context",
  ReportTelemetryEvent: "lcode:report-telemetry-event",
  ReportArmsCustomEvent: "lcode:report-arms-custom-event",
  GetRendererActionTraceConfig: "lcode:get-renderer-action-trace-config",
  RendererActionTraceConfigChanged: "lcode:renderer-action-trace-config-changed",
  ReportRendererActionTraceBatch: "lcode:report-renderer-action-trace-batch",
  ReportRendererHeapSample: "lcode:report-renderer-heap-sample",
  ReportLocalTtftBatch: "lcode:report-local-ttft-batch",
  ReadFinalArmsCustomEventsE2E: "lcode:e2e:read-final-arms-custom-events",
  ClearFinalArmsCustomEventsE2E: "lcode:e2e:clear-final-arms-custom-events",
  ConfigureFinalArmsCustomEventsE2E: "lcode:e2e:configure-final-arms-custom-events",
  ShowTaskNotification: "lcode:show-task-notification",
  TaskNotificationSound: "lcode:task-notification-sound",
  TaskNotificationClick: "lcode:task-notification-click",
  ExportLogs: "lcode:export-logs",
  CaptureWindowScreenshot: "lcode:capture-window-screenshot",
  BrowserViewAttachGuest: "lcode:browser-view-attach-guest",
  BrowserViewDetachGuest: "lcode:browser-view-detach-guest",
  BrowserViewCloseTabFromRenderer: "lcode:browser-view-close-tab-from-renderer",
  BrowserViewReportResidency: "lcode:browser-view-report-residency",
  BrowserViewSuspendReady: "lcode:browser-view-suspend-ready",
  BrowserViewEnsureResident: "lcode:browser-view-ensure-resident",
  BrowserViewRestoreTabs: "lcode:browser-view-restore-tabs",
  BrowserViewUpdateViewport: "lcode:browser-view-update-viewport",
  EmbeddedBrowserJavaScriptDialog: "lcode:embedded-browser-javascript-dialog",
  ImportChromeBrowserData: "lcode:import-chrome-browser-data",
  ClearEmbeddedBrowserData: "lcode:clear-embedded-browser-data",
  UpdateReady: "lcode:update-ready",
  UpdateCheckResult: "lcode:update-check-result",
  UpdateStateChanged: "lcode:update-state-changed",
  GetUpdateState: "lcode:get-update-state",
  DownloadUpdate: "lcode:download-update",
  CancelUpdateDownload: "lcode:cancel-update-download",
  OpenUpdateStatusWindow: "lcode:open-update-status-window",
  GetAutoUpdatePreferences: "lcode:get-auto-update-preferences",
  SetAutoDownloadAndInstallUpdates: "lcode:set-auto-download-and-install-updates",
  GetDesktopSessionActivity: "lcode:get-desktop-session-activity",
  GetDesktopZoomLevel: "lcode:get-desktop-zoom-level",
  DesktopZoomLevelChanged: "lcode:desktop-zoom-level-changed",
  GetLCodeStdioTapDevState: "lcode:get-lcode-stdio-tap-dev-state",
  SettingsChanged: "lcode:settings-changed",
  ApplicationLocaleChanged: "lcode:application-locale-changed",
  GetSystemLocale: "lcode:get-system-locale",
  GetSystemUsername: "lcode:get-system-username",
  PostUpdateReleaseNotes: "lcode:post-update-release-notes",
  AcknowledgePostUpdateReleaseNotes: "lcode:ack-post-update-release-notes",
  SkipUpdateVersion: "lcode:skip-update-version",
  QuitAndInstallUpdate: "lcode:quit-and-install-update",
  GetInstalledEditors: "lcode:get-installed-editors",
  GetApplicationIcon: "lcode:get-application-icon",
  OpenInEditor: "lcode:open-in-editor",
  ExecuteDesktopCommand: "lcode:execute-desktop-command",
  SetApplicationLocale: "lcode:set-application-locale",
  SetTitleBarTheme: "lcode:set-title-bar-theme",
  MigrateLegacyCommonMcp: "lcode:migrate-legacy-common-mcp",
  GetDeviceId: "lcode:get-device-id",
} as const;
export type PlatformChannelName = (typeof PlatformChannels)[keyof typeof PlatformChannels];
export const EmbeddedBrowserWebviewChannels = { WheelBoundary: "lcode:embedded-browser-wheel-boundary", } as const;
export interface EmbeddedBrowserWheelBoundaryPayload { deltaX: number; deltaY: number; }
export const CodingPlanWebviewChannels = { PurchaseComplete: "lcode:coding-plan-purchase-complete", } as const;
export interface CodingPlanPurchaseCompletePayload { provider: "zai" | "bigmodel"; timestamp: number; }
export type CodingPlanWebviewLocale = "zh-CN" | "en-US";
export interface CodingPlanWebviewLangChangeDetail { locale: CodingPlanWebviewLocale; }
export const InternalChannels = {
  DatabaseStartupState: "lcode:database-startup-state",
  DatabaseStartupControl: "lcode:database-startup-control",
  ServicePort: "lcode:service-port",
  ScopedServicePort: "lcode:scoped-service-port",
  ScopedServicePortReady: "lcode:scoped-service-port-ready",
  TaskNotificationSound: "lcode:task-notification-sound",
} as const;
export const LCODE_RPC_CLIENT_MODE_HEADER = "x-lcode-rpc-client-mode";
export const LCODE_RPC_HOST_CAPABILITY_HEADER = "x-lcode-rpc-host-capability";
export const HostMessageTypes = {
  DatabaseStartupControl: "database-startup-control",
  InitLocal: "init-local",
  ConnectRemoteWorkspace: "connect-remote-workspace",
  CancelRemoteWorkspaceConnect: "cancel-remote-workspace-connect",
  BindRemoteWorkspaceContext: "bind-remote-workspace-context",
  DisposeRemoteWorkspaceSession: "dispose-remote-workspace-session",
  AttachServicePort: "attach-service-port",
  ResendServicePortInit: "resend-service-port-init",
  DetachServicePort: "detach-service-port",
  Dispose: "dispose",
  Broadcast: "broadcast",
  BroadcastClaimResult: "broadcast-claim-result",
  TaskRealtimeDeliver: "task-realtime-deliver",
  TaskRunLeaseResult: "task-run-lease-result",
  TaskOwnerCommandDeliver: "task-owner-command-deliver",
  TaskOwnerCommandResult: "task-owner-command-result",
  SessionMessageDeliver: "session-message-deliver",
  SessionMessageDeliveryResult: "session-message-delivery-result",
  FeedbackLogArchiveResult: "feedback-log-archive-result",
  CronRun: "cron-run",
  OffPeakRun: "off-peak-run",
  BrowserExecuteResult: "browser-execute-result",
  LocalMediaPreviewPathAuthorizeResult: "local-media-preview-path-authorize-result",
  CuaPipFocusChanged: "cua-pip-focus-changed",
  ProviderProvisioningExecute: "provider-provisioning-execute",
  ResourceUsageSnapshotRequest: "resource-usage-snapshot-request",
  ResourceUsageSnapshotCancel: "resource-usage-snapshot-cancel",
} as const;
export const HostResponseTypes = {
  DatabaseStartupState: "database-startup-state",
  RemoteWorkspaceConnectionLog: "remote-workspace-connection-log",
  RemoteWorkspaceConnected: "remote-workspace-connected",
  RemoteWorkspaceConnectFailed: "remote-workspace-connect-failed",
  RemoteWorkspaceClosed: "remote-workspace-closed",
  Log: "log",
  AgentProcessSpawned: "agent-process-spawned",
  AgentProcessReady: "agent-process-ready",
  AgentProcessExited: "agent-process-exited",
  AgentProcessError: "agent-process-error",
  AgentProcessException: "agent-process-exception",
  AgentResourceSample: "agent-resource-sample",
  HostResourceSample: "host-resource-sample",
  McpTelemetry: "mcp-telemetry",
  McpResourceSamples: "mcp-resource-samples",
  ToolExecResource: "tool-exec-resource",
  SessionCreateTelemetry: "session-create-telemetry",
  ResourceUsageSnapshotResult: "resource-usage-snapshot-result",
  AgentRunningTaskCountChanged: "agent-running-task-count-changed",
  WorkspaceRunningTaskCountChanged: "workspace-running-task-count-changed",
  CuaOperationState: "cua-operation-state",
  RemoteWorkspaceAcquired: "remote-workspace-acquired",
  Broadcast: "broadcast",
  BroadcastClaimRequest: "broadcast-claim-request",
  BroadcastClaimCommit: "broadcast-claim-commit",
  BroadcastClaimRelease: "broadcast-claim-release",
  TaskRealtimePublish: "task-realtime-publish",
  TaskStreamOpPublish: "task-stream-op-publish",
  TaskRunLeaseAcquire: "task-run-lease-acquire",
  TaskRunLeaseRelease: "task-run-lease-release",
  TaskOwnerCommandRequest: "task-owner-command-request",
  TaskOwnerCommandResult: "task-owner-command-result",
  SessionMessageSendRequested: "session-message-send-requested",
  SessionRouteAnnounce: "session-route-announce",
  SessionMessageDeliverResult: "session-message-deliver-result",
  FeedbackLogArchiveRequest: "feedback-log-archive-request",
  CronRunResult: "cron-run-result",
  OffPeakRunResult: "off-peak-run-result",
  CronSchedulerWakeRequest: "cron-scheduler-wake-request",
  OffPeakSchedulerWakeRequest: "off-peak-scheduler-wake-request",
  BrowserExecuteRequest: "browser-execute-request",
  LocalMediaPreviewPathAuthorizeRequest: "local-media-preview-path-authorize-request",
  NetworkTelemetryBatch: "network-telemetry-batch",
  ProviderProvisioningSourceChanged: "provider-provisioning-source-changed",
  ProviderProvisioningExecutionResult: "provider-provisioning-execution-result",
} as const;
export interface PlatformChannelMap {
  [PlatformChannels.SelectDirectory]: { request: void; response: string | null; };
  [PlatformChannels.SelectFile]: { request: void; response: string | null; };
  [PlatformChannels.SelectFiles]: { request: void; response: string[]; };
  [PlatformChannels.CreateTempTextAttachment]: { request: CreateTempTextAttachmentRequest; response: CreateTempTextAttachmentResult; };
  [PlatformChannels.SaveFile]: { request: SaveFileRequest; response: SaveFileResult; };
  [PlatformChannels.PrintToPdf]: { request: void; response: PrintPageToPdfResult; };
  [PlatformChannels.RemoteConnectionLog]: {
    request: {
      label: string;
      requestId?: string;
      sessionId?: string;
      level: "info" | "warn" | "error";
      source: string;
      message: string;
      timestamp: string;
    };
    response: void;
  };
  [PlatformChannels.RemoteSessionClosed]: { request: RemoteSessionClosedEvent; response: void; };
  [PlatformChannels.ActivateOrSetWorkspace]: { request: string; response: { activated: boolean }; };
  [PlatformChannels.RemotePairingStart]: { request: RemotePairingStartRequest; response: RemotePairingStartResult; };
  [PlatformChannels.RemotePairingStop]: { request: void; response: void; };
  [PlatformChannels.RemotePairingDecide]: { request: RemotePairingDecideRequest; response: void; };
  [PlatformChannels.RemotePairingState]: { request: RemotePairingStatePush; response: void; };
  [PlatformChannels.RemoteDevicesRefresh]: { request: void; response: RemoteDevicesRefreshResult; };
  [PlatformChannels.RemoteDeviceRevoke]: { request: RemoteDeviceRevokeRequest; response: void; };
  [PlatformChannels.RemoteControlConfigGet]: { request: void; response: RemoteControlConfigSnapshot; };
  [PlatformChannels.RemoteControlConfigSet]: { request: RemoteControlConfigSetRequest; response: RemoteControlConfigSetResult; };
  [PlatformChannels.RemoteControlTest]: { request: void; response: RemoteControlTestResult; };
  [PlatformChannels.OpenWorkspacePath]: { request: string; response: void; };
  [PlatformChannels.ConnectRemote]: { request: ConnectRemoteRequest; response: { success: boolean; error?: string; sessionId?: string }; };
  [PlatformChannels.CancelPendingRemoteConnection]: { request: CancelPendingRemoteConnectionRequest; response: void; };
  [PlatformChannels.BindRemoteWorkspaceSessionContext]: { request: BindRemoteWorkspaceSessionContextRequest; response: void; };
  [PlatformChannels.DisposeRemoteSession]: { request: string; response: void; };
  [PlatformChannels.IsDockerAvailable]: { request: void; response: boolean; };
  [PlatformChannels.ListWSLDistros]: { request: void; response: WSLDistro[]; };
  [PlatformChannels.ListDockerContainers]: { request: void; response: DockerContainerInfo[]; };
  [PlatformChannels.ListSSHConfigAliases]: { request: void; response: SSHConfigAliasOption[]; };
  [PlatformChannels.LoadMcpFromUserDirectory]: { request: LoadCliMcpFromUserDirectoryRequest; response: LoadCliMcpFromUserDirectoryResult; };
  [PlatformChannels.SaveMcpToUserDirectory]: { request: SaveCliMcpToUserDirectoryRequest; response: { success: boolean; error?: string }; };
  [PlatformChannels.MigrateLegacyCommonMcp]: { request: MigrateLegacyCommonMcpRequest; response: MigrateLegacyCommonMcpResult; };
  [PlatformChannels.Log]: { request: { level: "info" | "warn" | "error"; args: unknown[] }; response: void; };
  [PlatformChannels.SyncWindowUnreadCount]: { request: number; response: void; };
  [PlatformChannels.SyncAppSettings]: { request: Partial<AppSettings>; response: void; };
  [PlatformChannels.GetResourceUsageSnapshot]: { request: void; response: ResourceUsageSnapshot; };
  [PlatformChannels.SetResourceUsageSamplingActive]: { request: boolean; response: void; };
  [PlatformChannels.StorageStartScan]: { request: void; response: { jobId: string }; };
  [PlatformChannels.StorageCancelScan]: { request: string; response: void; };
  [PlatformChannels.StorageGetSnapshot]: { request: void; response: StorageUsageSnapshot | null; };
  [PlatformChannels.StorageClean]: { request: StorageCleanRequest; response: StorageCleanResult; };
  [PlatformChannels.StorageRevealPath]: { request: string; response: void; };
  [PlatformChannels.OpenExternal]: { request: string; response: void; };
  [PlatformChannels.OpenBrowserUrl]: { request: EmbeddedBrowserOpenUrlRequest; response: void; };
  [PlatformChannels.BrowserViewReady]: {
    request: {
      workspaceKey: string;
      remoteSessionId?: string;
      sessionId: string;
      tabId: string;
      browserId: string;
      browserGeneration: number;
    };
    response: void;
  };
  [PlatformChannels.BrowserViewVisibility]: {
    request: {
      visible: boolean;
      workspaceKey: string;
      remoteSessionId: string | undefined;
      sessionId: string;
      tabId?: string;
      browserId: string;
      browserGeneration: number;
    };
    response: void;
  };
  [PlatformChannels.BrowserViewViewportChanged]: { request: BrowserViewViewportChangedPayload; response: void; };
  [PlatformChannels.BrowserViewScreenshotSurfacePrepare]: { request: BrowserViewScreenshotSurfacePreparePayload; response: void; };
  [PlatformChannels.BrowserViewScreenshotSurfaceReady]: { request: BrowserViewScreenshotSurfaceReadyPayload; response: void; };
  [PlatformChannels.BrowserViewScreenshotSurfaceRelease]: { request: BrowserViewScreenshotSurfaceReleasePayload; response: void; };
  [PlatformChannels.BrowserViewCloseTab]: { request: BrowserViewCloseTabNotification; response: void; };
  [PlatformChannels.BrowserViewSuspend]: { request: BrowserViewResidencyTransitionPayload; response: void; };
  [PlatformChannels.BrowserViewRestore]: { request: BrowserViewResidencyTransitionPayload; response: void; };
  [PlatformChannels.CanOpenCommunity]: { request: Locale; response: boolean; };
  [PlatformChannels.OpenInFileManager]: { request: string; response: { success: boolean; error?: string }; };
  [PlatformChannels.OpenExternalFile]: { request: string; response: { success: boolean; error?: string }; };
  [PlatformChannels.OpenCuaPermissionOnboarding]: { request: OpenCuaPermissionOnboardingOptions | undefined; response: CuaAccessibilitySettingsResult; };
  [PlatformChannels.PrepareCuaHelperPermissionDrag]: { request: undefined; response: PrepareCuaHelperPermissionDragResult; };
  [PlatformChannels.StartCuaHelperPermissionDrag]: { request: undefined; response: void; };
  [PlatformChannels.NotifyCuaHelperPermissionDragEnded]: { request: undefined; response: void; };
  [PlatformChannels.CancelCuaPermissionOnboarding]: { request: { operationId: string }; response: void; };
  [PlatformChannels.OAuthRegisterState]: { request: OAuthStateRegistration; response: void; };
  [PlatformChannels.OAuthCallback]: { request: string; response: void; };
  [PlatformChannels.PaymentCallback]: { request: string; response: void; };
  [PlatformChannels.ShareImport]: { request: { shareCode: string }; response: void; };
  [PlatformChannels.OAuthCallbackHandled]: { request: void; response: void; };
  [PlatformChannels.RendererReady]: { request: void; response: void; };
  [PlatformChannels.SyncTelemetryContext]: { request: TelemetryRendererContext; response: void; };
  [PlatformChannels.ReportTelemetryEvent]: { request: RendererTelemetryEventPayload; response: void; };
  [PlatformChannels.ReportArmsCustomEvent]: { request: ArmsCustomEventPayload; response: void; };
  [PlatformChannels.GetRendererActionTraceConfig]: { request: void; response: RendererActionTraceConfigV1; };
  [PlatformChannels.RendererActionTraceConfigChanged]: { request: RendererActionTraceConfigV1; response: void; };
  [PlatformChannels.ReportRendererActionTraceBatch]: { request: RendererActionTraceBatchV1; response: void; };
  [PlatformChannels.ReportRendererHeapSample]: { request: RendererHeapSample; response: void; };
  [PlatformChannels.ReadFinalArmsCustomEventsE2E]: { request: void; response: FinalArmsCustomEventE2EEntry[]; };
  [PlatformChannels.ClearFinalArmsCustomEventsE2E]: { request: void; response: void; };
  [PlatformChannels.ConfigureFinalArmsCustomEventsE2E]: { request: ConfigureFinalArmsCustomEventE2ERequest; response: void; };
  [PlatformChannels.ShowTaskNotification]: { request: TaskNotificationPayload; response: void; };
  [PlatformChannels.TaskNotificationSound]: { request: void; response: void; };
  [PlatformChannels.TaskNotificationClick]: { request: string; response: void; };
  [PlatformChannels.WindowFullscreenChanged]: { request: boolean; response: void; };
  [PlatformChannels.GetDesktopWindowChromeState]: { request: void; response: DesktopWindowChromeState; };
  [PlatformChannels.DesktopWindowChromeStateChanged]: { request: DesktopWindowChromeState; response: void; };
  [PlatformChannels.WindowControlsOverlayChanged]: { request: WindowControlsOverlayMetrics; response: void; };
  [PlatformChannels.WindowControlsOverlayReady]: { request: WindowControlsOverlayReadyPayload; response: void; };
  [PlatformChannels.ExportLogs]: { request: void; response: { success: boolean; path?: string; error?: string }; };
  [PlatformChannels.CaptureWindowScreenshot]: { request: void; response: { dataBase64: string; filename: string; contentType: string; size: number; } | null; };
  [PlatformChannels.BrowserViewAttachGuest]: {
    request: {
      key: string;
      webContentsId: number;
      active?: boolean;
      workspaceKey?: string;
      remoteSessionId?: string;
      sessionId?: string;
      residencyGeneration?: number;
    };
    response: void;
  };
  [PlatformChannels.BrowserViewDetachGuest]: { request: { key: string; webContentsId: number }; response: boolean; };
  [PlatformChannels.BrowserViewCloseTabFromRenderer]: { request: BrowserViewCloseTabRequest; response: void; };
  [PlatformChannels.BrowserViewReportResidency]: { request: BrowserViewResidencyReportPayload; response: void; };
  [PlatformChannels.BrowserViewSuspendReady]: { request: { tabId: string; generation: number }; response: void; };
  [PlatformChannels.BrowserViewEnsureResident]: { request: BrowserViewCloseTabRequest; response: void; };
  [PlatformChannels.BrowserViewRestoreTabs]: { request: BrowserViewRestoreTabsRequest; response: BrowserViewRestoredTabShell[]; };
  [PlatformChannels.BrowserViewUpdateViewport]: { request: { tabId: string; viewport: BrowserViewportSize | null }; response: void; };
  [PlatformChannels.EmbeddedBrowserJavaScriptDialog]: { request: { type: "alert" | "confirm"; message: string; }; response: { handled: boolean; value?: boolean; }; };
  [PlatformChannels.UpdateReady]: { request: string; response: void; };
  [PlatformChannels.UpdateCheckResult]: { request: UpdateCheckResultPayload; response: void; };
  [PlatformChannels.UpdateStateChanged]: { request: UpdateStatePayload; response: void; };
  [PlatformChannels.GetUpdateState]: { request: void; response: UpdateStatePayload; };
  [PlatformChannels.DownloadUpdate]: { request: void; response: void; };
  [PlatformChannels.CancelUpdateDownload]: { request: void; response: void; };
  [PlatformChannels.OpenUpdateStatusWindow]: { request: void; response: void; };
  [PlatformChannels.GetAutoUpdatePreferences]: { request: void; response: { autoDownloadAndInstallUpdates: boolean; }; };
  [PlatformChannels.SetAutoDownloadAndInstallUpdates]: { request: boolean; response: void; };
  [PlatformChannels.SettingsChanged]: { request: void; response: void; };
  [PlatformChannels.ApplicationLocaleChanged]: { request: Locale; response: void; };
  [PlatformChannels.GetSystemLocale]: { request: void; response: Locale; };
  [PlatformChannels.GetDesktopSessionActivity]: { request: void; response: { runningAgentSessionCount: number; }; };
  [PlatformChannels.GetDesktopZoomLevel]: { request: void; response: DesktopZoomState; };
  [PlatformChannels.DesktopZoomLevelChanged]: { request: DesktopZoomState; response: void; };
  [PlatformChannels.PostUpdateReleaseNotes]: { request: PostUpdateReleaseNotesPayload; response: void; };
  [PlatformChannels.AcknowledgePostUpdateReleaseNotes]: { request: string; response: void; };
  [PlatformChannels.SkipUpdateVersion]: { request: string; response: void; };
  [PlatformChannels.QuitAndInstallUpdate]: { request: void; response: void; };
  [PlatformChannels.GetInstalledEditors]: { request: void; response: EditorInfo[]; };
  [PlatformChannels.GetApplicationIcon]: { request: string | import("./platform.js").ApplicationIconRequest; response: import("./platform.js").ApplicationIconInfo | null; };
  [PlatformChannels.OpenInEditor]: { request: { editorId: string; path: string; options?: OpenInEditorOptions }; response: { success: boolean; error?: string }; };
  [PlatformChannels.CloseActiveContextRequest]: { request: void; response: void; };
  [PlatformChannels.ExecuteDesktopCommand]: { request: DesktopCommandId; response: unknown; };
  [PlatformChannels.SetApplicationLocale]: { request: Locale; response: void; };
  [PlatformChannels.SetTitleBarTheme]: { request: DesktopTitleBarTheme; response: void; };
}
