import type { DockerConnectOptions, RemoteTarget, SSHConnectOptions, WSLConnectOptions } from "./remoteTarget.js";
import type { LoadCliMcpFromUserDirectoryRequest, LoadCliMcpFromUserDirectoryResult, MigrateLegacyCommonMcpRequest, MigrateLegacyCommonMcpResult, SaveCliMcpToUserDirectoryRequest } from "./mcp.js";
import type { OAuthStateRegistration } from "./oauth.js";
import type { AppSettings, Locale } from "./protocol.js";
import type { ArmsCustomEventPayload, RendererTelemetryEventPayload } from "./telemetry.js";
import type { RendererActionTraceBatchV1, RendererActionTraceConfigV1 } from "./rendererActionTrace.js";
import type { RendererHeapSample } from "./validation.js";
import type { CuaAccessibilitySettingsResult, OpenCuaPermissionOnboardingOptions, PrepareCuaHelperPermissionDragResult } from "./cuaAccessibilitySettings.js";
import type { BrowserViewportSize } from "./browser-use/command-metadata.js";
import type { RemoteControlConfigSnapshot, RemoteControlConfigSetRequest, RemoteControlConfigSetResult, RemoteControlTestResult, RemoteDevicesRefreshResult, RemotePairingDecideRequest, RemotePairingStartRequest, RemotePairingStartResult, RemotePairingStatePush } from "./remoteControl.js";
import type { PostUpdateReleaseNotesPayload, UpdateCheckResultPayload, UpdateStatePayload } from "./update.js";
export type { PostUpdateReleaseNotesPayload, UpdateCheckResultPayload, UpdateStatePayload } from "./update.js";
export interface TaskNotificationPayload {
    taskId: string;
    status: "running" | "dismiss" | "completed" | "failed" | "permission_request" | "elicitation_request" | "feedback_update";
    requestId?: string;
    title: string;
    body: string;
    startedAt?: number;
}
export interface BrowserViewOperationPayload {
    workspaceKey: string;
    remoteSessionId?: string;
    sessionId: string;
    tabId: string;
    browserId: string;
    browserGeneration: number;
    resetsResizeBaseline?: boolean;
}
export type BrowserTabResidencyState = "live-visible" | "live-background" | "suspend-pending" | "suspended" | "restoring";
export const BROWSER_VIEW_RESTORE_BOOTSTRAP_URL = "lcode-browser-restore://pending";
export interface BrowserViewResidencyReportPayload {
    tabId: string;
    workspaceKey: string;
    remoteSessionId?: string;
    sessionId: string;
    selected: boolean;
    visible: boolean;
    currentTask: boolean;
    loading: boolean;
    restoreUrl?: string | null;
    title?: string | null;
    faviconUrl?: string | null;
}
export interface BrowserViewResidencyTransitionPayload {
    tabId: string;
    workspaceKey: string;
    remoteSessionId: string | undefined;
    sessionId: string;
    browserId: string;
    browserGeneration: number;
    generation: number;
    residency: Extract<BrowserTabResidencyState, "live-visible" | "live-background" | "suspended" | "restoring">;
}
export interface BrowserViewCloseTabRequest { tabId: string; workspaceKey: string; remoteSessionId?: string; sessionId: string; }
export const LOCAL_MEDIA_PREVIEW_SCHEME = "lcode-media";
export function buildLocalMediaPreviewUrl(path: string): string {
    const url = new URL(`${LOCAL_MEDIA_PREVIEW_SCHEME}://local/preview`);
    url.searchParams.set("path", path);
    return url.toString();
}
export interface BrowserViewCloseTabNotification {
    tabId: string;
    workspaceKey?: string;
    remoteSessionId?: string;
    sessionId?: string;
    reason?: "recovery-orphan";
}
export interface BrowserViewRestoredTabShell {
    tabId: string;
    workspaceKey: string;
    remoteSessionId?: string;
    sessionId: string;
    browserId: string;
    browserGeneration: number;
    origin: "agent" | "user";
    restoreUrl: string | null;
    title: string | null;
    faviconUrl: string | null;
    openedAt: number;
    lastSelectedAt: number | null;
}
export interface BrowserViewRestoreTabsRequest { workspaceKey: string; remoteSessionId?: string; sessionId?: string; }
export interface BrowserViewViewportChangedPayload extends BrowserViewOperationPayload { viewport: BrowserViewportSize | null; }
export const BROWSER_SCREENSHOT_SURFACE_PREPARE_TIMEOUT_MS = 3000;
export type BrowserViewSurfaceScaleMode = "current" | "unscaled";
export interface BrowserViewScreenshotSurfacePreparePayload extends BrowserViewOperationPayload {
    requestId: string;
    webContentsId: number;
    viewport: BrowserViewportSize;
    viewportMode?: "natural" | "emulated";
    surfaceScaleMode?: BrowserViewSurfaceScaleMode;
    timeoutMs?: number;
}
export interface BrowserViewScreenshotSurfaceReadyPayload extends BrowserViewScreenshotSurfacePreparePayload { surfaceScale: number; }
export type BrowserViewScreenshotSurfaceReleasePayload = Omit<BrowserViewScreenshotSurfacePreparePayload, "viewport" | "viewportMode" | "surfaceScaleMode" | "timeoutMs">;
export type BrowserGuestAttachRejectReason = "not-found" | "destroyed" | "not-webview" | "closed" | "window-mismatch" | "workspace-mismatch" | "session-mismatch" | "remote-session-mismatch" | "residency-suspended" | "residency-generation-mismatch";
export type BrowserGuestAttachResult = { ok: true; guestGeneration: number; } | { ok: false; reason: BrowserGuestAttachRejectReason; recoveryRequested: boolean; };
export interface EditorInfo { id: string; name: string; iconDataUrl: string; }
export interface ApplicationIconInfo { iconDataUrl: string; }
export type ApplicationIconLocator = { kind: "darwin-bundle-id"; value: string; } | { kind: "windows-executable-path"; value: string; } | { kind: "windows-aumid"; value: string; };
export interface ApplicationIconRequest { locators: ApplicationIconLocator[]; }
export type OpenInEditorRemoteTarget = Pick<SSHConnectOptions, "kind" | "host" | "port" | "username" | "sshConfigAlias"> | Pick<WSLConnectOptions, "kind" | "distro" | "user"> | Pick<DockerConnectOptions, "kind" | "container">;
export interface OpenInEditorOptions { remoteTarget?: OpenInEditorRemoteTarget; workspaceIdentity?: string; pathKind?: "file" | "directory"; }
export interface CreateTempTextAttachmentRequest { text: string; filename?: string; }
export interface CreateTempTextAttachmentResult { filename: string; localPath: string; mimeType: "text/plain"; sizeBytes: number; }
export type SaveFileRequest = { data: ArrayBuffer; sourceUrl?: never; suggestedName: string; } | { data?: never; sourceUrl: string; suggestedName: string; };
export interface SaveFileResult { canceled?: boolean; error?: string; path?: string; success: boolean; }
export interface PrintPageToPdfResult { success: boolean; data?: ArrayBuffer; error?: string; }
export function createOpenInEditorRemoteTarget(target: RemoteTarget): OpenInEditorRemoteTarget {
    switch (target.kind) {
        case "ssh":
            return {
                kind: "ssh",
                host: target.host,
                port: target.port,
                username: target.username,
                ...(target.sshConfigAlias?.trim() ? { sshConfigAlias: target.sshConfigAlias.trim() } : {}),
            };
        case "wsl": {
            const user = target.user?.trim();
            return { kind: "wsl", distro: target.distro, ...(user ? { user } : {}), };
        }
        case "docker":
            return { kind: "docker", container: target.container, };
    }
}
export interface WSLDistro { name: string; isDefault: boolean; state: string; version: 1 | 2 | null; }
export interface DockerContainerInfo { id: string; image: string; name: string; state: string; status: string; }
export interface SSHConfigAliasOption {
    alias: string;
    host?: string;
    port?: number;
    username?: string;
    privateKeyPath?: string;
    source?: string;
}
export interface LCodeStdioTapDevState { enabled: boolean; visible: boolean; logDir: string; statePath: string; }
export type DesktopTitleBarTheme = "light" | "dark" | "system";
export interface WindowScreenshotResult { dataBase64: string; filename: string; contentType: string; size: number; }
export type ChromeBrowserDataImportError = "chrome_profile_not_found" | "chrome_profile_ambiguous" | "chrome_executable_not_found" | "chrome_cookie_access_denied" | "chrome_cookie_elevation_required" | "chrome_cookie_elevation_cancelled" | "chrome_cookie_helper_verification_failed" | "chrome_cookie_app_bound_decryption_failed" | "chrome_cookie_protection_unsupported" | "chrome_profile_locked" | "chrome_local_storage_import_failed" | "chrome_import_not_supported" | "chrome_browser_data_import_unavailable" | "chrome_data_import_failed" | "chrome_default_profile_not_found";
export interface ChromeBrowserDataImportOptions { allowElevatedChromeDecryption?: boolean; }
export interface ChromeBrowserDataImportResult {
    success: boolean;
    cookies: { imported: number; skipped: number; failed: number; };
    localStorage: {
        originsImported: number;
        entriesImported: number;
        originsSkipped: number;
        originsFailed: number;
        error?: ChromeBrowserDataImportError;
    };
    issues?: ChromeBrowserDataImportError[];
    error?: ChromeBrowserDataImportError;
}
export interface EmbeddedBrowserDataClearResult { success: boolean; error?: string; }
export interface WindowControlsOverlayMetrics { leftPaddingPx?: number; rightPaddingPx?: number; titleBarHeightPx?: number; }
export interface WindowControlsOverlayReadyPayload { zoomLevel: number; metrics: WindowControlsOverlayMetrics; }
export interface DesktopZoomState { zoomLevel: number; }
export interface DesktopWindowChromeState { isMaximized: boolean; macOSMajorVersion?: number | null; supportsNativeRoundedCorners: boolean; }
export interface RemoteServiceSession { sessionId: string; }
export interface RemoteConnectionRuntimeLog {
    label: string;
    requestId?: string;
    sessionId?: string;
    level: "info" | "warn" | "error";
    source: string;
    message: string;
    timestamp: string;
}
export interface RemoteSessionClosedEvent { sessionId: string; reason: "host-exit"; exitCode: number | null; signal: string | null; }
export interface EmbeddedBrowserOpenUrlRequest {
    url: string;
    disposition: "default" | "foreground-tab" | "background-tab" | "new-window" | "other";
    workspaceKey?: string;
    remoteSessionId?: string;
    sessionId?: string;
    browserId?: string;
    browserGeneration?: number;
    sourceTabId?: string;
}
export interface ConnectRemoteRequest {
    target: RemoteTarget;
    requestId?: string;
    workspacePath?: string;
    workspaceIdentity?: string;
    connectTrigger?: import("./remoteUsageTelemetry.js").RemoteWorkspaceConnectTrigger;
}
export interface CancelPendingRemoteConnectionRequest { requestId?: string; }
export interface BindRemoteWorkspaceSessionContextRequest { remoteSessionId: string; workspacePath: string; workspaceIdentity?: string; }
export const DesktopCommandIds = {
    NewTask: "newTask",
    OpenWorkspace: "openWorkspace",
    CloseActiveContext: "closeActiveContext",
    CloseWindow: "closeWindow",
    MinimizeWindow: "minimizeWindow",
    ToggleMaximizeWindow: "toggleMaximizeWindow",
    ToggleFullScreen: "toggleFullScreen",
    ResetWindowSize: "resetWindowSize",
    ResetZoom: "resetZoom",
    ZoomIn: "zoomIn",
    ZoomOut: "zoomOut",
    ShowAbout: "showAbout",
    OpenChangelog: "openChangelog",
    CheckForUpdates: "checkForUpdates",
    RelaunchApp: "relaunchApp",
    OpenFeedback: "openFeedback",
    OpenCommunity: "openCommunity",
    ExportLogs: "exportLogs",
    ToggleDevTools: "toggleDevTools",
    OpenResourceManager: "openResourceManager",
    ToggleLCodeStdioTapDevProxy: "toggleLCodeStdioTapDevProxy",
    SetLCodeEndpointProduction: "setLCodeEndpointProduction",
    SetLCodeEndpointTest: "setLCodeEndpointTest",
    SetLCodeEndpointCustom: "setLCodeEndpointCustom",
    ResetLCodeEndpoint: "resetLCodeEndpoint",
    ClearAllData: "clearAllData",
    ClearCodingPlanWebviewStorage: "clearCodingPlanWebviewStorage",
    GetCuaOsSupport: "getCuaOsSupport",
} as const;
export type DesktopCommandId = (typeof DesktopCommandIds)[keyof typeof DesktopCommandIds];
export type CuaOsSupport = { kind: "supported"; } | { kind: "macos-below-minimum"; minimumMacOs: string; currentMacOs: string; } | { kind: "not-applicable"; };
export interface IPlatformService {
    canSelectFilePath?: boolean;
    writeClipboardText?(text: string): Promise<void>;
    selectDirectory(): Promise<string | null>;
    selectFile(): Promise<string | null>;
    selectFiles?(): Promise<string[]>;
    saveFile?(payload: SaveFileRequest): Promise<SaveFileResult>;
    printPageToPdf?(): Promise<PrintPageToPdfResult>;
    getPathForFile?(file: unknown): string | null;
    createLocalMediaPreviewUrl?(path: string): string;
    createTempTextAttachment?(payload: CreateTempTextAttachmentRequest): Promise<CreateTempTextAttachmentResult>;
    onRemoteConnectionLog(handler: (entry: RemoteConnectionRuntimeLog) => void): () => void;
    onRemoteSessionClosed(handler: (event: RemoteSessionClosedEvent) => void): () => void;
    activateOrSetWorkspace(path: string): Promise<{ activated: boolean; }>;
    connectRemote(options: RemoteTarget, requestId?: string, context?: {
        workspacePath: string;
        workspaceIdentity?: string;
        connectTrigger?: import("./remoteUsageTelemetry.js").RemoteWorkspaceConnectTrigger;
    }): Promise<{ success: boolean; error?: string; sessionId?: string; }>;
    cancelPendingRemoteConnection?(requestId?: string): Promise<void>;
    bindRemoteWorkspaceSessionContext?(context: BindRemoteWorkspaceSessionContextRequest): Promise<void>;
    disposeRemoteSession(sessionId: string): Promise<void>;
    scanRemoteConnection?(): void;
    enterRemoteConnectionUrl?(): void;
    startRemotePairing?(request?: RemotePairingStartRequest): Promise<RemotePairingStartResult>;
    stopRemotePairing?(): Promise<void>;
    decideRemotePairing?(request: RemotePairingDecideRequest): Promise<void>;
    onRemotePairingState?(handler: (state: RemotePairingStatePush) => void): () => void;
    listRemoteDevices?(): Promise<RemoteDevicesRefreshResult>;
    revokeRemoteDevice?(deviceId: string): Promise<void>;
    getRemoteControlConfig?(): Promise<RemoteControlConfigSnapshot>;
    setRemoteControlConfig?(request: RemoteControlConfigSetRequest): Promise<RemoteControlConfigSetResult>;
    testRemoteControlConnection?(): Promise<RemoteControlTestResult>;
    isDockerAvailable(): Promise<boolean>;
    listWSLDistros(): Promise<WSLDistro[]>;
    listDockerContainers(): Promise<DockerContainerInfo[]>;
    listSSHConfigAliases(): Promise<SSHConfigAliasOption[]>;
    loadMcpFromUserDirectory?(payload?: LoadCliMcpFromUserDirectoryRequest): Promise<LoadCliMcpFromUserDirectoryResult>;
    saveMcpToUserDirectory?(payload: SaveCliMcpToUserDirectoryRequest): Promise<{ success: boolean; error?: string; }>;
    migrateLegacyCommonMcp?(payload?: MigrateLegacyCommonMcpRequest): Promise<MigrateLegacyCommonMcpResult>;
    openExternal(url: string): void;
    getApplicationIcon?(request: string | ApplicationIconRequest): Promise<ApplicationIconInfo | null>;
    openFeedback(): Promise<void>;
    onOpenFeedbackDialog?(handler: () => void): () => void;
    onOpenTicketsPanel?(handler: () => void): () => void;
    openCommunity(): Promise<void>;
    canOpenCommunity(locale: Locale): Promise<boolean>;
    openInFileManager(path: string): Promise<{ success: boolean; error?: string; }>;
    openExternalFile?(path: string): Promise<{ success: boolean; error?: string; }>;
    openCuaPermissionOnboarding?(options?: OpenCuaPermissionOnboardingOptions): Promise<CuaAccessibilitySettingsResult>;
    cancelCuaPermissionOnboarding?(operationId: string): void;
    prepareCuaHelperPermissionDrag?(): Promise<PrepareCuaHelperPermissionDragResult>;
    startCuaHelperPermissionDrag?(): void;
    registerOAuthState(payload: OAuthStateRegistration): void;
    onOAuthCallback(callback: (url: string) => void): () => void;
    onPaymentCallback(callback: (url: string) => void): () => void;
    onShareImport?(callback: (payload: { shareCode: string; }) => void): () => void;
    notifyRendererReady(): void;
    showTaskNotification(payload: TaskNotificationPayload): void;
    supportsLiveTaskNotifications?: boolean;
    reportTelemetryEvent(payload: RendererTelemetryEventPayload): Promise<void>;
    reportArmsCustomEvent(payload: ArmsCustomEventPayload): Promise<void>;
    getRendererActionTraceConfig?(): Promise<RendererActionTraceConfigV1>;
    onRendererActionTraceConfigChanged?(callback: (config: RendererActionTraceConfigV1) => void): () => void;
    reportRendererActionTraceBatch?(batch: RendererActionTraceBatchV1): void;
    reportLocalTtftBatch?(batch: import("./localTtft.js").LocalTtftBatch): void;
    reportRendererHeapSample?(sample: RendererHeapSample): void;
    syncWindowTabs(paths: string[]): void;
    syncWindowUnreadCount(count: number): void;
    syncActiveTaskSession(sessionId: string | null): void;
    syncAppSettings?(patch: Partial<AppSettings>): void;
    setShortcutRecordingActive?(active: boolean): void;
    onFocusTab(handler: (path: string) => void): () => void;
    onNewTab(handler: () => void): () => void;
    onCloseActiveContextRequest?(handler: () => void): () => void;
    onOpenBrowserUrl?(handler: (request: EmbeddedBrowserOpenUrlRequest) => void): () => void;
    onBrowserViewReady?(handler: (payload: {
        workspaceKey: string;
        remoteSessionId?: string;
        sessionId: string;
        tabId: string;
        browserId: string;
        browserGeneration: number;
    }) => void): () => void;
    onBrowserViewOperation?(handler: (payload: BrowserViewOperationPayload) => void): () => void;
    onBrowserViewVisibility?(handler: (payload: {
        visible: boolean;
        workspaceKey: string;
        remoteSessionId: string | undefined;
        sessionId: string;
        tabId?: string;
        browserId: string;
        browserGeneration: number;
    }) => void): () => void;
    onBrowserViewViewportChanged?(handler: (payload: BrowserViewViewportChangedPayload) => void): () => void;
    onBrowserViewScreenshotSurfacePrepare?(handler: (payload: BrowserViewScreenshotSurfacePreparePayload) => void): () => void;
    onBrowserViewScreenshotSurfaceRelease?(handler: (payload: BrowserViewScreenshotSurfaceReleasePayload) => void): () => void;
    browserViewScreenshotSurfaceReady?(payload: BrowserViewScreenshotSurfaceReadyPayload): void;
    onBrowserViewCloseTab?(handler: (payload: BrowserViewCloseTabNotification) => void): () => void;
    onBrowserViewSuspend?(handler: (payload: BrowserViewResidencyTransitionPayload) => void): () => void;
    onBrowserViewRestore?(handler: (payload: BrowserViewResidencyTransitionPayload) => void): () => void;
    onNewTask(handler: () => void): () => void;
    onOpenWorkspace(handler: () => void): () => void;
    onOpenWorkspacePath?(handler: (path: string) => void): () => void;
    onWindowFullscreenChanged(handler: (isFullscreen: boolean) => void): () => void;
    getDesktopWindowChromeState?(): Promise<DesktopWindowChromeState>;
    onDesktopWindowChromeStateChanged?(handler: (state: DesktopWindowChromeState) => void): () => void;
    getWindowControlsOverlayMetrics?(): WindowControlsOverlayMetrics | null;
    onWindowControlsOverlayChanged?(handler: (metrics: WindowControlsOverlayMetrics) => void): () => void;
    getDesktopZoomLevel?(): Promise<DesktopZoomState>;
    onDesktopZoomLevelChanged?(handler: (state: DesktopZoomState) => void): () => void;
    onTaskNotificationClick(handler: (taskId: string) => void): () => void;
    exportLogs(): Promise<{ success: boolean; path?: string; error?: string; }>;
    captureWindowScreenshot?(): Promise<WindowScreenshotResult | null>;
    browserViewAttachGuest?(payload: {
        key: string;
        webContentsId: number;
        active?: boolean;
        workspaceKey?: string;
        remoteSessionId?: string;
        sessionId?: string;
        residencyGeneration?: number;
    }): Promise<BrowserGuestAttachResult>;
    browserViewDetachGuest?(payload: { key: string; webContentsId: number; }): Promise<boolean>;
    browserViewCloseTab?(payload: BrowserViewCloseTabRequest): Promise<void>;
    browserViewReportResidency?(payload: BrowserViewResidencyReportPayload): Promise<void>;
    browserViewSuspendReady?(payload: { tabId: string; generation: number; }): Promise<void>;
    browserViewEnsureResident?(payload: BrowserViewCloseTabRequest): Promise<void>;
    browserViewRestoreTabs?(payload: BrowserViewRestoreTabsRequest): Promise<BrowserViewRestoredTabShell[]>;
    browserViewUpdateViewport?(payload: { tabId: string; viewport: BrowserViewportSize | null; }): Promise<void>;
    importChromeBrowserData?(options?: ChromeBrowserDataImportOptions): Promise<ChromeBrowserDataImportResult>;
    clearEmbeddedBrowserData?(mode: "cache" | "all"): Promise<EmbeddedBrowserDataClearResult>;
    onUpdateReady(callback: (version: string) => void): () => void;
    onUpdateCheckResult(callback: (payload: UpdateCheckResultPayload) => void): () => void;
    onUpdateStateChanged?(callback: (payload: UpdateStatePayload) => void): () => void;
    getUpdateState?(): Promise<UpdateStatePayload>;
    downloadUpdate(): Promise<void>;
    cancelUpdateDownload(): Promise<void>;
    openUpdateStatusWindow?(): Promise<void>;
    getAutoUpdatePreferences?(): Promise<{ autoDownloadAndInstallUpdates: boolean; }>;
    setAutoDownloadAndInstallUpdates?(enabled: boolean): Promise<void>;
    skipUpdateVersion(version: string): Promise<void>;
    getDesktopSessionActivity?(): Promise<{ runningAgentSessionCount: number; }>;
    getLCodeStdioTapDevState?(): Promise<LCodeStdioTapDevState>;
    isLocalDevelopmentRuntime?: boolean;
    onSettingsChanged?(callback: () => void): () => void;
    onApplicationLocaleChanged?(callback: (locale: Locale) => void): () => void;
    getSystemLocale?(): Promise<Locale>;
    getSystemUsername?(): Promise<string>;
    onPostUpdateReleaseNotes(callback: (payload: PostUpdateReleaseNotesPayload) => void): () => void;
    acknowledgePostUpdateReleaseNotes(version: string): Promise<void>;
    quitAndInstallUpdate(): Promise<void>;
    getInstalledEditors(): Promise<EditorInfo[]>;
    openInEditor(editorId: string, path: string, options?: OpenInEditorOptions): Promise<{ success: boolean; error?: string; }>;
    executeDesktopCommand(command: DesktopCommandId): Promise<unknown>;
    setApplicationLocale(locale: Locale): Promise<void>;
    setTitleBarTheme(theme: DesktopTitleBarTheme): Promise<void>;
    getDeviceId(): string;
}
