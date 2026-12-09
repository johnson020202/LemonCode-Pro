import type { ILCodeTaskService } from "@lcode/services";
import type { LCodeTaskMeta, LCodeWorkspaceTaskListChanged } from "@lcode/shared";
import { buildTaskEntityKey, buildTaskWorkspaceKey } from "@/lib/taskQueryCache.js";
import { markTaskQueryCacheScopesStale, reconcileTaskQueryCacheUnread, rollbackTaskQueryCacheUnread, setTaskQueryCacheUnreadOverlay, useTaskQueryCacheStore } from "@/store/taskQueryCacheStore.js";
import { getTaskUnreadIndicator, useLCodeSessionStore } from "@/store/lcodeSessionStore.js";
import { bumpTaskListMembershipVersion } from "@/v4/taskListMembershipVersion.js";
import { logger } from "@/logger.js";
type TaskUnreadService = Pick<ILCodeTaskService, "setTaskUnread">;
const STATUS_UNREAD_DEDUPE_WINDOW_MS = 1000;
const STATUS_UNREAD_DEDUPE_MAX_KEYS = 256;
const recentStatusUnreadAtByKey = new Map<string, number>();
function isTerminalTaskStatus(status: LCodeTaskMeta["status"]): boolean {
    return status === "completed" || status === "error";
}
function buildStatusUnreadKey(event: LCodeWorkspaceTaskListChanged, taskId: string): string {
    const workspaceKey = buildTaskWorkspaceKey(event.workspacePath, event.workspaceIdentity);
    return [workspaceKey, taskId, event.taskMeta?.status ?? "", event.taskMeta?.updatedAt ?? ""].join("::");
}
function shouldSkipRecentStatusUnread(key: string): boolean {
    const now = Date.now();
    for (const [recentKey, at] of recentStatusUnreadAtByKey) {
        if (now - at > STATUS_UNREAD_DEDUPE_WINDOW_MS) {
            recentStatusUnreadAtByKey.delete(recentKey);
        }
    }
    if (recentStatusUnreadAtByKey.has(key)) {
        return true;
    }
    recentStatusUnreadAtByKey.set(key, now);
    if (recentStatusUnreadAtByKey.size > STATUS_UNREAD_DEDUPE_MAX_KEYS) {
        const oldestKey = recentStatusUnreadAtByKey.keys().next().value;
        if (oldestKey) {
            recentStatusUnreadAtByKey.delete(oldestKey);
        }
    }
    return false;
}
function shouldMarkStatusEventTaskUnread(params: {
    activeTaskId: string | null;
    activeWorkspace: { workspacePath: string; workspaceIdentity?: string; };
    event: LCodeWorkspaceTaskListChanged;
}): boolean {
    const taskId = params.event.taskId ?? params.event.taskMeta?.taskId;
    const isEventWorkspaceActive = buildTaskWorkspaceKey(params.activeWorkspace.workspacePath, params.activeWorkspace.workspaceIdentity) === buildTaskWorkspaceKey(params.event.workspacePath, params.event.workspaceIdentity);
    return (params.event.reason === "task_status_changed" &&
        params.event.unreadSignal === "background_terminal" &&
        Boolean(taskId) &&
        isTerminalTaskStatus(params.event.taskMeta?.status) &&
        (!isEventWorkspaceActive || params.activeTaskId !== taskId));
}
export function syncTaskUnreadFromStatusWorkspaceEvent(params: {
    activeWorkspace: { workspacePath: string; workspaceIdentity?: string; };
    event: LCodeWorkspaceTaskListChanged;
    service: TaskUnreadService;
}): void {
    const { event, service } = params;
    const taskId = event.taskId ?? event.taskMeta?.taskId;
    if (!taskId ||
        event.reason !== "task_status_changed" ||
        event.unreadSignal !== "background_terminal") {
        return;
    }
    const store = useLCodeSessionStore.getState();
    const workspaceState = store.getWorkspaceState(event.workspacePath, event.workspaceIdentity);
    if (!shouldMarkStatusEventTaskUnread({ activeTaskId: workspaceState.activeTaskId, activeWorkspace: params.activeWorkspace, event, })) {
        return;
    }
    const targetTask = { taskId, workspacePath: event.workspacePath, ...(event.workspaceIdentity ? { workspaceIdentity: event.workspaceIdentity } : {}), };
    const taskEntityKey = buildTaskEntityKey(targetTask);
    const queryCacheState = useTaskQueryCacheStore.getState();
    const cachedTask = queryCacheState.taskMetaByEntityKey[taskEntityKey];
    const pendingUnreadAt = queryCacheState.taskUnreadOverlayByEntityKey[taskEntityKey];
    const persistedUnreadAt = cachedTask?.unreadAt ??
        event.taskMeta?.unreadAt ??
        (typeof pendingUnreadAt === "number" ? pendingUnreadAt : undefined);
    if (typeof persistedUnreadAt === "number") {
        if (typeof cachedTask?.unreadAt !== "number" && typeof pendingUnreadAt !== "number") {
            rollbackTaskQueryCacheUnread(targetTask, persistedUnreadAt);
        }
        store.setTaskUnreadIndicator(event.workspacePath, taskId, true, event.workspaceIdentity);
        return;
    }
    const dedupeKey = buildStatusUnreadKey(event, taskId);
    if (shouldSkipRecentStatusUnread(dedupeKey)) {
        return;
    }
    const previousUnreadAt = cachedTask?.unreadAt;
    const previousLegacyUnread = getTaskUnreadIndicator(workspaceState, taskId);
    const optimisticUnreadAt = Date.now();
    setTaskQueryCacheUnreadOverlay(targetTask, optimisticUnreadAt);
    store.setTaskUnreadIndicator(event.workspacePath, taskId, true, event.workspaceIdentity);
    void service
        .setTaskUnread({ ...targetTask, unread: true, })
        .then((meta) => {
        const committedUnreadAt = meta.unreadAt ?? optimisticUnreadAt;
        reconcileTaskQueryCacheUnread(targetTask, committedUnreadAt);
        store.setTaskUnreadIndicator(event.workspacePath, taskId, true, event.workspaceIdentity);
    })
        .catch((error: unknown) => {
        rollbackTaskQueryCacheUnread(targetTask, previousUnreadAt);
        store.setTaskUnreadIndicator(event.workspacePath, taskId, previousLegacyUnread, event.workspaceIdentity);
        markTaskQueryCacheScopesStale([targetTask]);
        bumpTaskListMembershipVersion();
        logger.warn("[taskStatusUnreadSync] \u6301\u4E45\u5316\u540E\u53F0\u7EC8\u6001\u672A\u8BFB\u5931\u8D25", { taskId, workspaceIdentity: event.workspaceIdentity ?? null, workspacePath: event.workspacePath, }, error);
    });
}
