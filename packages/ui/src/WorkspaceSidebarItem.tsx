import { memo, useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { CheckIcon, CircleAlert, Cloud, CopyIcon, Ellipsis, Folder, FolderOpen, GitBranchIcon, House, InfoIcon, ListTree, LoaderCircle, RefreshCwIcon, MessageCirclePlus, XIcon } from "lucide-react";
import type { useSortable } from "@dnd-kit/sortable";
import { BorderBeam } from "border-beam";
import { STATUS_DOT } from "@/components/workflow-graph/run-status-presentation.js";
import { Button, buttonVariants } from "@/components/ui/button.js";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible.js";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu.js";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip.js";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { buildWorkspaceSessionKey, formatRemoteWorkspaceDisplayLabel } from "@/lib/remoteWorkspaceHistory.js";
import { TaskList } from "@/TaskList.js";
import { selectWorkspaceLCodeState, useLCodeSessionStore } from "@/store/lcodeSessionStore.js";
import type { WorkspaceTabState } from "@/store/tabStore.js";
import type { RemoteConnectionLogEntry } from "@/hooks/useRemoteConnectionLogs.js";
import { ReconnectingRemoteWorkspaceLogTooltip } from "@/WorkspaceSidebar/ReconnectingRemoteWorkspaceLogTooltip.js";
import { cn } from "@/components/lib/utils.js";
import { TID_WORKSPACE_CLOSE, TID_WORKSPACE_FILE_TREE_BUTTON, TID_WORKSPACE_ITEM, testId } from "@lcode/shared";
import type { LCodeTaskMeta } from "@lcode/shared";
import { useBaseWorkspaceServices, useWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { applyTaskQueryCacheMutation, invalidateTaskQueryCacheByScopes } from "@/store/taskQueryCacheStore.js";
import { useRemotePinnedTaskStore } from "@/store/remotePinnedTaskStore.js";
import { useRemoteTimelineTaskStore } from "@/store/remoteTimelineTaskStore.js";
import { logger } from "@/logger.js";
import { RemoteSyncDialogs, RemoteSyncMenuItems, shouldShowRemoteSyncActions } from "@/settings/RemoteSyncActions.js";
import { invalidateDeferredDraftSessionForSkillChange } from "@/lib/lcodeDraftSkillInvalidation.js";
import { refreshSharedSkillStoreForWorkspace } from "@/lib/skillStoreRefresh.js";
import { refreshWorkspacePluginCapabilitiesAfterRemoteSync } from "@/lib/remotePluginSyncRefresh.js";
import { useMcpStore } from "@/store/mcpStore.js";
import { TaskRowActionButton } from "@/workspace-grouped-tasks/task-row-action-button.js";
import { releaseWorkspaceRuntimeAfterProjectRemoval } from "@/lib/workspaceRuntimeRelease.js";
import { hasRunningWorkspaceChat, scanWindowsReservedDeviceNameFiles } from "@/lib/workspaceRemovalSafety.js";
import { useConfirmDialog } from "@/hooks/useConfirmDialog.js";
import { toast } from "@/components/ui/toast.js";
import { ServiceProvider } from "@/hooks/useServices.js";
import { ProjectWorktreeManagementDialog } from "@/worktree/ProjectWorktreeManagementDialog.js";
export type SortableBindings = Pick<ReturnType<typeof useSortable>, "attributes" | "listeners">;
const EMPTY_PINNED_TASKS: LCodeTaskMeta[] = [];
function isHomeWorkspacePath(path: string): boolean {
    const normalizedPath = path.replace(/\\/g, "/").replace(/\/+$/, "");
    return /^(\/Users\/[^/]+|\/home\/[^/]+|[A-Za-z]:\/Users\/[^/]+)$/.test(normalizedPath);
}
type SshRemoteTarget = Extract<NonNullable<WorkspaceTabState["remoteTarget"]>, { kind: "ssh"; }>;
interface SshWorkspaceTooltipDetails { alias: string | null; hostLabel: string; workspacePath: string; }
function formatSshRemoteHostLabel(target: SshRemoteTarget): string {
    const username = target.username.trim();
    const host = target.host.trim();
    const port = target.port ?? 22;
    return `${username}@${host}:${port}`;
}
function getSshWorkspaceTooltipDetails(tab: WorkspaceTabState): SshWorkspaceTooltipDetails | null {
    if (tab.remoteTarget?.kind !== "ssh") {
        return null;
    }
    return {
        alias: tab.remoteTarget.sshConfigAlias?.trim() || null,
        hostLabel: formatSshRemoteHostLabel(tab.remoteTarget),
        workspacePath: tab.workspacePath,
    };
}
export const WorkspaceSidebarItem = memo(function WorkspaceSidebarItem({ tab, isActiveWorkspace, isExpanded, closeTab, onRemoveLocalProject, toggleWorkspaceExpanded, onSelectTask, onStartDraftInWorkspace, taskItems, taskListLoading, taskListHasMore, taskListHasUnread = false, taskListLiveWorkflowCount = 0, onShowMoreTasks, reconnectingRemoteWorkspaceKeys, remoteWorkspaceErrorByWorkspaceKey, reconnectingRemoteWorkspaceLogsByWorkspaceKey, onReconnectRemoteWorkspace, onOpenFileTree, itemRef, itemStyle, sortableBindings, isDragging = false, }: {
    tab: WorkspaceTabState;
    isActiveWorkspace: boolean;
    isExpanded: boolean;
    activateTab: (tabId: string) => void;
    closeTab: (tabId: string) => void;
    onRemoveLocalProject?: (request: import("@lcode/shared").LocalProjectRemoveRequest) => Promise<void>;
    toggleWorkspaceExpanded: (workspacePath: string) => void;
    onSelectTask: (targetWorkspacePath: string, taskId: string, targetWorkspaceIdentity?: string) => void;
    onStartDraftInWorkspace: (targetWorkspacePath: string, targetWorkspaceIdentity?: string) => void;
    taskItems: LCodeTaskMeta[];
    taskListLoading: boolean;
    taskListHasMore: boolean;
    taskListHasUnread?: boolean;
    taskListLiveWorkflowCount?: number;
    onShowMoreTasks: () => void;
    reconnectingRemoteWorkspaceKeys: string[];
    remoteWorkspaceErrorByWorkspaceKey: Record<string, string>;
    reconnectingRemoteWorkspaceLogsByWorkspaceKey: Record<string, RemoteConnectionLogEntry[]>;
    onReconnectRemoteWorkspace: (workspaceKey: string) => Promise<void>;
    onOpenFileTree?: (target: { workspacePath: string; workspaceName: string; workspaceIdentity?: string; workspaceRemoteSessionId?: string; }) => void;
    itemRef?: (node: HTMLLIElement | null) => void;
    itemStyle?: CSSProperties;
    sortableBindings?: SortableBindings;
    isDragging?: boolean;
}) {
    const { intl } = useLCodeIntl();
    const workspaceLCodeState = useLCodeSessionStore((state) => selectWorkspaceLCodeState(state, tab.workspacePath, tab.workspaceIdentity));
    const activeTaskId = workspaceLCodeState.activeTaskId;
    const removeTaskState = useLCodeSessionStore((state) => state.removeTaskState);
    const upsertOptimisticTaskListItem = useLCodeSessionStore((state) => state.upsertOptimisticTaskListItem);
    const removeOptimisticTaskListItem = useLCodeSessionStore((state) => state.removeOptimisticTaskListItem);
    const setTaskUnreadIndicator = useLCodeSessionStore((state) => state.setTaskUnreadIndicator);
    const services = useWorkspaceServices(tab.workspacePath, tab.remoteSessionId, tab.workspaceIdentity, tab.remoteTarget);
    const confirmDialog = useConfirmDialog();
    const baseServices = useBaseWorkspaceServices();
    const lcodeTaskService = services.lcodeTaskService;
    const taskItemsRef = useRef(taskItems);
    taskItemsRef.current = taskItems;
    const workspaceLCodeStateRef = useRef(workspaceLCodeState);
    workspaceLCodeStateRef.current = workspaceLCodeState;
    const findCurrentTaskItem = useCallback((taskId: string) => {
        return taskItemsRef.current.find((task) => task.taskId === taskId) ?? null;
    }, []);
    const isHomeWorkspace = isHomeWorkspacePath(tab.workspacePath);
    const readOnlyReason = tab.availability === "unavailable-local-directory"
        ? intl.formatMessage({ id: "workspaceSidebar.unavailableLocalDirectory" })
        : undefined;
    const remoteWorkspaceKey = buildWorkspaceSessionKey(tab);
    const isRemoteWorkspace = Boolean(tab.remoteSessionId || tab.remoteTarget || tab.workspaceIdentity);
    const isDisconnectedRemoteWorkspace = Boolean(isRemoteWorkspace && !tab.remoteSessionId);
    const isReconnectPending = Boolean(isDisconnectedRemoteWorkspace && reconnectingRemoteWorkspaceKeys.includes(remoteWorkspaceKey));
    const remoteWorkspaceError = remoteWorkspaceErrorByWorkspaceKey[remoteWorkspaceKey];
    const workspaceSidebarLabel = formatRemoteWorkspaceDisplayLabel(tab.label, tab.remoteTarget);
    const sshWorkspaceTooltipDetails = getSshWorkspaceTooltipDetails(tab);
    const reconnectRuntimeLogs = reconnectingRemoteWorkspaceLogsByWorkspaceKey[remoteWorkspaceKey] ?? [];
    const showRemoteConnectionErrorNotice = Boolean(isDisconnectedRemoteWorkspace && !isReconnectPending && remoteWorkspaceError?.trim());
    const showReconnectAction = Boolean(isDisconnectedRemoteWorkspace);
    const showFileTreeAction = Boolean(onOpenFileTree && !isDisconnectedRemoteWorkspace);
    const showRemoteSkillSyncAction = shouldShowRemoteSyncActions({
        remoteSessionId: tab.remoteSessionId,
        remoteTarget: tab.remoteTarget,
        clientMode: "desktop-continuous" as const,
        hasLocalSourceService: Boolean(baseServices.skillSyncService),
    });
    const shouldShowRemoteConnectingBorderBeam = isReconnectPending;
    const [isRemoteErrorCopied, setIsRemoteErrorCopied] = useState(false);
    const [remoteSkillSyncOpen, setRemoteSkillSyncOpen] = useState(false);
    const [projectWorktreesOpen, setProjectWorktreesOpen] = useState(false);
    const showProjectWorktrees = tab.workspacePurpose !== "conversation" &&
        Boolean(services.worktreeService) &&
        !isDisconnectedRemoteWorkspace;
    const [remoteMcpSyncOpen, setRemoteMcpSyncOpen] = useState(false);
    const [remotePluginSyncOpen, setRemotePluginSyncOpen] = useState(false);
    const [workspaceRowHovered, setWorkspaceRowHovered] = useState(false);
    const [workspaceRowFocusWithin, setWorkspaceRowFocusWithin] = useState(false);
    const [workspaceActionMenuOpen, setWorkspaceActionMenuOpen] = useState(false);
    const [isHoverNone] = useState(() => typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(hover: none)").matches);
    const shouldMountWorkspaceRowActions = workspaceRowHovered || workspaceRowFocusWithin || workspaceActionMenuOpen || isHoverNone;
    const remoteErrorCopyResetRef = useRef<number | null>(null);
    useEffect(() => {
        return () => {
            if (remoteErrorCopyResetRef.current !== null) {
                window.clearTimeout(remoteErrorCopyResetRef.current);
            }
        };
    }, []);
    const handleWorkspaceOpenChange = useCallback((nextOpen: boolean) => {
        if (isDisconnectedRemoteWorkspace) {
            return;
        }
        if (nextOpen) {
            if (!isExpanded) {
                onStartDraftInWorkspace(tab.workspacePath, tab.workspaceIdentity);
            }
        }
        else if (isExpanded) {
            toggleWorkspaceExpanded(tab.workspacePath);
        }
    }, [
        isDisconnectedRemoteWorkspace,
        isExpanded,
        onStartDraftInWorkspace,
        tab.workspaceIdentity,
        tab.workspacePath,
        toggleWorkspaceExpanded,
    ]);
    const handleSelectTask = useCallback((taskId: string) => {
        onSelectTask(tab.workspacePath, taskId, tab.workspaceIdentity);
    }, [onSelectTask, tab.workspaceIdentity, tab.workspacePath]);
    const handleActionMouseDown = useCallback((event: MouseEvent<HTMLElement>) => {
        event.preventDefault();
        event.stopPropagation();
    }, []);
    const handleActionMenuClick = useCallback((event: MouseEvent<HTMLElement>) => {
        event.stopPropagation();
    }, []);
    const handleCreateThreadClick = useCallback((event: MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        event.stopPropagation();
        if (readOnlyReason) {
            return;
        }
        onStartDraftInWorkspace(tab.workspacePath, tab.workspaceIdentity);
    }, [onStartDraftInWorkspace, readOnlyReason, tab.workspaceIdentity, tab.workspacePath]);
    const handleRemoveWorkspace = useCallback(async () => {
        const workspaceKey = tab.workspaceIdentity?.trim() || tab.workspacePath;
        logger.debug("[WorkspaceSidebarItem] \u79FB\u9664 workspace", { isExpanded, workspaceKey, });
        if (hasRunningWorkspaceChat({ workspaceState: workspaceLCodeStateRef.current, taskItems: taskItemsRef.current, })) {
            const confirmed = await confirmDialog({
                title: intl.formatMessage({ id: "workspaceSidebar.removeRunningWorkspace.title" }),
                description: intl.formatMessage({ id: "workspaceSidebar.removeRunningWorkspace.description", }),
                confirmLabel: intl.formatMessage({ id: "workspaceSidebar.removeRunningWorkspace.confirm" }),
                cancelLabel: intl.formatMessage({ id: "common.cancel" }),
                confirmVariant: "destructive",
            });
            if (!confirmed) {
                logger.debug("[WorkspaceSidebarItem] \u7528\u6237\u53D6\u6D88\u79FB\u9664\u8FD0\u884C\u4E2D workspace", { workspaceKey });
                return;
            }
        }
        if (!isRemoteWorkspace && onRemoveLocalProject) {
            try {
                await onRemoveLocalProject({ ...(tab.localProjectId ? { projectId: tab.localProjectId } : {}), workspacePath: tab.workspacePath, });
            }
            catch (error) {
                logger.error("[WorkspaceSidebarItem] \u5220\u9664\u672C\u5730\u9879\u76EE\u5B9A\u4E49\u5931\u8D25", { error, localProjectId: tab.localProjectId, workspaceKey, });
                toast(intl.formatMessage({ id: "workspaceSidebar.removeProjectFailed" }), { variant: "warning", });
                return;
            }
        }
        closeTab(tab.id);
        releaseWorkspaceRuntimeAfterProjectRemoval({
            tab: { workspacePath: tab.workspacePath, workspaceIdentity: tab.workspaceIdentity, },
            lcodeTaskService,
        });
        invalidateTaskQueryCacheByScopes([
            {
                workspacePath: tab.workspacePath,
                ...(tab.workspaceIdentity ? { workspaceIdentity: tab.workspaceIdentity } : {}),
            },
        ]);
        if (!isRemoteWorkspace) {
            void scanWindowsReservedDeviceNameFiles(baseServices.fileService, tab.workspacePath)
                .then((result) => {
                if (result.findings.length === 0) {
                    return;
                }
                const firstFinding = result.findings[0] ?? tab.workspacePath;
                toast(intl.formatMessage({ id: "workspaceSidebar.windowsReservedNameRisk" }, { count: result.findings.length, path: firstFinding }), { durationMs: 8000, variant: "warning" });
            })
                .catch((error: unknown) => {
                logger.debug("[WorkspaceSidebarItem] Windows \u4FDD\u7559\u540D\u98CE\u9669\u626B\u63CF\u5931\u8D25", { workspaceKey, error, });
            });
        }
    }, [
        baseServices.fileService,
        closeTab,
        confirmDialog,
        intl,
        isExpanded,
        isRemoteWorkspace,
        onRemoveLocalProject,
        tab.id,
        tab.localProjectId,
        tab.workspaceIdentity,
        tab.workspacePath,
        lcodeTaskService,
    ]);
    const handleReconnectRemoteWorkspace = useCallback((event: MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        event.stopPropagation();
        if (!isDisconnectedRemoteWorkspace || isReconnectPending) {
            return;
        }
        void onReconnectRemoteWorkspace(remoteWorkspaceKey);
    }, [ isDisconnectedRemoteWorkspace, isReconnectPending, onReconnectRemoteWorkspace, remoteWorkspaceKey, ]);
    const handleOpenWorkspaceFileTree = useCallback((event: MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        event.stopPropagation();
        if (isDisconnectedRemoteWorkspace || readOnlyReason || !onOpenFileTree) {
            return;
        }
        onOpenFileTree({
            workspacePath: tab.workspacePath,
            workspaceName: tab.label,
            workspaceIdentity: tab.workspaceIdentity,
            workspaceRemoteSessionId: tab.remoteSessionId,
        });
    }, [
        isDisconnectedRemoteWorkspace,
        onOpenFileTree,
        readOnlyReason,
        tab.label,
        tab.remoteSessionId,
        tab.workspaceIdentity,
        tab.workspacePath,
    ]);
    const handleRenameTask = useCallback(async (taskId: string, title: string) => {
        if (readOnlyReason) {
            return null;
        }
        const previousTask = findCurrentTaskItem(taskId);
        logger.info("[WorkspaceSidebarItem] rename service call start", {
            taskId,
            workspacePath: tab.workspacePath,
            workspaceIdentity: tab.workspaceIdentity,
            previousTitleLength: previousTask?.title.length,
            nextTitleLength: title.length,
        });
        let meta: LCodeTaskMeta;
        try {
            meta = await lcodeTaskService.renameTask({
                taskId,
                workspacePath: tab.workspacePath,
                title,
                ...(tab.workspaceIdentity ? { workspaceIdentity: tab.workspaceIdentity } : {}),
            });
        }
        catch (error) {
            logger.error("[WorkspaceSidebarItem] rename service call failed", {
                taskId,
                workspacePath: tab.workspacePath,
                workspaceIdentity: tab.workspaceIdentity,
                message: error instanceof Error ? error.message : String(error),
            });
            throw error;
        }
        logger.info("[WorkspaceSidebarItem] rename service call resolved", {
            taskId,
            workspacePath: tab.workspacePath,
            workspaceIdentity: tab.workspaceIdentity,
            resolvedTitleLength: meta.title.length,
        });
        upsertOptimisticTaskListItem(tab.workspacePath, meta, tab.workspaceIdentity);
        if (tab.workspaceIdentity) {
            useRemoteTimelineTaskStore.getState().upsertTask(meta);
        }
        applyTaskQueryCacheMutation({
            previousTask: previousTask ?? meta,
            nextTask: meta,
            previousState: { pinned: false, archived: false },
            nextState: { pinned: false, archived: false },
        });
        logger.info("[WorkspaceSidebarItem] rename cache mutation applied", { taskId, workspacePath: tab.workspacePath, workspaceIdentity: tab.workspaceIdentity, });
        return meta;
    }, [
        tab.workspaceIdentity,
        tab.workspacePath,
        findCurrentTaskItem,
        readOnlyReason,
        upsertOptimisticTaskListItem,
        lcodeTaskService,
    ]);
    const handleSetTaskPinned = useCallback(async (taskId: string, pinned: boolean) => {
        if (readOnlyReason) {
            return null;
        }
        const previousTask = findCurrentTaskItem(taskId);
        if (previousTask) {
            if (tab.workspaceIdentity && pinned) {
                useRemotePinnedTaskStore.getState().upsertTask(previousTask);
                useRemoteTimelineTaskStore
                    .getState()
                    .removeTask(tab.workspacePath, taskId, tab.workspaceIdentity);
            }
            if (tab.workspaceIdentity && !pinned) {
                useRemotePinnedTaskStore
                    .getState()
                    .removeTask(tab.workspacePath, taskId, tab.workspaceIdentity);
                useRemoteTimelineTaskStore.getState().upsertTask(previousTask);
            }
            applyTaskQueryCacheMutation({
                previousTask,
                nextTask: previousTask,
                previousState: { pinned: false, archived: false },
                nextState: { pinned, archived: false },
            });
        }
        try {
            const meta = await lcodeTaskService.setTaskPinned({
                taskId,
                workspacePath: tab.workspacePath,
                pinned,
                ...(tab.workspaceIdentity ? { workspaceIdentity: tab.workspaceIdentity } : {}),
            });
            removeOptimisticTaskListItem(tab.workspacePath, taskId, tab.workspaceIdentity);
            if (tab.workspaceIdentity && pinned) {
                useRemotePinnedTaskStore.getState().upsertTask(meta);
                useRemoteTimelineTaskStore
                    .getState()
                    .removeTask(tab.workspacePath, taskId, tab.workspaceIdentity);
            }
            if (tab.workspaceIdentity && !pinned) {
                useRemotePinnedTaskStore
                    .getState()
                    .removeTask(tab.workspacePath, taskId, tab.workspaceIdentity);
                useRemoteTimelineTaskStore.getState().upsertTask(meta);
            }
            applyTaskQueryCacheMutation({
                previousTask: previousTask ?? meta,
                nextTask: meta,
                previousState: { pinned, archived: false },
                nextState: { pinned, archived: false },
            });
            return meta;
        }
        catch (error) {
            if (previousTask) {
                if (tab.workspaceIdentity && pinned) {
                    useRemotePinnedTaskStore
                        .getState()
                        .removeTask(tab.workspacePath, taskId, tab.workspaceIdentity);
                    useRemoteTimelineTaskStore.getState().upsertTask(previousTask);
                }
                if (tab.workspaceIdentity && !pinned) {
                    useRemotePinnedTaskStore.getState().upsertTask(previousTask);
                    useRemoteTimelineTaskStore
                        .getState()
                        .removeTask(tab.workspacePath, taskId, tab.workspaceIdentity);
                }
                applyTaskQueryCacheMutation({
                    previousTask,
                    nextTask: previousTask,
                    previousState: { pinned, archived: false },
                    nextState: { pinned: false, archived: false },
                });
            }
            throw error;
        }
    }, [
        removeOptimisticTaskListItem,
        readOnlyReason,
        tab.workspaceIdentity,
        tab.workspacePath,
        findCurrentTaskItem,
        lcodeTaskService,
    ]);
    const handleArchiveTask = useCallback(async (taskId: string) => {
        if (readOnlyReason) {
            return null;
        }
        const previousTask = findCurrentTaskItem(taskId);
        const meta = await lcodeTaskService.archiveTask({
            taskId,
            workspacePath: tab.workspacePath,
            ...(tab.workspaceIdentity ? { workspaceIdentity: tab.workspaceIdentity } : {}),
        });
        removeTaskState(tab.workspacePath, taskId, tab.workspaceIdentity);
        if (tab.workspaceIdentity) {
            useRemoteTimelineTaskStore
                .getState()
                .removeTask(tab.workspacePath, taskId, tab.workspaceIdentity);
            useRemotePinnedTaskStore
                .getState()
                .removeTask(tab.workspacePath, taskId, tab.workspaceIdentity);
        }
        applyTaskQueryCacheMutation({
            previousTask: previousTask ?? meta,
            nextTask: meta,
            previousState: { pinned: false, archived: false },
            nextState: { pinned: false, archived: true },
        });
        return meta;
    }, [
        removeTaskState,
        readOnlyReason,
        tab.workspaceIdentity,
        tab.workspacePath,
        findCurrentTaskItem,
        lcodeTaskService,
    ]);
    const handleSetTaskUnread = useCallback(async (taskId: string, unread: boolean) => {
        if (readOnlyReason) {
            return null;
        }
        const previousTask = findCurrentTaskItem(taskId);
        const meta = await lcodeTaskService.setTaskUnread({
            taskId,
            workspacePath: tab.workspacePath,
            unread,
            ...(tab.workspaceIdentity ? { workspaceIdentity: tab.workspaceIdentity } : {}),
        });
        setTaskUnreadIndicator(tab.workspacePath, taskId, unread, tab.workspaceIdentity);
        upsertOptimisticTaskListItem(tab.workspacePath, meta, tab.workspaceIdentity);
        if (tab.workspaceIdentity) {
            useRemoteTimelineTaskStore.getState().upsertTask(meta);
        }
        applyTaskQueryCacheMutation({
            previousTask: previousTask ?? meta,
            nextTask: meta,
            previousState: { pinned: false, archived: false },
            nextState: { pinned: false, archived: false },
        });
        return meta;
    }, [
        setTaskUnreadIndicator,
        readOnlyReason,
        tab.workspaceIdentity,
        tab.workspacePath,
        findCurrentTaskItem,
        upsertOptimisticTaskListItem,
        lcodeTaskService,
    ]);
    const handleCopyRemoteWorkspaceError = useCallback(() => {
        if (!remoteWorkspaceError || remoteWorkspaceError.trim().length === 0) {
            return;
        }
        navigator.clipboard.writeText(remoteWorkspaceError).then(() => {
            setIsRemoteErrorCopied(true);
            if (remoteErrorCopyResetRef.current !== null) {
                window.clearTimeout(remoteErrorCopyResetRef.current);
            }
            remoteErrorCopyResetRef.current = window.setTimeout(() => {
                setIsRemoteErrorCopied(false);
                remoteErrorCopyResetRef.current = null;
            }, 1500);
        });
    }, [remoteWorkspaceError]);
    const renderWorkspaceIcon = () => {
        if (isExpanded && !isDisconnectedRemoteWorkspace) {
            return isRemoteWorkspace ? (<Cloud className="h-4 w-4 text-foreground-subtle"/>) : isHomeWorkspace ? (<House className="h-4 w-4 text-foreground-subtle"/>) : (<FolderOpen className="h-4 w-4 text-foreground-subtle"/>);
        }
        return isRemoteWorkspace ? (<Cloud className="h-4 w-4 text-foreground-subtle"/>) : isHomeWorkspace ? (<House className="h-4 w-4 text-foreground-subtle"/>) : (<Folder className="h-4 w-4 text-foreground-subtle"/>);
    };
    const workspaceLabelContent = (<div className="flex min-w-0 flex-1 items-center gap-2">
      <span className="relative flex size-4 shrink-0 items-center justify-center">
        {renderWorkspaceIcon()}
      </span>
      <div className="min-w-0 truncate text-ui-base text-foreground-subtle">
        {workspaceSidebarLabel}
      </div>
      {!isExpanded && taskListHasUnread ? (<span aria-hidden="true" data-workspace-unread-indicator="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500 dark:bg-sky-400"/>) : null}
      {!isExpanded && taskListLiveWorkflowCount > 0 ? (<span data-workspace-workflow-indicator="true" data-count={String(taskListLiveWorkflowCount)} aria-label={intl.formatMessage({ id: "taskList.workflowRun.liveCount" }, { count: String(taskListLiveWorkflowCount) })} className="flex shrink-0 items-center gap-1 text-ui-xs leading-none text-foreground-subtle">
          <span aria-hidden="true" className={cn("size-1.5 rounded-full", STATUS_DOT.running)}/>
          {taskListLiveWorkflowCount > 1 ? taskListLiveWorkflowCount : null}
        </span>) : null}
      {readOnlyReason ? (<ControlHintTooltip title={readOnlyReason} side="right" align="center">
          <span role="img" aria-label={readOnlyReason} tabIndex={0} className="flex size-4 shrink-0 items-center justify-center">
            <CircleAlert className="size-3.5 text-destructive"/>
          </span>
        </ControlHintTooltip>) : null}
    </div>);
    return (<li ref={itemRef} style={itemStyle} className="space-y-2">
      <Collapsible className="flex flex-col gap-1" open={isExpanded && !isDisconnectedRemoteWorkspace} onOpenChange={handleWorkspaceOpenChange}>
        <BorderBeam size="line" colorVariant="colorful" duration={1.96} active={shouldShowRemoteConnectingBorderBeam} borderRadius={8}>
          <div className={cn("group flex items-center gap-2 rounded-lg transition-[background-color,box-shadow]", isReconnectPending
            ? "bg-brand/10 workspace-remote-connecting-breathe"
            : isDisconnectedRemoteWorkspace
                ? "bg-warning/8"
                : null, isDragging && "bg-selected shadow-xl")}>
            <CollapsibleTrigger asChild>
              <div role="button" tabIndex={0} data-testid={testId(TID_WORKSPACE_ITEM, tab.workspacePath)} className={cn(buttonVariants({ variant: "ghost", size: "default" }), "flex h-8 min-w-0 flex-1 justify-start gap-2 rounded-lg pl-2.5 pr-1 text-left text-foreground aria-expanded:bg-transparent aria-expanded:text-foreground", "hover:bg-surface-hover hover:text-foreground", isDisconnectedRemoteWorkspace &&
            "hover:bg-transparent aria-expanded:bg-transparent", sortableBindings && "cursor-grab active:cursor-grabbing")} onMouseEnter={() => setWorkspaceRowHovered(true)} onMouseLeave={() => setWorkspaceRowHovered(false)} onFocusCapture={() => setWorkspaceRowFocusWithin(true)} onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setWorkspaceRowFocusWithin(false);
            }
        }} {...(sortableBindings?.attributes ?? {})} {...(sortableBindings?.listeners ?? {})}>
                {sshWorkspaceTooltipDetails ? (<TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>{workspaceLabelContent}</TooltipTrigger>
                      <TooltipContent side="right" align="start" sideOffset={6} className="max-w-80 flex-col items-start gap-2 p-2.5 text-left">
                        <span className="text-ui-sm font-medium text-tooltip-foreground">
                          {intl.formatMessage({ id: "workspaceSidebar.sshConnectionTitle", })}
                        </span>
                        <dl className="grid w-full grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1 text-ui-sm/relaxed text-tooltip-foreground">
                          {sshWorkspaceTooltipDetails.alias ? (<>
                              <dt className="font-medium">
                                {intl.formatMessage({ id: "workspaceSidebar.sshConnectionAlias", })}
                              </dt>
                              <dd className="min-w-0 break-all font-mono">
                                {sshWorkspaceTooltipDetails.alias}
                              </dd>
                            </>) : null}
                          <dt className="font-medium">
                            {intl.formatMessage({ id: "workspaceSidebar.sshConnectionHost", })}
                          </dt>
                          <dd className="min-w-0 break-all font-mono">
                            {sshWorkspaceTooltipDetails.hostLabel}
                          </dd>
                          <dt className="font-medium">
                            {intl.formatMessage({ id: "workspaceSidebar.sshConnectionPath", })}
                          </dt>
                          <dd className="min-w-0 break-all font-mono">
                            {sshWorkspaceTooltipDetails.workspacePath}
                          </dd>
                        </dl>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>) : (workspaceLabelContent)}
                <div className="flex shrink-0 items-center gap-2">
                  
                  <div className="flex shrink-0 items-center gap-1">
                    {shouldMountWorkspaceRowActions ? (<DropdownMenu open={workspaceActionMenuOpen} onOpenChange={setWorkspaceActionMenuOpen}>
                        <ControlHintTooltip title={intl.formatMessage({ id: "common.more" })}>
                          <DropdownMenuTrigger asChild>
                            <Button type="button" variant="ghost" size="icon-sm" className="shrink-0 text-foreground-subtle hover:bg-surface-hover hover:text-foreground" onMouseDown={handleActionMouseDown} aria-label={intl.formatMessage({ id: "common.more" })}>
                              <Ellipsis className="h-3.5 w-3.5"/>
                            </Button>
                          </DropdownMenuTrigger>
                        </ControlHintTooltip>
                        <DropdownMenuContent align="end" onClick={handleActionMenuClick}>
                          {showProjectWorktrees ? (<DropdownMenuItem data-testid={testId("project-worktrees-menu", tab.workspaceIdentity?.trim() || tab.workspacePath)} disabled={Boolean(readOnlyReason)} onMouseDown={(event) => event.stopPropagation()} onSelect={() => setProjectWorktreesOpen(true)}>
                              <GitBranchIcon className="h-3.5 w-3.5"/>
                              {intl.formatMessage({ id: "worktree.projectWorktrees" })}
                            </DropdownMenuItem>) : null}
                          <RemoteSyncMenuItems canSyncSkills={showRemoteSkillSyncAction} canSyncMcp={showRemoteSkillSyncAction} canSyncPlugins={showRemoteSkillSyncAction} stopMouseDownPropagation onOpenSkillSync={() => setRemoteSkillSyncOpen(true)} onOpenMcpSync={() => setRemoteMcpSyncOpen(true)} onOpenPluginSync={() => setRemotePluginSyncOpen(true)}/>
                          <DropdownMenuItem data-testid={testId(TID_WORKSPACE_CLOSE, tab.workspacePath)} onMouseDown={(event) => {
                event.preventDefault();
                event.stopPropagation();
            }} onSelect={(event) => {
                event.preventDefault();
                void handleRemoveWorkspace();
            }}>
                            <XIcon className="h-3.5 w-3.5"/>
                            {intl.formatMessage({ id: "workspaceSidebar.remove", })}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>) : null}
                    {shouldMountWorkspaceRowActions && showFileTreeAction ? (<span className="shrink-0">
                        
                        <TaskRowActionButton className="text-foreground-subtle hover:text-foreground" label={intl.formatMessage({ id: "workspaceSidebar.showFileTree", })} onClick={handleOpenWorkspaceFileTree} showTooltip disabledReason={readOnlyReason} testId={testId(TID_WORKSPACE_FILE_TREE_BUTTON, tab.workspacePath)}>
                          <ListTree className="h-3.5 w-3.5"/>
                        </TaskRowActionButton>
                      </span>) : null}
                    {showRemoteConnectionErrorNotice ? (remoteWorkspaceError ? (<TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <div className="flex size-6 shrink-0 items-center justify-center !text-warning cursor-help" aria-label={intl.formatMessage({ id: "workspaceSidebar.notConnected", })}>
                                <InfoIcon className="h-3.5 w-3.5"/>
                              </div>
                            </TooltipTrigger>
                            <TooltipContent side="top" align="center" sideOffset={4} className="w-72 max-w-72 items-center gap-2 p-2.5">
                              
                              <pre className="max-h-32 min-w-0 flex-1 overflow-auto text-ui-sm/relaxed whitespace-pre-wrap break-words font-mono text-tooltip-foreground">
                                {remoteWorkspaceError}
                              </pre>
                              <Button type="button" variant="ghost" size="icon-md" className="mt-0.5 size-6 shrink-0 text-tooltip-foreground/80 hover:bg-tooltip-tag hover:text-tooltip-foreground" onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                handleCopyRemoteWorkspaceError();
            }} title={intl.formatMessage({ id: isRemoteErrorCopied ? "chat.toolCall.copyError.copied" : "chat.toolCall.copyError", })} aria-label={intl.formatMessage({ id: isRemoteErrorCopied ? "chat.toolCall.copyError.copied" : "chat.toolCall.copyError", })}>
                                {isRemoteErrorCopied ? (<CheckIcon className="size-3"/>) : (<CopyIcon className="size-3"/>)}
                              </Button>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>) : (<ControlHintTooltip title={intl.formatMessage({ id: "workspaceSidebar.notConnected", })}>
                          <div className="flex size-6 shrink-0 items-center justify-center !text-warning" aria-label={intl.formatMessage({ id: "workspaceSidebar.notConnected", })}>
                            <InfoIcon className="h-3.5 w-3.5"/>
                          </div>
                        </ControlHintTooltip>)) : null}
                    {showReconnectAction ? (isReconnectPending ? (<ReconnectingRemoteWorkspaceLogTooltip logs={reconnectRuntimeLogs}>
                          
                          <div role="status" className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "shrink-0 text-foreground opacity-100 hover:bg-surface-hover hover:text-foreground")} onMouseDown={handleActionMouseDown} aria-label={intl.formatMessage({ id: "workspaceSidebar.connecting", })}>
                            <LoaderCircle className="h-3.5 w-3.5 animate-spin"/>
                          </div>
                        </ReconnectingRemoteWorkspaceLogTooltip>) : (<ControlHintTooltip title={intl.formatMessage({ id: "workspaceSidebar.reconnect", })} side="right" align="center">
                          <Button type="button" variant="ghost" size="icon-sm" className="shrink-0 text-foreground opacity-100 hover:bg-surface-hover hover:text-foreground disabled:opacity-100" onMouseDown={handleActionMouseDown} onClick={handleReconnectRemoteWorkspace} aria-label={intl.formatMessage({ id: "workspaceSidebar.reconnect", })}>
                            <RefreshCwIcon className="h-3.5 w-3.5"/>
                          </Button>
                        </ControlHintTooltip>)) : shouldMountWorkspaceRowActions ? (<ControlHintTooltip title={readOnlyReason ?? intl.formatMessage({ id: "taskList.newThread" })}>
                        <Button type="button" variant="ghost" size="icon-sm" className="shrink-0 text-foreground-subtle hover:bg-surface-hover hover:text-foreground" onMouseDown={handleActionMouseDown} onClick={handleCreateThreadClick} disabled={Boolean(readOnlyReason)} aria-label={intl.formatMessage({ id: "taskList.newThread", })}>
                          <MessageCirclePlus className="h-3.5 w-3.5"/>
                        </Button>
                      </ControlHintTooltip>) : null}
                  </div>
                </div>
              </div>
            </CollapsibleTrigger>
          </div>
        </BorderBeam>
        <CollapsibleContent>
          <TaskList workspacePath={tab.workspacePath} remoteSessionId={tab.remoteSessionId} workspaceIdentity={tab.workspaceIdentity} tasks={taskItems} pinnedTasks={EMPTY_PINNED_TASKS} activeTaskId={isActiveWorkspace ? activeTaskId : null} onSelectTask={handleSelectTask} showCreateButton={false} showFooter={false} loading={taskListLoading} hasMore={taskListHasMore} onShowMore={onShowMoreTasks} onRenameTask={handleRenameTask} onSetTaskPinned={handleSetTaskPinned} onArchiveTask={handleArchiveTask} onSetTaskUnread={handleSetTaskUnread} readOnlyReason={readOnlyReason}/>
        </CollapsibleContent>
      </Collapsible>
      {showProjectWorktrees ? (<ServiceProvider services={services}>
          <ProjectWorktreeManagementDialog key={tab.workspaceIdentity?.trim() || tab.workspacePath} workspacePath={tab.workspacePath} workspaceIdentity={tab.workspaceIdentity} workspaceRemoteSessionId={tab.remoteSessionId} open={projectWorktreesOpen} onOpenChange={setProjectWorktreesOpen} onSelectSession={handleSelectTask}/>
        </ServiceProvider>) : null}
      <RemoteSyncDialogs canSyncSkills={showRemoteSkillSyncAction} canSyncMcp={showRemoteSkillSyncAction} canSyncPlugins={showRemoteSkillSyncAction} skillOpen={remoteSkillSyncOpen} mcpOpen={remoteMcpSyncOpen} pluginOpen={remotePluginSyncOpen} onSkillOpenChange={setRemoteSkillSyncOpen} onMcpOpenChange={setRemoteMcpSyncOpen} onPluginOpenChange={setRemotePluginSyncOpen} localSkillSyncService={baseServices.skillSyncService} remoteSkillSyncService={services.skillSyncService} localMcpSyncService={baseServices.mcpSyncService} remoteMcpSyncService={services.mcpSyncService} localPluginSyncService={baseServices.pluginSyncService} remotePluginSyncService={services.pluginSyncService} localLCodeAgentService={baseServices.lcodeAgentService} remoteLCodeAgentService={services.lcodeAgentService} remoteTarget={tab.remoteTarget} skillWorkspacePath={tab.workspacePath} mcpWorkspacePath={tab.workspacePath} pluginWorkspacePath={tab.workspacePath} pluginLocalWorkspacePath={tab.localWorkspacePath} mcpLocalWorkspacePath={tab.localWorkspacePath} workspaceIdentity={tab.workspaceIdentity} onSkillsSynced={async () => {
            await invalidateDeferredDraftSessionForSkillChange({
                lcodeSessionService: services.lcodeSessionService,
                workspacePath: tab.workspacePath,
                workspaceIdentity: tab.workspaceIdentity,
                reason: "sidebar-remote-skill-sync",
            });
            await refreshSharedSkillStoreForWorkspace({
                workspacePath: tab.workspacePath,
                workspaceIdentity: tab.workspaceIdentity,
                skillsService: services.skillsService,
            });
        }} onMcpSynced={async () => {
            await useMcpStore
                .getState()
                .ensureLoadedForWorkspace(tab.workspacePath, services.mcpSyncService, tab.workspaceIdentity);
        }} onPluginsSynced={async () => {
            await refreshWorkspacePluginCapabilitiesAfterRemoteSync({
                commandsService: services.commandsService,
                mcpSyncService: services.mcpSyncService,
                reason: "sidebar-remote-plugin-sync",
                skillsService: services.skillsService,
                workspaceIdentity: tab.workspaceIdentity,
                workspacePath: tab.workspacePath,
                lcodeAgentService: services.lcodeAgentService,
                lcodeSessionService: services.lcodeSessionService,
            });
        }}/>
    </li>);
});
WorkspaceSidebarItem.displayName = "WorkspaceSidebarItem";
