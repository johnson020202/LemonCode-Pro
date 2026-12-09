import { useEffect, useRef, useState } from "react";
import { useLCodeSessionStore } from "@/store/lcodeSessionStore.js";
import type { IPlatformService } from "@lcode/shared";
import { isWorkspaceTab, type TabStoreState, type WindowTabState } from "@/store/tabStore.js";
import { useTabStore } from "@/store/TabStoreProvider.js";
import { logger } from "@/logger.js";
import { seedImportedSessionDraft } from "@/v4/composer/newTaskDraft.js";
import { dismissToast, toast, updateToast } from "@/components/ui/toast.js";
import { matchesPrimaryShortcut } from "@/lib/keyboardShortcuts.js";
import { isShortcutRecordingActive } from "@/shortcuts/bindings.js";
import { isRendererReloadNavigation } from "@/lib/rendererNavigation.js";
import { useOptionalBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { shouldPublishCompleteWorkspaceSnapshot } from "@/root/rootPlatformWorkspaceSync.js";
import { createShareImportIntent, isShareImportIntentSame, resolveShareImportFailurePresentation, type ShareImportIntent } from "@/root/shareImportIntent.js";
export function useRootPlatformEffects({ initialWorkspaceAbsPath, initialWorkspaceIdentity, initialWorkspacePurpose, initialTaskId, canBootstrapInitialWorkspace = true, addTab, setIsBootstrappingInitialWorkspace, platform, activateTabByPath, startDraftInWorkspace, startNewTaskFromActiveWorkspace, openWorkspace, openWorkspacePath, setWorkspaceActionError, allowOpenWorkspace = true, isDesktop, locale, tabs, activeWorkspacePath, activeWorkspaceIdentity, totalUnreadTaskCount, hasCompletedFullTabRestore = true, intl, isRestoringOAuthSession, }: {
    initialWorkspaceAbsPath?: string;
    initialWorkspaceIdentity?: string;
    initialWorkspacePurpose?: import("@lcode/shared").WorkspacePurpose;
    initialTaskId?: string;
    canBootstrapInitialWorkspace?: boolean;
    addTab: (workspacePath: string, options?: { workspaceIdentity?: string; workspacePurpose?: import("@lcode/shared").WorkspacePurpose; }) => void;
    setIsBootstrappingInitialWorkspace: (value: boolean) => void;
    platform: IPlatformService;
    activateTabByPath: (workspacePath: string, options?: { workspaceIdentity?: string; }) => boolean;
    startDraftInWorkspace: (workspacePath: string, workspaceIdentity?: string) => void;
    startNewTaskFromActiveWorkspace: (source: string) => void;
    openWorkspace: () => void;
    openWorkspacePath: (workspacePath: string) => void;
    setWorkspaceActionError: (message: string | null) => void;
    allowOpenWorkspace?: boolean;
    isDesktop?: boolean;
    locale: ReturnType<typeof import("@/i18n/IntlProvider.js").useLCodeIntl>["locale"];
    tabs: WindowTabState[];
    activeWorkspacePath?: string | null;
    activeWorkspaceIdentity?: string | null;
    reconnectingRemoteWorkspaceKeys?: string[];
    remoteWorkspaceErrorByWorkspaceKey?: Record<string, string>;
    totalUnreadTaskCount: number;
    hasCompletedFullTabRestore?: boolean;
    intl: ReturnType<typeof import("@/i18n/IntlProvider.js").useLCodeIntl>["intl"];
    isRestoringOAuthSession: boolean;
}) {
    const didBootstrapInitialWorkspaceRef = useRef(false);
    const baseServices = useOptionalBaseWorkspaceServices();
    const pendingShareImportRef = useRef<ShareImportIntent | null>(null);
    const [shareImportRevision, setShareImportRevision] = useState(0);
    const activeShareImportRef = useRef<ShareImportIntent | null>(null);
    const importOperationRef = useRef<string | null>(null);
    const lastImportProgressToastRef = useRef<{ phase: string; at: number; } | null>(null);
    const importToastIdRef = useRef<number | null>(null);
    useEffect(() => {
        if (!canBootstrapInitialWorkspace || didBootstrapInitialWorkspaceRef.current) {
            return;
        }
        didBootstrapInitialWorkspaceRef.current = true;
        if (initialWorkspaceAbsPath) {
            addTab(initialWorkspaceAbsPath, initialWorkspaceIdentity || initialWorkspacePurpose
                ? {
                    ...(initialWorkspaceIdentity ? { workspaceIdentity: initialWorkspaceIdentity } : {}),
                    ...(initialWorkspacePurpose ? { workspacePurpose: initialWorkspacePurpose } : {}),
                }
                : undefined);
            if (initialTaskId) {
                useLCodeSessionStore
                    .getState()
                    .setActiveTaskId(initialWorkspaceAbsPath, initialTaskId, initialWorkspaceIdentity);
            }
            else if (!isRendererReloadNavigation()) {
                startDraftInWorkspace(initialWorkspaceAbsPath, initialWorkspaceIdentity);
            }
        }
        setIsBootstrappingInitialWorkspace(false);
    }, [
        addTab,
        canBootstrapInitialWorkspace,
        initialTaskId,
        initialWorkspaceAbsPath,
        initialWorkspaceIdentity,
        initialWorkspacePurpose,
        setIsBootstrappingInitialWorkspace,
        startDraftInWorkspace,
    ]);
    useEffect(() => {
        const disposeFocusTab = platform.onFocusTab((path: string) => {
            logger.info("[Root] onFocusTab:", path);
            if (activateTabByPath(path)) {
                startDraftInWorkspace(path);
            }
        });
        const disposeNewTab = platform.onNewTab(() => {
            logger.info("[Root] onNewTab");
            setWorkspaceActionError(null);
            openWorkspace();
        });
        const disposeNewTask = platform.onNewTask(() => {
            startNewTaskFromActiveWorkspace("onNewTask");
        });
        const disposeOpenWorkspace = platform.onOpenWorkspace(() => {
            logger.info("[Root] onOpenWorkspace");
            openWorkspace();
        });
        const disposeOpenWorkspacePath = platform.onOpenWorkspacePath
            ? platform.onOpenWorkspacePath((path: string) => {
                if (!allowOpenWorkspace) {
                    logger.info("[Root] \u5F53\u524D\u6A21\u5F0F\u4E0D\u652F\u6301\u901A\u8FC7 deep link \u6253\u5F00\u6587\u4EF6\u5939\uFF0C\u5DF2\u5FFD\u7565\u8BF7\u6C42");
                    return;
                }
                logger.info("[Root] onOpenWorkspacePath:", path);
                openWorkspacePath(path);
            })
            : () => { };
        const disposeShareImport = platform.onShareImport
            ? platform.onShareImport((payload) => {
                const current = pendingShareImportRef.current ?? activeShareImportRef.current;
                if (current && isShareImportIntentSame(current, payload)) {
                    logger.info("[Root] \u5FFD\u7565\u91CD\u590D\u7684 share import deep link", { shareCodeLength: payload.shareCode.length, });
                    return;
                }
                const activeTab = tabs.find((tab): tab is Extract<WindowTabState, { kind: "workspace"; }> => tab.kind === "workspace" &&
                    tab.workspacePath === activeWorkspacePath &&
                    (activeWorkspaceIdentity
                        ? tab.workspaceIdentity === activeWorkspaceIdentity
                        : !tab.workspaceIdentity));
                pendingShareImportRef.current = createShareImportIntent(payload.shareCode, undefined, {
                    ...(activeWorkspacePath ? { targetWorkspacePath: activeWorkspacePath } : {}),
                    ...(activeWorkspaceIdentity
                        ? { targetWorkspaceIdentity: activeWorkspaceIdentity }
                        : {}),
                    targetWorkspaceKind: activeTab?.remoteSessionId || activeTab?.remoteTarget ? "remote" : "local",
                });
                setShareImportRevision((revision) => revision + 1);
                logger.info("[Root] \u6536\u5230 share import deep link", { shareCodeLength: payload.shareCode.length, });
            })
            : () => { };
        const disposeNotificationClick = platform.onTaskNotificationClick((taskId: string) => {
            logger.info("[Root] onTaskNotificationClick:", taskId);
            const workspaces = useLCodeSessionStore.getState().workspaces;
            for (const [workspacePath, workspaceState] of Object.entries(workspaces)) {
                const taskMeta = workspaceState.taskListCache?.find((task) => task.taskId === taskId);
                const hasTask = workspaceState.activeTaskId === taskId || Boolean(taskMeta);
                if (hasTask) {
                    const targetWorkspacePath = taskMeta?.workspacePath ?? workspacePath;
                    const targetWorkspaceIdentity = taskMeta?.workspaceIdentity;
                    activateTabByPath(targetWorkspacePath, targetWorkspaceIdentity ? { workspaceIdentity: targetWorkspaceIdentity } : undefined);
                    useLCodeSessionStore
                        .getState()
                        .setActiveTaskId(targetWorkspacePath, taskId, targetWorkspaceIdentity);
                    return;
                }
            }
            logger.warn("[Root] onTaskNotificationClick: task not found in any workspace:", taskId);
        });
        const disposeUpdateCheckResult = platform.onUpdateCheckResult
            ? platform.onUpdateCheckResult((payload) => {
                logger.info("[Root] onUpdateCheckResult:", payload.kind);
                switch (payload.kind) {
                    case "up-to-date":
                        toast(intl.formatMessage({ id: "update.toast.upToDate" }, { version: payload.currentVersion }));
                        return;
                    case "downloading":
                        toast(intl.formatMessage({ id: "update.toast.downloading" }, { version: payload.version }));
                        return;
                    case "available":
                        toast(intl.formatMessage({ id: "update.toast.available" }, { version: payload.version }));
                        return;
                    case "already-downloading":
                        toast(intl.formatMessage({ id: "update.toast.alreadyDownloading" }, { progress: payload.progress }));
                        return;
                    case "ready":
                        toast(intl.formatMessage({ id: "update.toast.ready" }, { version: payload.version }));
                        return;
                    case "dev-skipped":
                        toast(intl.formatMessage({ id: "update.toast.devSkipped" }));
                        return;
                    case "error":
                        toast(intl.formatMessage({ id: "update.toast.error" }, { error: payload.message }));
                        return;
                }
            })
            : () => { };
        return () => {
            disposeFocusTab();
            disposeNewTab();
            disposeNewTask();
            disposeOpenWorkspace();
            disposeOpenWorkspacePath();
            disposeShareImport();
            disposeNotificationClick();
            disposeUpdateCheckResult();
        };
    }, [activeWorkspaceIdentity, activeWorkspacePath, platform, tabs]);
    useEffect(() => {
        const pending = pendingShareImportRef.current;
        if (!pending || !baseServices || activeShareImportRef.current || importOperationRef.current) {
            return;
        }
        if (isRestoringOAuthSession) {
            return;
        }
        pending.status = "importing";
        pendingShareImportRef.current = null;
        activeShareImportRef.current = pending;
        if (importToastIdRef.current !== null) {
            dismissToast(importToastIdRef.current);
            importToastIdRef.current = null;
        }
        const operationId = `share-import-${globalThis.crypto?.randomUUID?.() ?? Date.now()}`;
        importOperationRef.current = operationId;
        lastImportProgressToastRef.current = null;
        const progressEvent = baseServices.conversationShareService.onDynamicImportProgress(operationId);
        const disposeProgress = progressEvent((progress) => {
            const now = Date.now();
            const last = lastImportProgressToastRef.current;
            if (last &&
                last.phase === progress.phase &&
                now - last.at < 800 &&
                progress.phase !== "complete") {
                return;
            }
            if (progress.phase === "complete") {
                return;
            }
            lastImportProgressToastRef.current = { phase: progress.phase, at: now };
            const label = progress.phase === "downloading"
                ? intl.formatMessage({ id: "conversationShare.import.downloading" }, { completed: progress.completedArtifacts, total: progress.totalArtifacts })
                : progress.phase === "installing"
                    ? intl.formatMessage({ id: "conversationShare.import.installing" })
                    : intl.formatMessage({ id: "conversationShare.import.committing" });
            if (importToastIdRef.current === null) {
                importToastIdRef.current = toast(label, { durationMs: 0, variant: "info" });
            }
            else {
                updateToast(importToastIdRef.current, {
                    message: label,
                    durationMs: 0,
                    variant: "info",
                    actionLabel: undefined,
                    onAction: undefined,
                    dismissible: false,
                });
            }
        });
        void baseServices.conversationShareService
            .importShare({
            shareCode: pending.shareCode,
            clientRequestId: pending.clientRequestId,
            ...(pending.targetWorkspacePath
                ? { targetWorkspacePath: pending.targetWorkspacePath }
                : {}),
            ...(pending.targetWorkspaceIdentity
                ? { targetWorkspaceIdentity: pending.targetWorkspaceIdentity }
                : {}),
            ...(pending.targetWorkspaceKind
                ? { targetWorkspaceKind: pending.targetWorkspaceKind }
                : {}),
            locale,
        }, operationId)
            .then((result) => {
            pending.status = "complete";
            seedImportedSessionDraft(result);
            const activated = activateTabByPath(result.workspacePath, result.workspaceIdentity ? { workspaceIdentity: result.workspaceIdentity } : undefined);
            if (!activated) {
                addTab(result.workspacePath, {
                    ...(result.workspaceIdentity ? { workspaceIdentity: result.workspaceIdentity } : {}),
                    workspacePurpose: "conversation",
                });
            }
            const sessionStore = useLCodeSessionStore.getState();
            sessionStore.setActiveTaskId(result.workspacePath, result.sessionId, result.workspaceIdentity);
            sessionStore.requestTimelineBottom(result.workspacePath, result.sessionId, result.workspaceIdentity);
            const resultMessage = result.fallbackReason
                ? intl.formatMessage({
                    id: result.fallbackReason === "remote_workspace"
                        ? "conversationShare.import.fallbackRemoteWorkspace"
                        : "conversationShare.import.fallbackDefaultWorkspace",
                }, { title: result.title, workspacePath: result.workspacePath })
                : intl.formatMessage({ id: "conversationShare.import.source" }, { title: result.title });
            const resultToastOptions = {
                durationMs: result.fallbackReason ? 7000 : 3000,
                variant: result.fallbackReason ? ("info" as const) : ("default" as const),
                actionLabel: undefined,
                onAction: undefined,
                dismissible: false,
            };
            if (importToastIdRef.current === null) {
                importToastIdRef.current = toast(resultMessage, resultToastOptions);
            }
            else {
                updateToast(importToastIdRef.current, { message: resultMessage, ...resultToastOptions });
            }
        })
            .catch((error) => {
            pending.status = "failed";
            const record = error && typeof error === "object" ? (error as Record<string, unknown>) : {};
            const kind = typeof record.kind === "string" ? record.kind : "unknown";
            const reasonCode = typeof record.reasonCode === "string" ? record.reasonCode : undefined;
            const firstIssue = Array.isArray(record.issues) ? record.issues[0] : undefined;
            const firstIssueRecord = firstIssue && typeof firstIssue === "object" && !Array.isArray(firstIssue)
                ? (firstIssue as Record<string, unknown>)
                : undefined;
            const artifactDisplayName = typeof firstIssueRecord?.artifactDisplayName === "string"
                ? firstIssueRecord.artifactDisplayName
                : undefined;
            logger.warn("[Root] share import failed", {
                operationId,
                clientRequestId: pending.clientRequestId,
                kind,
                ...(reasonCode ? { reasonCode } : {}),
                ...(typeof record.issueCount === "number" ? { issueCount: record.issueCount } : {}),
            });
            const failurePresentation = resolveShareImportFailurePresentation(kind);
            const retryImport = () => {
                pending.status = "received";
                pendingShareImportRef.current = pending;
                setShareImportRevision((revision) => revision + 1);
            };
            const detailedMessageId = artifactDisplayName && kind === "invalid_contract"
                ? "conversationShare.import.integrityFailedWithArtifact"
                : artifactDisplayName && kind === "network"
                    ? "conversationShare.import.failedWithArtifact"
                    : failurePresentation.messageId;
            const failureMessage = intl.formatMessage({ id: detailedMessageId }, artifactDisplayName ? { artifactDisplayName } : undefined);
            const failureToastOptions = {
                durationMs: 7000,
                ...(failurePresentation.retryable
                    ? {
                        actionLabel: intl.formatMessage({ id: "conversationShare.import.retry" }),
                        onAction: retryImport,
                    }
                    : {}),
                dismissible: true,
                variant: "default" as const,
            };
            if (importToastIdRef.current === null) {
                importToastIdRef.current = toast(failureMessage, failureToastOptions);
            }
            else {
                updateToast(importToastIdRef.current, { message: failureMessage, ...failureToastOptions, });
            }
        })
            .finally(() => {
            disposeProgress.dispose();
            activeShareImportRef.current = null;
            importOperationRef.current = null;
            setShareImportRevision((revision) => revision + 1);
        });
    }, [
        activateTabByPath,
        addTab,
        baseServices,
        intl,
        isRestoringOAuthSession,
        locale,
        shareImportRevision,
    ]);
    useEffect(() => {
        if (!isDesktop || !shouldPublishCompleteWorkspaceSnapshot(hasCompletedFullTabRestore)) {
            return;
        }
        const paths = tabs
            .filter(isWorkspaceTab)
            .filter((tab) => !tab.remoteSessionId && !tab.workspaceIdentity && !tab.remoteTarget)
            .map((tab) => tab.workspacePath);
        platform.syncWindowTabs(paths);
    }, [hasCompletedFullTabRestore, isDesktop, platform, tabs]);
    useEffect(() => {
        if (isDesktop) {
            return;
        }
        function handleWindowKeydown(event: KeyboardEvent) {
            if (isShortcutRecordingActive()) {
                return;
            }
            const isNewTaskShortcut = matchesPrimaryShortcut(event, "n");
            const isOpenWorkspaceShortcut = matchesPrimaryShortcut(event, "o");
            if (!isNewTaskShortcut && !isOpenWorkspaceShortcut) {
                return;
            }
            event.preventDefault();
            if (isOpenWorkspaceShortcut) {
                openWorkspace();
                return;
            }
            startNewTaskFromActiveWorkspace("web CmdOrCtrl+N");
        }
        window.addEventListener("keydown", handleWindowKeydown, true);
        return () => {
            window.removeEventListener("keydown", handleWindowKeydown, true);
        };
    }, [isDesktop, openWorkspace, startNewTaskFromActiveWorkspace]);
    useEffect(() => {
        if (!isDesktop) {
            return;
        }
        let disposed = false;
        platform.setApplicationLocale(locale).catch((error) => {
            if (disposed) {
                return;
            }
            logger.error("[Root] \u540C\u6B65\u5E94\u7528\u83DC\u5355\u8BED\u8A00\u5931\u8D25", { locale, error });
        });
        return () => {
            disposed = true;
        };
    }, [isDesktop, locale, platform]);
    useEffect(() => {
        platform.syncWindowUnreadCount(totalUnreadTaskCount);
    }, [platform, totalUnreadTaskCount]);
    const activeTabId = useTabStore((state: TabStoreState) => state.activeTabId);
    const activeTabCandidate = useTabStore((state: TabStoreState) => state.tabs.find((tab: WindowTabState) => tab.id === state.activeTabId));
    const activeTab = activeTabCandidate && isWorkspaceTab(activeTabCandidate) ? activeTabCandidate : undefined;
    const lastSyncedSessionIdRef = useRef<string | null | undefined>(undefined);
    useEffect(() => {
        if (!isDesktop)
            return;
        const workspacePath = activeTab?.workspacePath;
        const workspaceIdentity = activeTab?.workspaceIdentity;
        const syncActiveSession = (): void => {
            const nextSessionId = workspacePath
                ? (useLCodeSessionStore.getState().getWorkspaceState(workspacePath, workspaceIdentity)
                    .activeTaskId ?? null)
                : null;
            if (nextSessionId === lastSyncedSessionIdRef.current)
                return;
            lastSyncedSessionIdRef.current = nextSessionId;
            platform.syncActiveTaskSession(nextSessionId);
        };
        syncActiveSession();
        return useLCodeSessionStore.subscribe(syncActiveSession);
    }, [activeTab, activeTabId, isDesktop, platform]);
}
