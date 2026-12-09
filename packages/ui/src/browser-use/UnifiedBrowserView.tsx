import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { BrowserViewScreenshotSurfacePreparePayload, EmbeddedBrowserViewportPreference } from "@lcode/shared";
import { cn } from "@/components/lib/utils.js";
import { usePlatform } from "@/hooks/usePlatform.js";
import { useWebElementPicker } from "@/hooks/useWebElementPicker.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";
import { BrowserToolbar } from "@/EmbeddedBrowserPaneParts.js";
import { BrowserViewportSurface } from "@/browser-use/BrowserViewportSurface.js";
import { BrowserViewportToolbar } from "@/browser-use/BrowserViewportToolbar.js";
import { useBrowserResizeOperationWarning } from "@/browser-use/useBrowserResizeOperationWarning.js";
import { useBrowserScreenshotSurfaceReady } from "@/browser-use/useBrowserScreenshotSurfaceReady.js";
import { useEmbeddedBrowserWheelChain } from "@/browser-use/useEmbeddedBrowserWheelChain.js";
import { useDesktopZoomFactor } from "@/browser-use/useDesktopZoomFactor.js";
import { useResponsiveBrowserViewportControl } from "@/browser-use/useResponsiveBrowserViewportControl.js";
import type { HumanBrowserViewportPreferenceChangeSource } from "@/browser-use/useResponsiveBrowserViewportControl.js";
import { DEFAULT_BROWSER_URL, INITIAL_BROWSER_STATE, displayBrowserUrl, isDefaultBrowserOpenableUrl, isRecoverableBrowserGuestExitReason, normalizeBrowserUrl, safeWebviewCall, type BrowserState } from "@/embeddedBrowserHelpers.js";
type PendingGuestNavigationCompletion = { resolve: () => void; url: string; };
export function UnifiedBrowserView({ browserKey, isResidencyRestore = false, isVisible, isSelected = isVisible, isCurrentTask = isSelected, initialUrl, faviconUrl, navigationRequest, onUrlChange, onPageMetadataChange, onNavigationRequestHandled, workspacePath, workspaceIdentity, workspaceKey, remoteSessionId, sessionId, residencyGeneration, browserUseOperationUntil, browserResizeBaselineVersion, screenshotSurfaceRequest, deferEmptyGuest = false, initialHumanViewportPreference, onHumanViewportPreferenceChange, }: {
    browserKey: string;
    isResidencyRestore?: boolean;
    isVisible: boolean;
    isSelected?: boolean;
    isCurrentTask?: boolean;
    initialUrl?: string | null;
    faviconUrl?: string | null;
    navigationRequest?: { id: string; url: string; } | null;
    onUrlChange?: (url: string) => void;
    onPageMetadataChange?: (metadata: { title?: string; faviconUrl?: string | null; }) => void;
    onNavigationRequestHandled?: (requestId: string) => void;
    workspacePath?: string;
    workspaceIdentity?: string;
    workspaceKey?: string;
    remoteSessionId?: string;
    sessionId?: string;
    residencyGeneration?: number;
    browserUseOperationUntil?: number;
    browserResizeBaselineVersion?: number;
    screenshotSurfaceRequest?: BrowserViewScreenshotSurfacePreparePayload | null;
    deferEmptyGuest?: boolean;
    initialHumanViewportPreference?: EmbeddedBrowserViewportPreference;
    onHumanViewportPreferenceChange?: (preference: EmbeddedBrowserViewportPreference, source: HumanBrowserViewportPreferenceChangeSource) => void;
}): React.JSX.Element {
    const platform = usePlatform();
    const { intl } = useLCodeIntl();
    const desktopZoomFactor = useDesktopZoomFactor();
    const [addressValue, setAddressValue] = useState("");
    const [browserState, setBrowserState] = useState<BrowserState>(INITIAL_BROWSER_STATE);
    const hasInitialNavigation = Boolean(initialUrl && initialUrl !== DEFAULT_BROWSER_URL);
    const [hasNavigated, setHasNavigated] = useState(hasInitialNavigation);
    const [webviewGeneration, setWebviewGeneration] = useState(0);
    const [webview, setWebview] = useState<ElectronWebviewTag | null>(null);
    const [guestAttachRetryNonce, setGuestAttachRetryNonce] = useState(0);
    useBrowserScreenshotSurfaceReady({ request: screenshotSurfaceRequest ?? null, webview, });
    const shouldComposeSurface = Boolean(screenshotSurfaceRequest);
    const setGuestZoomFactor = useCallback((target: ElectronWebviewTag, targetZoomFactor: number) => {
        if (typeof target.setZoomFactor !== "function")
            return;
        safeWebviewCall(() => target.setZoomFactor(targetZoomFactor), undefined, (error) => {
            logger.debug("[browser-use] \u8DF3\u8FC7\u672A\u5C31\u7EEA webview \u7684 zoom \u540C\u6B65", { error: error instanceof Error ? error.message : String(error), targetZoomFactor, });
        });
    }, []);
    const normalizeResponsiveGuestZoom = useCallback(() => {
        if (webview)
            setGuestZoomFactor(webview, 1);
    }, [setGuestZoomFactor, webview]);
    const { browserRegionRef, notifyBrowserViewportResize, prepareForAgentViewportChange, showResizeWarning, } = useBrowserResizeOperationWarning({ browserKey, isVisible, operationUntil: browserUseOperationUntil, resizeBaselineVersion: browserResizeBaselineVersion, });
    const { isResponsiveMode, responsiveViewportSize, responsiveViewportZoom, setResponsiveViewportZoom, synchronizeInitialHumanViewport, toggleResponsiveMode, updateResponsiveViewportSize, } = useResponsiveBrowserViewportControl({
        browserKey,
        desktopZoomFactor,
        onAgentViewportChange: prepareForAgentViewportChange,
        onViewportSynchronized: normalizeResponsiveGuestZoom,
        onViewportResize: notifyBrowserViewportResize,
        initialHumanViewportPreference,
        onHumanViewportPreferenceChange,
        sessionId,
    });
    const forceUnscaledSurface = screenshotSurfaceRequest?.surfaceScaleMode === "unscaled";
    const effectiveIsResponsiveMode = isResponsiveMode || Boolean(screenshotSurfaceRequest);
    const effectiveViewportSize = screenshotSurfaceRequest?.viewport ?? responsiveViewportSize;
    const shouldNormalizeGuestZoom = isResponsiveMode || forceUnscaledSurface;
    const effectiveViewportZoom = forceUnscaledSurface
        ? "100"
        : screenshotSurfaceRequest
            ? "fit"
            : responsiveViewportZoom;
    useEmbeddedBrowserWheelChain({ browserRegionRef, isResponsiveMode: effectiveIsResponsiveMode, webview, });
    const pendingUrlRef = useRef<string | null>(null);
    const lastRequestedUrlRef = useRef<string | null>(null);
    const lastAppliedInitialUrlRef = useRef<string | null>(null);
    const lastHandledNavigationRequestIdRef = useRef<string | null>(null);
    const lastRestorableUrlRef = useRef<string | null>(initialUrl && initialUrl !== DEFAULT_BROWSER_URL ? initialUrl : null);
    const guestRecoveryInProgressRef = useRef(false);
    const pendingGuestNavigationCompletionRef = useRef<PendingGuestNavigationCompletion | null>(null);
    const lastReportedGuestRef = useRef<{ active: boolean; webContentsId: number; scopeFingerprint: string; } | null>(null);
    const wasResponsiveModeRef = useRef(false);
    const webviewTeardownProbeRef = useRef({ browserKey: "", generation: 0, hasNavigated: hasInitialNavigation, hadWebview: false, });
    webviewTeardownProbeRef.current.browserKey = browserKey;
    webviewTeardownProbeRef.current.generation = webviewGeneration;
    webviewTeardownProbeRef.current.hasNavigated = hasNavigated;
    const logWebviewTeardown = useCallback((trigger: string) => {
        const probe = webviewTeardownProbeRef.current;
        logger.info("[browser-use] webview \u8282\u70B9\u79BB\u5F00 DOM\uFF08guest \u5C06\u88AB\u9500\u6BC1\uFF09", {
            browserKey: probe.browserKey,
            generation: probe.generation,
            guestReported: lastReportedGuestRef.current,
            hasNavigated: probe.hasNavigated,
            trigger,
        });
    }, []);
    const onPageMetadataChangeRef = useRef(onPageMetadataChange);
    onPageMetadataChangeRef.current = onPageMetadataChange;
    const onUrlChangeRef = useRef(onUrlChange);
    onUrlChangeRef.current = onUrlChange;
    const completePendingGuestNavigation = useCallback((completion?: PendingGuestNavigationCompletion | null) => {
        const pendingCompletion = completion === undefined ? pendingGuestNavigationCompletionRef.current : completion;
        if (!pendingCompletion || pendingGuestNavigationCompletionRef.current !== pendingCompletion) {
            return;
        }
        pendingGuestNavigationCompletionRef.current = null;
        pendingCompletion.resolve();
    }, []);
    const waitForGuestNavigationTakeover = useCallback((url: string) => {
        const replacedCompletion = pendingGuestNavigationCompletionRef.current;
        pendingGuestNavigationCompletionRef.current = null;
        replacedCompletion?.resolve();
        return new Promise<void>((resolve) => {
            pendingGuestNavigationCompletionRef.current = { resolve, url };
        });
    }, []);
    useEffect(() => () => {
        completePendingGuestNavigation();
    }, [completePendingGuestNavigation]);
    useEffect(() => () => {
        if (webviewTeardownProbeRef.current.hadWebview || lastReportedGuestRef.current) {
            webviewTeardownProbeRef.current.hadWebview = false;
            logWebviewTeardown("component-unmount");
        }
    }, [logWebviewTeardown]);
    const reportBrowserGuest = useCallback((active: boolean) => {
        if (!webview)
            return;
        if (typeof webview.getWebContentsId !== "function")
            return;
        const webContentsId = safeWebviewCall(() => webview.getWebContentsId(), 0);
        if (webContentsId <= 0)
            return;
        const effectiveWorkspaceKey = workspaceKey ?? (workspaceIdentity?.trim() || workspacePath);
        const scopeFingerprint = JSON.stringify({
            active,
            webContentsId,
            workspaceKey: effectiveWorkspaceKey ?? "",
            remoteSessionId: remoteSessionId ?? "",
            sessionId: sessionId ?? "",
            residencyGeneration: residencyGeneration ?? null,
        });
        const lastReported = lastReportedGuestRef.current;
        if (lastReported?.scopeFingerprint === scopeFingerprint) {
            return;
        }
        lastReportedGuestRef.current = { active, webContentsId, scopeFingerprint };
        const attachRequest = platform.browserViewAttachGuest?.({
            key: browserKey,
            webContentsId,
            active,
            ...(effectiveWorkspaceKey ? { workspaceKey: effectiveWorkspaceKey } : {}),
            ...(remoteSessionId ? { remoteSessionId } : {}),
            ...(sessionId ? { sessionId } : {}),
            ...(residencyGeneration === undefined ? {} : { residencyGeneration }),
        });
        if (!attachRequest)
            return;
        void attachRequest
            .then((result) => {
            if (!result || result.ok) {
                synchronizeInitialHumanViewport();
                return;
            }
            logger.warn("[browser-use] main \u62D2\u7EDD guest attach\uFF0C\u7B49\u5F85\u6309 owner scope \u91CD\u7ED1", { browserKey, reason: result.reason, recoveryRequested: result.recoveryRequested, });
            if (result.recoveryRequested) {
                lastReportedGuestRef.current = null;
                setGuestAttachRetryNonce((current) => current + 1);
            }
        })
            .catch((error) => {
            logger.debug("[browser-use] \u4E0A\u62A5 guest webContentsId \u5931\u8D25", { error: error instanceof Error ? error.message : String(error), });
        });
    }, [
        browserKey,
        platform,
        remoteSessionId,
        residencyGeneration,
        sessionId,
        synchronizeInitialHumanViewport,
        webview,
        workspaceKey,
        workspaceIdentity,
        workspacePath,
    ]);
    const detachBrowserGuestBeforeReplacement = useCallback(async (): Promise<boolean> => {
        const lastReported = lastReportedGuestRef.current;
        if (!lastReported || !platform.browserViewDetachGuest)
            return true;
        try {
            const detached = await platform.browserViewDetachGuest({ key: browserKey, webContentsId: lastReported.webContentsId, });
            if (!detached) {
                logger.warn("[browser-use] main \u672A\u786E\u8BA4\u65E7 guest CDP \u5DF2\u65AD\u5F00\uFF0C\u53D6\u6D88 webview \u91CD\u5EFA", { browserKey, webContentsId: lastReported.webContentsId, });
            }
            return detached;
        }
        catch (error) {
            logger.warn("[browser-use] \u8BF7\u6C42 main \u65AD\u5F00\u65E7 guest CDP \u5931\u8D25\uFF0C\u53D6\u6D88 webview \u91CD\u5EFA", {
                browserKey,
                error: error instanceof Error ? error.message : String(error),
                webContentsId: lastReported.webContentsId,
            });
            return false;
        }
    }, [browserKey, platform]);
    const { cancelPicking: cancelWebElementPicking, isPicking: isWebElementPicking, togglePicking: toggleWebElementPicking, } = useWebElementPicker({
        executeJs: (script) => webview ? webview.executeJavaScript(script, true) : Promise.resolve({ status: "cancelled" }),
        workspacePath: workspacePath ?? "",
        workspaceIdentity: workspaceKey ?? workspaceIdentity,
    });
    const syncBrowserState = useCallback((target: ElectronWebviewTag) => {
        const onDetached = (error: unknown) => {
            logger.debug("[browser-use] \u8DF3\u8FC7\u672A\u5C31\u7EEA webview \u7684\u72B6\u6001\u540C\u6B65", { error: error instanceof Error ? error.message : String(error), });
        };
        const currentUrl = safeWebviewCall(() => target.getURL(), "", onDetached) || DEFAULT_BROWSER_URL;
        const canGoBack = safeWebviewCall(() => target.canGoBack(), false, onDetached);
        const canGoForward = safeWebviewCall(() => target.canGoForward(), false, onDetached);
        const title = safeWebviewCall(() => target.getTitle(), "", onDetached);
        if (currentUrl !== DEFAULT_BROWSER_URL) {
            lastRestorableUrlRef.current = currentUrl;
        }
        setAddressValue(displayBrowserUrl(currentUrl));
        setBrowserState((prev) => ({ ...prev, canGoBack, canGoForward, currentUrl, isReady: true, title, }));
        onPageMetadataChangeRef.current?.({ title: title || undefined });
        if (currentUrl !== DEFAULT_BROWSER_URL) {
            onUrlChangeRef.current?.(currentUrl);
        }
    }, []);
    useEffect(() => {
        if (!webview)
            return;
        const handleDidAttach = () => {
            if (isResidencyRestore) {
                webview.removeAttribute("src");
            }
            reportBrowserGuest(isSelected);
        };
        const handleDomReady = () => {
            if (isResponsiveMode)
                setGuestZoomFactor(webview, 1);
            reportBrowserGuest(isSelected);
            const pending = pendingUrlRef.current;
            if (pending) {
                const pendingCompletion = pendingGuestNavigationCompletionRef.current;
                pendingUrlRef.current = null;
                setBrowserState((prev) => ({ ...prev, isReady: true }));
                void (async () => {
                    try {
                        await webview.loadURL(pending);
                    }
                    catch (loadError: unknown) {
                        const message = loadError instanceof Error ? loadError.message : String(loadError);
                        if (!message.includes("ERR_ABORTED")) {
                            setBrowserState((prev) => ({
                                ...prev,
                                errorMessage: intl.formatMessage({ id: "browser.loadFailed" }, { message }),
                                isLoading: false,
                            }));
                        }
                    }
                    finally {
                        completePendingGuestNavigation(pendingCompletion);
                    }
                })();
                return;
            }
            guestRecoveryInProgressRef.current = false;
            syncBrowserState(webview);
        };
        const handleDidStartLoading = () => {
            void cancelWebElementPicking();
            setBrowserState((prev) => ({ ...prev, errorMessage: null, loadErrorCode: null, isLoading: true, }));
        };
        const handleDidStopLoading = () => {
            guestRecoveryInProgressRef.current = false;
            setBrowserState((prev) => ({ ...prev, isLoading: false }));
            syncBrowserState(webview);
        };
        const handleNavigation = () => {
            syncBrowserState(webview);
        };
        const handleTitleUpdated = (event: ElectronWebviewTitleEvent) => {
            setBrowserState((prev) => ({ ...prev, title: event.title }));
            onPageMetadataChangeRef.current?.({ title: event.title || undefined });
        };
        const handleDidFailLoad = (event: ElectronWebviewDidFailLoadEvent) => {
            if (!event.isMainFrame || event.errorCode === -3)
                return;
            logger.warn("[browser-use] \u9875\u9762\u52A0\u8F7D\u5931\u8D25", { errorCode: event.errorCode, errorDescription: event.errorDescription, url: event.validatedURL, });
            setBrowserState((prev) => ({
                ...prev,
                currentUrl: event.validatedURL || prev.currentUrl,
                errorMessage: intl.formatMessage({ id: "browser.loadFailed" }, { message: event.errorDescription }),
                loadErrorCode: event.errorCode,
                isLoading: false,
            }));
            setAddressValue(displayBrowserUrl(event.validatedURL || safeWebviewCall(() => webview.getURL(), "") || DEFAULT_BROWSER_URL));
            guestRecoveryInProgressRef.current = false;
        };
        const handleRenderProcessGone = (event: ElectronWebviewRenderProcessGoneEvent) => {
            const { exitCode, reason } = event.details;
            if (!isRecoverableBrowserGuestExitReason(reason)) {
                logger.warn("[browser-use] guest renderer \u5F02\u5E38\u9000\u51FA\u4E14\u4E0D\u53EF\u81EA\u52A8\u6062\u590D", { browserKey, exitCode, reason, });
                setBrowserState((prev) => ({
                    ...prev,
                    errorMessage: intl.formatMessage({ id: "browser.loadFailed" }, { message: `renderer ${reason} (${exitCode})` }),
                    guestFailure: { exitCode, reason },
                    isLoading: false,
                    isReady: false,
                }));
                completePendingGuestNavigation();
                return;
            }
            if (guestRecoveryInProgressRef.current)
                return;
            guestRecoveryInProgressRef.current = true;
            const recoveryUrl = lastRestorableUrlRef.current;
            void cancelWebElementPicking();
            logger.warn("[browser-use] guest renderer \u5F02\u5E38\u9000\u51FA\uFF0C\u539F\u4F4D\u91CD\u5EFA\u5E76\u6062\u590D\u6700\u8FD1 URL", { browserKey, exitCode, reason, recoveryUrl, });
            void (async () => {
                const detached = await detachBrowserGuestBeforeReplacement();
                if (!detached) {
                    guestRecoveryInProgressRef.current = false;
                    setBrowserState((prev) => ({
                        ...prev,
                        errorMessage: null,
                        loadErrorCode: null,
                        guestFailure: { exitCode, reason },
                        isLoading: false,
                        isReady: false,
                    }));
                    completePendingGuestNavigation();
                    return;
                }
                pendingUrlRef.current = recoveryUrl;
                lastRequestedUrlRef.current = null;
                lastAppliedInitialUrlRef.current = null;
                lastReportedGuestRef.current = null;
                setAddressValue(displayBrowserUrl(recoveryUrl ?? DEFAULT_BROWSER_URL));
                setHasNavigated(Boolean(recoveryUrl));
                setBrowserState((prev) => ({
                    ...prev,
                    canGoBack: false,
                    canGoForward: false,
                    currentUrl: recoveryUrl ?? DEFAULT_BROWSER_URL,
                    errorMessage: null,
                    loadErrorCode: null,
                    guestFailure: null,
                    isLoading: Boolean(recoveryUrl),
                    isReady: false,
                }));
                setWebviewGeneration((current) => current + 1);
            })();
        };
        webview.addEventListener("did-attach", handleDidAttach);
        webview.addEventListener("dom-ready", handleDomReady);
        webview.addEventListener("did-start-loading", handleDidStartLoading);
        webview.addEventListener("did-stop-loading", handleDidStopLoading);
        webview.addEventListener("did-navigate", handleNavigation);
        webview.addEventListener("did-navigate-in-page", handleNavigation);
        webview.addEventListener("page-title-updated", handleTitleUpdated);
        webview.addEventListener("did-fail-load", handleDidFailLoad);
        webview.addEventListener("render-process-gone", handleRenderProcessGone);
        return () => {
            webview.removeEventListener("did-attach", handleDidAttach);
            webview.removeEventListener("dom-ready", handleDomReady);
            webview.removeEventListener("did-start-loading", handleDidStartLoading);
            webview.removeEventListener("did-stop-loading", handleDidStopLoading);
            webview.removeEventListener("did-navigate", handleNavigation);
            webview.removeEventListener("did-navigate-in-page", handleNavigation);
            webview.removeEventListener("page-title-updated", handleTitleUpdated);
            webview.removeEventListener("did-fail-load", handleDidFailLoad);
            webview.removeEventListener("render-process-gone", handleRenderProcessGone);
        };
    }, [
        browserKey,
        cancelWebElementPicking,
        completePendingGuestNavigation,
        detachBrowserGuestBeforeReplacement,
        intl,
        isResidencyRestore,
        isSelected,
        platform,
        reportBrowserGuest,
        setGuestZoomFactor,
        syncBrowserState,
        webview,
    ]);
    useEffect(() => {
        if (!webview)
            return;
        const wasResponsiveMode = wasResponsiveModeRef.current;
        wasResponsiveModeRef.current = shouldNormalizeGuestZoom;
        if (shouldNormalizeGuestZoom) {
            setGuestZoomFactor(webview, 1);
        }
        else if (wasResponsiveMode) {
            setGuestZoomFactor(webview, desktopZoomFactor);
        }
    }, [desktopZoomFactor, shouldNormalizeGuestZoom, setGuestZoomFactor, webview]);
    useEffect(() => {
        reportBrowserGuest(isSelected);
    }, [guestAttachRetryNonce, isSelected, reportBrowserGuest]);
    useEffect(() => {
        const effectiveWorkspaceKey = workspaceKey ?? (workspaceIdentity?.trim() || workspacePath);
        if (!effectiveWorkspaceKey || !sessionId)
            return;
        const restoreUrl = browserState.currentUrl && browserState.currentUrl !== DEFAULT_BROWSER_URL
            ? browserState.currentUrl
            : (lastRestorableUrlRef.current ?? null);
        void platform
            .browserViewReportResidency?.({
            tabId: browserKey,
            workspaceKey: effectiveWorkspaceKey,
            ...(remoteSessionId ? { remoteSessionId } : {}),
            sessionId,
            selected: isSelected,
            visible: isVisible,
            currentTask: isCurrentTask,
            loading: browserState.isLoading,
            restoreUrl,
            title: browserState.title || null,
            ...(faviconUrl === undefined ? {} : { faviconUrl }),
        })
            .catch((error) => {
            logger.debug("[browser-use] \u4E0A\u62A5 tab residency \u5931\u8D25", { error: error instanceof Error ? error.message : String(error), tabId: browserKey, });
        });
    }, [
        browserKey,
        browserState.currentUrl,
        browserState.isLoading,
        browserState.title,
        faviconUrl,
        isCurrentTask,
        isSelected,
        isVisible,
        platform,
        remoteSessionId,
        sessionId,
        workspaceKey,
        workspaceIdentity,
        workspacePath,
    ]);
    const rebuildBrowserGuest = useCallback(async (recoveryUrl: string | null, trigger: "address-navigation" | "external-navigation" | "manual-retry"): Promise<boolean> => {
        guestRecoveryInProgressRef.current = true;
        void cancelWebElementPicking();
        const detached = await detachBrowserGuestBeforeReplacement();
        if (!detached) {
            guestRecoveryInProgressRef.current = false;
            return false;
        }
        pendingUrlRef.current = recoveryUrl;
        lastRequestedUrlRef.current = null;
        lastAppliedInitialUrlRef.current = null;
        lastReportedGuestRef.current = null;
        logger.warn("[browser-use] \u663E\u5F0F\u5BFC\u822A\u89E6\u53D1\u91CD\u5EFA\u5931\u8D25\u7684 guest renderer", { browserKey, recoveryUrl, trigger, });
        setAddressValue(displayBrowserUrl(recoveryUrl ?? DEFAULT_BROWSER_URL));
        setHasNavigated(Boolean(recoveryUrl));
        setBrowserState((prev) => ({
            ...prev,
            canGoBack: false,
            canGoForward: false,
            currentUrl: recoveryUrl ?? DEFAULT_BROWSER_URL,
            errorMessage: null,
            loadErrorCode: null,
            guestFailure: null,
            isLoading: Boolean(recoveryUrl),
            isReady: false,
        }));
        setWebviewGeneration((current) => current + 1);
        return true;
    }, [browserKey, cancelWebElementPicking, detachBrowserGuestBeforeReplacement]);
    const openUrl = useCallback(async (input: string, source: "toolbar" | "restore" | "request" = "toolbar") => {
        const nextUrl = normalizeBrowserUrl(input);
        if (!nextUrl) {
            setBrowserState((prev) => ({ ...prev, errorMessage: intl.formatMessage({ id: "browser.invalidUrl" }), loadErrorCode: null, }));
            return;
        }
        const navigationTakenOver = source === "request" && (!webview || !browserState.isReady)
            ? waitForGuestNavigationTakeover(nextUrl)
            : null;
        if (browserState.guestFailure && (source === "toolbar" || source === "request")) {
            lastRestorableUrlRef.current = nextUrl;
            onUrlChange?.(nextUrl);
            const rebuilt = await rebuildBrowserGuest(nextUrl, source === "request" ? "external-navigation" : "address-navigation");
            if (!rebuilt)
                completePendingGuestNavigation();
            if (navigationTakenOver)
                await navigationTakenOver;
            return;
        }
        if (nextUrl === lastRequestedUrlRef.current &&
            (pendingUrlRef.current === nextUrl || browserState.isLoading)) {
            setAddressValue(displayBrowserUrl(nextUrl));
            setHasNavigated(true);
            if (navigationTakenOver)
                await navigationTakenOver;
            return;
        }
        setAddressValue(displayBrowserUrl(nextUrl));
        setHasNavigated(true);
        lastRestorableUrlRef.current = nextUrl;
        onUrlChange?.(nextUrl);
        setBrowserState((prev) => ({ ...prev, errorMessage: null, loadErrorCode: null }));
        lastRequestedUrlRef.current = nextUrl;
        if (!webview || !browserState.isReady) {
            pendingUrlRef.current = nextUrl;
            if (navigationTakenOver)
                await navigationTakenOver;
            return;
        }
        try {
            await webview.loadURL(nextUrl);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (message.includes("ERR_ABORTED"))
                return;
            setBrowserState((prev) => ({
                ...prev,
                errorMessage: intl.formatMessage({ id: "browser.loadFailed" }, { message }),
                isLoading: false,
            }));
        }
    }, [
        browserState.guestFailure,
        browserState.isLoading,
        browserState.isReady,
        completePendingGuestNavigation,
        intl,
        onUrlChange,
        rebuildBrowserGuest,
        waitForGuestNavigationTakeover,
        webview,
    ]);
    useEffect(() => {
        if (!initialUrl || initialUrl === DEFAULT_BROWSER_URL)
            return;
        lastRestorableUrlRef.current = initialUrl;
        if (lastAppliedInitialUrlRef.current === initialUrl)
            return;
        if (browserState.currentUrl === initialUrl) {
            lastAppliedInitialUrlRef.current = initialUrl;
            setHasNavigated(true);
            setAddressValue(displayBrowserUrl(initialUrl));
            return;
        }
        lastAppliedInitialUrlRef.current = initialUrl;
        void openUrl(initialUrl, "restore");
    }, [browserState.currentUrl, initialUrl, openUrl]);
    useEffect(() => {
        if (!navigationRequest)
            return;
        if (lastHandledNavigationRequestIdRef.current === navigationRequest.id)
            return;
        lastHandledNavigationRequestIdRef.current = navigationRequest.id;
        void openUrl(navigationRequest.url, "request").finally(() => {
            onNavigationRequestHandled?.(navigationRequest.id);
        });
    }, [navigationRequest, onNavigationRequestHandled, openUrl]);
    const runWebviewAction = useCallback((action: () => void) => {
        safeWebviewCall(() => {
            action();
            return undefined;
        }, undefined, (error) => {
            logger.debug("[browser-use] \u8DF3\u8FC7\u672A\u5C31\u7EEA webview \u7684\u64CD\u4F5C", { error: error instanceof Error ? error.message : String(error), });
        });
    }, []);
    const handleSubmit = useCallback((event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void openUrl(addressValue);
    }, [addressValue, openUrl]);
    const handleGoBack = useCallback(() => {
        if (!webview || !browserState.canGoBack)
            return;
        runWebviewAction(() => webview.goBack());
    }, [browserState.canGoBack, runWebviewAction, webview]);
    const handleGoForward = useCallback(() => {
        if (!webview || !browserState.canGoForward)
            return;
        runWebviewAction(() => webview.goForward());
    }, [browserState.canGoForward, runWebviewAction, webview]);
    const handleReload = useCallback(() => {
        if (!webview || !browserState.isReady)
            return;
        runWebviewAction(() => webview.reload());
    }, [browserState.isReady, runWebviewAction, webview]);
    const handleOpenDevTools = useCallback(() => {
        if (!webview || !browserState.isReady)
            return;
        runWebviewAction(() => webview.openDevTools());
    }, [browserState.isReady, runWebviewAction, webview]);
    const handleOpenExternal = useCallback(() => {
        if (!webview || !browserState.isReady)
            return;
        runWebviewAction(() => {
            const currentUrl = webview.getURL();
            if (!isDefaultBrowserOpenableUrl(currentUrl))
                return;
            platform.openExternal(currentUrl);
        });
    }, [browserState.isReady, platform, runWebviewAction, webview]);
    const handleTogglePicker = useCallback(() => {
        if (!webview || !browserState.isReady)
            return;
        void toggleWebElementPicking().catch((error: unknown) => {
            setBrowserState((prev) => ({
                ...prev,
                errorMessage: intl.formatMessage({ id: "browser.elementPickerFailed" }, { message: error instanceof Error ? error.message : String(error) }),
            }));
        });
    }, [browserState.isReady, intl, toggleWebElementPicking, webview]);
    const handleToggleResponsiveMode = useCallback(() => {
        toggleResponsiveMode();
    }, [toggleResponsiveMode]);
    const handleResponsiveViewportSizeChange = updateResponsiveViewportSize;
    const handleResponsiveViewportInput = useCallback((viewportSize: typeof responsiveViewportSize) => {
        notifyBrowserViewportResize();
        updateResponsiveViewportSize(viewportSize);
    }, [notifyBrowserViewportResize, updateResponsiveViewportSize]);
    const faviconListenerRef = useRef<{ node: ElectronWebviewTag; listener: (event: ElectronWebviewFaviconEvent) => void; } | null>(null);
    const handleWebviewRef = useCallback((node: ElectronWebviewTag | null) => {
        const current = faviconListenerRef.current;
        if (current?.node === node)
            return;
        if (current) {
            current.node.removeEventListener("page-favicon-updated", current.listener);
            faviconListenerRef.current = null;
        }
        if (node) {
            const listener = (event: ElectronWebviewFaviconEvent) => {
                onPageMetadataChangeRef.current?.({ faviconUrl: event.favicons[0] ?? null, });
            };
            node.addEventListener("page-favicon-updated", listener);
            faviconListenerRef.current = { node, listener };
        }
        else if (webviewTeardownProbeRef.current.hadWebview) {
            webviewTeardownProbeRef.current.hadWebview = false;
            logWebviewTeardown("ref-null");
        }
        if (node)
            webviewTeardownProbeRef.current.hadWebview = true;
        setWebview(node);
    }, [logWebviewTeardown]);
    const handleRetryGuest = useCallback(() => {
        void rebuildBrowserGuest(lastRestorableUrlRef.current, "manual-retry");
    }, [rebuildBrowserGuest]);
    const handleRetryLoad = useCallback(() => {
        const retryUrl = lastRestorableUrlRef.current ?? browserState.currentUrl;
        if (!retryUrl)
            return;
        void openUrl(retryUrl, "toolbar");
    }, [browserState.currentUrl, openUrl]);
    const isEmptyBrowserState = !hasNavigated && !browserState.isLoading && !browserState.errorMessage;
    const shouldMountWebview = !deferEmptyGuest || isResidencyRestore || hasNavigated || hasInitialNavigation;
    const prevShouldMountWebviewRef = useRef(shouldMountWebview);
    useEffect(() => {
        const previous = prevShouldMountWebviewRef.current;
        prevShouldMountWebviewRef.current = shouldMountWebview;
        if (previous && !shouldMountWebview && webviewTeardownProbeRef.current.hadWebview) {
            logWebviewTeardown("should-mount-flip");
        }
    }, [logWebviewTeardown, shouldMountWebview]);
    return (<div aria-hidden={!isVisible} data-browser-screenshot-webview-state={screenshotSurfaceRequest ? (webview ? "ready" : "missing") : undefined} className={cn(isVisible || shouldComposeSurface ? "flex" : "hidden", "h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-background")}>
      <BrowserToolbar addressValue={addressValue} browserState={browserState} formatMessage={intl.formatMessage} onAddressChange={setAddressValue} onGoBack={handleGoBack} onGoForward={handleGoForward} onOpenExternal={handleOpenExternal} onOpenDevTools={handleOpenDevTools} onPickElement={handleTogglePicker} onReload={handleReload} onToggleResponsiveMode={handleToggleResponsiveMode} onSubmit={handleSubmit} isElementPickerActive={isWebElementPicking} isResponsiveMode={isResponsiveMode}/>
      {isResponsiveMode ? (<BrowserViewportToolbar isVisible={isVisible} onViewportSizeChange={handleResponsiveViewportInput} onZoomChange={setResponsiveViewportZoom} viewportSize={responsiveViewportSize} zoom={responsiveViewportZoom}/>) : null}
      <BrowserViewportSurface browserRegionRef={browserRegionRef} browserState={browserState} desktopZoomFactor={desktopZoomFactor} isResidencyRestore={isResidencyRestore} formatMessage={intl.formatMessage} isEmptyBrowserState={isEmptyBrowserState} isComposed={isVisible || shouldComposeSurface} isResponsiveMode={effectiveIsResponsiveMode} isViewportEmulated={effectiveIsResponsiveMode && screenshotSurfaceRequest?.viewportMode !== "natural"} onRetryGuest={handleRetryGuest} onRetryLoad={handleRetryLoad} onViewportResize={notifyBrowserViewportResize} onViewportSizeChange={handleResponsiveViewportSizeChange} onWebviewRef={handleWebviewRef} shouldMountWebview={shouldMountWebview} showResizeWarning={showResizeWarning} webviewGeneration={webviewGeneration} viewportSize={effectiveViewportSize} viewportZoom={effectiveViewportZoom}/>
    </div>);
}
