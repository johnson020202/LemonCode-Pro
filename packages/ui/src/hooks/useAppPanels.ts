import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type SetStateAction } from "react";
import { createUuid } from "@lcode/shared";
import type { EmbeddedBrowserOpenUrlRequest, IPlatformService } from "@lcode/shared";
import type { CodeViewerSource } from "@/lib/codeViewer.js";
import { useReviewDiffNavigationStore } from "@/store/reviewDiffNavigationStore.js";
import { sidePaneTerminalSessionRegistry } from "@/terminal/sidePaneTerminalSessionRegistry.js";
import { buildTaskSidePaneMemoryKey, getSidePaneCollapsedPreference, readTaskSidePaneMemoryState, saveTaskSidePaneCollapsedPreference, saveTaskSidePaneMemoryState } from "@/lib/taskSidePaneMemory.js";
import { closeSidePaneTab, closeSidePaneTabForParent, closeVisibleOtherSidePaneTabs, closeVisibleSidePaneTabs, closeGitSidePane, closeCodeViewerSidePane, openWhiteboardSidePane, openModelTrajectorySidePane, openTerminalSidePane, openSubagentSessionSidePane, openSubagentDirectorySidePane, openSelectionSideChatPane, openPlanDetailSidePane, openWorkflowRunSidePane, replaceWorkflowRunSidePane, openWorkflowRunDirectorySidePane, openWorkflowActorSessionSidePane, openWorkflowWorkspaceSidePane, openWorkflowArtifactSidePane, activateDeveloperToolsSidePane, openBrowserSidePane, openOrActivateBrowserSidePaneByUrl, findBrowserSidePaneTabByUrl, applyBrowserUseSidePaneEvent, applyBrowserUseSidePaneVisibilityEvent, applyBrowserTabResidencyEvent, BROWSER_USE_OPERATION_INDICATOR_DURATION_MS, openCodeViewerSidePane, openCodeViewerSidePanes, activateGitSidePane, getActiveSidePaneTab, getVisibleSidePaneTabs, sidePaneOwnerKey, markBrowserUseSidePaneTabOperation, reorderSidePaneTab, resolveSidePaneScopeState, restoreSidePaneTab, setActiveSidePaneTab, syncSubagentSessionSidePaneTabs, toggleBrowserSidePane, toggleGitSidePane, updateBrowserSidePaneTab, stampSidePaneTabsOwnership, type BrowserSidePaneMetadata, type TreemappingSidePaneTab, type OpenScopedSubagentSideTabRequest, type OpenBackgroundBashSideTabRequest, openBackgroundBashSidePane, type OpenScopedSubagentDirectorySideTabRequest, type OpenSelectionSideChatRequest, type OpenScopedPlanDetailSideTabRequest, type OpenScopedWorkflowRunSideTabRequest, type OpenScopedWorkflowRunDirectorySideTabRequest, type OpenScopedWorkflowActorSessionSideTabRequest, type OpenScopedWorkflowArtifactSideTabRequest, type OpenScopedWorkflowWorkspaceSideTabRequest, type WorkspaceSidePaneState, type WorkspaceSidePaneTab } from "@/lib/workspaceSidePane.js";
import { isSidePaneTabVisibleForParent } from "@/lib/workspaceSidePane.js";
import { logger } from "@/logger.js";
import { getPathLeaf, joinFilePath, toFileUrl } from "@/lib/path.js";
import { shouldOpenWorkflowArtifactInBrowser } from "@/lib/workflowArtifactOpen.js";
import { useWhiteboardStore } from "@/store/whiteboardStore.js";
import { useModelTrajectoryOpenBridge } from "@/hooks/useModelTrajectoryOpenBridge.js";
import { useServices } from "@/hooks/useServices.js";
import { useIsOfficeMode } from "@/hooks/useInterfaceMode.js";
import { clearSelectionSideChat } from "@/lib/selectionSideChatRuntime.js";
import { clearConversationSelectionReferenceScope } from "@/lib/conversationSelectionReference.js";
import { subscribeTaskLifecycle } from "@/lib/taskLifecycleEvents.js";
export interface BrowserNavigationRequest { id: string; targetTabId: string; url: string; }
function isAgentOpenedBrowserPopup(payload: EmbeddedBrowserOpenUrlRequest): boolean {
    return Boolean(payload.sourceTabId && payload.browserId && payload.browserId !== "unclaimed-iab");
}
export interface RecentClosedSidePaneTab { tab: WorkspaceSidePaneTab; closedAt: number; }
const RECENT_CLOSED_SIDE_PANE_TAB_LIMIT = 8;
function createTerminalSidePaneTitle(current: WorkspaceSidePaneState | null, workspaceAbsPath: string): string {
    const baseTitle = getPathLeaf(workspaceAbsPath) || "Terminal";
    const usedTitles = new Set(current?.tabs
        .filter((tab) => tab.type === "terminal")
        .map((tab) => tab.title.trim())
        .filter(Boolean) ?? []);
    if (!usedTitles.has(baseTitle)) {
        return baseTitle;
    }
    for (let index = 2;; index += 1) {
        const candidate = `${baseTitle} ${index}`;
        if (!usedTitles.has(candidate)) {
            return candidate;
        }
    }
}
export function useAppPanels(options: {
    workspaceAbsPath: string;
    workspaceIdentity?: string;
    workspaceRemoteSessionId?: string | null;
    activeTaskId: string | null;
    sidePaneOwnerId: string | null;
    isDesktop?: boolean;
    isNarrowWebLayout?: boolean;
    isWorkspaceVisible?: boolean;
    supportsEmbeddedBrowser?: boolean;
    defaultWhiteboardNamePrefix: string;
    platform?: Pick<IPlatformService, "onOpenBrowserUrl" | "onBrowserViewReady" | "onBrowserViewOperation" | "onBrowserViewVisibility" | "onBrowserViewCloseTab" | "onBrowserViewSuspend" | "onBrowserViewRestore" | "browserViewCloseTab" | "browserViewEnsureResident">;
}) {
    const { workspaceAbsPath, workspaceIdentity, workspaceRemoteSessionId, activeTaskId, sidePaneOwnerId, isDesktop, isNarrowWebLayout = false, supportsEmbeddedBrowser: explicitSupportsEmbeddedBrowser, defaultWhiteboardNamePrefix, platform, } = options;
    const supportsEmbeddedBrowser = explicitSupportsEmbeddedBrowser ?? Boolean(isDesktop);
    const activeWorkspaceKey = workspaceIdentity?.trim() || workspaceAbsPath;
    const { lcodeAgentService, lcodeSessionService } = useServices();
    const isOfficeMode = useIsOfficeMode();
    const sidePaneMemoryKey = useMemo(() => buildTaskSidePaneMemoryKey({ workspacePath: workspaceAbsPath, workspaceIdentity, taskId: activeTaskId, }), [activeTaskId, workspaceAbsPath, workspaceIdentity]);
    const initialSidePaneMemoryState = readTaskSidePaneMemoryState(sidePaneMemoryKey);
    const [isTerminalOpen, setIsTerminalOpen] = useState(false);
    const [sidePaneState, setSidePaneState] = useState<WorkspaceSidePaneState | null>(initialSidePaneMemoryState.sidePaneState);
    const restoredSidePaneCollapsed = getSidePaneCollapsedPreference(initialSidePaneMemoryState, sidePaneOwnerId) ??
        initialSidePaneMemoryState.isSidePaneCollapsed;
    const [isSidePaneCollapsed, setIsSidePaneCollapsedState] = useState(isNarrowWebLayout || restoredSidePaneCollapsed);
    const [isSidebarVisible, setIsSidebarVisibleState] = useState(!isNarrowWebLayout);
    const narrowWebLayoutRef = useRef(isNarrowWebLayout);
    narrowWebLayoutRef.current = isNarrowWebLayout;
    const sidebarVisibleRef = useRef(isSidebarVisible);
    const sidePaneCollapsedRef = useRef(isSidePaneCollapsed);
    const setIsSidebarVisible = useCallback((visible: boolean) => {
        sidebarVisibleRef.current = visible;
        setIsSidebarVisibleState(visible);
    }, []);
    const [browserNavigationRequest, setBrowserNavigationRequest] = useState<BrowserNavigationRequest | null>(null);
    const [allRecentClosedSidePaneTabs, setAllRecentClosedSidePaneTabs] = useState<RecentClosedSidePaneTab[]>([]);
    const lastActiveSubagentTabByRootRef = useRef<Map<string, string>>(new Map());
    const sidePaneOwnerIdRef = useRef(sidePaneOwnerId);
    sidePaneOwnerIdRef.current = sidePaneOwnerId;
    const activeWorkspaceKeyRef = useRef(activeWorkspaceKey);
    activeWorkspaceKeyRef.current = activeWorkspaceKey;
    const activeTabByOwnerRef = useRef<Map<string, string>>(new Map());
    const activeSidePaneMemoryKeyRef = useRef<string | null>(sidePaneMemoryKey);
    const latestSidePaneMemoryRef = useRef({ sidePaneState, isSidePaneCollapsed: restoredSidePaneCollapsed, });
    latestSidePaneMemoryRef.current.sidePaneState = sidePaneState;
    const collapseSidePaneForLayout = useCallback(() => {
        sidePaneCollapsedRef.current = true;
        setIsSidePaneCollapsedState(true);
    }, []);
    const setIsSidePaneCollapsed = useCallback((value: SetStateAction<boolean>) => {
        const collapsed = typeof value === "function" ? value(sidePaneCollapsedRef.current) : value;
        sidePaneCollapsedRef.current = collapsed;
        latestSidePaneMemoryRef.current = { ...latestSidePaneMemoryRef.current, isSidePaneCollapsed: collapsed, };
        if (!collapsed && narrowWebLayoutRef.current)
            setIsSidebarVisible(false);
        setIsSidePaneCollapsedState(collapsed);
    }, [setIsSidebarVisible]);
    const previousNarrowWebLayoutRef = useRef(isNarrowWebLayout);
    useLayoutEffect(() => {
        const enteringNarrow = isNarrowWebLayout && !previousNarrowWebLayoutRef.current;
        previousNarrowWebLayoutRef.current = isNarrowWebLayout;
        if (!enteringNarrow)
            return;
        setIsSidebarVisible(false);
        collapseSidePaneForLayout();
    }, [collapseSidePaneForLayout, isNarrowWebLayout, setIsSidebarVisible]);
    const revealSidePaneForCurrentOwner = useCallback(() => {
        setIsSidePaneCollapsed(false);
        latestSidePaneMemoryRef.current = { ...latestSidePaneMemoryRef.current, isSidePaneCollapsed: false, };
        saveTaskSidePaneCollapsedPreference(activeSidePaneMemoryKeyRef.current, sidePaneOwnerIdRef.current, false);
    }, [setIsSidePaneCollapsed]);
    const commitSidePaneState = useCallback((updater: (current: WorkspaceSidePaneState | null) => WorkspaceSidePaneState | null) => {
        const next = updater(latestSidePaneMemoryRef.current.sidePaneState);
        latestSidePaneMemoryRef.current = { ...latestSidePaneMemoryRef.current, sidePaneState: next, };
        setSidePaneState(next);
        return next;
    }, []);
    const commitOpenedSidePaneState = useCallback((updater: (current: WorkspaceSidePaneState | null) => WorkspaceSidePaneState | null) => {
        commitSidePaneState((current) => stampSidePaneTabsOwnership(updater(current), {
            ownerTaskId: sidePaneOwnerIdRef.current,
            workspaceKey: activeWorkspaceKeyRef.current,
            remoteSessionId: workspaceRemoteSessionId ?? null,
        }));
    }, [commitSidePaneState, workspaceRemoteSessionId]);
    useEffect(() => {
        const previousKey = activeSidePaneMemoryKeyRef.current;
        if (previousKey === sidePaneMemoryKey) {
            return;
        }
        saveTaskSidePaneMemoryState(previousKey, latestSidePaneMemoryRef.current);
        const restored = readTaskSidePaneMemoryState(sidePaneMemoryKey);
        activeSidePaneMemoryKeyRef.current = sidePaneMemoryKey;
        commitSidePaneState(() => restored.sidePaneState);
        const restoredCollapsed = getSidePaneCollapsedPreference(restored, sidePaneOwnerIdRef.current) ??
            restored.isSidePaneCollapsed;
        latestSidePaneMemoryRef.current.isSidePaneCollapsed = restoredCollapsed;
        if (narrowWebLayoutRef.current)
            collapseSidePaneForLayout();
        else
            setIsSidePaneCollapsed(restoredCollapsed);
    }, [collapseSidePaneForLayout, commitSidePaneState, setIsSidePaneCollapsed, sidePaneMemoryKey]);
    useEffect(() => {
        return () => {
            saveTaskSidePaneMemoryState(activeSidePaneMemoryKeyRef.current, latestSidePaneMemoryRef.current);
        };
    }, []);
    const hasVisibleSidePaneTabs = useCallback((next: WorkspaceSidePaneState | null) => Boolean(next &&
        getVisibleSidePaneTabs(next.tabs, { workspaceKey: activeWorkspaceKey, ownerTaskId: sidePaneOwnerId, }).length), [activeWorkspaceKey, sidePaneOwnerId]);
    const syncSidePaneCollapsedWithTabs = useCallback((next: WorkspaceSidePaneState | null) => {
        if (!hasVisibleSidePaneTabs(next)) {
            setIsSidePaneCollapsed(true);
        }
    }, [hasVisibleSidePaneTabs]);
    useEffect(() => {
        commitSidePaneState((current) => {
            const scopeKey = `${activeWorkspaceKey}::${sidePaneOwnerId ?? "__draft__"}`;
            const preferredTabId = activeTabByOwnerRef.current.get(scopeKey) ??
                (activeTaskId ? lastActiveSubagentTabByRootRef.current.get(activeTaskId) : undefined);
            const collapsedPreference = getSidePaneCollapsedPreference(readTaskSidePaneMemoryState(activeSidePaneMemoryKeyRef.current), sidePaneOwnerId);
            const resolved = resolveSidePaneScopeState(current, { workspaceKey: activeWorkspaceKey, ownerTaskId: sidePaneOwnerId }, preferredTabId, collapsedPreference);
            latestSidePaneMemoryRef.current.isSidePaneCollapsed = resolved.isSidePaneCollapsed;
            if (narrowWebLayoutRef.current) {
                if (!resolved.sidePaneState?.activeTabId)
                    collapseSidePaneForLayout();
            }
            else
                setIsSidePaneCollapsed(resolved.isSidePaneCollapsed);
            logger.debug("[App] \u540C\u6B65\u5BF9\u8BDD\u53F3\u4FA7\u9762\u677F scope", {
                activeTabId: resolved.sidePaneState?.activeTabId ?? null,
                activeTaskId,
                isSidePaneCollapsed: resolved.isSidePaneCollapsed,
                ownerTaskId: sidePaneOwnerId,
                preferredTabId: preferredTabId ?? null,
                workspaceKey: activeWorkspaceKey,
            });
            return resolved.sidePaneState;
        });
    }, [
        activeTaskId,
        activeWorkspaceKey,
        collapseSidePaneForLayout,
        commitSidePaneState,
        setIsSidePaneCollapsed,
        sidePaneOwnerId,
    ]);
    const handleOpenCodeViewer = useCallback((source: CodeViewerSource) => {
        revealSidePaneForCurrentOwner();
        commitOpenedSidePaneState((current) => {
            const next = openCodeViewerSidePane(current, source, sidePaneOwnerIdRef.current);
            const activeTab = getActiveSidePaneTab(next);
            const activePath = activeTab?.type === "code-viewer" ? (activeTab.source.path ?? "none") : "none";
            logger.info(`[App] 切换右侧面板 mode=code-viewer workspace=${workspaceAbsPath} title=${source.title} path=${activePath} tabs=${next.tabs.length}`);
            return next;
        });
    }, [commitOpenedSidePaneState, revealSidePaneForCurrentOwner, workspaceAbsPath]);
    useEffect(() => useReviewDiffNavigationStore.getState().registerPreview(handleOpenCodeViewer), [handleOpenCodeViewer]);
    const handleOpenCodeViewers = useCallback((sources: readonly CodeViewerSource[]) => {
        if (sources.length === 0)
            return;
        revealSidePaneForCurrentOwner();
        commitOpenedSidePaneState((current) => {
            const next = openCodeViewerSidePanes(current, sources, sidePaneOwnerIdRef.current, 0);
            logger.info(`[App] 批量打开右侧预览 workspace=${workspaceAbsPath} sources=${sources.length} tabs=${next.tabs.length}`);
            return next;
        });
    }, [commitOpenedSidePaneState, revealSidePaneForCurrentOwner, workspaceAbsPath]);
    const handleOpenBrowserUrl = useCallback((request: string | EmbeddedBrowserOpenUrlRequest) => {
        const payload: EmbeddedBrowserOpenUrlRequest = typeof request === "string" ? { url: request, disposition: "foreground-tab" } : request;
        const sourceWorkspaceKey = payload.workspaceKey ?? activeWorkspaceKeyRef.current;
        const sourceSessionId = payload.sessionId ?? sidePaneOwnerIdRef.current;
        const sourceRemoteSessionId = payload.remoteSessionId ?? workspaceRemoteSessionId ?? undefined;
        const isCurrentOwner = sourceWorkspaceKey === activeWorkspaceKeyRef.current &&
            (sourceRemoteSessionId ?? "") === (workspaceRemoteSessionId ?? "") &&
            sourceSessionId === sidePaneOwnerIdRef.current;
        if (!supportsEmbeddedBrowser) {
            window.open(payload.url, "_blank", "noopener,noreferrer");
            return;
        }
        const isShareUrl = /^https?:\/\/[^/]+\/(?:cn\/)?share\/[^/]+$/u.test(payload.url);
        const targetTabId = `browser:${createUuid()}`;
        const agentOpened = isAgentOpenedBrowserPopup(payload);
        if (!isShareUrl && isCurrentOwner) {
            setBrowserNavigationRequest({ id: createUuid(), targetTabId, url: payload.url, });
        }
        if (isCurrentOwner)
            revealSidePaneForCurrentOwner();
        logger.info(`[App] ${isCurrentOwner ? "\u5207\u6362" : "\u540E\u53F0\u6302\u8F7D"}右侧面板 mode=browser workspace=${sourceWorkspaceKey} sessionId=${sourceSessionId} url=${payload.url}`);
        commitOpenedSidePaneState((current) => isShareUrl
            ? openOrActivateBrowserSidePaneByUrl(current, {
                initialUrl: payload.url,
                ownerTaskId: sourceSessionId,
                workspaceKey: sourceWorkspaceKey,
                ...(sourceRemoteSessionId ? { remoteSessionId: sourceRemoteSessionId } : {}),
            })
            : openBrowserSidePane(current, {
                tabId: targetTabId,
                initialUrl: payload.url,
                ownerTaskId: sourceSessionId,
                workspaceKey: sourceWorkspaceKey,
                ...(sourceRemoteSessionId ? { remoteSessionId: sourceRemoteSessionId } : {}),
                activate: isCurrentOwner,
                agentOpened,
            }));
    }, [
        commitOpenedSidePaneState,
        revealSidePaneForCurrentOwner,
        supportsEmbeddedBrowser,
        workspaceAbsPath,
        workspaceRemoteSessionId,
    ]);
    const handleToggleBrowser = useCallback(() => {
        if (!supportsEmbeddedBrowser) {
            logger.info(`[App] 当前壳层不支持内嵌浏览器，忽略切换请求 workspace=${workspaceAbsPath}`);
            return;
        }
        commitOpenedSidePaneState((current) => {
            const activeTab = getActiveSidePaneTab(current);
            const closingActiveBrowser = activeTab?.type === "browser" &&
                sidePaneOwnerKey(activeTab.ownerTaskId) === sidePaneOwnerKey(sidePaneOwnerIdRef.current);
            const next = toggleBrowserSidePane(current, sidePaneOwnerIdRef.current, workspaceRemoteSessionId);
            if (closingActiveBrowser) {
                syncSidePaneCollapsedWithTabs(next);
            }
            else {
                revealSidePaneForCurrentOwner();
            }
            const nextActiveTab = getActiveSidePaneTab(next);
            logger.info(`[App] 切换右侧面板 mode=${nextActiveTab?.type ?? "none"} workspace=${workspaceAbsPath} tabs=${next?.tabs.length ?? 0}`);
            return next;
        });
    }, [
        commitOpenedSidePaneState,
        revealSidePaneForCurrentOwner,
        supportsEmbeddedBrowser,
        syncSidePaneCollapsedWithTabs,
        workspaceAbsPath,
        workspaceRemoteSessionId,
    ]);
    const handleOpenBrowserTab = useCallback(() => {
        if (!supportsEmbeddedBrowser) {
            logger.info(`[App] 当前壳层不支持内嵌浏览器，忽略新建请求 workspace=${workspaceAbsPath}`);
            return;
        }
        revealSidePaneForCurrentOwner();
        commitOpenedSidePaneState((current) => {
            const next = openBrowserSidePane(current);
            const activeTab = getActiveSidePaneTab(next);
            logger.info(`[App] 新建右侧浏览器 tab=${activeTab?.id ?? "none"} workspace=${workspaceAbsPath} tabs=${next.tabs.length}`);
            return next;
        });
    }, [ commitOpenedSidePaneState, revealSidePaneForCurrentOwner, supportsEmbeddedBrowser, workspaceAbsPath, ]);
    useEffect(() => {
        if (!supportsEmbeddedBrowser || !isDesktop || !platform?.onOpenBrowserUrl) {
            return;
        }
        return platform.onOpenBrowserUrl((request) => {
            logger.info(`[App] webview 请求打开右侧浏览器 tab workspace=${workspaceAbsPath} url=${request.url} disposition=${request.disposition}`);
            handleOpenBrowserUrl(request);
        });
    }, [handleOpenBrowserUrl, isDesktop, platform, supportsEmbeddedBrowser, workspaceAbsPath]);
    const handleBrowserViewReady = useCallback((payload: Parameters<NonNullable<IPlatformService["onBrowserViewReady"]>>[0] extends (value: infer Payload) => void ? Payload : never) => {
        if (!isDesktop)
            return;
        const activeScope = {
            workspaceKey: activeWorkspaceKeyRef.current,
            remoteSessionId: workspaceRemoteSessionId ?? undefined,
            ownerTaskId: sidePaneOwnerIdRef.current,
        };
        const result = applyBrowserUseSidePaneEvent(latestSidePaneMemoryRef.current.sidePaneState, payload, activeScope);
        commitSidePaneState(() => result.state);
        if (result.shouldReveal)
            revealSidePaneForCurrentOwner();
        logger.info(`[App] ${result.shouldReveal ? "\u5C55\u5F00\u5E76\u6FC0\u6D3B" : "\u540E\u53F0\u6302\u8F7D"} browser-use tab workspace=${payload.workspaceKey} sessionId=${payload.sessionId} tabId=${payload.tabId}`);
    }, [commitSidePaneState, isDesktop, revealSidePaneForCurrentOwner, workspaceRemoteSessionId]);
    useEffect(() => {
        if (!isDesktop || !platform?.onBrowserViewReady)
            return;
        return platform.onBrowserViewReady(handleBrowserViewReady);
    }, [handleBrowserViewReady, isDesktop, platform]);
    useEffect(() => {
        if (!isDesktop || !platform?.onBrowserViewOperation)
            return;
        return platform.onBrowserViewOperation((payload) => {
            const operationUntil = Date.now() + BROWSER_USE_OPERATION_INDICATOR_DURATION_MS;
            commitSidePaneState((current) => markBrowserUseSidePaneTabOperation(current, { ...payload, operationUntil, }));
            logger.debug("[App] browser-use operation", {
                operationUntil,
                sessionId: payload.sessionId,
                tabId: payload.tabId,
                workspaceKey: payload.workspaceKey,
            });
        });
    }, [commitSidePaneState, isDesktop, platform]);
    useEffect(() => {
        if (!isDesktop || !platform?.onBrowserViewVisibility)
            return;
        return platform.onBrowserViewVisibility((payload) => {
            if (payload.visible && payload.tabId) {
                const result = applyBrowserUseSidePaneVisibilityEvent(latestSidePaneMemoryRef.current.sidePaneState, { ...payload, tabId: payload.tabId }, {
                    workspaceKey: activeWorkspaceKeyRef.current,
                    remoteSessionId: workspaceRemoteSessionId ?? undefined,
                    ownerTaskId: sidePaneOwnerIdRef.current,
                });
                if (result.didMatch) {
                    activeTabByOwnerRef.current.set(`${payload.workspaceKey}::${payload.sessionId}`, `browser-use:${payload.tabId}`);
                }
                else {
                    logger.debug("[App] \u5FFD\u7565\u65E0\u73B0\u5B58 shell \u7684 browser-use visibility", {
                        sessionId: payload.sessionId,
                        tabId: payload.tabId,
                        workspaceKey: payload.workspaceKey,
                    });
                }
                commitSidePaneState(() => result.state);
                if (result.shouldReveal)
                    revealSidePaneForCurrentOwner();
                return;
            }
            const active = getActiveSidePaneTab(latestSidePaneMemoryRef.current.sidePaneState);
            if (active?.type === "browser-use" &&
                active.workspaceKey === payload.workspaceKey &&
                (active.remoteSessionId ?? "") === (payload.remoteSessionId ?? "") &&
                active.sessionId === payload.sessionId &&
                active.browserId === payload.browserId &&
                active.browserGeneration === payload.browserGeneration &&
                (payload.tabId === undefined || active.tabId === payload.tabId)) {
                setIsSidePaneCollapsed(true);
            }
        });
    }, [ commitSidePaneState, isDesktop, platform, revealSidePaneForCurrentOwner, workspaceRemoteSessionId, ]);
    useEffect(() => {
        if (!isDesktop || !platform?.onBrowserViewCloseTab)
            return;
        return platform.onBrowserViewCloseTab((payload) => {
            const findTargetId = (state: WorkspaceSidePaneState | null) => state?.tabs.find((tab) => (tab.type === "browser-use" && tab.tabId === payload.tabId) ||
                (tab.type === "browser" && tab.id === payload.tabId))?.id ?? null;
            const targetWorkspaceKey = payload.workspaceKey;
            if (targetWorkspaceKey && targetWorkspaceKey !== activeSidePaneMemoryKeyRef.current) {
                const stored = readTaskSidePaneMemoryState(targetWorkspaceKey);
                const targetId = findTargetId(stored.sidePaneState);
                if (!targetId)
                    return;
                const nextState = closeSidePaneTab(stored.sidePaneState, targetId);
                saveTaskSidePaneMemoryState(targetWorkspaceKey, { sidePaneState: nextState, isSidePaneCollapsed: nextState ? stored.isSidePaneCollapsed : true, });
                return;
            }
            let didClose = false;
            const next = commitSidePaneState((current) => {
                const targetId = findTargetId(current);
                if (!targetId)
                    return current;
                didClose = true;
                return closeSidePaneTabForParent(current, targetId, sidePaneOwnerIdRef.current);
            });
            if (didClose)
                syncSidePaneCollapsedWithTabs(next);
        });
    }, [commitSidePaneState, isDesktop, platform, syncSidePaneCollapsedWithTabs]);
    useEffect(() => {
        if (!isDesktop || !platform?.onBrowserViewSuspend)
            return;
        return platform.onBrowserViewSuspend((payload) => {
            commitSidePaneState((current) => {
                const target = current?.tabs.find((tab) => ((tab.type === "browser-use" && tab.tabId === payload.tabId) ||
                    (tab.type === "browser" && tab.id === payload.tabId)) &&
                    tab.workspaceKey === payload.workspaceKey &&
                    (tab.remoteSessionId ?? "") === (payload.remoteSessionId ?? "") &&
                    (tab.type === "browser-use"
                        ? tab.sessionId === payload.sessionId
                        : (tab.ownerTaskId ?? "unscoped") === payload.sessionId));
                if (!target)
                    return current;
                return applyBrowserTabResidencyEvent(current, payload);
            });
        });
    }, [commitSidePaneState, isDesktop, platform]);
    useEffect(() => {
        if (!isDesktop || !platform?.onBrowserViewRestore)
            return;
        return platform.onBrowserViewRestore((payload) => {
            commitSidePaneState((current) => applyBrowserTabResidencyEvent(current, payload));
        });
    }, [commitSidePaneState, isDesktop, platform]);
    const handleToggleGit = useCallback(() => {
        commitOpenedSidePaneState((current) => {
            if (isOfficeMode && !current?.tabs.some((tab) => tab.type === "git"))
                return current;
            const closingActiveGit = getActiveSidePaneTab(current)?.type === "git";
            const next = toggleGitSidePane(current);
            if (closingActiveGit) {
                syncSidePaneCollapsedWithTabs(next);
            }
            else {
                revealSidePaneForCurrentOwner();
            }
            const activeTab = getActiveSidePaneTab(next);
            logger.info(`[App] 切换右侧面板 mode=${activeTab?.type ?? "none"} workspace=${workspaceAbsPath} tabs=${next?.tabs.length ?? 0}`);
            return next;
        });
    }, [
        isOfficeMode,
        commitOpenedSidePaneState,
        revealSidePaneForCurrentOwner,
        syncSidePaneCollapsedWithTabs,
        workspaceAbsPath,
    ]);
    const handleOpenGit = useCallback(() => {
        commitOpenedSidePaneState((current) => {
            if (isOfficeMode && !current?.tabs.some((tab) => tab.type === "git"))
                return current;
            const next = activateGitSidePane(current);
            revealSidePaneForCurrentOwner();
            logger.info(`[App] 打开右侧面板 mode=git workspace=${workspaceAbsPath} tabs=${next.tabs.length}`);
            return next;
        });
    }, [isOfficeMode, commitOpenedSidePaneState, revealSidePaneForCurrentOwner, workspaceAbsPath]);
    const handleOpenTreemapping = useCallback((source?: TreemappingSidePaneTab["source"]) => {
        logger.debug(`[App] 已隐藏 treemapping 侧边栏入口 workspace=${workspaceAbsPath} source=${source?.kind ?? "current"}`);
    }, [workspaceAbsPath]);
    const handleOpenWhiteboard = useCallback(() => {
        const board = useWhiteboardStore.getState().createBoard({ defaultNamePrefix: defaultWhiteboardNamePrefix, workspaceIdentity, workspacePath: workspaceAbsPath, });
        revealSidePaneForCurrentOwner();
        commitOpenedSidePaneState((current) => {
            const next = openWhiteboardSidePane(current, { boardId: board.id, title: board.name, });
            logger.info(`[App] 打开右侧面板 mode=whiteboard workspace=${workspaceAbsPath} board=${board.id} tabs=${next.tabs.length}`);
            return next;
        });
    }, [
        commitOpenedSidePaneState,
        defaultWhiteboardNamePrefix,
        revealSidePaneForCurrentOwner,
        workspaceAbsPath,
        workspaceIdentity,
    ]);
    const handleOpenDeveloperTools = useCallback(() => {
        revealSidePaneForCurrentOwner();
        commitOpenedSidePaneState((current) => {
            const next = activateDeveloperToolsSidePane(current);
            logger.info(`[App] 打开右侧面板 mode=developer-tools workspace=${workspaceAbsPath} tabs=${next.tabs.length}`);
            return next;
        });
    }, [commitOpenedSidePaneState, revealSidePaneForCurrentOwner, workspaceAbsPath]);
    const handleOpenTerminalTab = useCallback(() => {
        if (isOfficeMode)
            return;
        revealSidePaneForCurrentOwner();
        commitOpenedSidePaneState((current) => {
            const title = createTerminalSidePaneTitle(current, workspaceAbsPath);
            const next = openTerminalSidePane(current, { title, cwd: workspaceAbsPath, remoteSessionId: workspaceRemoteSessionId, });
            logger.info(`[App] 新建右侧终端 tab=${title} workspace=${workspaceAbsPath} tabs=${next.tabs.length}`);
            return next;
        });
    }, [
        isOfficeMode,
        commitOpenedSidePaneState,
        revealSidePaneForCurrentOwner,
        workspaceAbsPath,
        workspaceRemoteSessionId,
    ]);
    const handleOpenModelTrajectory = useCallback((params: { taskId: string; title?: string | null; }) => {
        if (!params.taskId) {
            return;
        }
        revealSidePaneForCurrentOwner();
        commitOpenedSidePaneState((current) => {
            const next = openModelTrajectorySidePane(current, params);
            logger.info(`[App] 打开右侧面板 mode=model-trajectory workspace=${workspaceAbsPath} taskId=${params.taskId} tabs=${next.tabs.length}`);
            return next;
        });
    }, [commitOpenedSidePaneState, revealSidePaneForCurrentOwner, workspaceAbsPath]);
    const handleOpenBackgroundBash = useCallback((request: OpenBackgroundBashSideTabRequest) => {
        revealSidePaneForCurrentOwner();
        commitOpenedSidePaneState((current) => openBackgroundBashSidePane(current, request));
    }, [commitOpenedSidePaneState, revealSidePaneForCurrentOwner]);
    const handleOpenSubagentSession = useCallback((request: OpenScopedSubagentSideTabRequest) => {
        const workspaceKey = request.workspaceIdentity?.trim() || request.workspacePath;
        const rootSessionId = request.rootSessionId ?? request.parentSessionId;
        revealSidePaneForCurrentOwner();
        commitOpenedSidePaneState((current) => {
            const next = openSubagentSessionSidePane(current, {
                workspaceKey,
                workspacePath: request.workspacePath,
                ...(request.workspaceIdentity ? { workspaceIdentity: request.workspaceIdentity } : {}),
                ...(request.remoteSessionId ? { remoteSessionId: request.remoteSessionId } : {}),
                rootSessionId,
                parentSessionId: request.parentSessionId,
                childSessionId: request.childSessionId,
                subagentType: request.subagentType,
                title: request.title,
            });
            lastActiveSubagentTabByRootRef.current.set(rootSessionId, next.activeTabId);
            logger.debug(`[App] 打开子智能体右侧 tab parent=${request.parentSessionId} child=${request.childSessionId} workspace=${workspaceKey}`);
            return next;
        });
    }, [commitOpenedSidePaneState, revealSidePaneForCurrentOwner]);
    const handleOpenSubagentDirectory = useCallback((request: OpenScopedSubagentDirectorySideTabRequest) => {
        const workspaceKey = request.workspaceIdentity?.trim() || request.workspacePath;
        const rootSessionId = request.rootSessionId ?? request.parentSessionId;
        revealSidePaneForCurrentOwner();
        commitOpenedSidePaneState((current) => {
            const next = openSubagentDirectorySidePane(current, {
                workspaceKey,
                workspacePath: request.workspacePath,
                ...(request.workspaceIdentity ? { workspaceIdentity: request.workspaceIdentity } : {}),
                ...(request.remoteSessionId ? { remoteSessionId: request.remoteSessionId } : {}),
                rootSessionId,
                parentSessionId: request.parentSessionId,
            });
            lastActiveSubagentTabByRootRef.current.set(rootSessionId, next.activeTabId);
            return next;
        });
    }, [commitOpenedSidePaneState, revealSidePaneForCurrentOwner]);
    const handleSyncSubagentSessionTabs = useCallback((request: import("@/lib/workspaceSidePane.js").SyncSubagentSessionTabsRequest) => {
        commitSidePaneState((current) => syncSubagentSessionSidePaneTabs(current, request));
    }, [commitSidePaneState]);
    const handleOpenSelectionSideChat = useCallback((request: OpenSelectionSideChatRequest) => {
        const workspaceKey = request.workspaceIdentity?.trim() || request.workspacePath;
        revealSidePaneForCurrentOwner();
        commitOpenedSidePaneState((current) => {
            const staleTab = request.replacesChildSessionId
                ? current?.tabs.find((tab) => tab.type === "selection-side-chat" &&
                    tab.workspaceKey === workspaceKey &&
                    tab.parentSessionId === request.parentSessionId &&
                    tab.childSessionId === request.replacesChildSessionId)
                : undefined;
            const withoutStale = staleTab ? closeSidePaneTab(current, staleTab.id) : current;
            return openSelectionSideChatPane(withoutStale, { ...request, workspaceKey, });
        });
        logger.debug("[App] \u6253\u5F00\u6846\u9009\u526F\u5C4F\u4F1A\u8BDD", { childSessionId: request.childSessionId, parentSessionId: request.parentSessionId, workspaceKey, });
    }, [commitOpenedSidePaneState, revealSidePaneForCurrentOwner]);
    const handleOpenPlanDetail = useCallback((request: OpenScopedPlanDetailSideTabRequest) => {
        const workspaceKey = request.workspaceIdentity?.trim() || request.workspacePath;
        revealSidePaneForCurrentOwner();
        commitOpenedSidePaneState((current) => openPlanDetailSidePane(current, { ...request, workspaceKey, }));
        logger.debug("[App] \u6253\u5F00\u8BA1\u5212\u8BE6\u60C5\u53F3\u4FA7 tab", { parentSessionId: request.parentSessionId, toolCallId: request.toolCallId, workspaceKey, });
    }, [commitOpenedSidePaneState, revealSidePaneForCurrentOwner]);
    const handleOpenWorkflowRun = useCallback((request: OpenScopedWorkflowRunSideTabRequest) => {
        const workspaceKey = request.workspaceIdentity?.trim() || request.workspacePath;
        const replaceRunId = request.replaceRunId;
        if (replaceRunId === undefined)
            setIsSidePaneCollapsed(false);
        commitOpenedSidePaneState((current) => replaceRunId === undefined
            ? openWorkflowRunSidePane(current, { ...request, workspaceKey })
            : replaceWorkflowRunSidePane(current, { ...request, workspaceKey, replaceRunId }));
        logger.debug("[App] \u6253\u5F00\u5DE5\u4F5C\u6D41\u8FD0\u884C\u8BE6\u60C5\u53F3\u4FA7 tab", {
            parentSessionId: request.parentSessionId,
            runId: request.runId,
            toolCallId: request.toolCallId,
            workspaceKey,
        });
    }, [commitOpenedSidePaneState]);
    const handleOpenWorkflowRunDirectory = useCallback((request: OpenScopedWorkflowRunDirectorySideTabRequest) => {
        const workspaceKey = request.workspaceIdentity?.trim() || request.workspacePath;
        setIsSidePaneCollapsed(false);
        commitOpenedSidePaneState((current) => openWorkflowRunDirectorySidePane(current, { ...request, workspaceKey, }));
        logger.debug("[App] \u6253\u5F00\u5DE5\u4F5C\u6D41\u8FD0\u884C\u76EE\u5F55\u53F3\u4FA7 tab", { parentSessionId: request.parentSessionId, workspaceKey, });
    }, [commitOpenedSidePaneState]);
    const handleOpenWorkflowActorSession = useCallback((request: OpenScopedWorkflowActorSessionSideTabRequest) => {
        const workspaceKey = request.workspaceIdentity?.trim() || request.workspacePath;
        setIsSidePaneCollapsed(false);
        commitOpenedSidePaneState((current) => openWorkflowActorSessionSidePane(current, { ...request, workspaceKey, }));
        logger.debug("[App] \u6253\u5F00\u5DE5\u4F5C\u6D41 actor \u4F1A\u8BDD\u53F3\u4FA7 tab", {
            actorSessionId: request.actorSessionId,
            parentSessionId: request.parentSessionId,
            runId: request.runId,
            workspaceKey,
        });
    }, [commitOpenedSidePaneState]);
    const handleOpenWorkflowWorkspace = useCallback((request: OpenScopedWorkflowWorkspaceSideTabRequest) => {
        const workspaceKey = request.workspaceIdentity?.trim() || request.workspacePath;
        setIsSidePaneCollapsed(false);
        commitOpenedSidePaneState((current) => openWorkflowWorkspaceSidePane(current, { ...request, workspaceKey, }));
        logger.debug("[App] \u6253\u5F00\u5DE5\u4F5C\u6D41\u5DE5\u4F5C\u533A\u53F3\u4FA7 tab", {
            parentSessionId: request.parentSessionId,
            phaseId: request.phaseId,
            runId: request.runId,
            workspaceKey,
        });
    }, [commitOpenedSidePaneState]);
    const openFileUrlInBrowserSidePane = useCallback((params: { url: string; ownerTaskId: string; workspaceKey: string; }) => {
        const state = latestSidePaneMemoryRef.current.sidePaneState;
        const existing = findBrowserSidePaneTabByUrl(state, { initialUrl: params.url, ownerTaskId: params.ownerTaskId, workspaceKey: params.workspaceKey, });
        const targetTabId = existing?.id ?? `browser:${createUuid()}`;
        setBrowserNavigationRequest({ id: createUuid(), targetTabId, url: params.url });
        setIsSidePaneCollapsed(false);
        commitOpenedSidePaneState((current) => openOrActivateBrowserSidePaneByUrl(current, {
            initialUrl: params.url,
            tabId: targetTabId,
            ownerTaskId: params.ownerTaskId,
            workspaceKey: params.workspaceKey,
        }));
        return targetTabId;
    }, [commitOpenedSidePaneState]);
    const handleOpenWorkflowArtifact = useCallback((request: OpenScopedWorkflowArtifactSideTabRequest) => {
        const workspaceKey = request.workspaceIdentity?.trim() || request.workspacePath;
        const openArtifactTab = () => {
            setIsSidePaneCollapsed(false);
            commitOpenedSidePaneState((current) => openWorkflowArtifactSidePane(current, { ...request, workspaceKey, }));
            logger.debug("[App] \u6253\u5F00\u5DE5\u4F5C\u6D41\u4EA7\u7269\u53F3\u4FA7 tab", {
                artifactId: request.artifactId,
                parentSessionId: request.parentSessionId,
                runId: request.runId,
                workspaceKey,
            });
        };
        if (!shouldOpenWorkflowArtifactInBrowser({
            contentType: request.contentType,
            supportsEmbeddedBrowser,
            workspaceIdentity: request.workspaceIdentity,
            remoteSessionId: request.remoteSessionId,
        })) {
            openArtifactTab();
            return;
        }
        const openInBrowser = (sourcePath: string) => {
            const url = toFileUrl(joinFilePath(request.workspacePath, sourcePath));
            const tabId = openFileUrlInBrowserSidePane({ url, ownerTaskId: request.parentSessionId, workspaceKey, });
            logger.debug("[App] html \u4EA7\u7269\u76F4\u63A5\u6253\u5F00\u6D4F\u89C8\u5668 tab", {
                artifactId: request.artifactId,
                parentSessionId: request.parentSessionId,
                runId: request.runId,
                tabId,
                workspaceKey,
            });
        };
        const knownSourcePath = request.sourcePath?.trim();
        if (knownSourcePath) {
            openInBrowser(knownSourcePath);
            return;
        }
        void (async () => {
            try {
                const result = await lcodeAgentService.conversationWorkflowRunArtifactsV4({
                    workspacePath: request.workspacePath,
                    sessionId: request.parentSessionId,
                    runId: request.runId,
                });
                const sourcePath = result.artifacts
                    .find((artifact) => artifact.id === request.artifactId)
                    ?.sourcePath?.trim();
                if (!sourcePath) {
                    logger.debug("[App] html \u4EA7\u7269\u6CA1\u6709\u5DE5\u4F5C\u533A\u51FA\u5904\uFF0C\u9000\u56DE\u4EA7\u7269 tab", { artifactId: request.artifactId, runId: request.runId, });
                    openArtifactTab();
                    return;
                }
                openInBrowser(sourcePath);
            }
            catch (error) {
                logger.warn("[App] \u67E5\u4EA7\u7269\u51FA\u5904\u5931\u8D25\uFF0C\u9000\u56DE\u4EA7\u7269 tab", {
                    artifactId: request.artifactId,
                    error: error instanceof Error ? error.message : String(error),
                    runId: request.runId,
                });
                openArtifactTab();
            }
        })();
    }, [ commitOpenedSidePaneState, openFileUrlInBrowserSidePane, supportsEmbeddedBrowser, lcodeAgentService, ]);
    const closeSelectionSideChatRuntime = useCallback((tab: Extract<WorkspaceSidePaneTab, { type: "selection-side-chat"; }>) => {
        clearSelectionSideChat(tab.childSessionId);
        clearConversationSelectionReferenceScope(tab.childSessionId, tab.workspaceKey);
        void lcodeSessionService
            .closeSession({
            workspacePath: tab.workspacePath,
            ...(tab.workspaceIdentity ? { workspaceIdentity: tab.workspaceIdentity } : {}),
            sessionId: tab.childSessionId,
        })
            .catch((error) => {
            if (String(error).includes("sessionNotFound"))
                return;
            logger.warn("[App] \u5173\u95ED\u6846\u9009\u526F\u5C4F runtime \u5931\u8D25", { childSessionId: tab.childSessionId, error: error instanceof Error ? error.message : String(error), });
        });
    }, [lcodeSessionService]);
    useEffect(() => {
        const workspaceKey = workspaceIdentity?.trim() || workspaceAbsPath;
        return subscribeTaskLifecycle((event) => {
            if (event.workspaceKey !== workspaceKey)
                return;
            clearConversationSelectionReferenceScope(event.taskId, event.workspaceKey);
            const closingTabs = latestSidePaneMemoryRef.current.sidePaneState?.tabs.filter((tab): tab is Extract<WorkspaceSidePaneTab, { type: "selection-side-chat"; }> => tab.type === "selection-side-chat" && tab.parentSessionId === event.taskId) ?? [];
            if (closingTabs.length === 0)
                return;
            for (const tab of closingTabs)
                closeSelectionSideChatRuntime(tab);
            const closingIds = new Set(closingTabs.map((tab) => tab.id));
            commitSidePaneState((current) => {
                if (!current)
                    return current;
                let next: WorkspaceSidePaneState | null = current;
                for (const tabId of closingIds) {
                    next = closeSidePaneTabForParent(next, tabId, activeTaskId);
                }
                syncSidePaneCollapsedWithTabs(next);
                return next;
            });
            logger.info("[App] \u7236\u4EFB\u52A1\u7ED3\u675F\uFF0C\u6E05\u7406\u6846\u9009\u526F\u5C4F\u4F1A\u8BDD", { event: event.type, parentSessionId: event.taskId, workspaceKey, });
        });
    }, [
        activeTaskId,
        closeSelectionSideChatRuntime,
        commitSidePaneState,
        syncSidePaneCollapsedWithTabs,
        workspaceAbsPath,
        workspaceIdentity,
    ]);
    useModelTrajectoryOpenBridge(workspaceIdentity?.trim() || workspaceAbsPath, handleOpenModelTrajectory);
    const handleToggleTerminal = useCallback(() => {
        setIsTerminalOpen((open) => {
            if (isOfficeMode && !open)
                return open;
            const nextOpen = !open;
            logger.info("[App] \u5207\u6362\u5E95\u90E8\u7EC8\u7AEF\u9762\u677F", { open: nextOpen, workspace: workspaceAbsPath, });
            return nextOpen;
        });
    }, [isOfficeMode, workspaceAbsPath]);
    const handleOpenSidebar = useCallback(() => {
        if (narrowWebLayoutRef.current)
            collapseSidePaneForLayout();
        setIsSidebarVisible(true);
    }, [collapseSidePaneForLayout, setIsSidebarVisible]);
    const handleCloseSidebar = useCallback(() => {
        setIsSidebarVisible(false);
    }, [setIsSidebarVisible]);
    const handleToggleSidebar = useCallback(() => {
        if (sidebarVisibleRef.current)
            handleCloseSidebar();
        else
            handleOpenSidebar();
    }, [handleCloseSidebar, handleOpenSidebar]);
    const changeSidePaneCollapsedPreference = useCallback((collapsed: boolean) => {
        setIsSidePaneCollapsed(collapsed);
        saveTaskSidePaneCollapsedPreference(activeSidePaneMemoryKeyRef.current, sidePaneOwnerIdRef.current, collapsed);
        logger.info(`[App] ${collapsed ? "\u6536\u8D77" : "\u5C55\u5F00"}右侧面板 workspace=${workspaceAbsPath} tabs=${latestSidePaneMemoryRef.current.sidePaneState?.tabs.length ?? 0}`);
    }, [setIsSidePaneCollapsed, workspaceAbsPath]);
    const handleCloseSidePane = useCallback(() => {
        if (!sidePaneCollapsedRef.current)
            changeSidePaneCollapsedPreference(true);
    }, [changeSidePaneCollapsedPreference]);
    const handleToggleSidePaneCollapse = useCallback(() => {
        changeSidePaneCollapsedPreference(!sidePaneCollapsedRef.current);
    }, [changeSidePaneCollapsedPreference]);
    const handleCloseCodeViewer = useCallback(() => {
        logger.info(`[App] 关闭右侧面板 mode=code-viewer workspace=${workspaceAbsPath}`);
        commitSidePaneState((current) => {
            const next = closeCodeViewerSidePane(current);
            syncSidePaneCollapsedWithTabs(next);
            return next;
        });
    }, [commitSidePaneState, syncSidePaneCollapsedWithTabs, workspaceAbsPath]);
    const handleCloseGit = useCallback(() => {
        logger.info(`[App] 关闭右侧面板 mode=git workspace=${workspaceAbsPath}`);
        commitSidePaneState((current) => {
            const next = closeGitSidePane(current);
            syncSidePaneCollapsedWithTabs(next);
            return next;
        });
    }, [commitSidePaneState, syncSidePaneCollapsedWithTabs, workspaceAbsPath]);
    const handleActivateSidePaneTab = useCallback((tabId: string) => {
        const tab = latestSidePaneMemoryRef.current.sidePaneState?.tabs.find((candidate) => candidate.id === tabId);
        if ((tab?.type === "browser" || tab?.type === "browser-use") &&
            tab.residency === "suspended") {
            const logicalTabId = tab.type === "browser-use" ? tab.tabId : tab.id;
            const scopedRemoteSessionId = tab.type === "browser-use"
                ? tab.remoteSessionId
                : (tab.remoteSessionId ?? workspaceRemoteSessionId);
            void platform
                ?.browserViewEnsureResident?.({
                tabId: logicalTabId,
                workspaceKey: tab.workspaceKey ?? activeWorkspaceKeyRef.current,
                ...(scopedRemoteSessionId ? { remoteSessionId: scopedRemoteSessionId } : {}),
                sessionId: tab.type === "browser-use" ? tab.sessionId : (tab.ownerTaskId ?? "unscoped"),
            })
                .catch((error) => {
                logger.warn("[App] \u6FC0\u6D3B suspended Browser tab \u5931\u8D25", { error: error instanceof Error ? error.message : String(error), tabId: logicalTabId, });
            });
        }
        commitSidePaneState((current) => {
            const target = current?.tabs.find((candidate) => candidate.id === tabId);
            if (target?.type === "subagent-session" || target?.type === "subagent-directory") {
                lastActiveSubagentTabByRootRef.current.set(target.rootSessionId, target.id);
            }
            return setActiveSidePaneTab(current, tabId);
        });
    }, [commitSidePaneState, platform, workspaceRemoteSessionId]);
    const handleReorderSidePaneTab = useCallback((activeTabId: string, overTabId: string) => {
        commitSidePaneState((current) => reorderSidePaneTab(current, activeTabId, overTabId));
    }, [commitSidePaneState]);
    const rememberClosedSidePaneTabs = useCallback((tabs: WorkspaceSidePaneTab[]) => {
        const restorableTabs = tabs.filter((tab) => tab.type !== "selection-side-chat" && tab.type !== "browser-use");
        if (restorableTabs.length === 0) {
            return;
        }
        const closedAt = Date.now();
        setAllRecentClosedSidePaneTabs((current) => {
            const closingIds = new Set(restorableTabs.map((tab) => tab.id));
            return [ ...restorableTabs.map((tab) => ({ tab, closedAt })), ...current.filter((item) => !closingIds.has(item.tab.id)), ].slice(0, RECENT_CLOSED_SIDE_PANE_TAB_LIMIT);
        });
    }, []);
    const closeBrowserTabsWithAuthority = useCallback(async (tabs: readonly WorkspaceSidePaneTab[]): Promise<boolean> => {
        const browserTabs = tabs.filter((tab) => tab.type === "browser" || tab.type === "browser-use");
        if (browserTabs.length === 0)
            return true;
        if (!platform?.browserViewCloseTab) {
            if (isDesktop) {
                logger.warn("[App] \u5173\u95ED Browser tab \u65F6\u7F3A\u5C11 main authority");
                return false;
            }
            return true;
        }
        try {
            await Promise.all(browserTabs.map((tab) => {
                const scopedRemoteSessionId = tab.type === "browser-use"
                    ? tab.remoteSessionId
                    : (tab.remoteSessionId ?? workspaceRemoteSessionId);
                return platform.browserViewCloseTab!({
                    tabId: tab.type === "browser-use" ? tab.tabId : tab.id,
                    workspaceKey: tab.workspaceKey ?? activeWorkspaceKeyRef.current,
                    ...(scopedRemoteSessionId ? { remoteSessionId: scopedRemoteSessionId } : {}),
                    sessionId: tab.type === "browser-use" ? tab.sessionId : (tab.ownerTaskId ?? "unscoped"),
                });
            }));
            return true;
        }
        catch (error) {
            logger.warn("[App] \u5173\u95ED Browser tab \u7684 main authority \u5931\u8D25", {
                error: error instanceof Error ? error.message : String(error),
                tabIds: browserTabs.map((tab) => (tab.type === "browser-use" ? tab.tabId : tab.id)),
            });
            return false;
        }
    }, [isDesktop, platform, workspaceRemoteSessionId]);
    const handleCloseSidePaneTab = useCallback((tabId: string) => {
        const closingTab = sidePaneState?.tabs.find((tab) => tab.id === tabId);
        if (closingTab?.type === "selection-side-chat") {
            closeSelectionSideChatRuntime(closingTab);
        }
        void closeBrowserTabsWithAuthority(closingTab ? [closingTab] : []).then((authorized) => {
            if (!authorized)
                return;
            if (closingTab)
                rememberClosedSidePaneTabs([closingTab]);
            if (closingTab?.type === "terminal") {
                sidePaneTerminalSessionRegistry.release(tabId);
            }
            const next = commitSidePaneState((current) => closeSidePaneTabForParent(current, tabId, activeTaskId, activeTaskId ? lastActiveSubagentTabByRootRef.current.get(activeTaskId) : null));
            syncSidePaneCollapsedWithTabs(next);
            const activeTab = getActiveSidePaneTab(next);
            logger.info(`[App] 关闭右侧面板 tab=${tabId} mode=${activeTab?.type ?? "none"} workspace=${workspaceAbsPath} tabs=${next?.tabs.length ?? 0}`);
        });
    }, [
        activeTaskId,
        closeSelectionSideChatRuntime,
        closeBrowserTabsWithAuthority,
        commitSidePaneState,
        rememberClosedSidePaneTabs,
        sidePaneState?.tabs,
        syncSidePaneCollapsedWithTabs,
        workspaceAbsPath,
    ]);
    const handleCloseOtherSidePaneTabs = useCallback((tabId: string) => {
        const visibleTabs = sidePaneState?.tabs.filter((tab) => isSidePaneTabVisibleForParent(tab, activeTaskId)) ?? [];
        const targetExists = visibleTabs.some((tab) => tab.id === tabId);
        const closingTabs = targetExists ? visibleTabs.filter((tab) => tab.id !== tabId) : [];
        void closeBrowserTabsWithAuthority(closingTabs).then((authorized) => {
            if (!authorized)
                return;
            for (const tab of closingTabs) {
                if (tab.type === "selection-side-chat")
                    closeSelectionSideChatRuntime(tab);
            }
            for (const tab of closingTabs) {
                if (tab.type === "terminal") {
                    sidePaneTerminalSessionRegistry.release(tab.id);
                }
            }
            rememberClosedSidePaneTabs(closingTabs);
            commitSidePaneState((current) => {
                const next = closeVisibleOtherSidePaneTabs(current, tabId, activeTaskId);
                logger.info(`[App] 关闭其他右侧面板 tab=${tabId} workspace=${workspaceAbsPath} tabs=${next?.tabs.length ?? 0}`);
                return next;
            });
        });
    }, [
        activeTaskId,
        closeSelectionSideChatRuntime,
        closeBrowserTabsWithAuthority,
        commitSidePaneState,
        rememberClosedSidePaneTabs,
        sidePaneState?.tabs,
        workspaceAbsPath,
    ]);
    const handleCloseAllSidePaneTabs = useCallback(() => {
        const visibleTabs = sidePaneState?.tabs.filter((tab) => isSidePaneTabVisibleForParent(tab, activeTaskId)) ?? [];
        void closeBrowserTabsWithAuthority(visibleTabs).then((authorized) => {
            if (!authorized)
                return;
            for (const tab of visibleTabs) {
                if (tab.type === "selection-side-chat")
                    closeSelectionSideChatRuntime(tab);
            }
            for (const tab of visibleTabs) {
                if (tab.type === "terminal") {
                    sidePaneTerminalSessionRegistry.release(tab.id);
                }
            }
            rememberClosedSidePaneTabs(visibleTabs);
            commitSidePaneState((current) => {
                logger.info(`[App] 关闭全部右侧面板 tabs workspace=${workspaceAbsPath}`);
                const next = closeVisibleSidePaneTabs(current, activeTaskId);
                syncSidePaneCollapsedWithTabs(next);
                return next;
            });
        });
    }, [
        activeTaskId,
        closeSelectionSideChatRuntime,
        closeBrowserTabsWithAuthority,
        commitSidePaneState,
        rememberClosedSidePaneTabs,
        sidePaneState?.tabs,
        syncSidePaneCollapsedWithTabs,
        workspaceAbsPath,
    ]);
    const handleReopenClosedSidePaneTab = useCallback((tabId: string) => {
        const item = allRecentClosedSidePaneTabs.find((entry) => entry.tab.id === tabId);
        if (!item || (isOfficeMode && (item.tab.type === "terminal" || item.tab.type === "git")))
            return;
        revealSidePaneForCurrentOwner();
        commitSidePaneState((sidePaneCurrent) => {
            let restoredTab = item.tab;
            if (item.tab.type === "browser") {
                const { residency: _residency, residencyGeneration: _residencyGeneration, ...browserTab } = item.tab;
                restoredTab = { ...browserTab, id: `browser:${createUuid()}` };
            }
            const next = restoreSidePaneTab(sidePaneCurrent, restoredTab);
            if (restoredTab.type === "subagent-session" || restoredTab.type === "subagent-directory") {
                lastActiveSubagentTabByRootRef.current.set(restoredTab.rootSessionId, restoredTab.id);
            }
            return next;
        });
        setAllRecentClosedSidePaneTabs((current) => current.filter((entry) => entry.tab.id !== tabId));
        logger.info(`[App] 重新打开最近关闭右侧面板 tab=${tabId} workspace=${workspaceAbsPath}`);
    }, [ isOfficeMode, allRecentClosedSidePaneTabs, commitSidePaneState, revealSidePaneForCurrentOwner, workspaceAbsPath, ]);
    const handleBrowserNavigationRequestHandled = useCallback((requestId: string) => {
        setBrowserNavigationRequest((current) => (current?.id === requestId ? null : current));
    }, []);
    const handleBrowserPageMetadataChange = useCallback((tabId: string, metadata: BrowserSidePaneMetadata) => {
        commitSidePaneState((current) => updateBrowserSidePaneTab(current, tabId, metadata));
    }, [commitSidePaneState]);
    const recentClosedSidePaneTabs = useMemo(() => allRecentClosedSidePaneTabs.filter((item) => isSidePaneTabVisibleForParent(item.tab, activeTaskId) &&
        (!isOfficeMode || (item.tab.type !== "terminal" && item.tab.type !== "git"))), [activeTaskId, allRecentClosedSidePaneTabs, isOfficeMode]);
    return {
        isTerminalOpen,
        setIsTerminalOpen,
        sidePaneState,
        recentClosedSidePaneTabs,
        isSidePaneCollapsed,
        setIsSidePaneCollapsed,
        isSidebarVisible,
        browserNavigationRequest,
        setBrowserNavigationRequest,
        handleOpenCodeViewer,
        handleOpenCodeViewers,
        handleOpenBrowserUrl,
        handleToggleBrowser,
        handleOpenBrowserTab,
        handleToggleGit,
        handleOpenGit,
        handleOpenTreemapping,
        handleOpenWhiteboard,
        handleOpenDeveloperTools,
        handleOpenTerminalTab,
        handleOpenModelTrajectory,
        handleOpenSubagentSession,
        handleOpenBackgroundBash,
        handleOpenSubagentDirectory,
        handleSyncSubagentSessionTabs,
        handleOpenSelectionSideChat,
        handleOpenPlanDetail,
        handleOpenWorkflowRun,
        handleOpenWorkflowRunDirectory,
        handleOpenWorkflowActorSession,
        handleOpenWorkflowWorkspace,
        handleOpenWorkflowArtifact,
        handleToggleTerminal,
        handleOpenSidebar,
        handleCloseSidebar,
        handleToggleSidebar,
        handleCloseSidePane,
        handleToggleSidePaneCollapse,
        handleCloseCodeViewer,
        handleCloseGit,
        handleActivateSidePaneTab,
        handleReorderSidePaneTab,
        handleCloseSidePaneTab,
        handleCloseOtherSidePaneTabs,
        handleCloseAllSidePaneTabs,
        handleReopenClosedSidePaneTab,
        handleBrowserNavigationRequestHandled,
        handleBrowserPageMetadataChange,
    };
}
