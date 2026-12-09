import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { WorkspacePanelDrawer } from "@/app-shell/WorkspacePanelDrawer.js";
import { WorkspaceShellSurface, WorkspaceSidebarPanel, WorkspaceContentColumn, WorkspaceBodyPanelGroup, WorkspaceDrawerBackdrop, WorkspaceTopNavigation } from "@/app-shell/WorkspaceShellSurface.js";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { TID_APP_HEADER } from "@lcode/shared";
import { sidePaneTerminalSessionRegistry } from "@/terminal/sidePaneTerminalSessionRegistry.js";
import { V4WorkspaceChatArea } from "@/v4/V4WorkspaceChatArea.js";
import { V4SplitPaneEntryProvider, type V4SplitPaneSessionTarget } from "@/v4/splitPaneEntryContext.js";
import { WorkflowRunOpenProvider, type WorkflowRunOpenTarget } from "@/v4/workflowRunOpenContext.js";
import type { ConversationDropTargetController } from "@/v4/composer/conversationDropTarget.js";
import type { WorkbenchSessionBinding } from "@/v4/workbenchGroupStore.js";
import { canPlaceWorkbenchSessionInSplit, placeWorkbenchSessionInSplit, selectWorkbenchSession } from "@/v4/workbenchSessionPlacement.js";
import { usePaneSessionPersistence } from "@/v4/usePaneSessionPersistence.js";
import { requestV4ComposerDraftWorkspaceTransfer } from "@/v4/composer/composerDraftWorkspaceTransfer.js";
import { ChatEmptyWorkspacePreviewMenu } from "@/ChatEmptyState.js";
import { DesktopTopOverlay } from "@/DesktopTopOverlay.js";
import { DesktopWindowFrame } from "@/DesktopWindowFrame.js";
import { WorkspacePluginPreview } from "@/WorkspacePluginPreview.js";
import { useIsOfficeMode } from "@/hooks/useInterfaceMode.js";
import { DraftWorkspaceExecutionControls } from "@/worktree/DraftWorkspaceExecutionControls.js";
import { ScopedErrorBoundary } from "@/ErrorBoundary.js";
import { AUTOMATIONS_TOAST_ANCHOR_ID, AutomationsSection } from "@/settings/AutomationsSection.js";
import type { SavedWorkflowLaunchTarget, SavedWorkflowsOpenArtifactParams, SavedWorkflowsOpenRunParams } from "@/settings/saved-workflows/SavedWorkflowsSection.js";
import { AutomationsMainBreadcrumbFrame } from "@/settings/AutomationsMainBreadcrumbFrame.js";
import { PluginStorePage } from "@/settings/PluginStorePage.js";
import { TaskFindDialog } from "@/quickpick/TaskFindDialog.js";
import { WorkspaceHeader } from "@/WorkspaceHeader.js";
import { WorkspaceSidebar, type SidebarFileTreeOpenRequest } from "@/WorkspaceSidebar.js";
import { AnimatedSidePanePanel } from "@/app-shell/AnimatedSidePanePanel.js";
import { findScreenshotSurfaceTabForRender, useBrowserScreenshotSurfaceRequest } from "@/browser-use/useBrowserScreenshotSurfaceRequest.js";
import { AnimatedTerminalPanel } from "@/app-shell/AnimatedTerminalPanel.js";
import type { TerminalExecutionScope } from "@/hooks/useTerminalService.js";
import { SIDE_PANE_DEFAULT_EXPANDED_SIZE } from "@/app-shell/sidePaneLayout.js";
import { useAnimatedResizablePanel } from "@/app-shell/useAnimatedResizablePanel.js";
import { ensureTaskNavigationWorkspace } from "@/app-shell/taskNavigationWorkspace.js";
import { resolveWorkspaceShellPanelRadiusPx, resolveWorkspaceShellResizeHandleInsetPx, resolveWorkspaceShellWindowChromeClass } from "@/app-shell/workspaceShellWindowChrome.js";
import { cn } from "@/components/lib/utils.js";
import { ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable.js";
import { toast } from "@/components/ui/toast.js";
import { getGitDirtyFileCount } from "@/git-branch-switcher/display.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { useBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { getPathLeaf, toFileUrl } from "@/lib/path.js";
import { shouldOpenAssistantHtmlInBrowser } from "@/lib/assistantPreviewCards.js";
import { setWorkspaceSidebarResizeActive } from "@/lib/workspaceSidebarResizeState.js";
import { buildTaskWorkspaceKey } from "@/lib/taskQueryCache.js";
import { addWorkspacePathOpenRequestListener, selectWorkspacePathFileService, shouldFallbackWorkspacePathToCodeViewer, type WorkspacePathOpenRequest } from "@/lib/workspacePathNavigation.js";
import { buildSelectionSideChatKey, requestSelectionSideChatOpen } from "@/lib/selectionSideChatRuntime.js";
import { getActiveSelectionSideChatTab } from "@/lib/workspaceSidePane.js";
import { logger } from "@/logger.js";
import { areWorkspaceFilePathsEqual, isWorkspaceFilePathInside } from "@/workspace-file-tree/model.js";
import type { WorkspaceShellLayoutProps } from "@/app-shell/types.js";
import { useTabStoreApi } from "@/store/TabStoreProvider.js";
import { useLCodeSessionStore } from "@/store/lcodeSessionStore.js";
import type { ComposerMentionPrefill } from "@/store/lcodeSessionStoreTypes.js";
const WORKSPACE_SIDEBAR_DEFAULT_WIDTH_PX = 264;
const WORKSPACE_SIDEBAR_MIN_WIDTH_PX = 264;
const WORKSPACE_SIDEBAR_MAX_WIDTH_RATIO = 0.5;
const WORKSPACE_SIDEBAR_WIDTH_STORAGE_KEY = "lcode:workspace-shell:sidebar-width-px";
const LEGACY_WORKSPACE_SHELL_LAYOUT_STORAGE_KEY = "react-resizable-panels:workspace-shell-layout:sidebar:content";
const WORKSPACE_SIDEBAR_RESIZE_KEYBOARD_STEP_PX = 16;
const WORKSPACE_SIDEBAR_PANEL_WIDTH_CSS_VAR = "--workspace-sidebar-panel-width";
const WORKSPACE_SIDEBAR_WIDTH_CSS_VAR = "--workspace-sidebar-width";
const CONVERSATION_AUTO_COLLAPSE_SIDE_PANE_WIDTH_PX = 480;
const EMPTY_RECONNECTING_REMOTE_WORKSPACE_LOGS_BY_WORKSPACE_KEY: NonNullable<WorkspaceShellLayoutProps["reconnectingRemoteWorkspaceLogsByWorkspaceKey"]> = {};
const EMPTY_REMOTE_WORKSPACE_SESSIONS: NonNullable<WorkspaceShellLayoutProps["remoteWorkspaceSessions"]> = [];
const CONVERSATION_AUTO_COLLAPSE_SIDEBAR_WIDTH_PX = 360;
const CONVERSATION_AUTO_COLLAPSE_RESIZE_IDLE_MS = 300;
const WORKSPACE_CONVERSATION_PANEL_IDS = ["conversation", "terminal"];
type WorkspaceSidebarResizeSession = { containerWidthPx: number; pointerId: number; startWidthPx: number; startX: number; };
function clampWorkspaceSidebarWidth(widthPx: number, containerWidthPx?: number) {
    const maxWidthPx = containerWidthPx && containerWidthPx > 0
        ? Math.max(WORKSPACE_SIDEBAR_MIN_WIDTH_PX, containerWidthPx * WORKSPACE_SIDEBAR_MAX_WIDTH_RATIO)
        : Number.POSITIVE_INFINITY;
    return Math.round(Math.max(WORKSPACE_SIDEBAR_MIN_WIDTH_PX, Math.min(widthPx, maxWidthPx)));
}
function readStoredWorkspaceSidebarWidthPx(): number | null {
    if (typeof window === "undefined") {
        return null;
    }
    try {
        const raw = window.localStorage.getItem(WORKSPACE_SIDEBAR_WIDTH_STORAGE_KEY);
        if (!raw) {
            return null;
        }
        const parsed = Number(raw);
        return Number.isFinite(parsed) && parsed > 0 ? clampWorkspaceSidebarWidth(parsed) : null;
    }
    catch {
        return null;
    }
}
function readLegacyWorkspaceSidebarWidthRatio(): number | null {
    if (typeof window === "undefined") {
        return null;
    }
    try {
        const raw = window.localStorage.getItem(LEGACY_WORKSPACE_SHELL_LAYOUT_STORAGE_KEY);
        if (!raw) {
            return null;
        }
        const parsed = JSON.parse(raw) as { sidebar?: unknown; };
        const ratio = Number(parsed.sidebar);
        return Number.isFinite(ratio) && ratio > 0 ? ratio / 100 : null;
    }
    catch {
        return null;
    }
}
function persistWorkspaceSidebarWidthPx(widthPx: number) {
    if (typeof window === "undefined") {
        return;
    }
    try {
        window.localStorage.setItem(WORKSPACE_SIDEBAR_WIDTH_STORAGE_KEY, String(Math.round(widthPx)));
    }
    catch {
    }
}
export const WorkspaceShellLayout = memo(function WorkspaceShellLayoutComponent({ isNarrowWebLayout, services, workspaceReadOnlyReason, workspaceMainView, pluginStoreOpenVersion, openAutomationId, openAutomationTab, onWorkspaceMainViewChange, onOpenAutomationConsumed, handleOpenAutomations, handleOpenPluginStore, handleManageInstalledPlugins, onConnectRemote, onSelectRemoteProject, onCancelRemoteProject, onReconnectRemoteWorkspace, onLogout, onLogin, user, reconnectingRemoteWorkspaceKeys, remoteWorkspaceErrorByWorkspaceKey, reconnectingRemoteWorkspaceLogsByWorkspaceKey = EMPTY_RECONNECTING_REMOTE_WORKSPACE_LOGS_BY_WORKSPACE_KEY, onCreateTask, onCreateConversationTask, onResolveConversationWorkspace, onOpenWorkspace, onCreateLocalProject, onRemoveLocalProject, localProjects, onOpenRemoteWorkspace, allowOpenWorkspace = true, allowRemoteWorkspace = true, remoteWorkspaceSessions = EMPTY_REMOTE_WORKSPACE_SESSIONS, workspaceAbsPath, executionWorkspace, executionBinding, workspaceRemoteSessionId, workspaceIdentity, isWorkspaceVisible = true, isDesktop, isMacDesktop, isWindowsDesktop, workspaceShellLCodeState, theme, isMacFullscreen, desktopWindowChromeState, macWindowControlsLeftPaddingPx, windowsWindowControlsRightPaddingPx = 136, updateReadyVersion, updateState, sidebarContainerRef, toggleSidebarShortcutLabel, newTaskShortcutLabel, goBackShortcutLabel, goForwardShortcutLabel, toggleSidePaneShortcutLabel, canGoBack, canGoForward, canTaskNavBack, canTaskNavForward, isTerminalOpen, isSidebarVisible, isSidePaneOpen, isBrowserOpen, supportsEmbeddedBrowser, summaryPanelVariantOverride, onSummaryPanelVariantOverrideChange, sidePaneState, recentClosedSidePaneTabs, projectName, workspaceTabs, activeTaskId, sidePaneOwnerId, activeTraceId, activeSessionId, activeTaskProvider, resolvedActiveTaskMeta, activeTaskTitle, activeTaskChangeSummary, gitWorktreeReviewSourceId, gitWorktreeChangeSummary, activeGitSourceId, gitState, browserNavigationRequest, browserRestoreUrls, taskNativeSessionLogFile, taskSessionFile, conversationFindActiveIndex, conversationFindNavigationRequestId, conversationFindQuery, onConversationFindMatchStateChange, searchResultHighlightRequest, onSearchResultHighlightDone, fileChangeFindActiveIndex, fileChangeFindNavigationRequestId, fileChangeFindQuery, onFileChangeFindMatchCountChange, platform, reloadSessionDisabled, reloadSessionPending, handleReloadSession, handleSelectTask, handleTaskNavBack, handleTaskNavForward, handleStartDraftInWorkspace, handleOpenCommandCenter, handleRefreshGit, handleBrowserUrlChange, handleBrowserPageMetadataChange, handleOpenSidebar, handleCloseSidebar, handleToggleSidebar, handleCloseSidePane, handleToggleTerminal, handleToggleBrowser, handleOpenBrowserTab, handleOpenWhiteboard, handleOpenDeveloperTools, handleOpenTerminalTab, handleToggleGit, handleOpenGitReview, handleToggleSidePane, handleOpenBrowserUrl, handleOpenCodeViewer, handleAutoOpenAssistantPptx, handleOpenSubagentSession, handleOpenBackgroundBash, handleOpenSubagentDirectory, handleSyncSubagentSessionTabs, handleOpenSelectionSideChat, handleOpenPlanDetail, handleOpenWorkflowRun, handleOpenWorkflowRunDirectory, handleOpenWorkflowActorSession, handleOpenWorkflowWorkspace, handleOpenWorkflowArtifact, handleCloseCodeViewer, handleCloseGit, handleActivateSidePaneTab, handleReorderSidePaneTab, handleCloseSidePaneTab, handleCloseOtherSidePaneTabs, handleCloseAllSidePaneTabs, handleReopenClosedSidePaneTab, handleBrowserNavigationRequestHandled, setIsTerminalOpen, setGitSelectedSourceId, taskFindDialogProps, }: WorkspaceShellLayoutProps) {
    const { intl } = useLCodeIntl();
    const sidebarDrawerId = useId();
    const sidePaneDrawerId = useId();
    const sidebarTriggerRef = useRef<HTMLButtonElement | null>(null);
    const sidePaneTriggerRef = useRef<HTMLButtonElement | null>(null);
    const isSidebarDrawerOpen = isNarrowWebLayout && isSidebarVisible;
    const isSidePaneDrawerOpen = isNarrowWebLayout && workspaceMainView === "chat" && isSidePaneOpen;
    const isPanelDrawerOpen = isSidebarDrawerOpen || isSidePaneDrawerOpen;
    const closeNarrowSidebarAfterNavigation = useCallback(() => {
        if (isNarrowWebLayout)
            handleCloseSidebar();
    }, [handleCloseSidebar, isNarrowWebLayout]);
    const onSidebarDrawerOpenChange = useCallback((open: boolean) => {
        if (!open)
            handleCloseSidebar();
    }, [handleCloseSidebar]);
    const isOfficeMode = useIsOfficeMode();
    const baseServices = useBaseWorkspaceServices();
    const tabStoreApi = useTabStoreApi();
    const isNativeDesktop = Boolean(isDesktop || isMacDesktop || isWindowsDesktop);
    const isLinuxDesktop = Boolean(isDesktop && !isMacDesktop && !isWindowsDesktop);
    const hasDesktopPanelInset = isMacDesktop || isWindowsDesktop || isLinuxDesktop;
    const usesInlineWindowControls = Boolean(isWindowsDesktop || isLinuxDesktop);
    const workspaceShellRadiusOptions = { isMacDesktop, isWindowsDesktop, isLinuxDesktop, macOSMajorVersion: desktopWindowChromeState?.macOSMajorVersion, };
    const workspacePanelRadiusPx = resolveWorkspaceShellPanelRadiusPx(workspaceShellRadiusOptions);
    const workspaceResizeHandleInsetPx = resolveWorkspaceShellResizeHandleInsetPx(workspaceShellRadiusOptions);
    const collapsedSidebarWidthPx = hasDesktopPanelInset ? 4 : 0;
    const [draftHeaderDropTargetController, setDraftHeaderDropTargetController] = useState<ConversationDropTargetController | null>(null);
    const fileTreeOpenRequestIdRef = useRef(0);
    const [fileTreeOpenRequest, setFileTreeOpenRequest] = useState<SidebarFileTreeOpenRequest | null>(null);
    const [isSidebarFileTreeOpen, setIsSidebarFileTreeOpen] = useState(false);
    const workspaceKey = workspaceIdentity?.trim() || workspaceAbsPath;
    const executionPath = executionWorkspace?.workspacePath ?? workspaceAbsPath;
    const executionIdentity = executionWorkspace === undefined ? workspaceIdentity : executionWorkspace?.workspaceIdentity;
    const executionReady = executionWorkspace !== null;
    const terminalExecutionScope = useMemo<TerminalExecutionScope>(() => ({
        workspacePath: workspaceAbsPath,
        workspaceIdentity,
        remoteSessionId: workspaceRemoteSessionId,
        sessionId: activeTaskId ?? undefined,
        executionBindingId: executionBinding?.id ?? executionWorkspace?.executionBindingId,
        environmentRef: executionBinding?.environmentRef ?? executionWorkspace?.environmentRef,
    }), [
        workspaceAbsPath,
        workspaceIdentity,
        workspaceRemoteSessionId,
        activeTaskId,
        executionBinding?.id,
        executionBinding?.environmentRef,
        executionWorkspace?.executionBindingId,
        executionWorkspace?.environmentRef,
    ]);
    const screenshotSurfaceRequest = useBrowserScreenshotSurfaceRequest(sidePaneState?.tabs ?? []);
    const screenshotSurfaceTab = screenshotSurfaceRequest
        ? findScreenshotSurfaceTabForRender(sidePaneState?.tabs ?? [], screenshotSurfaceRequest)
        : undefined;
    useEffect(() => {
        if (!isWorkspaceVisible && isNarrowWebLayout) {
            handleCloseSidebar();
        }
    }, [handleCloseSidebar, isNarrowWebLayout, isWorkspaceVisible]);
    usePaneSessionPersistence({
        workspaceKey,
        activeSessionId: activeTaskId,
        draftFocusVersion: workspaceShellLCodeState.draftFocusVersion,
        selectSession: (sessionId) => handleSelectTask(workspaceAbsPath, sessionId, workspaceIdentity),
    });
    const workspaceShellRef = useRef<HTMLDivElement | null>(null);
    const workspaceSidebarPanelElementRef = useRef<HTMLDivElement | null>(null);
    const conversationPanelElementRef = useRef<HTMLDivElement | null>(null);
    const conversationAutoCollapseStateRef = useRef({ handleToggleSidebar, handleToggleSidePane, isSidebarVisible, isSidePaneOpen, workspaceKey, });
    const conversationAutoCollapseResizeTimerRef = useRef<number | null>(null);
    const workspaceSidebarResizeSessionRef = useRef<WorkspaceSidebarResizeSession | null>(null);
    const [workspaceSidebarPanelWidthPx, setWorkspaceSidebarPanelWidthPx] = useState(() => readStoredWorkspaceSidebarWidthPx() ?? WORKSPACE_SIDEBAR_DEFAULT_WIDTH_PX);
    const workspaceSidebarPanelWidthPxRef = useRef(workspaceSidebarPanelWidthPx);
    const [visitedExecutionScopes, setVisitedExecutionScopes] = useState<Record<string, string[]>>({});
    const executionKey = executionIdentity?.trim() || executionPath;
    useEffect(() => {
        if (!executionReady)
            return;
        setVisitedExecutionScopes((previous) => previous[workspaceKey]?.includes(executionKey)
            ? previous
            : { ...previous, [workspaceKey]: [...(previous[workspaceKey] ?? []), executionKey] });
    }, [executionReady, executionKey, workspaceKey]);
    const openWorkspaceKeys = useMemo(() => {
        const keys = workspaceTabs.map((tab) => tab.workspaceIdentity?.trim() || tab.workspacePath);
        return [
            ...new Set([
                ...keys,
                ...keys.flatMap((key) => visitedExecutionScopes[key] ?? []),
                ...(executionReady ? [executionKey] : []),
            ]),
        ];
    }, [workspaceTabs, executionReady, executionKey, visitedExecutionScopes]);
    useEffect(() => {
        const retained = new Set(openWorkspaceKeys);
        sidePaneTerminalSessionRegistry.releaseByPredicate((entry) => Boolean(entry.workspaceKey) && !retained.has(entry.workspaceKey));
    }, [openWorkspaceKeys]);
    const isSidebarPanelVisible = isSidebarVisible;
    const { panelRef: terminalPanelRef, panelElementRef: terminalPanelElementRef, isVisible: isTerminalVisible, } = useAnimatedResizablePanel({ open: isTerminalOpen, expandedSize: "30%", rememberExpandedSize: true, });
    const { panelRef: sidePanePanelRef, panelElementRef: sidePanePanelElementRef, isVisible: isSidePaneVisible, onPanelResize: rememberSidePaneSize, } = useAnimatedResizablePanel({
        open: workspaceMainView === "chat" && isSidePaneOpen,
        expandedSize: SIDE_PANE_DEFAULT_EXPANDED_SIZE,
        rememberExpandedSize: true,
        resizeOnInitialVisibleMount: false,
        resizeEnabled: !isNarrowWebLayout,
    });
    const workspaceSessionActionDisabled = Boolean(workspaceReadOnlyReason) || reloadSessionDisabled || reloadSessionPending;
    const showTopOverlayNewTaskButton = !isSidebarVisible || isSidebarFileTreeOpen;
    const workspaceSidebarResizeLabel = intl.formatMessage({ id: "workspaceSidebar.resizeSidebar", });
    useEffect(() => {
        conversationAutoCollapseStateRef.current = {
            handleToggleSidebar,
            handleToggleSidePane,
            isSidebarVisible,
            isSidePaneOpen,
            workspaceKey,
        };
    }, [handleToggleSidebar, handleToggleSidePane, isSidebarVisible, isSidePaneOpen, workspaceKey]);
    useEffect(() => {
        if (workspaceMainView !== "chat" || isNarrowWebLayout) {
            return;
        }
        if (typeof window === "undefined") {
            return;
        }
        const readConversationWidthPx = () => conversationPanelElementRef.current?.getBoundingClientRect().width ?? null;
        const collapseSidebarIfStillNarrow = () => {
            const widthPx = readConversationWidthPx();
            if (widthPx === null) {
                return;
            }
            const { handleToggleSidebar: collapseSidebar, isSidebarVisible: latestIsSidebarVisible, workspaceKey: latestWorkspaceKey, } = conversationAutoCollapseStateRef.current;
            if (latestIsSidebarVisible && widthPx < CONVERSATION_AUTO_COLLAPSE_SIDEBAR_WIDTH_PX) {
                logger.info("[WorkspaceShellLayout] conversation \u8FC7\u7A84\uFF0C\u81EA\u52A8\u6536\u8D77\u5DE6\u4FA7\u680F", {
                    widthPx: Math.round(widthPx),
                    thresholdPx: CONVERSATION_AUTO_COLLAPSE_SIDEBAR_WIDTH_PX,
                    workspaceKey: latestWorkspaceKey,
                });
                collapseSidebar();
            }
        };
        const runAutoCollapseForWindowResize = () => {
            const widthPx = readConversationWidthPx();
            if (widthPx === null) {
                return;
            }
            const { handleToggleSidePane: collapseSidePane, isSidePaneOpen: latestIsSidePaneOpen, workspaceKey: latestWorkspaceKey, } = conversationAutoCollapseStateRef.current;
            if (latestIsSidePaneOpen && widthPx < CONVERSATION_AUTO_COLLAPSE_SIDE_PANE_WIDTH_PX) {
                logger.info("[WorkspaceShellLayout] conversation \u8FC7\u7A84\uFF0C\u81EA\u52A8\u6536\u8D77\u53F3\u4FA7\u9762\u677F", {
                    widthPx: Math.round(widthPx),
                    thresholdPx: CONVERSATION_AUTO_COLLAPSE_SIDE_PANE_WIDTH_PX,
                    workspaceKey: latestWorkspaceKey,
                });
                collapseSidePane();
                window.requestAnimationFrame(() => {
                    window.requestAnimationFrame(collapseSidebarIfStillNarrow);
                });
                return;
            }
            collapseSidebarIfStillNarrow();
        };
        const handleWindowResize = () => {
            if (conversationAutoCollapseResizeTimerRef.current !== null) {
                window.clearTimeout(conversationAutoCollapseResizeTimerRef.current);
            }
            conversationAutoCollapseResizeTimerRef.current = window.setTimeout(() => {
                conversationAutoCollapseResizeTimerRef.current = null;
                runAutoCollapseForWindowResize();
            }, CONVERSATION_AUTO_COLLAPSE_RESIZE_IDLE_MS);
        };
        window.addEventListener("resize", handleWindowResize);
        return () => {
            if (conversationAutoCollapseResizeTimerRef.current !== null) {
                window.clearTimeout(conversationAutoCollapseResizeTimerRef.current);
                conversationAutoCollapseResizeTimerRef.current = null;
            }
            window.removeEventListener("resize", handleWindowResize);
        };
    }, [isNarrowWebLayout, workspaceMainView]);
    useEffect(() => {
        workspaceSidebarPanelWidthPxRef.current = workspaceSidebarPanelWidthPx;
    }, [workspaceSidebarPanelWidthPx]);
    const applyWorkspaceSidebarWidthDuringDrag = useCallback((nextWidthPx: number) => {
        workspaceSidebarPanelWidthPxRef.current = nextWidthPx;
        const shellElement = workspaceShellRef.current;
        if (!shellElement) {
            return;
        }
        shellElement.style.setProperty(WORKSPACE_SIDEBAR_PANEL_WIDTH_CSS_VAR, `${isSidebarPanelVisible ? nextWidthPx : collapsedSidebarWidthPx}px`);
        shellElement.style.setProperty(WORKSPACE_SIDEBAR_WIDTH_CSS_VAR, `${nextWidthPx}px`);
    }, [collapsedSidebarWidthPx, isSidebarPanelVisible]);
    useEffect(() => {
        if (isNarrowWebLayout || readStoredWorkspaceSidebarWidthPx() !== null) {
            return;
        }
        const legacyRatio = readLegacyWorkspaceSidebarWidthRatio();
        const shellElement = workspaceShellRef.current;
        if (legacyRatio === null || !shellElement) {
            return;
        }
        const containerWidthPx = shellElement.getBoundingClientRect().width;
        if (!Number.isFinite(containerWidthPx) || containerWidthPx <= 0) {
            return;
        }
        const migratedWidthPx = clampWorkspaceSidebarWidth(containerWidthPx * legacyRatio, containerWidthPx);
        workspaceSidebarPanelWidthPxRef.current = migratedWidthPx;
        setWorkspaceSidebarPanelWidthPx(migratedWidthPx);
        persistWorkspaceSidebarWidthPx(migratedWidthPx);
    }, [isNarrowWebLayout]);
    const applyWorkspaceSidebarWidth = useCallback((nextWidthPx: number, options: { persist: boolean; }) => {
        const containerWidthPx = workspaceShellRef.current?.getBoundingClientRect().width;
        const resolvedWidthPx = clampWorkspaceSidebarWidth(nextWidthPx, containerWidthPx);
        workspaceSidebarPanelWidthPxRef.current = resolvedWidthPx;
        setWorkspaceSidebarPanelWidthPx((currentWidthPx) => currentWidthPx === resolvedWidthPx ? currentWidthPx : resolvedWidthPx);
        if (options.persist) {
            persistWorkspaceSidebarWidthPx(resolvedWidthPx);
        }
        return resolvedWidthPx;
    }, []);
    const handleWorkspaceSidebarResizeStart = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
        if (!isSidebarPanelVisible || (event.pointerType === "mouse" && event.button !== 0)) {
            return;
        }
        const shellElement = workspaceShellRef.current;
        if (!shellElement) {
            return;
        }
        const containerWidthPx = shellElement.getBoundingClientRect().width;
        workspaceSidebarResizeSessionRef.current = {
            containerWidthPx,
            pointerId: event.pointerId,
            startWidthPx: workspaceSidebarPanelWidthPxRef.current,
            startX: event.clientX,
        };
        setWorkspaceSidebarResizeActive({ active: true, panelElement: workspaceSidebarPanelElementRef.current, shellElement, });
        event.currentTarget.setPointerCapture(event.pointerId);
        event.preventDefault();
    }, [isSidebarPanelVisible]);
    const handleWorkspaceSidebarResizeMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
        const resizeSession = workspaceSidebarResizeSessionRef.current;
        if (!resizeSession || resizeSession.pointerId !== event.pointerId) {
            return;
        }
        event.preventDefault();
        const nextWidthPx = clampWorkspaceSidebarWidth(resizeSession.startWidthPx + event.clientX - resizeSession.startX, resizeSession.containerWidthPx);
        applyWorkspaceSidebarWidthDuringDrag(nextWidthPx);
        event.currentTarget.setAttribute("aria-valuenow", String(Math.round(nextWidthPx)));
    }, [applyWorkspaceSidebarWidthDuringDrag]);
    const finishWorkspaceSidebarResize = useCallback((event: ReactPointerEvent<HTMLDivElement>, cancelled = false) => {
        const resizeSession = workspaceSidebarResizeSessionRef.current;
        if (!resizeSession || resizeSession.pointerId !== event.pointerId) {
            return;
        }
        workspaceSidebarResizeSessionRef.current = null;
        setWorkspaceSidebarResizeActive({ active: false, panelElement: workspaceSidebarPanelElementRef.current, shellElement: workspaceShellRef.current, });
        setWorkspaceSidebarPanelWidthPx((currentWidthPx) => {
            const finalWidthPx = workspaceSidebarPanelWidthPxRef.current;
            return currentWidthPx === finalWidthPx ? currentWidthPx : finalWidthPx;
        });
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }
        if (!cancelled) {
            persistWorkspaceSidebarWidthPx(workspaceSidebarPanelWidthPxRef.current);
        }
    }, []);
    const handleWorkspaceSidebarResizeKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
        if (!isSidebarPanelVisible) {
            return;
        }
        const containerWidthPx = workspaceShellRef.current?.getBoundingClientRect().width;
        const maxWidthPx = containerWidthPx && containerWidthPx > 0
            ? containerWidthPx * WORKSPACE_SIDEBAR_MAX_WIDTH_RATIO
            : workspaceSidebarPanelWidthPxRef.current;
        let nextWidthPx: number | null = null;
        if (event.key === "ArrowLeft") {
            nextWidthPx =
                workspaceSidebarPanelWidthPxRef.current - WORKSPACE_SIDEBAR_RESIZE_KEYBOARD_STEP_PX;
        }
        else if (event.key === "ArrowRight") {
            nextWidthPx =
                workspaceSidebarPanelWidthPxRef.current + WORKSPACE_SIDEBAR_RESIZE_KEYBOARD_STEP_PX;
        }
        else if (event.key === "Home") {
            nextWidthPx = WORKSPACE_SIDEBAR_MIN_WIDTH_PX;
        }
        else if (event.key === "End") {
            nextWidthPx = maxWidthPx;
        }
        if (nextWidthPx === null) {
            return;
        }
        event.preventDefault();
        applyWorkspaceSidebarWidth(nextWidthPx, { persist: true });
    }, [applyWorkspaceSidebarWidth, isSidebarPanelVisible]);
    useEffect(() => {
        return () => {
            setWorkspaceSidebarResizeActive({
                active: false,
                panelElement: workspaceSidebarPanelElementRef.current,
                shellElement: workspaceShellRef.current,
            });
        };
    }, []);
    const activeSearchResultHighlightRequest = useMemo(() => {
        if (!searchResultHighlightRequest || searchResultHighlightRequest.taskId !== activeTaskId) {
            return null;
        }
        const activeWorkspaceKey = buildTaskWorkspaceKey(workspaceAbsPath, workspaceIdentity);
        const requestWorkspaceKey = buildTaskWorkspaceKey(searchResultHighlightRequest.workspacePath, searchResultHighlightRequest.workspaceIdentity);
        return activeWorkspaceKey === requestWorkspaceKey ? searchResultHighlightRequest : null;
    }, [activeTaskId, searchResultHighlightRequest, workspaceAbsPath, workspaceIdentity]);
    const renderChatFindDialog = () => <TaskFindDialog {...taskFindDialogProps} placement="chat"/>;
    const gitDirtyFileCount = useMemo(() => {
        return getGitDirtyFileCount(gitState.datasets);
    }, [gitState.datasets.staged, gitState.datasets.unstaged]);
    const workspaceRemoteTarget = useMemo(() => workspaceTabs.find((tab) => tab.workspacePath === workspaceAbsPath &&
        (!workspaceIdentity || tab.workspaceIdentity === workspaceIdentity))?.remoteTarget, [workspaceAbsPath, workspaceIdentity, workspaceTabs]);
    const workspaceLocalPathForRemoteMcpSync = useMemo(() => workspaceTabs.find((tab) => tab.workspacePath === workspaceAbsPath &&
        (!workspaceIdentity || tab.workspaceIdentity === workspaceIdentity))?.localWorkspacePath, [workspaceAbsPath, workspaceIdentity, workspaceTabs]);
    const workspaceShellSplitStyle = useMemo(() => ({
        "--workspace-sidebar-panel-width": `${isSidebarPanelVisible ? workspaceSidebarPanelWidthPx : collapsedSidebarWidthPx}px`,
        "--workspace-sidebar-width": `${workspaceSidebarPanelWidthPx}px`,
        "--workspace-panel-radius": `${workspacePanelRadiusPx}px`,
        "--workspace-resize-handle-inset": `${workspaceResizeHandleInsetPx}px`,
    }) as CSSProperties, [
        collapsedSidebarWidthPx,
        isSidebarPanelVisible,
        workspacePanelRadiusPx,
        workspaceResizeHandleInsetPx,
        workspaceSidebarPanelWidthPx,
    ]);
    const activePreviewPath = useMemo(() => {
        const activeSidePaneTab = sidePaneState?.tabs.find((tab) => tab.id === sidePaneState.activeTabId) ?? null;
        return activeSidePaneTab?.type === "code-viewer"
            ? (activeSidePaneTab.source.path ?? null)
            : null;
    }, [sidePaneState]);
    const findFileLinkOwnerWorkspace = useCallback((targetPath: string, targetWorkspaceIdentity?: string, targetWorkspaceRemoteSessionId?: string) => {
        if (executionReady &&
            isWorkspaceFilePathInside(executionPath, targetPath) &&
            (!targetWorkspaceIdentity || targetWorkspaceIdentity === executionIdentity) &&
            (!targetWorkspaceRemoteSessionId ||
                targetWorkspaceRemoteSessionId === workspaceRemoteSessionId)) {
            return {
                workspacePath: executionPath,
                workspaceIdentity: executionIdentity,
                remoteSessionId: workspaceRemoteSessionId,
                label: projectName,
            };
        }
        const matches = workspaceTabs.filter((tab) => isWorkspaceFilePathInside(tab.workspacePath, targetPath) &&
            (!targetWorkspaceIdentity || tab.workspaceIdentity === targetWorkspaceIdentity) &&
            (!targetWorkspaceRemoteSessionId ||
                tab.remoteSessionId === targetWorkspaceRemoteSessionId));
        if (matches.length === 0) {
            return null;
        }
        return (matches.sort((left, right) => {
            const leftActive = left.workspaceIdentity === workspaceIdentity ? 1 : 0;
            const rightActive = right.workspaceIdentity === workspaceIdentity ? 1 : 0;
            if (leftActive !== rightActive) {
                return rightActive - leftActive;
            }
            return right.workspacePath.length - left.workspacePath.length;
        })[0] ?? null);
    }, [
        executionReady,
        executionPath,
        executionIdentity,
        workspaceRemoteSessionId,
        projectName,
        workspaceIdentity,
        workspaceTabs,
    ]);
    const openFileTreeRequest = useCallback((request: Omit<SidebarFileTreeOpenRequest, "id">) => {
        fileTreeOpenRequestIdRef.current += 1;
        setFileTreeOpenRequest({ id: fileTreeOpenRequestIdRef.current, ...request, });
        if (isNarrowWebLayout)
            handleOpenSidebar();
    }, [handleOpenSidebar, isNarrowWebLayout]);
    const showChatMainView = useCallback(() => {
        onWorkspaceMainViewChange("chat");
    }, [onWorkspaceMainViewChange]);
    const primaryNavigationBack = workspaceMainView === "plugin-store" ? handleManageInstalledPlugins : handleTaskNavBack;
    const canPrimaryNavigationBack = workspaceMainView === "plugin-store" || canTaskNavBack;
    const handleCreateTaskInChat = useCallback((request?: Parameters<typeof onCreateTask>[0]) => {
        const hasTargetWorkspace = typeof request === "object" && request !== null && Boolean(request.targetWorkspace);
        if (!hasTargetWorkspace && workspaceReadOnlyReason) {
            return;
        }
        showChatMainView();
        onCreateTask(request);
        closeNarrowSidebarAfterNavigation();
    }, [closeNarrowSidebarAfterNavigation, onCreateTask, showChatMainView, workspaceReadOnlyReason]);
    const shellWorkbenchBinding = useMemo<WorkbenchSessionBinding | null>(() => activeTaskId
        ? {
            workspaceScope: {
                workspacePath: workspaceAbsPath,
                ...(workspaceIdentity?.trim() ? { workspaceIdentity } : {}),
                ...(workspaceRemoteSessionId ? { remoteSessionId: workspaceRemoteSessionId } : {}),
            },
            sessionId: activeTaskId,
        }
        : null, [activeTaskId, workspaceAbsPath, workspaceIdentity, workspaceRemoteSessionId]);
    const handleCreateAutomationInChat = useCallback((prompt: string, targetWorkspace?: { workspacePath: string; workspaceIdentity?: string; }) => {
        if (!targetWorkspace && workspaceReadOnlyReason)
            return;
        handleCreateTaskInChat({ initialPrompt: prompt, ...(targetWorkspace ? { targetWorkspace } : {}), });
    }, [handleCreateTaskInChat, workspaceReadOnlyReason]);
    const handleSelectTaskInChat = useCallback((targetWorkspacePath: string, taskId: string, targetWorkspaceIdentity?: string, targetRemoteSessionId?: string, expectedUnreadAt?: number) => {
        {
            const workspaceResult = ensureTaskNavigationWorkspace({
                workspacePath: targetWorkspacePath,
                workspaceIdentity: targetWorkspaceIdentity,
                activateTabByPath: tabStoreApi.getState().activateTabByPath,
                addLocalWorkspaceTab: (workspacePath) => {
                    tabStoreApi.getState().addTab(workspacePath);
                },
            });
            if (!workspaceResult.accepted) {
                logger.warn("[automations] \u8FD0\u884C\u5386\u53F2\u76EE\u6807\u8FDC\u7A0B workspace \u672A\u8FDE\u63A5\uFF0C\u4FDD\u7559\u5F53\u524D\u9875\u9762", {
                    sessionId: taskId,
                    workspaceIdentity: targetWorkspaceIdentity,
                    workspacePath: targetWorkspacePath,
                });
                toast(intl.formatMessage({ id: "automations.runs.openSessionFailed" }));
                return;
            }
            if (workspaceResult.openedLocalTab) {
                logger.info("[automations] \u4E3A\u8FD0\u884C\u5386\u53F2\u4F1A\u8BDD\u8865\u5F00\u672C\u5730 workspace tab", { sessionId: taskId, workspacePath: targetWorkspacePath, });
            }
            const resolvedRemoteSessionId = targetRemoteSessionId ??
                workspaceTabs.find((tab) => (tab.workspaceIdentity?.trim() || tab.workspacePath) ===
                    (targetWorkspaceIdentity?.trim() || targetWorkspacePath))?.remoteSessionId;
            const target: V4SplitPaneSessionTarget = {
                workspacePath: targetWorkspacePath,
                ...(targetWorkspaceIdentity?.trim()
                    ? { workspaceIdentity: targetWorkspaceIdentity }
                    : {}),
                ...(resolvedRemoteSessionId ? { remoteSessionId: resolvedRemoteSessionId } : {}),
                sessionId: taskId,
            };
            selectWorkbenchSession(shellWorkbenchBinding, target);
        }
        showChatMainView();
        if (typeof expectedUnreadAt === "number") {
            handleSelectTask(targetWorkspacePath, taskId, targetWorkspaceIdentity, expectedUnreadAt);
        }
        else {
            handleSelectTask(targetWorkspacePath, taskId, targetWorkspaceIdentity);
        }
        closeNarrowSidebarAfterNavigation();
    }, [
        closeNarrowSidebarAfterNavigation,
        handleSelectTask,
        intl,
        shellWorkbenchBinding,
        showChatMainView,
        tabStoreApi,
        workspaceTabs,
    ]);
    const handleNavigateToLaunchedRun = useCallback((target: SavedWorkflowLaunchTarget, sessionId: string) => {
        handleSelectTaskInChat(target.workspacePath, sessionId, target.workspaceIdentity, target.remoteSessionId);
    }, [handleSelectTaskInChat]);
    const handleOpenSavedWorkflowRun = useCallback((params: SavedWorkflowsOpenRunParams) => {
        const targetWorkspacePath = params.workspacePath || workspaceAbsPath;
        const targetWorkspaceIdentity = params.workspaceIdentity ?? (workspaceIdentity?.trim() ? workspaceIdentity : undefined);
        const targetRemoteSessionId = workspaceTabs.find((tab) => tab.workspacePath === targetWorkspacePath &&
            (!targetWorkspaceIdentity || tab.workspaceIdentity === targetWorkspaceIdentity))?.remoteSessionId;
        handleSelectTaskInChat(targetWorkspacePath, params.sessionId, targetWorkspaceIdentity, targetRemoteSessionId);
        handleOpenWorkflowRun({
            workspacePath: targetWorkspacePath,
            ...(targetWorkspaceIdentity ? { workspaceIdentity: targetWorkspaceIdentity } : {}),
            ...(targetRemoteSessionId ? { remoteSessionId: targetRemoteSessionId } : {}),
            parentSessionId: params.sessionId,
            toolCallId: params.toolCallId,
            runId: params.runId,
            workflowName: params.workflowName,
        });
    }, [ handleOpenWorkflowRun, handleSelectTaskInChat, workspaceAbsPath, workspaceIdentity, workspaceTabs, ]);
    const handleOpenSidebarWorkflowRun = useCallback((target: WorkflowRunOpenTarget) => {
        if (target.run.toolCallId === undefined) {
            const targetRemoteSessionId = workspaceTabs.find((tab) => tab.workspacePath === target.workspacePath &&
                (!target.workspaceIdentity || tab.workspaceIdentity === target.workspaceIdentity))?.remoteSessionId;
            handleSelectTaskInChat(target.workspacePath, target.sessionId, target.workspaceIdentity, targetRemoteSessionId);
            return;
        }
        handleOpenSavedWorkflowRun({
            sessionId: target.sessionId,
            runId: target.run.runId,
            toolCallId: target.run.toolCallId,
            workflowName: target.run.name ?? "",
            workspacePath: target.workspacePath,
            ...(target.workspaceIdentity ? { workspaceIdentity: target.workspaceIdentity } : {}),
        });
    }, [handleOpenSavedWorkflowRun, handleSelectTaskInChat, workspaceTabs]);
    const handleOpenSavedWorkflowArtifact = useCallback((params: SavedWorkflowsOpenArtifactParams) => {
        const targetWorkspacePath = params.workspacePath || workspaceAbsPath;
        const targetWorkspaceIdentity = params.workspaceIdentity ?? (workspaceIdentity?.trim() ? workspaceIdentity : undefined);
        const targetRemoteSessionId = workspaceTabs.find((tab) => tab.workspacePath === targetWorkspacePath &&
            (!targetWorkspaceIdentity || tab.workspaceIdentity === targetWorkspaceIdentity))?.remoteSessionId;
        handleSelectTaskInChat(targetWorkspacePath, params.sessionId, targetWorkspaceIdentity, targetRemoteSessionId);
        handleOpenWorkflowArtifact({
            workspacePath: targetWorkspacePath,
            ...(targetWorkspaceIdentity ? { workspaceIdentity: targetWorkspaceIdentity } : {}),
            ...(targetRemoteSessionId ? { remoteSessionId: targetRemoteSessionId } : {}),
            parentSessionId: params.sessionId,
            runId: params.runId,
            artifactId: params.artifactId,
            ...(params.title === undefined ? {} : { title: params.title }),
            ...(params.contentType === undefined ? {} : { contentType: params.contentType }),
        });
    }, [ handleOpenWorkflowArtifact, handleSelectTaskInChat, workspaceAbsPath, workspaceIdentity, workspaceTabs, ]);
    const handlePaneActiveSessionChange = useCallback((scope: { workspacePath: string; workspaceIdentity?: string; remoteSessionId?: string; }, sessionId: string) => {
        handleSelectTaskInChat(scope.workspacePath, sessionId, scope.workspaceIdentity, scope.remoteSessionId);
    }, [handleSelectTaskInChat]);
    const canOpenSessionInSplitPane = useCallback((target: V4SplitPaneSessionTarget) => {
        return canPlaceWorkbenchSessionInSplit(shellWorkbenchBinding, target, { mode: "context-menu", side: "right", });
    }, [shellWorkbenchBinding]);
    const handleOpenSessionInSplitPane = useCallback((target: V4SplitPaneSessionTarget) => {
        showChatMainView();
        const shouldSelectTarget = placeWorkbenchSessionInSplit(shellWorkbenchBinding, target, { mode: "context-menu", side: "right", });
        if (shouldSelectTarget) {
            handleSelectTask(target.workspacePath, target.sessionId, target.workspaceIdentity);
        }
    }, [handleSelectTask, shellWorkbenchBinding, showChatMainView]);
    const handleStartDraftInWorkspaceInChat = useCallback((targetWorkspacePath: string, targetWorkspaceIdentity?: string, targetWorkspacePurpose?: import("@lcode/shared").WorkspacePurpose, createSource?: import("@lcode/shared").SessionCreateSource, localProjectId?: string) => {
        showChatMainView();
        handleStartDraftInWorkspace(targetWorkspacePath, targetWorkspaceIdentity, targetWorkspacePurpose, createSource, localProjectId);
        closeNarrowSidebarAfterNavigation();
    }, [closeNarrowSidebarAfterNavigation, handleStartDraftInWorkspace, showChatMainView]);
    const handleCreateConversationTaskFromSidebar = useCallback(() => {
        (onCreateConversationTask ?? handleCreateTaskInChat)();
        closeNarrowSidebarAfterNavigation();
    }, [closeNarrowSidebarAfterNavigation, handleCreateTaskInChat, onCreateConversationTask]);
    const handleOpenAutomationsFromSidebar = useCallback(() => {
        handleOpenAutomations();
        closeNarrowSidebarAfterNavigation();
    }, [closeNarrowSidebarAfterNavigation, handleOpenAutomations]);
    const handleOpenPluginsFromSidebar = useCallback(() => {
        handleOpenPluginStore();
        closeNarrowSidebarAfterNavigation();
    }, [closeNarrowSidebarAfterNavigation, handleOpenPluginStore]);
    const handleCreateProjectDraft = useCallback((path: string, identity?: string) => handleStartDraftInWorkspaceInChat(path, identity, undefined, "project"), [handleStartDraftInWorkspaceInChat]);
    const activeWorkspacePurpose = workspaceTabs.find((tab) => tab.workspacePath === workspaceAbsPath &&
        (!workspaceIdentity || tab.workspaceIdentity === workspaceIdentity))?.workspacePurpose ?? "project";
    const handleSelectConversationWorkspace = useCallback(async () => {
        if (!onResolveConversationWorkspace) {
            return;
        }
        let targetWorkspacePath: string;
        try {
            targetWorkspacePath = await onResolveConversationWorkspace();
        }
        catch (error) {
            logger.error("[WorkspaceShellLayout] \u5207\u6362\u5BF9\u8BDD workspace \u5931\u8D25", { error, });
            return;
        }
        if ((workspaceIdentity?.trim() || workspaceAbsPath) !== targetWorkspacePath) {
            requestV4ComposerDraftWorkspaceTransfer({
                sourceWorkspacePath: workspaceAbsPath,
                sourceWorkspaceIdentity: workspaceIdentity,
                targetWorkspacePath,
            });
        }
        handleStartDraftInWorkspaceInChat(targetWorkspacePath, undefined, "conversation");
    }, [ handleStartDraftInWorkspaceInChat, onResolveConversationWorkspace, workspaceAbsPath, workspaceIdentity, ]);
    const handleSelectComposerPlugin = useCallback((mention: ComposerMentionPrefill) => {
        useLCodeSessionStore
            .getState()
            .requestComposerTextInsert(workspaceAbsPath, mention.markdown, workspaceIdentity, mention, "prepend-if-missing");
    }, [workspaceAbsPath, workspaceIdentity]);
    const handleV4SessionCreated = useCallback((sessionId: string) => {
        handleSelectTask(workspaceAbsPath, sessionId, workspaceIdentity);
    }, [handleSelectTask, workspaceAbsPath, workspaceIdentity]);
    const draftComposerHeader = useMemo(() => (<>
        <ChatEmptyWorkspacePreviewMenu workspacePath={workspaceAbsPath} workspaceIdentity={workspaceIdentity} isWindowsDesktop={isWindowsDesktop} workspaceTabs={workspaceTabs} localProjects={localProjects} onSelectWorkspace={(workspaceTab) => handleStartDraftInWorkspaceInChat(workspaceTab.workspacePath, workspaceTab.workspaceIdentity, workspaceTab.workspacePurpose, undefined, workspaceTab.localProjectId)} onSelectConversationWorkspace={handleSelectConversationWorkspace} onCreateLocalProject={onCreateLocalProject} allowOpenWorkspace={allowOpenWorkspace} allowRemoteWorkspace={allowRemoteWorkspace} remoteWorkspaceSessions={remoteWorkspaceSessions} onConnectRemote={onConnectRemote} onSelectRemoteProject={onSelectRemoteProject} onCancelRemoteProject={onCancelRemoteProject}/>
        {isOfficeMode ? (<WorkspacePluginPreview onOpen={handleOpenPluginStore} onSelectPlugin={handleSelectComposerPlugin} workspacePath={workspaceAbsPath} workspaceIdentity={workspaceIdentity} remoteSessionId={workspaceRemoteSessionId ?? undefined}/>) : !isOfficeMode && activeWorkspacePurpose === "project" ? (<DraftWorkspaceExecutionControls workspaceIdentity={workspaceIdentity} workspacePath={workspaceAbsPath} workspaceRemoteSessionId={workspaceRemoteSessionId ?? undefined} gitSummary={gitState.summary} dirtyFileCount={gitDirtyFileCount} onRefreshGit={handleRefreshGit}/>) : null}
      </>), [
        isOfficeMode,
        workspaceRemoteSessionId,
        handleOpenPluginStore,
        handleSelectComposerPlugin,
        allowOpenWorkspace,
        allowRemoteWorkspace,
        activeWorkspacePurpose,
        gitDirtyFileCount,
        gitState.summary,
        handleRefreshGit,
        handleSelectConversationWorkspace,
        handleStartDraftInWorkspaceInChat,
        isWindowsDesktop,
        onCancelRemoteProject,
        onConnectRemote,
        localProjects,
        onCreateLocalProject,
        onSelectRemoteProject,
        remoteWorkspaceSessions,
        workspaceAbsPath,
        workspaceIdentity,
        workspaceTabs,
    ]);
    const handleV4SessionDeleted = useCallback(() => {
        if (activeTaskId) {
            for (const tab of sidePaneState?.tabs ?? []) {
                if (tab.type === "selection-side-chat" && tab.parentSessionId === activeTaskId) {
                    handleCloseSidePaneTab(tab.id);
                }
            }
        }
        handleStartDraftInWorkspaceInChat(workspaceAbsPath, workspaceIdentity);
    }, [
        activeTaskId,
        handleCloseSidePaneTab,
        handleStartDraftInWorkspaceInChat,
        sidePaneState?.tabs,
        workspaceAbsPath,
        workspaceIdentity,
    ]);
    const handleOpenMarkdownFileLink = useCallback(async (target: WorkspacePathOpenRequest) => {
        if (workspaceReadOnlyReason && target.serviceScope !== "base-local") {
            return;
        }
        try {
            const fileService = selectWorkspacePathFileService(target, services.fileService, baseServices.fileService);
            const fileStat = await fileService.stat({ path: target.path, });
            if (fileStat.type === "file") {
                if (shouldOpenAssistantHtmlInBrowser({
                    path: target.path,
                    workspaceIdentity: target.workspaceIdentity,
                    workspaceRemoteSessionId: target.workspaceRemoteSessionId,
                })) {
                    handleOpenBrowserUrl(toFileUrl(target.path));
                    return;
                }
                handleOpenCodeViewer({
                    type: "file",
                    title: getPathLeaf(target.path),
                    path: target.path,
                    workspacePath: target.workspacePath,
                    workspaceIdentity: target.workspaceIdentity,
                    workspaceRemoteSessionId: target.workspaceRemoteSessionId,
                });
                return;
            }
            if (target.serviceScope === "base-local") {
                openFileTreeRequest({
                    target: {
                        workspacePath: target.path,
                        workspaceName: target.label || getPathLeaf(target.path),
                        revealPath: target.path,
                        temporaryExternalDirectory: true,
                    },
                });
                return;
            }
            const ownerWorkspace = findFileLinkOwnerWorkspace(target.path, target.workspaceIdentity, target.workspaceRemoteSessionId);
            if (ownerWorkspace) {
                openFileTreeRequest({
                    target: {
                        workspacePath: ownerWorkspace.workspacePath,
                        workspaceName: ownerWorkspace.label,
                        workspaceIdentity: ownerWorkspace.workspaceIdentity,
                        workspaceRemoteSessionId: ownerWorkspace.remoteSessionId,
                        revealPath: areWorkspaceFilePathsEqual(ownerWorkspace.workspacePath, target.path)
                            ? undefined
                            : target.path,
                    },
                });
                return;
            }
            openFileTreeRequest({
                target: {
                    workspacePath: target.path,
                    workspaceName: target.label || getPathLeaf(target.path),
                    workspaceIdentity: target.workspaceIdentity,
                    workspaceRemoteSessionId: target.workspaceRemoteSessionId,
                    revealPath: target.path,
                    temporaryExternalDirectory: true,
                },
            });
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            logger.warn("[WorkspaceShell] \u6253\u5F00 markdown \u6587\u4EF6\u94FE\u63A5\u5931\u8D25", { path: target.path, error: message, });
            if (shouldFallbackWorkspacePathToCodeViewer(target)) {
                handleOpenCodeViewer({
                    type: "file",
                    title: getPathLeaf(target.path),
                    path: target.path,
                    workspacePath: target.workspacePath,
                    workspaceIdentity: target.workspaceIdentity,
                    workspaceRemoteSessionId: target.workspaceRemoteSessionId,
                });
            }
            toast(intl.formatMessage({ id: "workspaceFileTree.openFailed" }));
        }
    }, [
        findFileLinkOwnerWorkspace,
        baseServices.fileService,
        handleOpenBrowserUrl,
        handleOpenCodeViewer,
        intl,
        openFileTreeRequest,
        services.fileService,
        workspaceReadOnlyReason,
    ]);
    useEffect(() => addWorkspacePathOpenRequestListener((target) => {
        void handleOpenMarkdownFileLink(target);
    }), [handleOpenMarkdownFileLink]);
    const handleRevealGitFileInTree = useCallback((path: string) => {
        if (workspaceReadOnlyReason) {
            return;
        }
        openFileTreeRequest({
            target: {
                workspacePath: workspaceAbsPath,
                workspaceName: projectName,
                workspaceIdentity,
                workspaceRemoteSessionId,
                revealPath: path,
            },
        });
    }, [
        openFileTreeRequest,
        projectName,
        workspaceAbsPath,
        workspaceIdentity,
        workspaceRemoteSessionId,
        workspaceReadOnlyReason,
    ]);
    const activeSelectionSideChatSessionId = activeTaskId
        ? (getActiveSelectionSideChatTab(sidePaneState, { workspaceKey, parentSessionId: activeTaskId, })?.childSessionId ?? null)
        : null;
    const handleOpenSelectionSideConversationLauncher = useCallback(() => {
        if (!activeTaskId)
            return;
        const requested = requestSelectionSideChatOpen(buildSelectionSideChatKey(workspaceKey, activeTaskId));
        if (!requested) {
            logger.warn("[WorkspaceShell] \u8F85\u52A9\u5BF9\u8BDD\u5165\u53E3\u6CA1\u6709\u53EF\u7528\u7684\u4E3B\u4F1A\u8BDD\u63A7\u5236\u5668", { parentSessionId: activeTaskId, workspaceKey, });
        }
    }, [activeTaskId, workspaceKey]);
    const renderSidePanePanel = () => (<AnimatedSidePanePanel services={services} isDesktop={isDesktop} isWindowsDesktop={isWindowsDesktop} frameClassName={resolveWorkspaceShellWindowChromeClass({
            isMacDesktop,
            isWindowsDesktop,
            isLinuxDesktop,
            macOSMajorVersion: desktopWindowChromeState?.macOSMajorVersion,
            isWindowsMaximized: desktopWindowChromeState?.isMaximized ?? false,
            supportsNativeRoundedCorners: desktopWindowChromeState?.supportsNativeRoundedCorners ?? null,
        })} showWindowControls={usesInlineWindowControls} isVisible={isNarrowWebLayout ? isSidePaneDrawerOpen : isSidePaneVisible} isNarrowWebLayout={isNarrowWebLayout} isWorkspaceVisible={isWorkspaceVisible} drawerId={sidePaneDrawerId} drawerTriggerRef={sidePaneTriggerRef} drawerFallbackFocusRef={sidebarTriggerRef} onCloseSidePane={handleCloseSidePane} toggleSidePaneShortcutLabel={toggleSidePaneShortcutLabel} sidePaneState={sidePaneState} recentClosedSidePaneTabs={recentClosedSidePaneTabs} isBrowserOpen={isBrowserOpen} supportsEmbeddedBrowser={supportsEmbeddedBrowser} ownerWorkspaceKey={workspaceKey} workspaceAbsPath={executionPath} workspaceIdentity={executionIdentity} workspaceRemoteSessionId={workspaceRemoteSessionId} terminalExecutionScope={terminalExecutionScope} activeTaskId={activeTaskId} sidePaneOwnerId={sidePaneOwnerId} gitState={gitState} activeGitSourceId={activeGitSourceId} panelRef={sidePanePanelRef} panelElementRef={sidePanePanelElementRef} onPanelResize={rememberSidePaneSize} browserNavigationRequest={browserNavigationRequest} browserRestoreUrls={browserRestoreUrls} screenshotSurfaceRequest={screenshotSurfaceRequest} screenshotSurfaceTabId={screenshotSurfaceTab?.id ?? null} fileChangeFindActiveIndex={fileChangeFindActiveIndex} fileChangeFindNavigationRequestId={fileChangeFindNavigationRequestId} fileChangeFindQuery={fileChangeFindQuery} onFileChangeFindMatchCountChange={onFileChangeFindMatchCountChange} onCloseCodeViewer={handleCloseCodeViewer} onCloseGit={handleCloseGit} onActivateTab={handleActivateSidePaneTab} onReorderTab={handleReorderSidePaneTab} onCloseTab={handleCloseSidePaneTab} onCloseOtherTabs={handleCloseOtherSidePaneTabs} onCloseAllTabs={handleCloseAllSidePaneTabs} onReopenClosedTab={handleReopenClosedSidePaneTab} onOpenBrowserTab={handleOpenBrowserTab} onOpenWhiteboard={handleOpenWhiteboard} onOpenDeveloperTools={handleOpenDeveloperTools} onOpenTerminalTab={handleOpenTerminalTab} onOpenReviewTab={handleToggleGit} onOpenSelectionSideConversation={handleOpenSelectionSideConversationLauncher} onRevealGitFileInTree={handleRevealGitFileInTree} onOpenBrowserUrl={handleOpenBrowserUrl} onOpenCodeViewer={handleOpenCodeViewer} onOpenFileLink={handleOpenMarkdownFileLink} onOpenBackgroundBash={handleOpenBackgroundBash} onOpenSubagentSession={handleOpenSubagentSession} onOpenWorkflowActorSession={handleOpenWorkflowActorSession} onOpenWorkflowWorkspace={handleOpenWorkflowWorkspace} onOpenWorkflowArtifact={handleOpenWorkflowArtifact} onOpenWorkflowRun={handleOpenWorkflowRun} onRefreshGit={handleRefreshGit} onBrowserNavigationRequestHandled={handleBrowserNavigationRequestHandled} onBrowserUrlChange={handleBrowserUrlChange} onBrowserPageMetadataChange={handleBrowserPageMetadataChange} onSelectGitSource={setGitSelectedSourceId}/>);
    const sidePanePanel = executionReady ? renderSidePanePanel() : null;
    const hasUpdateStatusButton = updateReadyVersion !== null ||
        updateState?.kind === "update-available" ||
        updateState?.kind === "download-progress" ||
        updateState?.kind === "update-downloaded";
    const shouldRenderWorkspaceHeader = workspaceMainView !== "automations" && workspaceMainView !== "plugin-store";
    const workspaceOnlyResetKeys = useMemo(() => [workspaceKey], [workspaceKey]);
    const workspaceDraftResetKeys = useMemo(() => [workspaceKey, activeTaskId ?? "draft"], [workspaceKey, activeTaskId]);
    const workspaceSidebarVisibilityResetKeys = useMemo(() => [workspaceKey, isSidebarVisible], [workspaceKey, isSidebarVisible]);
    return (<DesktopWindowFrame title={`LCode / ${getPathLeaf(workspaceAbsPath)}`} showHeader isDesktop={isDesktop} isMacDesktop={isMacDesktop} isWindowsDesktop={isWindowsDesktop} headerTestId={TID_APP_HEADER}>
      <WorkspaceShellSurface ref={workspaceShellRef} style={workspaceShellSplitStyle} isNarrowWebLayout={isNarrowWebLayout} isNativeDesktop={isNativeDesktop}>
        <WorkspaceSidebarPanel ref={workspaceSidebarPanelElementRef} id="sidebar" isNarrowWebLayout={isNarrowWebLayout} open={isSidebarPanelVisible}>
          <WorkspacePanelDrawer id={sidebarDrawerId} enabled={isNarrowWebLayout && isWorkspaceVisible} open={isSidebarPanelVisible} label={intl.formatMessage({ id: "workspaceSidebar.navigation" })} closeLabel={intl.formatMessage({ id: "common.close" })} onOpenChange={onSidebarDrawerOpenChange} triggerRef={sidebarTriggerRef}>
            <aside ref={sidebarContainerRef} className="h-full overflow-hidden select-none" aria-hidden={!isSidebarPanelVisible}>
              <ScopedErrorBoundary scope="workspace-sidebar" resetKeys={workspaceOnlyResetKeys} variant="panel" className="h-full">
                
                <V4SplitPaneEntryProvider enabled canOpenSession={canOpenSessionInSplitPane} onOpenSession={handleOpenSessionInSplitPane}>
                  <WorkflowRunOpenProvider onOpenRun={handleOpenSidebarWorkflowRun}>
                    <WorkspaceSidebar workspacePath={workspaceAbsPath} executionWorkspace={executionWorkspace} executionBinding={executionBinding} workspaceRemoteSessionId={workspaceRemoteSessionId} activePreviewPath={activePreviewPath} onSelectTask={handleSelectTaskInChat} onStartDraftInWorkspace={handleCreateProjectDraft} onOpenCodeViewer={handleOpenCodeViewer} onOpenBrowserUrl={handleOpenBrowserUrl} fileTreeOpenRequest={fileTreeOpenRequest} onCreateTask={handleCreateTaskInChat} onCreateConversationTask={handleCreateConversationTaskFromSidebar} onOpenFolderFromWorkspaceMenu={onOpenWorkspace} onRemoveLocalProject={onRemoveLocalProject} onOpenRemoteWorkspace={onOpenRemoteWorkspace} theme={theme} onConnectRemote={onConnectRemote} onSelectRemoteProject={onSelectRemoteProject} onCancelRemoteProject={onCancelRemoteProject} onReconnectRemoteWorkspace={onReconnectRemoteWorkspace} reconnectingRemoteWorkspaceKeys={reconnectingRemoteWorkspaceKeys} remoteWorkspaceErrorByWorkspaceKey={remoteWorkspaceErrorByWorkspaceKey} reconnectingRemoteWorkspaceLogsByWorkspaceKey={reconnectingRemoteWorkspaceLogsByWorkspaceKey} onLogout={onLogout} onLogin={onLogin} user={user} isDesktop={isDesktop} isMacDesktop={isMacDesktop} isWindowsDesktop={isWindowsDesktop} isSidebarVisible={isSidebarVisible} onToggleSidebar={handleToggleSidebar} toggleSidebarShortcutLabel={toggleSidebarShortcutLabel} canGoBack={canPrimaryNavigationBack} canGoForward={canTaskNavForward} onGoBack={primaryNavigationBack} onGoForward={handleTaskNavForward} goBackShortcutLabel={goBackShortcutLabel} goForwardShortcutLabel={goForwardShortcutLabel} onOpenCommandCenter={handleOpenCommandCenter} onOpenAutomations={handleOpenAutomationsFromSidebar} automationsActive={workspaceMainView === "automations"} onOpenPluginStore={handleOpenPluginsFromSidebar} pluginStoreActive={workspaceMainView === "plugin-store"} onFileTreeOpenChange={setIsSidebarFileTreeOpen} hideTopSpacer={!isNativeDesktop}/>
                  </WorkflowRunOpenProvider>
                </V4SplitPaneEntryProvider>
              </ScopedErrorBoundary>
            </aside>
          </WorkspacePanelDrawer>
        </WorkspaceSidebarPanel>
        {isSidebarVisible && !isNarrowWebLayout ? (<div role="separator" tabIndex={0} aria-controls="sidebar" aria-label={workspaceSidebarResizeLabel} aria-orientation="vertical" aria-valuemin={WORKSPACE_SIDEBAR_MIN_WIDTH_PX} aria-valuenow={Math.round(workspaceSidebarPanelWidthPx)} data-testid="resizable-handle" onKeyDown={handleWorkspaceSidebarResizeKeyDown} onPointerCancel={(event) => finishWorkspaceSidebarResize(event, true)} onPointerDown={handleWorkspaceSidebarResizeStart} onPointerMove={handleWorkspaceSidebarResizeMove} onPointerUp={(event) => finishWorkspaceSidebarResize(event)} className={cn("group/handle relative z-10 flex h-full w-1 shrink-0 touch-none cursor-ew-resize items-center justify-center bg-transparent outline-none [app-region:no-drag] focus:outline-none focus-visible:ring-0", "after:pointer-events-none after:absolute after:rounded-full after:bg-foreground-subtlest/50 after:opacity-0 after:transition-opacity after:content-[''] after:inset-y-[var(--workspace-panel-radius)] after:w-0.5", "hover:after:opacity-100 data-[separator=hover]:after:opacity-100 data-[separator=active]:after:opacity-100 focus-visible:after:opacity-100 [[data-workspace-sidebar-resizing=true]_&]:after:opacity-100", hasDesktopPanelInset && "after:inset-y-[var(--workspace-resize-handle-inset)]")}/>) : null}
        
        <WorkspaceContentColumn id="content" isNarrowWebLayout={isNarrowWebLayout} hasDesktopPanelInset={Boolean(hasDesktopPanelInset)}>
          {hasDesktopPanelInset && (<div className="h-1 w-full [app-region:drag]"/>)}
          <WorkspaceBodyPanelGroup isNarrowWebLayout={isNarrowWebLayout}>
            <ResizablePanel id="conversation-column" inert={isPanelDrawerOpen ? true : undefined} aria-hidden={isPanelDrawerOpen ? true : undefined} minSize="35%" defaultSize={isSidePaneVisible ? "52%" : undefined}>
              <ResizablePanelGroup orientation="vertical" layoutId="workspace-conversation-column-layout" panelIds={WORKSPACE_CONVERSATION_PANEL_IDS} className="h-full min-h-0">
                <ResizablePanel id="conversation" elementRef={conversationPanelElementRef} minSize="35%">
                  <section data-workspace-conversation-frame="true" className={cn("relative flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background", isSidePaneVisible
            ? "rounded-[var(--workspace-panel-radius)] border border-border"
            : resolveWorkspaceShellWindowChromeClass({
                isMacDesktop,
                isWindowsDesktop,
                isLinuxDesktop,
                macOSMajorVersion: desktopWindowChromeState?.macOSMajorVersion,
                isWindowsMaximized: desktopWindowChromeState?.isMaximized ?? false,
                supportsNativeRoundedCorners: desktopWindowChromeState?.supportsNativeRoundedCorners ?? null,
            }), isTerminalVisible && "rounded-b-[var(--workspace-panel-radius)] border-b")}>
                    {shouldRenderWorkspaceHeader ? (<ScopedErrorBoundary scope="workspace-header" resetKeys={workspaceOnlyResetKeys} variant="compact" className="border-b">
                        <WorkspaceHeader onForkCreated={(path, id, identity) => handleSelectTaskInChat(path, id, identity)} reserveWindowControls={!isSidePaneVisible} variant={activeTaskId === null ? "draft" : "task"} draftDropTargetController={activeTaskId === null ? draftHeaderDropTargetController : undefined} readOnlyReason={workspaceReadOnlyReason} workspaceAbsPath={workspaceAbsPath} remoteSessionId={workspaceRemoteSessionId} workspaceIdentity={workspaceIdentity} remoteTarget={workspaceRemoteTarget} localWorkspacePath={workspaceLocalPathForRemoteMcpSync} projectName={projectName} activeTaskTitle={activeTaskTitle} activeTaskChangeSummary={activeTaskChangeSummary} hasUpdateReady={hasUpdateStatusButton} activeTaskId={activeTaskId} user={user} activeTraceId={activeTraceId} activeSessionId={activeSessionId} activeTaskProvider={activeTaskProvider} resolvedActiveTaskMeta={resolvedActiveTaskMeta} sessionLogPath={taskSessionFile.path} nativeSessionLogProvider={taskNativeSessionLogFile.provider} nativeSessionLogPath={taskNativeSessionLogFile.path} nativeSessionLogExists={taskNativeSessionLogFile.exists} nativeSessionLogLoading={taskNativeSessionLogFile.loading} workspaceHeaderState={workspaceShellLCodeState} gitSummary={gitState.summary} gitDirtyFileCount={gitDirtyFileCount} isMacDesktop={isMacDesktop} isMacFullscreen={isMacFullscreen} isWindowsDesktop={isWindowsDesktop} windowsWindowControlsRightPaddingPx={windowsWindowControlsRightPaddingPx} isDesktop={isDesktop} isNarrowWebLayout={isNarrowWebLayout} sidePaneTriggerRef={sidePaneTriggerRef} sidePaneControlsId={sidePaneDrawerId} isSidebarVisible={isSidebarVisible} isTerminalOpen={isTerminalOpen} isSidePaneOpen={isSidePaneOpen} onRefreshGit={handleRefreshGit} onToggleTerminal={handleToggleTerminal} onToggleBrowser={handleToggleBrowser} onToggleSidePane={handleToggleSidePane} toggleSidePaneShortcutLabel={toggleSidePaneShortcutLabel} onReloadSession={handleReloadSession} reloadSessionDisabled={workspaceSessionActionDisabled} reloadSessionPending={reloadSessionPending} onCreateTask={handleCreateTaskInChat} onOpenWorkspace={onOpenWorkspace} allowOpenWorkspace={allowOpenWorkspace}/>
                      </ScopedErrorBoundary>) : null}
                    <div className="min-h-0 flex-1 overflow-hidden">
                      {workspaceMainView === "automations" ? (<main id={AUTOMATIONS_TOAST_ANCHOR_ID} className="flex h-full min-h-0 flex-1 flex-col bg-background">
                          <AutomationsMainBreadcrumbFrame isDesktop={Boolean(isDesktop)} sectionLabel={intl.formatMessage({ id: "settings.automations.title", })} ariaLabel={intl.formatMessage({ id: "automations.breadcrumbLabel", })}>
                            <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
                              <ScopedErrorBoundary scope="automations-main" resetKeys={workspaceOnlyResetKeys} variant="panel" className="min-h-full">
                                <div className="mx-auto flex w-full max-w-5xl flex-col px-4 py-4 md:px-6 md:py-6">
                                  <AutomationsSection workspacePath={workspaceAbsPath} workspaceIdentity={workspaceIdentity} onCreateViaChat={handleCreateAutomationInChat} onNavigateToLaunchedRun={handleNavigateToLaunchedRun} onOpenWorkflowRun={handleOpenSavedWorkflowRun} onOpenWorkflowArtifact={handleOpenSavedWorkflowArtifact} openAutomationId={openAutomationId} openAutomationTab={openAutomationTab} onOpenAutomationConsumed={onOpenAutomationConsumed} onOpenSession={({ sessionId, workspacePath, workspaceIdentity, }) => handleSelectTaskInChat(workspacePath, sessionId, workspaceIdentity)}/>
                                </div>
                              </ScopedErrorBoundary>
                            </div>
                          </AutomationsMainBreadcrumbFrame>
                        </main>) : workspaceMainView === "plugin-store" ? (<main className="flex h-full min-h-0 flex-1 flex-col bg-background">
                          <AutomationsMainBreadcrumbFrame isDesktop={Boolean(isDesktop)} sectionLabel={intl.formatMessage({ id: "workspace.openPluginsSettings", })} ariaLabel={intl.formatMessage({ id: "settings.breadcrumbLabel", })}>
                            <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
                              <div className="mx-auto flex w-full max-w-4xl flex-col px-4 py-4 md:px-6 md:py-6">
                                <PluginStorePage key={`plugin-store:${pluginStoreOpenVersion}`} workspacePath={workspaceAbsPath} workspaceIdentity={workspaceIdentity} onCreateTask={handleCreateTaskInChat} onManageInstalled={handleManageInstalledPlugins}/>
                              </div>
                            </div>
                          </AutomationsMainBreadcrumbFrame>
                        </main>) : (<main className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden">
                          {renderChatFindDialog()}
                          <ScopedErrorBoundary scope="workspace-chat" resetKeys={workspaceDraftResetKeys} variant="panel" className="h-full">
                            
                            <V4WorkspaceChatArea readOnly={Boolean(workspaceReadOnlyReason)} foregroundEnabled={isWorkspaceVisible} workspacePath={workspaceAbsPath} workspaceIdentity={workspaceIdentity} isDesktop={isDesktop === true} remoteSessionId={workspaceRemoteSessionId} sessionId={activeTaskId} activeSelectionSideChatSessionId={activeSelectionSideChatSessionId} provider={activeTaskProvider ?? undefined} onSessionCreated={handleV4SessionCreated} onSessionDeleted={handleV4SessionDeleted} draftComposerHeader={draftComposerHeader} onPrimaryDraftDropTargetControllerChange={setDraftHeaderDropTargetController} gitSummary={gitState.summary} gitDirtyFileCount={gitDirtyFileCount} activeTaskChangeSummary={activeTaskChangeSummary} gitWorktreeReviewSourceId={gitWorktreeReviewSourceId} gitWorktreeChangeSummary={gitWorktreeChangeSummary} summaryPanelVariantOverride={summaryPanelVariantOverride} onSummaryPanelVariantOverrideChange={onSummaryPanelVariantOverrideChange} onRefreshGit={handleRefreshGit} onOpenGitReview={handleOpenGitReview} onPaneActiveSessionChange={handlePaneActiveSessionChange} onOpenBrowserUrl={handleOpenBrowserUrl} onOpenAutomationsMain={handleOpenAutomations} onOpenCodeViewer={handleOpenCodeViewer} onAutoOpenAssistantPptx={isDesktop ? handleAutoOpenAssistantPptx : undefined} onOpenBackgroundBash={handleOpenBackgroundBash} onOpenSubagentSession={handleOpenSubagentSession} onOpenSubagentDirectory={handleOpenSubagentDirectory} onSyncSubagentSessionTabs={handleSyncSubagentSessionTabs} onOpenSelectionSideChat={handleOpenSelectionSideChat} onOpenPlanDetail={handleOpenPlanDetail} onOpenWorkflowRun={handleOpenWorkflowRun} onOpenWorkflowArtifact={handleOpenWorkflowArtifact} onOpenWorkflowRunDirectory={handleOpenWorkflowRunDirectory} onOpenWorkflowActorSession={handleOpenWorkflowActorSession} onOpenWorkflowWorkspace={handleOpenWorkflowWorkspace} onOpenFileLink={handleOpenMarkdownFileLink} conversationFindQuery={conversationFindQuery} conversationFindActiveIndex={conversationFindActiveIndex} conversationFindNavigationRequestId={conversationFindNavigationRequestId} onConversationFindMatchStateChange={onConversationFindMatchStateChange} searchResultHighlightRequest={activeSearchResultHighlightRequest} onSearchResultHighlightDone={onSearchResultHighlightDone}/>
                          </ScopedErrorBoundary>
                        </main>)}
                    </div>
                  </section>
                </ResizablePanel>
                {executionReady &&
            workspaceMainView !== "automations" &&
            workspaceMainView !== "plugin-store" ? (<AnimatedTerminalPanel frameClassName={cn(isSidePaneVisible
                ? "rounded-[var(--workspace-panel-radius)] border border-border"
                : resolveWorkspaceShellWindowChromeClass({
                    isMacDesktop,
                    isWindowsDesktop,
                    isLinuxDesktop,
                    macOSMajorVersion: desktopWindowChromeState?.macOSMajorVersion,
                    isWindowsMaximized: desktopWindowChromeState?.isMaximized ?? false,
                    supportsNativeRoundedCorners: desktopWindowChromeState?.supportsNativeRoundedCorners ?? null,
                }), "rounded-t-[var(--workspace-panel-radius)] border-t")} services={services} workspaceAbsPath={executionPath} workspaceIdentity={executionIdentity} executionScope={terminalExecutionScope} openWorkspaceKeys={openWorkspaceKeys} isVisible={isTerminalVisible} isWindowsDesktop={isWindowsDesktop} panelRef={terminalPanelRef} panelElementRef={terminalPanelElementRef} onClose={() => setIsTerminalOpen(false)} onOpenBrowserUrl={handleOpenBrowserUrl}/>) : null}
              </ResizablePanelGroup>
            </ResizablePanel>
            
            {sidePanePanel}
          </WorkspaceBodyPanelGroup>
        </WorkspaceContentColumn>
        <WorkspaceDrawerBackdrop open={isPanelDrawerOpen} onClose={isSidebarDrawerOpen ? handleCloseSidebar : handleCloseSidePane}/>
        <WorkspaceTopNavigation isNativeDesktop={isNativeDesktop} blocked={isPanelDrawerOpen}>
          <ScopedErrorBoundary scope="desktop-top-overlay" resetKeys={workspaceSidebarVisibilityResetKeys} variant="silent">
            <DesktopTopOverlay newTaskDisabledReason={workspaceReadOnlyReason} workspaceAbsPath={workspaceAbsPath} isMacDesktop={isMacDesktop} isMacFullscreen={isMacFullscreen} macWindowControlsLeftPaddingPx={macWindowControlsLeftPaddingPx} windowsWindowControlsRightPaddingPx={windowsWindowControlsRightPaddingPx} isWindowsDesktop={isWindowsDesktop} isDesktop={isDesktop} isSidebarVisible={isSidebarVisible} updateReadyVersion={updateReadyVersion} updateState={updateState} toggleSidebarShortcutLabel={toggleSidebarShortcutLabel} newTaskShortcutLabel={newTaskShortcutLabel} goBackShortcutLabel={goBackShortcutLabel} goForwardShortcutLabel={goForwardShortcutLabel} canTaskNavBack={canPrimaryNavigationBack} canTaskNavForward={canTaskNavForward} canGoBack={canGoBack} canGoForward={canGoForward} showNewTaskButton={showTopOverlayNewTaskButton} platform={platform} sidebarTriggerRef={sidebarTriggerRef} sidebarControlsId={sidebarDrawerId} inert={isPanelDrawerOpen} onToggleSidebar={handleToggleSidebar} onCreateTask={handleCreateTaskInChat} onGoBack={primaryNavigationBack} onGoForward={handleTaskNavForward}/>
          </ScopedErrorBoundary>
        </WorkspaceTopNavigation>
      </WorkspaceShellSurface>
    </DesktopWindowFrame>);
});
