import { useCallback } from "react";
import { useBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { canGoBack as navCanGoBack, canGoForward as navCanGoForward, isAutomationsNavEntry, isPluginStoreNavEntry, type AutomationsNavigationTab } from "@/lib/taskNavigationHistory.js";
import { shouldBlockTaskSelectionDuringModelRestart } from "@/lib/taskSwitchGuard.js";
import { logger } from "@/logger.js";
import { toast } from "@/components/ui/toast.js";
import { getVisibleTaskMetas, useLCodeSessionStore } from "@/store/lcodeSessionStore.js";
import { buildTaskEntityKey, buildTaskWorkspaceKey } from "@/lib/taskQueryCache.js";
import { markTaskQueryCacheScopesStale, reconcileTaskQueryCacheUnread, rollbackTaskQueryCacheUnread, setTaskQueryCacheUnreadOverlay, useTaskQueryCacheStore } from "@/store/taskQueryCacheStore.js";
import { taskNavigationTargetExists } from "@/lib/taskNavigationTarget.js";
import { getRemoteWorkspaceSession } from "@/store/remoteWorkspaceSessionStore.js";
import { useTabStoreApi } from "@/store/TabStoreProvider.js";
import { isWorkspaceTab } from "@/store/tabStore.js";
import { bumpTaskListMembershipVersion } from "@/v4/taskListMembershipVersion.js";
export interface AutomationsNavigationTarget {
    workspacePath: string;
    workspaceIdentity?: string;
    automationId?: string;
    automationTab?: AutomationsNavigationTab;
}
export function useWorkspaceTaskNavigation({ intl, workspaceAbsPath, workspaceIdentity, activateTabByPath, onNavigateToTask, onNavigateToAutomations, onNavigateToPluginStore, }: {
    intl: { formatMessage: (descriptor: { id: string; }) => string; };
    workspaceAbsPath: string;
    workspaceIdentity?: string;
    activateTabByPath: (workspacePath: string, options?: { workspaceIdentity?: string; }) => boolean;
    onNavigateToTask?: () => void;
    onNavigateToAutomations?: (target: AutomationsNavigationTarget) => void;
    onNavigateToPluginStore?: (target: Omit<AutomationsNavigationTarget, "automationId">) => void;
}) {
    const baseServices = useBaseWorkspaceServices();
    const tabStoreApi = useTabStoreApi();
    const setActiveTaskId = useLCodeSessionStore((s) => s.setActiveTaskId);
    const taskNavHistory = useLCodeSessionStore((s) => s.taskNavHistory);
    const taskNavPushAutomations = useLCodeSessionStore((s) => s.taskNavPushAutomations);
    const taskNavPushPluginStore = useLCodeSessionStore((s) => s.taskNavPushPluginStore);
    const taskNavGoBack = useLCodeSessionStore((s) => s.taskNavGoBack);
    const taskNavGoForward = useLCodeSessionStore((s) => s.taskNavGoForward);
    const removeTaskFromNavHistory = useLCodeSessionStore((s) => s.removeTaskFromNavHistory);
    const handleSelectTask = useCallback((targetWorkspacePath: string, taskId: string, targetWorkspaceIdentityHint?: string, selectedRowUnreadAt?: number) => {
        const targetWorkspaceState = useLCodeSessionStore
            .getState()
            .getWorkspaceState(targetWorkspacePath, targetWorkspaceIdentityHint);
        if (shouldBlockTaskSelectionDuringModelRestart(targetWorkspaceState.modelSwitchPending, targetWorkspaceState.modelSwitchStage)) {
            logger.info(`[App] 模型运行时重建中，忽略 task 切换 workspace=${targetWorkspacePath} taskId=${taskId} stage=${targetWorkspaceState.modelSwitchStage}`);
            toast(intl.formatMessage({ id: "taskList.switchBlockedByModelRestart" }));
            return;
        }
        activateTabByPath(targetWorkspacePath, targetWorkspaceIdentityHint
            ? { workspaceIdentity: targetWorkspaceIdentityHint }
            : undefined);
        const activeTab = tabStoreApi
            .getState()
            .tabs.find((tab) => tab.id === tabStoreApi.getState().activeTabId);
        const targetWorkspaceKey = buildTaskWorkspaceKey(targetWorkspacePath, targetWorkspaceIdentityHint);
        const activeWorkspaceTabMatchesTarget = Boolean(activeTab &&
            isWorkspaceTab(activeTab) &&
            buildTaskWorkspaceKey(activeTab.workspacePath, activeTab.workspaceIdentity) ===
                targetWorkspaceKey);
        const resolvedRemoteSessionId = activeTab && isWorkspaceTab(activeTab) && activeWorkspaceTabMatchesTarget
            ? activeTab.remoteSessionId
            : undefined;
        const targetWorkspaceIdentity = activeTab && isWorkspaceTab(activeTab) && activeWorkspaceTabMatchesTarget
            ? (activeTab.workspaceIdentity ?? targetWorkspaceIdentityHint)
            : targetWorkspaceIdentityHint;
        const targetTask = {
            taskId,
            workspacePath: targetWorkspacePath,
            ...(targetWorkspaceIdentity ? { workspaceIdentity: targetWorkspaceIdentity } : {}),
        };
        const taskEntityKey = buildTaskEntityKey(targetTask);
        const cachedTaskMeta = useTaskQueryCacheStore.getState().taskMetaByEntityKey[taskEntityKey];
        const previousUnreadAt = cachedTaskMeta?.unreadAt;
        const expectedUnreadAt = typeof selectedRowUnreadAt === "number" ? selectedRowUnreadAt : previousUnreadAt;
        const shouldClearUnread = typeof expectedUnreadAt === "number";
        const isRemoteWorkspace = Boolean(targetWorkspaceIdentity ||
            (activeTab &&
                isWorkspaceTab(activeTab) &&
                activeWorkspaceTabMatchesTarget &&
                (activeTab.remoteSessionId || activeTab.remoteTarget)));
        if (shouldClearUnread) {
            setTaskQueryCacheUnreadOverlay(targetTask, undefined);
            const targetServices = resolvedRemoteSessionId
                ? (getRemoteWorkspaceSession(resolvedRemoteSessionId)?.services ?? null)
                : isRemoteWorkspace
                    ? null
                    : baseServices;
            if (!targetServices) {
                rollbackTaskQueryCacheUnread(targetTask, previousUnreadAt);
                logger.warn(`[App] 选择 task 时跳过未读持久化，远程 workspace 未连接 workspace=${targetWorkspacePath} taskId=${taskId}`);
            }
            else {
                void targetServices.lcodeTaskService
                    .setTaskUnread({ ...targetTask, unread: false, expectedUnreadAt, })
                    .then((meta) => {
                    reconcileTaskQueryCacheUnread(targetTask, meta.unreadAt);
                    bumpTaskListMembershipVersion();
                })
                    .catch((error: unknown) => {
                    rollbackTaskQueryCacheUnread(targetTask, previousUnreadAt);
                    markTaskQueryCacheScopesStale([targetTask]);
                    bumpTaskListMembershipVersion();
                    logger.warn(`[App] 选择 task 时清除未读状态失败 workspace=${targetWorkspacePath} taskId=${taskId}:`, error instanceof Error ? error.message : String(error));
                });
            }
        }
        setActiveTaskId(targetWorkspacePath, taskId, targetWorkspaceIdentity);
        onNavigateToTask?.();
    }, [activateTabByPath, intl, onNavigateToTask, baseServices, tabStoreApi, setActiveTaskId]);
    const handleOpenAutomations = useCallback((automationId?: string, automationTab?: AutomationsNavigationTab) => {
        const normalizedAutomationId = automationId?.trim() || undefined;
        taskNavPushAutomations(workspaceAbsPath, workspaceIdentity, normalizedAutomationId, automationTab);
        onNavigateToAutomations?.({
            workspacePath: workspaceAbsPath,
            ...(workspaceIdentity ? { workspaceIdentity } : {}),
            ...(normalizedAutomationId ? { automationId: normalizedAutomationId } : {}),
            ...(automationTab ? { automationTab } : {}),
        });
    }, [onNavigateToAutomations, taskNavPushAutomations, workspaceAbsPath, workspaceIdentity]);
    const handleOpenPluginStore = useCallback(() => {
        taskNavPushPluginStore(workspaceAbsPath, workspaceIdentity);
        onNavigateToPluginStore?.({ workspacePath: workspaceAbsPath, workspaceIdentity });
    }, [onNavigateToPluginStore, taskNavPushPluginStore, workspaceAbsPath, workspaceIdentity]);
    const handleTaskNavBack = useCallback(() => {
        const currentWorkspaceState = useLCodeSessionStore
            .getState()
            .getWorkspaceState(workspaceAbsPath);
        if (shouldBlockTaskSelectionDuringModelRestart(currentWorkspaceState.modelSwitchPending, currentWorkspaceState.modelSwitchStage)) {
            logger.info("[App] \u6A21\u578B\u8FD0\u884C\u65F6\u91CD\u5EFA\u4E2D\uFF0C\u5FFD\u7565\u4EFB\u52A1\u540E\u9000\u5BFC\u822A workspace=" +
                workspaceAbsPath +
                " stage=" +
                currentWorkspaceState.modelSwitchStage);
            toast(intl.formatMessage({ id: "taskList.switchBlockedByModelRestart" }));
            return;
        }
        let entry = taskNavGoBack();
        const taskMetaByEntityKey = useTaskQueryCacheStore.getState().taskMetaByEntityKey;
        while (entry) {
            const currentEntry = entry;
            if (isAutomationsNavEntry(currentEntry)) {
                activateTabByPath(currentEntry.workspacePath, currentEntry.workspaceIdentity
                    ? { workspaceIdentity: currentEntry.workspaceIdentity }
                    : undefined);
                onNavigateToAutomations?.({
                    workspacePath: currentEntry.workspacePath,
                    ...(currentEntry.workspaceIdentity
                        ? { workspaceIdentity: currentEntry.workspaceIdentity }
                        : {}),
                    ...(currentEntry.automationId ? { automationId: currentEntry.automationId } : {}),
                    ...(currentEntry.automationTab ? { automationTab: currentEntry.automationTab } : {}),
                });
                return;
            }
            if (isPluginStoreNavEntry(currentEntry)) {
                activateTabByPath(currentEntry.workspacePath, currentEntry.workspaceIdentity
                    ? { workspaceIdentity: currentEntry.workspaceIdentity }
                    : undefined);
                onNavigateToPluginStore?.(currentEntry);
                return;
            }
            const navWorkspaceState = useLCodeSessionStore
                .getState()
                .getWorkspaceState(currentEntry.workspacePath, currentEntry.workspaceIdentity);
            const exists = taskNavigationTargetExists({ entry: currentEntry, visibleTasks: getVisibleTaskMetas(navWorkspaceState), taskMetaByEntityKey, });
            if (exists) {
                handleSelectTask(currentEntry.workspacePath, currentEntry.taskId, currentEntry.workspaceIdentity);
                return;
            }
            removeTaskFromNavHistory(currentEntry.taskId);
            entry = taskNavGoBack();
        }
        toast(intl.formatMessage({ id: "taskNav.noMoreBack" }));
    }, [
        activateTabByPath,
        handleSelectTask,
        intl,
        onNavigateToAutomations,
        onNavigateToPluginStore,
        removeTaskFromNavHistory,
        taskNavGoBack,
        workspaceAbsPath,
    ]);
    const handleTaskNavForward = useCallback(() => {
        const currentWorkspaceState = useLCodeSessionStore
            .getState()
            .getWorkspaceState(workspaceAbsPath);
        if (shouldBlockTaskSelectionDuringModelRestart(currentWorkspaceState.modelSwitchPending, currentWorkspaceState.modelSwitchStage)) {
            logger.info("[App] \u6A21\u578B\u8FD0\u884C\u65F6\u91CD\u5EFA\u4E2D\uFF0C\u5FFD\u7565\u4EFB\u52A1\u524D\u8FDB\u5BFC\u822A workspace=" +
                workspaceAbsPath +
                " stage=" +
                currentWorkspaceState.modelSwitchStage);
            toast(intl.formatMessage({ id: "taskList.switchBlockedByModelRestart" }));
            return;
        }
        let entry = taskNavGoForward();
        const taskMetaByEntityKey = useTaskQueryCacheStore.getState().taskMetaByEntityKey;
        while (entry) {
            const currentEntry = entry;
            if (isAutomationsNavEntry(currentEntry)) {
                activateTabByPath(currentEntry.workspacePath, currentEntry.workspaceIdentity
                    ? { workspaceIdentity: currentEntry.workspaceIdentity }
                    : undefined);
                onNavigateToAutomations?.({
                    workspacePath: currentEntry.workspacePath,
                    ...(currentEntry.workspaceIdentity
                        ? { workspaceIdentity: currentEntry.workspaceIdentity }
                        : {}),
                    ...(currentEntry.automationId ? { automationId: currentEntry.automationId } : {}),
                    ...(currentEntry.automationTab ? { automationTab: currentEntry.automationTab } : {}),
                });
                return;
            }
            if (isPluginStoreNavEntry(currentEntry)) {
                activateTabByPath(currentEntry.workspacePath, currentEntry.workspaceIdentity
                    ? { workspaceIdentity: currentEntry.workspaceIdentity }
                    : undefined);
                onNavigateToPluginStore?.(currentEntry);
                return;
            }
            const navWorkspaceState = useLCodeSessionStore
                .getState()
                .getWorkspaceState(currentEntry.workspacePath, currentEntry.workspaceIdentity);
            const exists = taskNavigationTargetExists({ entry: currentEntry, visibleTasks: getVisibleTaskMetas(navWorkspaceState), taskMetaByEntityKey, });
            if (exists) {
                handleSelectTask(currentEntry.workspacePath, currentEntry.taskId, currentEntry.workspaceIdentity);
                return;
            }
            removeTaskFromNavHistory(currentEntry.taskId);
            entry = taskNavGoForward();
        }
        toast(intl.formatMessage({ id: "taskNav.noMoreForward" }));
    }, [
        activateTabByPath,
        handleSelectTask,
        intl,
        onNavigateToAutomations,
        onNavigateToPluginStore,
        removeTaskFromNavHistory,
        taskNavGoForward,
        workspaceAbsPath,
    ]);
    const canGoBack = navCanGoBack(taskNavHistory);
    const canGoForward = navCanGoForward(taskNavHistory);
    const currentWorkspaceState = useLCodeSessionStore.getState().getWorkspaceState(workspaceAbsPath);
    const isTaskSwitchLockedByModelRestart = shouldBlockTaskSelectionDuringModelRestart(currentWorkspaceState.modelSwitchPending, currentWorkspaceState.modelSwitchStage);
    const canTaskNavBack = canGoBack && !isTaskSwitchLockedByModelRestart;
    const canTaskNavForward = canGoForward && !isTaskSwitchLockedByModelRestart;
    return {
        handleSelectTask,
        handleOpenAutomations,
        handleOpenPluginStore,
        handleTaskNavBack,
        handleTaskNavForward,
        canGoBack,
        canGoForward,
        canTaskNavBack,
        canTaskNavForward,
    };
}
