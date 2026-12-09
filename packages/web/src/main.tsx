import { MirrorSessionGate } from "./remote/MirrorSessionGate.js";
import { createRoot } from "react-dom/client";
import { AppErrorBoundary, Root, LCodeIntlProvider, generateMobileDeviceFingerprint, playTaskNotificationSound, setStreamClientId, type Theme } from "@lcode/ui";
import "@lcode/ui/styles.css";
import { connectViaWebSocket } from "@lcode/client";
import { WebCallbackPage } from "./auth/WebCallbackPage.js";
import { createWebAuthService } from "./auth/webAuthService.js";
import { WEB_ZAI_OAUTH_CONFIG, resolveWebAuthDevReturnTo } from "./auth/webZaiOAuthConfig.js";
import { parseOAuthState, resolveSafeAppReturnTo } from "./auth/oauthStateCodec.js";
import { resolveWebCommunityUrl, resolveWebHelpConfig } from "./communityUrl.js";
import { ConversationShareLandingLoader, ConversationShareLandingStatus } from "./share/ConversationShareLandingPage.js";
import { ConversationSharePreviewClient, resolveConversationShareRouteLocale } from "./share/conversationSharePreviewClient.js";
import { isConversationSharePath, resolveConversationShareCodeFromPath } from "./share/conversationShareRoute.js";
import type { IPlatformService, RemoteTarget, ServerRemoteInfo } from "@lcode/shared";
import { parsePairingDeepLink, type PairingDeepLinkRoute } from "./remote/pairingDeepLink.js";
import { WEB_DEFAULT_THEME, resolveWebInitialTheme } from "./webThemeSeed.js";
import { saveWebFile } from "./saveWebFile.js";
declare global {
    interface Window {
        lemonAndroid?: { postMessage(message: string): void; };
        __lcodeDeliverOAuthCallback?: (url: string) => void;
        __LCODE_TURBO_DESKTOP__?: boolean;
        __lemonPickDirectory?: () => Promise<string | null>;
        __lemonPickFile?: () => Promise<string | null>;
    }
}
function isTurboDesktopRuntime(): boolean {
    if (typeof window === "undefined" || typeof window.lemonAndroid?.postMessage === "function") return false;
    return Boolean(window.__LCODE_TURBO_DESKTOP__ || new URLSearchParams(window.location.search).get("desktop") === "1");
}
{
    if (isTurboDesktopRuntime()) {
        const ua = navigator.userAgent || "";
        document.documentElement.classList.toggle("platform-mac-desktop", ua.includes("Mac"));
        document.documentElement.classList.toggle("platform-windows-desktop", ua.includes("Windows"));
    }
}
function postAndroidCommand(command: string): boolean {
    const allowedOnMirror = command.startsWith("theme ") || command.startsWith("notify ");
    if (!allowedOnMirror && window.location.hostname !== "127.0.0.1") {
        return false;
    }
    if (typeof window.lemonAndroid?.postMessage !== "function") {
        return false;
    }
    try {
        window.lemonAndroid.postMessage(command);
        return true;
    }
    catch {
        return false;
    }
}
const oauthCallbackListeners = new Set<(url: string) => void>();
const pendingOAuthCallbacks: string[] = [];
function flushOAuthCallbacks(): void {
    while (pendingOAuthCallbacks.length > 0 && oauthCallbackListeners.size > 0) {
        const url = pendingOAuthCallbacks.shift();
        if (url === undefined)
            break;
        for (const listener of oauthCallbackListeners) {
            try {
                listener(url);
            }
            catch {
            }
        }
    }
}
function deliverOAuthCallback(url: string): void {
    if (typeof url !== "string" || url.length === 0)
        return;
    if (oauthCallbackListeners.size === 0) {
        pendingOAuthCallbacks.push(url);
        return;
    }
    for (const listener of oauthCallbackListeners) {
        try {
            listener(url);
        }
        catch {
        }
    }
    postAndroidCommand("oauth-ack");
}
if (typeof window !== "undefined") {
    window.__lcodeDeliverOAuthCallback = deliverOAuthCallback;
}
function resolveWebThemePreference(defaultTheme: Theme = WEB_DEFAULT_THEME): Theme {
    const saved = localStorage.getItem("lcode-theme");
    return resolveWebInitialTheme({ storedTheme: saved, defaultTheme });
}
{
    const BOOTSTRAP_THEME_BASES = {
        "zai-light": "light",
        "zai-dark": "dark",
        "sepia-light": "light",
        "midnight-blue": "dark",
        "forest-dark": "dark",
        "cyberpunk-neon": "dark",
        "claude-warm": "light",
        "codex-terminal": "dark",
    } as const;
    type BootstrapAppliedTheme = keyof typeof BOOTSTRAP_THEME_BASES;
    const saved = resolveWebThemePreference(isConversationSharePath(window.location.pathname) ? "zai-light" : undefined);
    const appliedTheme: BootstrapAppliedTheme = saved === "system"
        ? window.matchMedia("(prefers-color-scheme: dark)").matches
            ? "zai-dark"
            : "zai-light"
        : saved === "dark"
            ? "zai-dark"
            : saved === "light"
                ? "zai-light"
                : saved;
    document.documentElement.classList.toggle("dark", BOOTSTRAP_THEME_BASES[appliedTheme] === "dark");
    for (const themeId of Object.keys(BOOTSTRAP_THEME_BASES)) {
        document.documentElement.classList.toggle(`theme-${themeId}`, themeId === appliedTheme);
    }
}
async function resolveFeedbackUrl(): Promise<string | undefined> {
    return (await resolveWebHelpConfig()).feedback_url;
}
const root = createRoot(document.getElementById("root")!);
const webAuthService = createWebAuthService();
{
    setStreamClientId(generateMobileDeviceFingerprint());
}
interface WebBootstrapResult {
    wsUrl: string;
    initialWorkspaceAbsPath?: string;
    initialWorkspaceIdentity?: string;
    initialWorkspacePurpose?: "conversation" | "project";
    initialTaskId?: string;
    restoreSession?: boolean;
    allowOpenWorkspace?: boolean;
}
type WebServices = Awaited<ReturnType<typeof connectViaWebSocket>>;
function isWebOAuthCallback(params: URLSearchParams): boolean {
    return (["/cn/share/callback", "/share/callback"].includes(window.location.pathname) &&
        params.has("state") &&
        (params.has("code") || params.has("error")));
}
function renderWebAuthCallbackPage(): void {
    document.title = "LCode - Sign In";
    const callbackState = parseOAuthState(new URLSearchParams(window.location.search).get("state") ?? "");
    const safeRetryTarget = resolveSafeAppReturnTo(callbackState?.app_return_to);
    root.render(<WebCallbackPage authService={webAuthService} onSuccess={({ appReturnTo }) => {
            window.location.replace(appReturnTo ?? "/");
        }} onRetry={() => {
            window.location.replace(safeRetryTarget ?? "/");
        }}/>);
}
async function renderConversationSharePage(): Promise<void> {
    const routeLocale = resolveConversationShareRouteLocale(window.location.pathname);
    document.documentElement.lang = routeLocale;
    document.title = routeLocale === "zh-CN" ? "LCode \u4F1A\u8BDD\u5206\u4EAB" : "LCode Conversation Share";
    const shareCode = resolveConversationShareCodeFromPath(window.location.pathname);
    if (!shareCode) {
        root.render(<ConversationShareLandingStatus state={{ kind: "error", error: "invalid_contract" }} locale={routeLocale}/>);
        return;
    }
    const endpointOrigin = import.meta.env.VITE_LCODE_BASE_URL?.trim().replace(/\/+$/u, "") || window.location.origin;
    const mockMode = import.meta.env.DEV && import.meta.env.VITE_CONVERSATION_SHARE_PREVIEW_MOCK === "true";
    console.info("[conversation-share-web]", "preview_runtime_initialized", { browserOrigin: window.location.origin, routeKind: "canonical", endpointOrigin, transport: mockMode ? "mock" : "fetch", });
    const client = mockMode
        ? new (await import("./share/mockConversationSharePreviewClient.js")).MockConversationSharePreviewClient()
        : new ConversationSharePreviewClient({ baseUrl: `${endpointOrigin}/api/v1` });
    const getMockToken = () => mockMode && window.sessionStorage.getItem("lcode:share:mock-auth") === "owner"
        ? "mock-owner-token"
        : null;
    const onLogout = () => {
        if (mockMode) {
            window.sessionStorage.removeItem("lcode:share:mock-auth");
            window.location.reload();
            return;
        }
        void webAuthService.logout();
    };
    root.render(<ConversationShareLandingLoader shareCode={shareCode} client={client} getAccessToken={() => getMockToken() ?? webAuthService.getLCodeJwtToken()} onLogin={(provider) => {
            if (mockMode) {
                window.sessionStorage.setItem("lcode:share:mock-auth", "owner");
                window.location.reload();
                return;
            }
            webAuthService.startLogin({
                provider,
                appReturnTo: window.location.href,
                redirectUri: WEB_ZAI_OAUTH_CONFIG.shareRedirectUri,
                devReturnTo: resolveWebAuthDevReturnTo(WEB_ZAI_OAUTH_CONFIG),
            });
        }} onLogout={onLogout} locale={routeLocale} theme={resolveWebThemePreference("zai-light")}/>);
}
function createWebPlatform(): IPlatformService {
    return {
        canSelectFilePath: isTurboDesktopRuntime(),
        async writeClipboardText(text) {
            if (!navigator.clipboard?.writeText)
                throw new Error("Clipboard is unavailable");
            await navigator.clipboard.writeText(text);
        },
        selectDirectory: async () => {
            if (!isTurboDesktopRuntime()) return null;
            if (typeof window.__lemonPickDirectory === "function") return window.__lemonPickDirectory();
            try {
                const r = await fetch("/turbo/dialog/select-directory", { method: "POST" });
                if (!r.ok) return null;
                const d = (await r.json()) as { path?: string | null };
                return d.path ?? null;
            } catch { return null; }
        },
        selectFile: async () => {
            if (!isTurboDesktopRuntime()) return null;
            if (typeof window.__lemonPickFile === "function") return window.__lemonPickFile();
            try {
                const r = await fetch("/turbo/dialog/select-file", { method: "POST" });
                if (!r.ok) return null;
                const d = (await r.json()) as { path?: string | null };
                return d.path ?? null;
            } catch { return null; }
        },
        selectFiles: async () => {
            if (!isTurboDesktopRuntime()) return [];
            const p = await (typeof window.__lemonPickFile === "function"
                ? window.__lemonPickFile()
                : fetch("/turbo/dialog/select-file", { method: "POST" }).then((r) => r.ok ? r.json() : { path: null }).then((d: { path?: string | null }) => d.path ?? null).catch(() => null));
            return p ? [p] : [];
        },
        saveFile: saveWebFile,
        getPathForFile: () => null,
        createTempTextAttachment: () => Promise.reject(new Error("Temporary text attachments require a desktop host")),
        onRemoteConnectionLog: () => () => { },
        onRemoteSessionClosed: () => () => { },
        activateOrSetWorkspace: () => Promise.resolve({ activated: false }),
        connectRemote(options: RemoteTarget) {
            return Promise.resolve({ success: false, error: `Remote connect is not supported in Web mode yet: ${options.kind}`, });
        },
        cancelPendingRemoteConnection: (_requestId?: string) => Promise.resolve(),
        disposeRemoteSession: () => Promise.resolve(),
        ...(isTurboDesktopRuntime()
            ? {
                startRemotePairing: async () => {
                    const r = await fetch("/turbo/pairing/start", { method: "POST" });
                    return r.json();
                },
                stopRemotePairing: async () => {
                    await fetch("/turbo/pairing/stop", { method: "POST" });
                },
                decideRemotePairing: async (request: { requestId: string; accept: boolean }) => {
                    await fetch("/turbo/pairing/decide", {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify(request),
                    });
                },
                onRemotePairingState: (handler: (state: any) => void) => {
                    let closed = false;
                    let ws: WebSocket | null = null;
                    let timer: ReturnType<typeof setTimeout> | undefined;
                    const connect = () => {
                        if (closed) return;
                        const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
                        ws = new WebSocket(`${proto}//${window.location.host}/turbo/pairing/state-ws`);
                        ws.addEventListener("message", (ev) => {
                            try { handler(JSON.parse(String(ev.data))); } catch {}
                        });
                        ws.addEventListener("close", () => {
                            if (!closed) timer = setTimeout(connect, 1000);
                        });
                    };
                    connect();
                    return () => {
                        closed = true;
                        if (timer !== undefined) clearTimeout(timer);
                        try { ws?.close(); } catch {}
                    };
                },
                listRemoteDevices: async () => {
                    const r = await fetch("/turbo/pairing/devices");
                    return r.json();
                },
                revokeRemoteDevice: async (deviceId: string) => {
                    await fetch("/turbo/pairing/revoke", {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify({ deviceId }),
                    });
                },
                getRemoteControlConfig: async () => {
                    const r = await fetch("/turbo/pairing/config");
                    return r.json();
                },
                setRemoteControlConfig: async (request: Record<string, unknown>) => {
                    const r = await fetch("/turbo/pairing/config", {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify(request),
                    });
                    return r.json();
                },
                testRemoteControlConnection: async () => {
                    const r = await fetch("/turbo/pairing/test", { method: "POST" });
                    return r.json();
                },
                openCuaPermissionOnboarding: async (options?: { initialPermission?: string; requiredPermissions?: string[]; operationId?: string; }) => {
                    const perm = options?.initialPermission ?? options?.requiredPermissions?.[0] ?? "accessibility";
                    const w = window as unknown as { __lemonOpenCuaSettings?: (kind: string) => void; };
                    if (typeof w.__lemonOpenCuaSettings === "function") {
                        w.__lemonOpenCuaSettings(perm);
                    }
                    else {
                        const url = perm === "screen_recording"
                            ? "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"
                            : "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility";
                        await fetch("/turbo/dialog/open-external", {
                            method: "POST",
                            headers: { "content-type": "application/json" },
                            body: JSON.stringify({ url }),
                        }).catch(() => { });
                    }
                    return { success: true, returnedFromSettings: true };
                },
            }
            : {}),
        ...(typeof window.lemonAndroid?.postMessage === "function"
            ? {
                supportsLiveTaskNotifications: true,
                ...(window.location.hostname === "127.0.0.1"
                    ? {
                        scanRemoteConnection: () => {
                            window.lemonAndroid!.postMessage("scan");
                        },
                        enterRemoteConnectionUrl: () => {
                            window.lemonAndroid!.postMessage("url");
                        },
                    }
                    : {}),
            }
            : {}),
        isDockerAvailable: () => Promise.resolve(false),
        listWSLDistros: () => Promise.resolve([]),
        listDockerContainers: () => Promise.resolve([]),
        listSSHConfigAliases: () => Promise.resolve([]),
        loadMcpFromUserDirectory: () => Promise.resolve({ servers: [] }),
        saveMcpToUserDirectory: () => Promise.resolve({ success: false, error: "MCP native directory management requires a desktop attachment", }),
        migrateLegacyCommonMcp: () => Promise.resolve({ servers: {}, totalCount: 0, importedCount: 0, skippedCount: 0, }),
        openExternal: (url) => {
            if (postAndroidCommand(`open ${url}`)) {
                return;
            }
            window.open(url, "_blank", "noopener,noreferrer");
        },
        openFeedback: async () => {
            const feedbackUrl = await resolveFeedbackUrl();
            if (!feedbackUrl) {
                return;
            }
            if (postAndroidCommand(`open ${feedbackUrl}`)) {
                return;
            }
            window.open(feedbackUrl, "_blank", "noopener,noreferrer");
        },
        openCommunity: async () => {
            const locale = document.documentElement.lang === "en-US" ? "en-US" : "zh-CN";
            const communityUrl = await resolveWebCommunityUrl(locale);
            if (!communityUrl) {
                return;
            }
            if (postAndroidCommand(`open ${communityUrl}`)) {
                return;
            }
            window.open(communityUrl, "_blank", "noopener,noreferrer");
        },
        canOpenCommunity: async (locale) => {
            const communityUrl = await resolveWebCommunityUrl(locale);
            return typeof communityUrl === "string" && communityUrl.length > 0;
        },
        openInFileManager: async (targetPath: string) => {
            if (!isTurboDesktopRuntime()) return { success: false, error: "Not supported in web mode" };
            await fetch("/turbo/dialog/open-in-file-manager", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ target: targetPath }),
            });
            return { success: true };
        },
        openExternalFile: async (targetPath: string) => {
            if (!isTurboDesktopRuntime()) return { success: false, error: "Not supported in web mode" };
            await fetch("/turbo/dialog/open-external", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ target: targetPath }),
            });
            return { success: true };
        },
        registerOAuthState: (_payload) => { },
        onOAuthCallback: (callback) => {
            oauthCallbackListeners.add(callback);
            const hadPending = pendingOAuthCallbacks.length > 0;
            flushOAuthCallbacks();
            if (hadPending) {
                postAndroidCommand("oauth-ack");
            }
            else {
                postAndroidCommand("oauth-pending");
            }
            return () => {
                oauthCallbackListeners.delete(callback);
            };
        },
        onPaymentCallback: () => () => { },
        onShareImport: () => () => { },
        notifyRendererReady: () => { },
        reportTelemetryEvent: async () => { },
        reportArmsCustomEvent: () => Promise.resolve(),
        showTaskNotification: (payload) => {
            const postAndroid = (next: typeof payload): boolean => {
                if (typeof window.lemonAndroid?.postMessage !== "function") {
                    return false;
                }
                try {
                    window.lemonAndroid.postMessage("notify " +
                        JSON.stringify({
                            taskId: next.taskId,
                            status: next.status,
                            title: next.title,
                            body: next.body,
                            ...(next.startedAt !== undefined ? { startedAt: next.startedAt } : {}),
                        }));
                    return true;
                }
                catch {
                    return false;
                }
            };
            const isLiveStatus = payload.status === "running" || payload.status === "dismiss";
            if (document.hasFocus() && !isLiveStatus) {
                if (payload.status === "completed" || payload.status === "failed") {
                    postAndroid({ ...payload, status: "dismiss", body: "" });
                }
                return;
            }
            if (postAndroid(payload)) {
                return;
            }
            if (payload.status === "dismiss") {
                return;
            }
            if (typeof window.Notification === "undefined" ||
                window.Notification.permission !== "granted") {
                return;
            }
            try {
                new window.Notification(payload.title, { body: payload.body, silent: true, });
                void playTaskNotificationSound();
            }
            catch {
            }
        },
        syncWindowTabs: () => { },
        syncWindowUnreadCount: () => { },
        syncActiveTaskSession: () => { },
        onFocusTab: () => () => { },
        onNewTab: () => () => { },
        onCloseActiveContextRequest: () => () => { },
        onOpenBrowserUrl: () => () => { },
        onNewTask: () => () => { },
        onOpenWorkspace: () => () => { },
        onWindowFullscreenChanged: () => () => { },
        onTaskNotificationClick: () => () => { },
        exportLogs: () => Promise.resolve({ success: false, error: "Not supported in web mode" }),
        captureWindowScreenshot: () => Promise.resolve(null),
        importChromeBrowserData: (_options) => Promise.resolve({
            success: false,
            cookies: { imported: 0, skipped: 0, failed: 0 },
            localStorage: { originsImported: 0, entriesImported: 0, originsSkipped: 0, originsFailed: 0, },
            error: "chrome_import_not_supported" as const,
        }),
        clearEmbeddedBrowserData: () => Promise.resolve({ success: false, error: "Not supported in web mode" }),
        onUpdateReady: () => () => { },
        onUpdateCheckResult: () => () => { },
        onUpdateStateChanged: () => () => { },
        getUpdateState: () => Promise.resolve({ kind: "idle", enabled: true }),
        downloadUpdate: () => Promise.resolve(),
        cancelUpdateDownload: () => Promise.resolve(),
        getDesktopSessionActivity: () => Promise.resolve({ runningAgentSessionCount: 0 }),
        getDesktopZoomLevel: () => Promise.resolve({ zoomLevel: 0 }),
        onDesktopZoomLevelChanged: () => () => { },
        onPostUpdateReleaseNotes: () => () => { },
        acknowledgePostUpdateReleaseNotes: () => Promise.resolve(),
        skipUpdateVersion: () => Promise.resolve(),
        quitAndInstallUpdate: () => Promise.resolve(),
        getInstalledEditors: () => Promise.resolve([]),
        openInEditor: () => Promise.resolve({ success: false, error: "Not supported in web mode" }),
        executeDesktopCommand: () => Promise.resolve(),
        setApplicationLocale: (_locale) => Promise.resolve(),
        setTitleBarTheme: () => Promise.resolve(),
        getDeviceId: () => {
            const nav = globalThis.navigator as Navigator & { platform?: string; };
            const platform = nav?.platform ?? "";
            const screenWidth = globalThis.screen?.width;
            const screenHeight = globalThis.screen?.height;
            const colorDepth = globalThis.screen?.colorDepth;
            const parts = [
                platform,
                screenWidth !== undefined ? String(screenWidth) : "",
                screenHeight !== undefined ? String(screenHeight) : "",
                colorDepth !== undefined ? String(colorDepth) : "",
            ];
            return parts.filter(Boolean).join("|");
        },
    };
}
function resolveDefaultWsOrigin(): string {
    return `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}`;
}
async function resolveWebBootstrap(): Promise<WebBootstrapResult> {
    const params = new URLSearchParams(window.location.search);
    const remoteId = params.get("remote");
    const wsUrl = remoteId
        ? `${resolveDefaultWsOrigin()}/ws/remote/${remoteId}`
        : `${resolveDefaultWsOrigin()}/ws`;
    if (remoteId) {
        return { wsUrl };
    }
    try {
        const response = await fetch("/api/server-info", { cache: "no-store", });
        if (!response.ok) {
            return { wsUrl };
        }
        const serverInfo = (await response.json()) as Partial<ServerRemoteInfo>;
        const rawWorkspace = Array.isArray(serverInfo.workspaces) ? serverInfo.workspaces[0] : undefined;
        const normalizedPath = rawWorkspace?.path?.replace(/\\/g, "/") ?? "";
        const isInternalRuntimeDir = normalizedPath.endsWith("/Contents/Resources/runtime");
        const workspace = isInternalRuntimeDir ? undefined : rawWorkspace;
        const isDefaultConversationWorkspace = normalizedPath.endsWith("/.lcode/workspace/default");
        const taskId = params.get("task")?.trim();
        return {
            wsUrl,
            ...(workspace?.path ? { initialWorkspaceAbsPath: workspace.path } : {}),
            ...(workspace?.workspaceIdentity
                ? { initialWorkspaceIdentity: workspace.workspaceIdentity }
                : {}),
            ...(isDefaultConversationWorkspace ? { initialWorkspacePurpose: "conversation" as const } : {}),
            ...(taskId && /^[A-Za-z0-9_-]{1,200}$/u.test(taskId) ? { initialTaskId: taskId } : {}),
        };
    }
    catch {
        return { wsUrl };
    }
}
function WebBootstrapErrorScreen({ message }: { message: string; }) {
    return (<div className="h-dvh min-h-dvh w-screen bg-background text-foreground">
      <div className="mx-auto flex h-full w-full max-w-lg items-center px-4">
        <section className="w-full rounded-xl border border-card-border bg-card p-5">
          <div className="flex items-center gap-3">
            <span className="size-2 rounded-full bg-destructive"/>
            <h1 className="text-ui-xs font-medium">
              {/^zh\b/i.test(navigator.language) ? "Web \u542F\u52A8\u5931\u8D25" : "Web bootstrap failed"}
            </h1>
          </div>
          <p className="mt-2 break-all text-ui-xs/relaxed text-foreground-subtle">{message}</p>
          <button type="button" className="mt-4 rounded-lg border border-border bg-surface px-3 py-2 text-ui-xs text-foreground-subtle hover:bg-surface-hover" onClick={() => {
            window.location.reload();
        }}>
            {/^zh\b/i.test(navigator.language) ? "\u91CD\u8BD5" : "Retry"}
          </button>
        </section>
      </div>
    </div>);
}
function renderWebBootstrapError(error: unknown): void {
    document.title = "LCode - Web";
    root.render(<WebBootstrapErrorScreen message={error instanceof Error ? error.message : String(error)}/>);
}
let cachedWebPlatform: IPlatformService | null = null;
function getWebPlatform(): IPlatformService {
    cachedWebPlatform ??= createWebPlatform();
    return cachedWebPlatform;
}
function buildAppShellElement(services: WebServices, bootstrap: Pick<WebBootstrapResult, "initialWorkspaceAbsPath" | "initialWorkspaceIdentity" | "initialWorkspacePurpose" | "initialTaskId" | "restoreSession" | "allowOpenWorkspace">, navigationStorageKey?: string) {
    const platform = getWebPlatform();
    const isDesktop = isTurboDesktopRuntime();
    const ua = navigator.userAgent || "";
    const isMac = isDesktop && ua.includes("Mac");
    const isWin = isDesktop && ua.includes("Windows");
    return (<AppErrorBoundary isDesktop={isDesktop} isMacDesktop={isMac} isWindowsDesktop={isWin}>
      <LCodeIntlProvider settingService={services.settingService} broadcastService={services.broadcastService}>
        <Root services={services} platform={platform} isDesktop={isDesktop} isMacDesktop={isMac} isWindowsDesktop={isWin} initialWorkspaceAbsPath={bootstrap.initialWorkspaceAbsPath} initialWorkspaceIdentity={bootstrap.initialWorkspaceIdentity} initialWorkspacePurpose={bootstrap.initialWorkspacePurpose} initialTaskId={bootstrap.initialTaskId} restoreSession={bootstrap.restoreSession} navigationStorageKey={navigationStorageKey} allowOpenWorkspace={bootstrap.allowOpenWorkspace ?? true} preferDirectoryBrowser={!isDesktop} supportsEmbeddedBrowser={false} allowRemoteWorkspace={false}/>
      </LCodeIntlProvider>
    </AppErrorBoundary>);
}
function MobilePairingGate({ route }: { route: PairingDeepLinkRoute; }) {
    return (<MirrorSessionGate route={route} renderWorkspace={(services, navigationStorageKey) => {
            let hasSavedMirrorTabs = false;
            try {
                const raw = navigationStorageKey ? window.localStorage?.getItem(navigationStorageKey) : null;
                if (raw) {
                    const parsed = JSON.parse(raw) as { tabs?: unknown[] };
                    hasSavedMirrorTabs = Array.isArray(parsed?.tabs) && parsed.tabs.length > 0;
                }
            }
            catch {
            }
            const hintedWorkspace = !hasSavedMirrorTabs && typeof window !== "undefined"
                ? ((window as Window & { __lcodeMirrorDefaultWorkspacePath?: string }).__lcodeMirrorDefaultWorkspacePath ||
                    window.localStorage?.getItem("lcode:mirror-default-workspace") ||
                    undefined)
                : undefined;
            return buildAppShellElement(services, hintedWorkspace ? { initialWorkspaceAbsPath: hintedWorkspace, initialWorkspacePurpose: "conversation" } : {}, navigationStorageKey);
        }}/>);
}
function installLocalWebSocketAutoReconnect(wsUrl: string, onReconnectReady: (nextSocket: WebSocket, bindClose: (closeHandler: () => void) => void) => void): { onInitialClose: () => void; } {
    const BACKOFF_MS = [250, 500, 1000, 2000] as const;
    let attempt = 0;
    let reconnecting = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let retryWake: (() => void) | null = null;
    let activeSocket: WebSocket | null = null;
    const waitStep = (): Promise<void> => new Promise((resolve) => {
        const delayMs = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)] ?? 2000;
        attempt += 1;
        const done = () => {
            if (retryTimer !== undefined)
                clearTimeout(retryTimer);
            retryTimer = undefined;
            retryWake = null;
            resolve();
        };
        retryWake = done;
        retryTimer = setTimeout(done, delayMs);
    });
    const triggerReconnect = () => {
        if (reconnecting) {
            retryWake?.();
            return;
        }
        reconnecting = true;
        void (async () => {
            for (;;) {
                try {
                    const nextWs = await new Promise<WebSocket>((resolve, reject) => {
                        const candidate = new WebSocket(wsUrl);
                        let opened = false;
                        candidate.addEventListener("open", () => {
                            opened = true;
                            resolve(candidate);
                        });
                        candidate.addEventListener("error", () => {
                            if (!opened)
                                reject(new Error("Local WebSocket reconnect error"));
                        });
                        candidate.addEventListener("close", () => {
                            if (!opened)
                                reject(new Error("Local WebSocket closed before open"));
                        });
                    });
                    activeSocket = nextWs;
                    attempt = 0;
                    reconnecting = false;
                    onReconnectReady(nextWs, (onClose) => {
                        nextWs.addEventListener("close", () => {
                            if (activeSocket === nextWs)
                                activeSocket = null;
                            onClose();
                        });
                    });
                    return;
                }
                catch {
                    await waitStep();
                }
            }
        })();
    };
    const wakeIfDisconnected = () => {
        if (reconnecting) {
            retryWake?.();
            return;
        }
        if (activeSocket && activeSocket.readyState !== WebSocket.OPEN) {
            triggerReconnect();
        }
    };
    if (typeof window !== "undefined") {
        const bridgeWindow = window as { __lcodeLocalWakeProbe?: () => void; };
        bridgeWindow.__lcodeLocalWakeProbe = wakeIfDisconnected;
        window.addEventListener("online", wakeIfDisconnected);
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible")
                wakeIfDisconnected();
        });
    }
    return { onInitialClose: () => triggerReconnect(), };
}
async function bootstrapWebApp() {
    const params = new URLSearchParams(window.location.search);
    if (isWebOAuthCallback(params)) {
        renderWebAuthCallbackPage();
        return;
    }
    if (isConversationSharePath(window.location.pathname)) {
        await renderConversationSharePage();
        return;
    }
    const pairingRoute = parsePairingDeepLink(window.location.pathname, window.location.hash);
    if (pairingRoute) {
        root.render(<MobilePairingGate route={pairingRoute}/>);
        return;
    }
    let bootstrap: WebBootstrapResult;
    try {
        bootstrap = await resolveWebBootstrap();
    }
    catch (error) {
        renderWebBootstrapError(error);
        return;
    }
    try {
        let handleClose: () => void = () => { };
        const services = await connectViaWebSocket(bootstrap.wsUrl, { onClose: () => handleClose(), });
        const autoReconnect = installLocalWebSocketAutoReconnect(bootstrap.wsUrl, (nextWs, bindClose) => {
            services.replaceSocket?.(nextWs);
            window.dispatchEvent(new Event("lcode:ws-reconnected"));
            bindClose(() => autoReconnect.onInitialClose());
            window.dispatchEvent(new Event("online"));
        });
        handleClose = autoReconnect.onInitialClose;
        document.title = "LCode - Web + Server";
        root.render(buildAppShellElement(services, bootstrap));
    }
    catch (error) {
        renderWebBootstrapError(error);
    }
}
void bootstrapWebApp();
