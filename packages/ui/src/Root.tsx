import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LucideProvider, RefreshCw } from "lucide-react";
import { APP_RUNTIME_PREFERENCES_CHANGED_BROADCAST_CHANNEL, DesktopCommandIds, appRuntimePreferencesChangedBroadcastPayloadSchema, type RemoteTarget } from "@lcode/shared";
import { TooltipProvider } from "@/components/ui/tooltip.js";
import { Button } from "@/components/ui/button.js";
import { PlatformProvider } from "@/hooks/usePlatform.js";
import { ServiceProvider } from "@/hooks/useServices.js";
import { useDynamicWorkflowAvailabilityLoader } from "@/hooks/useDynamicWorkflowAvailability.js";
import { DirectoryBrowser } from "@/DirectoryBrowser.js";
import { useTabPersistence } from "@/hooks/useTabPersistence.js";
import { useTokenRefresh } from "@/hooks/useTokenRefresh.js";
import { useWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { SSHDialog } from "@/SSHDialog.js";
import { SettingsPage } from "@/SettingsPage.js";
import { WelcomeScreen, type LoginCompleteReason } from "@/WelcomeScreen.js";
import { setDefaultFileDisplayBasePath } from "@/lib/fileDisplay.js";
import { setPendingSettingsSection } from "@/lib/settingsNavigation.js";
import { readRendererLaunchTimings, shouldReportLaunchToInput } from "@/lib/launchToInputReport.js";
import { reportUiLaunchToInput } from "@/lib/uiPerfArmsTelemetry.js";
import { countAllUnreadTasks } from "@/lib/unreadTaskCount.js";
import { isProviderStartupSyncPending, shouldEnableProviderAvailabilityLoginEntryGuard, shouldResolveProviderStartupState, shouldBlockRootRender, shouldRenderWebStartupFallback, shouldShowRootStartupLoading, shouldOpenFallbackWorkspaceAfterCreate } from "@/lib/rootStartupGate.js";
import { StoreProvider, useLCodeStore } from "@/store/StoreProvider.js";
import { setMcpStorePlatform } from "@/store/mcpStore.js";
import { useLCodeSessionStore } from "@/store/lcodeSessionStore.js";
import { getLastManualDraftTimestamp } from "@/store/lcodeSessionStoreWorkspaceSlice.js";
import { usePaneLayoutStore } from "@/v4/paneLayoutStore.js";
import { useWorkbenchGroupStore } from "@/v4/workbenchGroupStore.js";
import { TabStoreProvider, useTabStore, useTabStoreApi } from "@/store/TabStoreProvider.js";
import { isSettingsTab, isWorkspaceTab } from "@/store/tabStore.js";
import { logger } from "@/logger.js";
import { RootShell } from "@/root/RootShell.js";
import { RootWorkspaceContent } from "@/root/RootWorkspaceContent.js";
import { resolveRootWorkspaceShellTarget } from "@/root/rootWorkspaceShellTarget.js";
import { OccupationOnboarding } from "@/onboarding/OccupationOnboarding.js";
import { OnboardingDialog } from "@/onboarding/OnboardingDialog.js";
import { GitBackupWelcomeDialog } from "@/GitBackupWelcomeDialog.js";
import { useRemoteWorkspaceHistory } from "@/root/useRemoteWorkspaceHistory.js";
import { useRemoteWorkspaceTabLifecycle } from "@/root/useRemoteWorkspaceTabLifecycle.js";
import { useRootProviderStateRefresh } from "@/root/useRootProviderStateRefresh.js";
import { useModelSelectionServiceView } from "@/hooks/useModelSelectionView.js";
import { useRootProviderSettingsSnapshot } from "@/root/useRootProviderSettingsSnapshot.js";
import { useRootOAuthEffects } from "@/root/useRootOAuthEffects.js";
import { consumeLcodeJwtInvalidRestartMarker } from "@/root/lcodeJwtInvalidRestartMarker.js";
import { useDesktopNativeThemeSync } from "@/root/useDesktopNativeThemeSync.js";
import { useRootPlatformEffects } from "@/root/useRootPlatformEffects.js";
import { useMobileMirrorNavigation } from "@/root/mobileMirrorNavigation.js";
import { useRootWorkspaceActions } from "@/root/useRootWorkspaceActions.js";
import { registerBaseWorkspaceServices } from "@/store/remoteWorkspaceSessionStore.js";
import type { RootProps } from "@/root/types.js";
import { DiffsWorkerPoolProvider } from "@/root/DiffsWorkerPoolProvider.js";
import { ScopedErrorBoundary } from "@/ErrorBoundary.js";
import { useRemoteConnectionLogs } from "@/hooks/useRemoteConnectionLogs.js";
import { CODE_COMMENT_REMOVE_BROADCAST_CHANNEL, CODE_COMMENT_PREVIEW_RESTORE_BROADCAST_CHANNEL, isCodeCommentPayload, isCodeCommentRemovePayload, markCodeCommentRemoved } from "@/lib/codeCommentContext.js";
import { useCodeCommentPreviewStore } from "@/store/codeCommentPreviewStore.js";
import { setUiPerfArmsReporter } from "@/lib/uiPerfArmsTelemetry.js";
import { setSessionOpenArmsReporter } from "@/lib/sessionOpenArmsTelemetry.js";
import { setSendFunnelArmsReporter } from "@/lib/sendFunnelArmsTelemetry.js";
import { RootStartupLoading } from "@/root/RootStartupLoading.js";
import { resolveProviderAvailabilityState } from "@/lib/modelProviderAvailability.js";
import { useProviderAvailabilityLoginEntryGuard } from "@/root/useProviderAvailabilityLoginEntryGuard.js";
import { ensureProviderFamilyDomainMigration } from "@/lib/providerFamilyDomainMigration.js";
import { useSettings } from "@/hooks/useSettingService.js";
import { CLOSE_ACTIVE_CONTEXT_REQUEST_EVENT } from "@/lib/closeActiveContext.js";
import { AssistantCodeCommentFeatureProvider } from "@/AssistantCodeCommentFeatureProvider.js";
import { disposeConversationTelemetrySupervisors, reconcileConversationTelemetryWorkspaceScopes } from "@/v4/telemetry/ConversationTelemetryAttachment.js";
const DEFAULT_LUCIDE_STROKE_WIDTH = 1.5;
interface RemoteConnectionOpenPreference { preferredKind?: RemoteTarget["kind"]; preferredWslDistro?: string; }
type WelcomeScreenOpenReason = "startup-provider-required" | "manual-login" | "provider-request" | "logout-provider-required" | "session-expired";
export function Root(props: RootProps) {
    return (<LucideProvider strokeWidth={DEFAULT_LUCIDE_STROKE_WIDTH}>
      
      <TooltipProvider>
        
        <ServiceProvider services={props.services}>
          <PlatformProvider platform={props.platform}>
            <StoreProvider broadcastService={props.services.broadcastService} initialIsRestoringOAuthSession={!props.navigationStorageKey}>
              <TabStoreProvider>
                <DiffsWorkerPoolProvider>
                  <AssistantCodeCommentFeatureProvider enabled={props.assistantCodeCommentCardsEnabled}>
                    <RootInner {...props}/>
                  </AssistantCodeCommentFeatureProvider>
                </DiffsWorkerPoolProvider>
              </TabStoreProvider>
            </StoreProvider>
          </PlatformProvider>
        </ServiceProvider>
      </TooltipProvider>
    </LucideProvider>);
}
function RootInner({ services, platform, initialWorkspaceAbsPath, unavailableWorkspacePath, initialWorkspaceIdentity, initialWorkspacePurpose, initialTaskId, isDesktop, isMacDesktop, isWindowsDesktop, restoreSession = true, navigationStorageKey, supportsSettings = true, allowOpenWorkspace = true, preferDirectoryBrowser, supportsEmbeddedBrowser: explicitSupportsEmbeddedBrowser, allowRemoteWorkspace = true, initialWorkspaceLoadingFallback, }: RootProps) {
    useEffect(() => {
        setMcpStorePlatform(platform);
        setUiPerfArmsReporter(isDesktop ? platform : null);
        setSessionOpenArmsReporter(isDesktop ? platform : null);
        setSendFunnelArmsReporter(isDesktop ? platform : null);
        return () => {
            setMcpStorePlatform(null);
            setUiPerfArmsReporter(null);
            setSessionOpenArmsReporter(null);
            setSendFunnelArmsReporter(null);
        };
    }, [isDesktop, platform]);
    useEffect(() => () => {
        disposeConversationTelemetrySupervisors();
    }, []);
    useDynamicWorkflowAvailabilityLoader(services.codingPlanSubscriptionService);
    const { intl, locale } = useLCodeIntl();
    const theme = useLCodeStore((state) => state.theme);
    const user = useLCodeStore((state) => state.user);
    const isRestoringOAuthSession = useLCodeStore((state) => state.isRestoringOAuthSession);
    const setUser = useLCodeStore((state) => state.setUser);
    const setIsRestoringOAuthSession = useLCodeStore((state) => state.setIsRestoringOAuthSession);
    const setOAuthError = useLCodeStore((state) => state.setOAuthError);
    const oauthPollingActive = useLCodeStore((state) => state.oauthPollingActive);
    const setOAuthPollingActive = useLCodeStore((state) => state.setOAuthPollingActive);
    const markOAuthSuccess = useLCodeStore((state) => state.markOAuthSuccess);
    const { settings: appSettings, refresh: refreshAppSettings, update: updateAppSettings, } = useSettings();
    const [welcomeScreenOpenReason, setWelcomeScreenOpenReason] = useState<WelcomeScreenOpenReason | null>(() => consumeLcodeJwtInvalidRestartMarker() ? "session-expired" : null);
    const [providerFamilyDomainMigrationComplete, setProviderFamilyDomainMigrationComplete] = useState(false);
    const loginEntryRequest = useLCodeStore((state) => state.loginEntryRequest);
    const rootModelSelectionRead = useModelSelectionServiceView(services.modelSelectionService);
    const rootModelSelectionView = rootModelSelectionRead.state.status === "ready" ? rootModelSelectionRead.state.view : null;
    const rootModelSelectionErrorNode = rootModelSelectionRead.state.status === "error" ? (<div className="fixed right-4 bottom-4 z-50 flex max-w-sm items-center gap-3 rounded-lg border border-destructive/30 bg-surface-raised px-3 py-2 text-ui-base text-foreground shadow-lg">
        <span className="min-w-0 flex-1">
          {intl.formatMessage({ id: "root.modelSelection.loadFailed" })}
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={rootModelSelectionRead.reload}>
          <RefreshCw className="size-3.5" aria-hidden="true"/>
          {intl.formatMessage({ id: "common.retry" })}
        </Button>
      </div>) : null;
    const readRootModelSelectionView = useCallback(() => services.modelSelectionService.getView(), [services.modelSelectionService]);
    const [remoteConnectionDialogOpen, setRemoteConnectionDialogOpen] = useState(false);
    const [remoteConnectionOpenPreference, setRemoteConnectionOpenPreference] = useState<RemoteConnectionOpenPreference | null>(null);
    const [directoryBrowserOpen, setDirectoryBrowserOpen] = useState(false);
    const [remoteConnectionInProgress, setRemoteConnectionInProgress] = useState(false);
    const [remoteConnectionRequestId, setRemoteConnectionRequestId] = useState<string | null>(null);
    const [isCreatingFallbackWorkspace, setIsCreatingFallbackWorkspace] = useState(false);
    const { connectionLogs: remoteConnectionLogs, resetConnectionLogs: resetRemoteConnectionLogs } = useRemoteConnectionLogs(remoteConnectionRequestId);
    const [isBootstrappingInitialWorkspace, setIsBootstrappingInitialWorkspace] = useState(Boolean(initialWorkspaceAbsPath));
    const acknowledgingReleaseNotesVersionRef = useRef<string | null>(null);
    const previousRemoteConnectionInProgressRef = useRef(false);
    const didRequestFallbackWorkspaceRef = useRef(false);
    const rootInnerMountedRef = useRef(true);
    const [hasEnteredNativeThemeSyncSurface, setHasEnteredNativeThemeSyncSurface] = useState(false);
    useEffect(() => {
        return () => {
            rootInnerMountedRef.current = false;
        };
    }, []);
    useEffect(() => {
        const disposable = services.broadcastService.onMessage((message) => {
            if (message.channel === APP_RUNTIME_PREFERENCES_CHANGED_BROADCAST_CHANNEL) {
                const parsed = appRuntimePreferencesChangedBroadcastPayloadSchema.safeParse(message.payload);
                if (!parsed.success) {
                    logger.warn("[settings] \u4E22\u5F03\u65E0\u6548\u7684\u8FD0\u884C\u65F6\u504F\u597D\u5E7F\u64AD", { issues: parsed.error.issues, });
                    return;
                }
                void refreshAppSettings();
                void services.lcodeAgentService.syncAppRuntimePreferences(parsed.data).catch((error) => {
                    logger.warn("[settings] \u540C\u6B65\u8DE8\u7A97\u53E3\u8FD0\u884C\u65F6\u504F\u597D\u5931\u8D25", error);
                });
                return;
            }
            if (message.channel === CODE_COMMENT_PREVIEW_RESTORE_BROADCAST_CHANNEL) {
                if (!isCodeCommentPayload(message.payload) || !message.payload.id) {
                    return;
                }
                useCodeCommentPreviewStore.getState().restoreCommentFromAttachment({ ...message.payload, id: message.payload.id, });
                return;
            }
            if (message.channel !== CODE_COMMENT_REMOVE_BROADCAST_CHANNEL) {
                return;
            }
            if (!isCodeCommentRemovePayload(message.payload)) {
                return;
            }
            markCodeCommentRemoved(message.payload);
            useCodeCommentPreviewStore.getState().removeCommentBySource(message.payload);
        });
        return () => {
            disposable.dispose();
        };
    }, [refreshAppSettings, services.broadcastService, services.lcodeAgentService]);
    useEffect(() => {
        if (!appSettings) {
            return;
        }
        void services.lcodeAgentService
            .syncAppRuntimePreferences({
            askUserQuestionAutoResolutionEnabled: appSettings.askUserQuestionAutoResolutionEnabled !== false,
            modelIoFullRetentionEnabled: appSettings.modelIoFullRetentionEnabled === true,
        })
            .catch((error) => {
            logger.warn("[settings] \u521D\u59CB\u5316\u8FD0\u884C\u65F6\u504F\u597D\u5931\u8D25", error);
        });
    }, [ appSettings?.askUserQuestionAutoResolutionEnabled, appSettings?.modelIoFullRetentionEnabled, services.lcodeAgentService, ]);
    const tabs = useTabStore((state) => state.tabs);
    const windowWorkspaceTabs = useMemo(() => tabs.filter(isWorkspaceTab), [tabs]);
    const activeTabId = useTabStore((state) => state.activeTabId);
    const activeWorkspacePath = useTabStore((state) => state.activeWorkspacePath);
    const activeWorkspaceIdentity = useTabStore((state) => state.activeWorkspaceIdentity);
    const activeTab = activeTabId ? (tabs.find((tab) => tab.id === activeTabId) ?? null) : null;
    const activeWorkspaceTab = activeTab && isWorkspaceTab(activeTab) ? activeTab : null;
    const isSettingsTabActive = activeTab ? isSettingsTab(activeTab) : false;
    const { workspaceShellPath, workspaceIdentity: workspaceShellIdentity, workspaceRemoteSessionId: workspaceShellRemoteSessionId, remoteTarget: workspaceShellRemoteTarget, } = resolveRootWorkspaceShellTarget({ activeWorkspaceTab, activeWorkspacePath, activeWorkspaceIdentity, workspaceTabs: windowWorkspaceTabs, });
    const workspaceScopedServices = useWorkspaceServices(workspaceShellPath, workspaceShellRemoteSessionId, workspaceShellIdentity);
    const localWorkspacePathForRemoteConnection = useTabStore((state) => {
        const activeTab = state.activeTabId
            ? state.tabs.find((tab) => tab.id === state.activeTabId)
            : null;
        if (!activeTab ||
            !isWorkspaceTab(activeTab) ||
            activeTab.remoteSessionId ||
            activeTab.remoteTarget ||
            activeTab.workspaceIdentity ||
            activeTab.workspacePurpose === "conversation") {
            return undefined;
        }
        return activeTab.workspacePath;
    });
    const totalUnreadTaskCount = useLCodeSessionStore((state) => countAllUnreadTasks(state.workspaces));
    const addTab = useTabStore((state) => state.addTab);
    const activateTabByPath = useTabStore((state) => state.activateTabByPath);
    const tabStoreApi = useTabStoreApi();
    // Real-time bi-directional cross-client sync (Desktop <-> Mobile 5G):
    // Whenever ANY client creates or updates a conversation in any workspace, immediately ensure that
    // workspace tab exists and refresh its sidebar task list. Only auto-open a newly created remote task
    // when the user is genuinely idle on a single-pane landing screen (never yank away from New Task or multi-pane!).
    const seenActivityTaskIdsRef = useRef<Set<string>>(new Set());
    useEffect(() => {
        const disposable = services.broadcastService.onMessage((message) => {
            if (message.channel !== "lcode:task-activity") {
                return;
            }
            const payload = message.payload as {
                workspacePath?: unknown;
                workspaceIdentity?: unknown;
                taskId?: unknown;
                reason?: unknown;
                status?: unknown;
            } | null;
            const wsPath = typeof payload?.workspacePath === "string" ? payload.workspacePath.trim() : "";
            if (!wsPath) {
                return;
            }
            const wsIdentity = typeof payload?.workspaceIdentity === "string" && payload.workspaceIdentity.trim()
                ? payload.workspaceIdentity.trim()
                : undefined;
            const taskId = typeof payload?.taskId === "string" && payload.taskId.trim() ? payload.taskId.trim() : undefined;
            const reason = typeof payload?.reason === "string" ? payload.reason : "";
            const tabState = tabStoreApi.getState();
            const normalizedTarget = wsPath.replace(/\\/g, "/").replace(/\/+$/, "");
            const alreadyHasTab = tabState.tabs.some((tab) => isWorkspaceTab(tab) &&
                tab.workspacePath.replace(/\\/g, "/").replace(/\/+$/, "") === normalizedTarget &&
                (tab.workspaceIdentity?.trim() || undefined) === wsIdentity);
            if (!alreadyHasTab) {
                const isDefaultConv = normalizedTarget.endsWith("/.lcode/workspace/default");
                addTab(wsPath, {
                    ...(wsIdentity ? { workspaceIdentity: wsIdentity } : {}),
                    ...(isDefaultConv ? { workspacePurpose: "conversation" as const } : {}),
                });
            }
            const sessionStore = useLCodeSessionStore.getState();
            sessionStore.bumpTaskListVersion(wsPath, wsIdentity);
            if (taskId) {
                const isFirstSeen = !seenActivityTaskIdsRef.current.has(taskId);
                seenActivityTaskIdsRef.current.add(taskId);
                if (seenActivityTaskIdsRef.current.size > 500) {
                    const oldest = seenActivityTaskIdsRef.current.values().next().value;
                    if (oldest)
                        seenActivityTaskIdsRef.current.delete(oldest);
                }
                if (isFirstSeen && reason === "task_created") {
                    const paneState = usePaneLayoutStore.getState();
                    const groupState = useWorkbenchGroupStore.getState();
                    const isMultiPane = Object.keys(paneState.panes).length > 0 || Boolean(groupState.activeGroupId);
                    const recentlyStartedManualDraft = Date.now() - getLastManualDraftTimestamp() < 60_000;
                    const activeEl = typeof document !== "undefined" ? document.activeElement : null;
                    const userTypingInComposer = Boolean(activeEl &&
                        (activeEl.tagName === "TEXTAREA" ||
                            activeEl.tagName === "INPUT" ||
                            activeEl.getAttribute("contenteditable") === "true"));
                    const curActiveWs = tabStoreApi.getState().activeWorkspacePath;
                    const curActiveId = tabStoreApi.getState().activeWorkspaceIdentity ?? undefined;
                    const curActiveTaskId = curActiveWs
                        ? sessionStore.getWorkspaceState(curActiveWs, curActiveId).activeTaskId
                        : null;
                    if (!curActiveTaskId && !isMultiPane && !recentlyStartedManualDraft && !userTypingInComposer) {
                        activateTabByPath(wsPath, wsIdentity ? { workspaceIdentity: wsIdentity } : undefined);
                        sessionStore.setActiveTaskId(wsPath, taskId, wsIdentity);
                    }
                }
            }
        });
        return () => {
            disposable.dispose();
        };
    }, [activateTabByPath, addTab, services.broadcastService, tabStoreApi]);
    const handleOpenGitBackupSettings = useCallback(() => {
        setPendingSettingsSection("gitBackup");
        tabStoreApi.getState().openSettingsTab();
    }, [tabStoreApi]);
    const refreshProviderState = useRootProviderStateRefresh(services);
    useRootProviderSettingsSnapshot(services);
    const isRemoteMirror = Boolean(navigationStorageKey);
    useEffect(() => {
        let disposed = false;
        void (async () => {
            try {
                if (!isRemoteMirror) {
                    await ensureProviderFamilyDomainMigration(services);
                }
            }
            catch (error) {
                logger.warn("[Root] provider family domain \u8FC1\u79FB\u5931\u8D25\uFF0C\u7EE7\u7EED\u542F\u52A8", { error, });
            }
            finally {
                if (!disposed) {
                    setProviderFamilyDomainMigrationComplete(true);
                    try {
                        await Promise.all([refreshAppSettings(), refreshProviderState()]);
                    }
                    catch (refreshError) {
                        logger.warn("[Root] provider family domain \u8FC1\u79FB\u540E\u5237\u65B0\u72B6\u6001\u5931\u8D25", { error: refreshError, });
                    }
                }
            }
        })();
        return () => {
            disposed = true;
        };
    }, [isRemoteMirror, refreshAppSettings, refreshProviderState, services]);
    const shouldPreferDirectoryBrowser = Boolean(preferDirectoryBrowser);
    const supportsEmbeddedBrowser = explicitSupportsEmbeddedBrowser ?? Boolean(isDesktop);
    const isResolvingStartupAuthState = isRestoringOAuthSession;
    const rootProviderAvailability = resolveProviderAvailabilityState({ modelSelectionView: rootModelSelectionView, });
    const providerStartupSyncPending = isProviderStartupSyncPending({
        providerFamilyDomainMigrationComplete,
        modelSelectionViewHydrated: rootProviderAvailability.hydrated || rootModelSelectionRead.state.status === "error",
    });
    const providerAvailabilityLoginEntryGuardEnabled = !isRemoteMirror && shouldEnableProviderAvailabilityLoginEntryGuard();
    const { startupCheckCompleted: providerAvailabilityStartupCheckCompleted } = useProviderAvailabilityLoginEntryGuard({
        enabled: providerAvailabilityLoginEntryGuardEnabled,
        user,
        isRestoringOAuthSession: isResolvingStartupAuthState || providerStartupSyncPending,
        providerFamilyDomain: appSettings?.providerFamilyDomain,
        modelSelectionView: rootModelSelectionView,
        modelSelectionError: rootModelSelectionRead.state.status === "error"
            ? rootModelSelectionRead.state.error
            : undefined,
        refreshProviderState,
        readModelSelectionView: readRootModelSelectionView,
        setLoginEntryOpen: (open) => {
            setWelcomeScreenOpenReason((currentReason) => {
                if (open) {
                    return "startup-provider-required";
                }
                return currentReason === "startup-provider-required" ? null : currentReason;
            });
        },
    });
    const isResolvingProviderStartupState = shouldResolveProviderStartupState({ providerStartupSyncPending, providerAvailabilityStartupCheckCompleted, });
    const isStartupProviderLoginEntryOpen = welcomeScreenOpenReason === "startup-provider-required";
    const canRestoreWorkspaceSession = isRemoteMirror || (!isResolvingStartupAuthState &&
        !isResolvingProviderStartupState &&
        !isStartupProviderLoginEntryOpen);
    useEffect(() => {
        registerBaseWorkspaceServices(services);
    }, [services]);
    const handleOpenRemoteConnection = useCallback((preference?: RemoteConnectionOpenPreference) => {
        setRemoteConnectionOpenPreference(preference ?? null);
        setRemoteConnectionDialogOpen(true);
    }, []);
    const handleOpenDirectoryBrowser = useCallback(() => {
        setDirectoryBrowserOpen(true);
    }, []);
    const handleReauthenticationRequired = useCallback(() => {
        setWelcomeScreenOpenReason("session-expired");
    }, []);
    const { setWorkspaceActionError, startDraftInWorkspace, startNewTaskFromActiveWorkspace, handleLogout, handleSelectProject, handleSelectConversationWorkspace, handleResolveConversationWorkspace, handleEnsureConversationWorkspace, handleCreateConversationTask, handleOpenWorkspace, handleCreateLocalProject, handleRemoveLocalProject, handleCreateScratchWorkspace, handleCreateTask, handleBackFromSettings, } = useRootWorkspaceActions({
        intl,
        platform,
        services,
        tabStoreApi,
        addTab,
        activeWorkspacePath,
        activeWorkspaceIdentity,
        supportsSettings,
        allowOpenWorkspace,
        preferDirectoryBrowser: shouldPreferDirectoryBrowser,
        openDirectoryBrowser: handleOpenDirectoryBrowser,
        refreshProviderState,
        updateAppSettings,
        setOAuthError,
        setUser,
        onProviderFamilyDomainClearedAfterLogout: () => {
            setWelcomeScreenOpenReason("logout-provider-required");
        },
        userId: user?.id,
        onOpenRemoteConnection: allowRemoteWorkspace ? handleOpenRemoteConnection : undefined,
    });
    const handleRemoteWorkspaceActivated = useCallback(({ workspacePath, workspaceIdentity, }: { workspacePath: string; workspaceIdentity: string; }) => {
        startDraftInWorkspace(workspacePath, workspaceIdentity);
    }, [startDraftInWorkspace]);
    const { remoteWorkspaceSessions, reconnectingRemoteWorkspaceKeys, remoteWorkspaceErrorByWorkspaceKey, reconnectingRemoteWorkspaceLogsByWorkspaceKey, buildPersistedTabPatch, restorePersistedSession, handleCancelRemoteProject, handleSelectRemoteProject, handleConnectRemote, handleReconnectRemoteWorkspace, handleRemoteWorkspaceTabsClosed, } = useRemoteWorkspaceHistory({
        intl,
        services,
        platform,
        supportsSettings,
        allowRemoteWorkspace,
        ensureConversationWorkspaceOnRestore: isDesktop && restoreSession && !initialWorkspaceIdentity,
        deferInactiveWorkspaceRestore: isDesktop && restoreSession && !initialWorkspaceIdentity,
        unavailableWorkspacePath,
        tabStoreApi,
        activateTabByPath,
        addTab,
        onWorkspaceActivated: handleRemoteWorkspaceActivated,
    });
    useEffect(() => {
        setDefaultFileDisplayBasePath(activeWorkspacePath);
    }, [activeWorkspacePath]);
    useEffect(() => {
        if (!activeWorkspacePath) {
            return;
        }
        setWorkspaceActionError(null);
    }, [activeWorkspacePath, setWorkspaceActionError]);
    useMobileMirrorNavigation({ storageKey: navigationStorageKey, ready: canRestoreWorkspaceSession, tabStoreApi, });
    const { isRestoring, hasCompletedInitialRestore, hasCompletedFullRestore } = useTabPersistence({
        settingService: supportsSettings ? services.settingService : undefined,
        restoreSession: !navigationStorageKey && restoreSession && canRestoreWorkspaceSession,
        persistSession: !navigationStorageKey && restoreSession && canRestoreWorkspaceSession,
        restorePersistedSession,
        buildPersistPatch: buildPersistedTabPatch,
    });
    useEffect(() => {
        if (!isDesktop || !hasCompletedFullRestore)
            return;
        reconcileConversationTelemetryWorkspaceScopes(windowWorkspaceTabs.map((tab) => ({
            workspacePath: tab.workspacePath,
            ...(tab.workspaceIdentity ? { workspaceIdentity: tab.workspaceIdentity } : {}),
            ...(tab.remoteSessionId ? { remoteSessionId: tab.remoteSessionId } : {}),
        })));
    }, [hasCompletedFullRestore, isDesktop, windowWorkspaceTabs]);
    const { tryRefresh, clearCredentials } = useTokenRefresh();
    void tryRefresh;
    void clearCredentials;
    const isStartupRenderBlocked = shouldShowRootStartupLoading({
        isDesktop,
        welcomeScreenOpen: Boolean(welcomeScreenOpenReason),
        isResolvingStartupAuthState,
        isResolvingProviderStartupState,
        isRestoring,
        isBootstrappingInitialWorkspace: isBootstrappingInitialWorkspace || isCreatingFallbackWorkspace,
    });
    const launchReportedRef = useRef(false);
    useEffect(() => {
        if (!shouldReportLaunchToInput({
            isStartupRenderBlocked,
            welcomeScreenOpen: Boolean(welcomeScreenOpenReason),
            alreadyReported: launchReportedRef.current,
        })) {
            return;
        }
        launchReportedRef.current = true;
        const timings = readRendererLaunchTimings();
        if (!timings || !timings.marks) {
            return;
        }
        reportUiLaunchToInput({
            marks: timings.marks,
            rendererStart: timings.rendererStart,
            reactCommit: timings.reactCommit,
            inputReady: Date.now(),
            sessionId: `launch-${timings.marks.createdAt}`,
        });
    }, [isStartupRenderBlocked, welcomeScreenOpenReason]);
    useRootPlatformEffects({
        initialWorkspaceAbsPath,
        initialWorkspaceIdentity,
        initialWorkspacePurpose,
        initialTaskId,
        canBootstrapInitialWorkspace: canRestoreWorkspaceSession && hasCompletedInitialRestore,
        addTab,
        setIsBootstrappingInitialWorkspace,
        platform,
        activateTabByPath,
        startDraftInWorkspace,
        startNewTaskFromActiveWorkspace,
        openWorkspace: handleOpenWorkspace,
        openWorkspacePath: (path) => {
            void handleSelectProject(path);
        },
        setWorkspaceActionError,
        allowOpenWorkspace,
        isDesktop,
        locale,
        tabs,
        activeWorkspacePath,
        activeWorkspaceIdentity,
        reconnectingRemoteWorkspaceKeys,
        remoteWorkspaceErrorByWorkspaceKey,
        totalUnreadTaskCount,
        hasCompletedFullTabRestore: hasCompletedFullRestore,
        intl,
        isRestoringOAuthSession: isResolvingStartupAuthState || providerStartupSyncPending,
    });
    useEffect(() => {
        if (!platform.onCloseActiveContextRequest) {
            return;
        }
        return platform.onCloseActiveContextRequest(() => {
            const event = new Event(CLOSE_ACTIVE_CONTEXT_REQUEST_EVENT, { cancelable: true });
            window.dispatchEvent(event);
            if (event.defaultPrevented) {
                return;
            }
            void platform.executeDesktopCommand(DesktopCommandIds.CloseWindow);
        });
    }, [platform]);
    useRootOAuthEffects({
        accountIntentKey: JSON.stringify([ user?.id, appSettings?.providerFamilyDomain, appSettings?.providerFamilyConnectionSelections, ]),
        platform,
        services,
        refreshProviderState,
        refreshAppSettings,
        setUser,
        setIsRestoringOAuthSession,
        setOAuthError,
        oauthPollingActive,
        setOAuthPollingActive,
        markOAuthSuccess,
        onReauthenticationRequired: handleReauthenticationRequired,
    });
    useEffect(() => platform.onPostUpdateReleaseNotes((payload) => {
        logger.info("[Root] \u6536\u5230\u66F4\u65B0\u8BF4\u660E\uFF0C\u6539\u4E3A\u9759\u9ED8\u786E\u8BA4", { version: payload.version, title: payload.title, });
        if (acknowledgingReleaseNotesVersionRef.current === payload.version) {
            return;
        }
        acknowledgingReleaseNotesVersionRef.current = payload.version;
        void platform
            .acknowledgePostUpdateReleaseNotes(payload.version)
            .then(() => {
            logger.info("[Root] \u66F4\u65B0\u8BF4\u660E\u5DF2\u9759\u9ED8\u786E\u8BA4", { version: payload.version, });
        })
            .catch((error) => {
            logger.error("[Root] \u66F4\u65B0\u8BF4\u660E\u9759\u9ED8\u786E\u8BA4\u5931\u8D25", { version: payload.version, error, });
        })
            .finally(() => {
            if (acknowledgingReleaseNotesVersionRef.current === payload.version) {
                acknowledgingReleaseNotesVersionRef.current = null;
            }
        });
    }), [platform]);
    const canEnterNativeThemeSyncSurface = Boolean(!isStartupRenderBlocked &&
        !welcomeScreenOpenReason &&
        (workspaceShellPath || isSettingsTabActive));
    useEffect(() => {
        if (!canEnterNativeThemeSyncSurface) {
            return;
        }
        setHasEnteredNativeThemeSyncSurface(true);
    }, [canEnterNativeThemeSyncSurface]);
    useDesktopNativeThemeSync({ enabled: hasEnteredNativeThemeSyncSurface, isDesktop, platform, theme, });
    useRemoteWorkspaceTabLifecycle({ tabs, activeWorkspaceTab, platform, onRemoteWorkspaceTabsClosed: handleRemoteWorkspaceTabsClosed, });
    useEffect(() => {
        if ((!isRemoteMirror && shouldBlockRootRender({
            isResolvingStartupAuthState,
            isResolvingProviderStartupState,
            isRestoring,
            isBootstrappingInitialWorkspace,
        })) ||
            (isRemoteMirror && isBootstrappingInitialWorkspace) ||
            isStartupProviderLoginEntryOpen ||
            workspaceShellPath ||
            isSettingsTabActive ||
            !allowOpenWorkspace ||
            didRequestFallbackWorkspaceRef.current) {
            return;
        }
        didRequestFallbackWorkspaceRef.current = true;
        setIsCreatingFallbackWorkspace(true);
        services.fileService
            .ensureConversationWorkspace()
            .then((result) => {
            if (!shouldOpenFallbackWorkspaceAfterCreate({ isMounted: rootInnerMountedRef.current, activeWorkspacePath: tabStoreApi.getState().activeWorkspacePath, })) {
                return;
            }
            handleSelectConversationWorkspace(result.path);
        })
            .catch((error) => {
            if (!rootInnerMountedRef.current) {
                return;
            }
            logger.error("[Root] \u542F\u52A8\u515C\u5E95\u521B\u5EFA\u9ED8\u8BA4 workspace \u5931\u8D25", { error });
            setWorkspaceActionError(error instanceof Error ? error.message : String(error));
        })
            .finally(() => {
            if (rootInnerMountedRef.current) {
                setIsCreatingFallbackWorkspace(false);
            }
        });
    }, [
        allowOpenWorkspace,
        handleSelectConversationWorkspace,
        isBootstrappingInitialWorkspace,
        isRemoteMirror,
        isResolvingProviderStartupState,
        isResolvingStartupAuthState,
        isRestoring,
        isSettingsTabActive,
        isStartupProviderLoginEntryOpen,
        services.fileService,
        setWorkspaceActionError,
        tabStoreApi,
        workspaceShellPath,
    ]);
    useEffect(() => {
        if (!workspaceShellPath) {
            return;
        }
        logger.info(`[Root] settings view ${isSettingsTabActive ? "open" : "closed"} workspace=${workspaceShellPath}`);
    }, [isSettingsTabActive, workspaceShellPath]);
    useEffect(() => {
        if (!loginEntryRequest) {
            return;
        }
        setWelcomeScreenOpenReason("provider-request");
    }, [loginEntryRequest]);
    const handleOpenLoginEntry = () => {
        setWelcomeScreenOpenReason("manual-login");
    };
    const handleWelcomeScreenComplete = useCallback(async (reason: LoginCompleteReason) => {
        if (reason === "cancel") {
            setWelcomeScreenOpenReason(null);
            return;
        }
        await refreshAppSettings();
        if (welcomeScreenOpenReason !== "startup-provider-required" ||
            workspaceShellPath ||
            !allowOpenWorkspace) {
            setWelcomeScreenOpenReason(null);
            return;
        }
        try {
            await handleEnsureConversationWorkspace();
        }
        catch (error) {
            logger.error("[Root] \u767B\u5F55\u540E\u521B\u5EFA\u9ED8\u8BA4 workspace \u5931\u8D25", { error, reason, });
        }
        finally {
            setWelcomeScreenOpenReason(null);
        }
    }, [
        allowOpenWorkspace,
        handleEnsureConversationWorkspace,
        refreshAppSettings,
        welcomeScreenOpenReason,
        workspaceShellPath,
    ]);
    const handleRemoteConnectionDialogOpenChange = useCallback((open: boolean) => {
        setRemoteConnectionDialogOpen(open);
        if (!open) {
            setRemoteConnectionOpenPreference(null);
        }
    }, []);
    const remoteConnectionDialog = allowRemoteWorkspace ? (<SSHDialog onConnect={handleConnectRemote} onSelectProject={handleSelectRemoteProject} onCancelSession={handleCancelRemoteProject} localWorkspacePath={localWorkspacePathForRemoteConnection} isWindowsDesktop={isWindowsDesktop} remoteWorkspaceSessions={remoteWorkspaceSessions} open={remoteConnectionDialogOpen} onOpenChange={handleRemoteConnectionDialogOpenChange} onFlowActiveChange={setRemoteConnectionInProgress} onFlowRequestIdChange={setRemoteConnectionRequestId} preferredKind={remoteConnectionOpenPreference?.preferredKind} preferredWslDistro={remoteConnectionOpenPreference?.preferredWslDistro} hideTriggerWhenClosed/>) : null;
    const directoryBrowserDialog = directoryBrowserOpen ? (<ScopedErrorBoundary scope="directory-browser" resetKeys={["directory-browser"]} variant="silent">
      <DirectoryBrowser services={services} onCancel={() => setDirectoryBrowserOpen(false)} onSelect={(path) => {
            setDirectoryBrowserOpen(false);
            void handleSelectProject(path);
        }}/>
    </ScopedErrorBoundary>) : null;
    useEffect(() => {
        const wasInProgress = previousRemoteConnectionInProgressRef.current;
        if (!wasInProgress && remoteConnectionInProgress) {
            resetRemoteConnectionLogs();
        }
        previousRemoteConnectionInProgressRef.current = remoteConnectionInProgress;
    }, [remoteConnectionInProgress, resetRemoteConnectionLogs]);
    const settingsLayerProps = {
        isDesktop,
        isMacDesktop,
        isWindowsDesktop,
        captionWorkspacePath: activeWorkspacePath,
        onBack: activeWorkspacePath ? handleBackFromSettings : undefined,
        onCreateTask: handleCreateTask,
        onOpenWorkspace: handleOpenWorkspace,
        allowOpenWorkspace,
        onLogin: !user ? handleOpenLoginEntry : undefined,
        onLogout: user ? handleLogout : undefined,
        user,
    };
    if (isStartupRenderBlocked) {
        const loadingLabel = intl.formatMessage({ id: "common.loading" });
        return (<RootShell>
        {rootModelSelectionErrorNode}
        {remoteConnectionDialog}
        {directoryBrowserDialog}
        
        <RootStartupLoading label={loadingLabel}/>
      </RootShell>);
    }
    if (welcomeScreenOpenReason) {
        return (<RootShell>
        {rootModelSelectionErrorNode}
        {remoteConnectionDialog}
        {directoryBrowserDialog}
        <WelcomeScreen onComplete={handleWelcomeScreenComplete}/>
      </RootShell>);
    }
    if (!workspaceShellPath &&
        !isDesktop &&
        initialWorkspaceAbsPath &&
        initialWorkspaceLoadingFallback) {
        return (<RootShell>
        {rootModelSelectionErrorNode}
        {initialWorkspaceLoadingFallback}
        {directoryBrowserDialog}
      </RootShell>);
    }
    const webStartupFallbackVisible = shouldRenderWebStartupFallback({ isDesktop, hasWorkspaceShell: Boolean(workspaceShellPath), isSettingsTabActive, });
    const webStartupFallbackNode = webStartupFallbackVisible ? (<RootStartupLoading label={intl.formatMessage({ id: "common.loading" })}/>) : null;
    return (<RootShell>
      {rootModelSelectionErrorNode}
      {remoteConnectionDialog}
      {directoryBrowserDialog}
      <OccupationOnboarding showWindowControls={Boolean(isWindowsDesktop || (isDesktop && !isMacDesktop))} showChildrenWhileLoading={!workspaceShellPath && (isSettingsTabActive || webStartupFallbackVisible)} isMacDesktop={isMacDesktop} isWindowsDesktop={isWindowsDesktop}>
        
        {!workspaceShellPath ? (isSettingsTabActive ? (<ScopedErrorBoundary scope="settings-page" resetKeys={["settings-root"]} variant="panel" className="h-full">
              <SettingsPage {...settingsLayerProps}/>
            </ScopedErrorBoundary>) : (webStartupFallbackNode)) : (<RootWorkspaceContent workspaceScopedServices={workspaceScopedServices} baseFeedbackService={services.feedbackService} workspaceShellPath={workspaceShellPath} workspaceIdentity={workspaceShellIdentity} workspaceRemoteSessionId={workspaceShellRemoteSessionId} activeWorkspacePath={activeWorkspacePath} isSettingsTabActive={isSettingsTabActive} handleConnectRemote={handleConnectRemote} handleSelectRemoteProject={handleSelectRemoteProject} handleCancelRemoteProject={handleCancelRemoteProject} handleReconnectRemoteWorkspace={handleReconnectRemoteWorkspace} handleCreateTask={handleCreateTask} handleCreateConversationTask={handleCreateConversationTask} handleResolveConversationWorkspace={handleResolveConversationWorkspace} handleOpenWorkspace={handleOpenWorkspace} handleCreateLocalProject={handleCreateLocalProject} handleRemoveLocalProject={handleRemoveLocalProject} localProjects={appSettings?.localProjects ?? []} handleOpenRemoteWorkspace={allowRemoteWorkspace ? handleOpenRemoteConnection : undefined} handleCreateScratchWorkspace={handleCreateScratchWorkspace} remoteConnectionInProgress={remoteConnectionInProgress} remoteWorkspaceSessions={remoteWorkspaceSessions} allowRemoteWorkspace={allowRemoteWorkspace} handleBackFromSettings={handleBackFromSettings} handleLogout={user ? handleLogout : undefined} onLogin={!user ? handleOpenLoginEntry : undefined} user={user} reconnectingRemoteWorkspaceKeys={reconnectingRemoteWorkspaceKeys} remoteWorkspaceErrorByWorkspaceKey={remoteWorkspaceErrorByWorkspaceKey} reconnectingRemoteWorkspaceLogsByWorkspaceKey={reconnectingRemoteWorkspaceLogsByWorkspaceKey} remoteConnectionLogs={remoteConnectionLogs} allowOpenWorkspace={allowOpenWorkspace} isDesktop={isDesktop} isMacDesktop={isMacDesktop} isWindowsDesktop={isWindowsDesktop} supportsEmbeddedBrowser={supportsEmbeddedBrowser}/>)}
        {!isRemoteMirror ? (<>
          <ScopedErrorBoundary scope="onboarding-dialog" resetKeys={[workspaceShellIdentity?.trim() || workspaceShellPath]} variant="silent">
            <OnboardingDialog workspacePath={workspaceShellPath || undefined} workspaceIdentity={workspaceShellIdentity} isDesktop={isDesktop}/>
          </ScopedErrorBoundary>
          <GitBackupWelcomeDialog workspacePath={workspaceShellPath} workspaceIdentity={workspaceShellIdentity} remoteSessionId={workspaceShellRemoteSessionId} remoteTarget={workspaceShellRemoteTarget} allowLegacyMigration onOpenSettings={handleOpenGitBackupSettings}/>
        </>) : null}
      </OccupationOnboarding>
    </RootShell>);
}
