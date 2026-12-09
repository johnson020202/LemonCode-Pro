import { create } from "zustand";
import type { LCodeTaskMeta } from "@lcode/shared";
import type { ILCodeTaskService } from "@lcode/services";
import { logger } from "@/logger.js";
import { buildTaskWorkspaceKey } from "@/lib/taskQueryCache.js";
import { getRemoteWorkspaceSession } from "@/store/remoteWorkspaceSessionStore.js";
interface RemotePinnedTaskState {
    itemsByWorkspaceKey: Record<string, LCodeTaskMeta[]>;
    loadingByWorkspaceKey: Record<string, boolean>;
    errorByWorkspaceKey: Record<string, string>;
    refreshWorkspace: (params: { workspacePath: string; workspaceIdentity?: string; lcodeTaskService: Pick<ILCodeTaskService, "listPinnedTasks">; }) => Promise<void>;
    upsertTask: (task: LCodeTaskMeta) => void;
    removeTask: (workspacePath: string, taskId: string, workspaceIdentity?: string) => void;
    clearWorkspace: (workspacePath: string, workspaceIdentity?: string) => void;
}
function getWorkspaceKey(workspacePath: string, workspaceIdentity?: string): string {
    return buildTaskWorkspaceKey(workspacePath, workspaceIdentity);
}
function sortPinnedTasks(tasks: LCodeTaskMeta[]): LCodeTaskMeta[] {
    return [...tasks].sort((left, right) => {
        if (right.updatedAt !== left.updatedAt) {
            return right.updatedAt - left.updatedAt;
        }
        if (right.createdAt !== left.createdAt) {
            return right.createdAt - left.createdAt;
        }
        return right.taskId.localeCompare(left.taskId);
    });
}
export const useRemotePinnedTaskStore = create<RemotePinnedTaskState>()((set) => ({
    itemsByWorkspaceKey: {},
    loadingByWorkspaceKey: {},
    errorByWorkspaceKey: {},
    async refreshWorkspace({ workspacePath, workspaceIdentity, lcodeTaskService }) {
        const workspaceKey = getWorkspaceKey(workspacePath, workspaceIdentity);
        set((state) => ({
            loadingByWorkspaceKey: { ...state.loadingByWorkspaceKey, [workspaceKey]: true, },
            errorByWorkspaceKey: { ...state.errorByWorkspaceKey, [workspaceKey]: "", },
        }));
        try {
            const items = await lcodeTaskService.listPinnedTasks({ workspacePath, ...(workspaceIdentity ? { workspaceIdentity } : {}), });
            set((state) => ({
                itemsByWorkspaceKey: { ...state.itemsByWorkspaceKey, [workspaceKey]: sortPinnedTasks(items), },
                loadingByWorkspaceKey: { ...state.loadingByWorkspaceKey, [workspaceKey]: false, },
            }));
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            logger.warn("[remotePinnedTaskStore] \u8BFB\u53D6\u8FDC\u7AEF pinned task \u5931\u8D25", { workspacePath, workspaceIdentity, error: message, });
            set((state) => ({
                loadingByWorkspaceKey: { ...state.loadingByWorkspaceKey, [workspaceKey]: false, },
                errorByWorkspaceKey: { ...state.errorByWorkspaceKey, [workspaceKey]: message, },
            }));
        }
    },
    upsertTask(task) {
        const workspaceKey = getWorkspaceKey(task.workspacePath, task.workspaceIdentity);
        set((state) => {
            const currentItems = state.itemsByWorkspaceKey[workspaceKey] ?? [];
            const nextItems = currentItems.some((item) => item.taskId === task.taskId)
                ? currentItems.map((item) => (item.taskId === task.taskId ? task : item))
                : [...currentItems, task];
            return {
                itemsByWorkspaceKey: { ...state.itemsByWorkspaceKey, [workspaceKey]: sortPinnedTasks(nextItems), },
            };
        });
    },
    removeTask(workspacePath, taskId, workspaceIdentity) {
        const workspaceKey = getWorkspaceKey(workspacePath, workspaceIdentity);
        set((state) => ({
            itemsByWorkspaceKey: {
                ...state.itemsByWorkspaceKey,
                [workspaceKey]: (state.itemsByWorkspaceKey[workspaceKey] ?? []).filter((task) => task.taskId !== taskId),
            },
        }));
    },
    clearWorkspace(workspacePath, workspaceIdentity) {
        const workspaceKey = getWorkspaceKey(workspacePath, workspaceIdentity);
        set((state) => {
            const { [workspaceKey]: _removedItems, ...itemsByWorkspaceKey } = state.itemsByWorkspaceKey;
            const { [workspaceKey]: _removedLoading, ...loadingByWorkspaceKey } = state.loadingByWorkspaceKey;
            const { [workspaceKey]: _removedError, ...errorByWorkspaceKey } = state.errorByWorkspaceKey;
            return { itemsByWorkspaceKey, loadingByWorkspaceKey, errorByWorkspaceKey, };
        });
    },
}));
export async function refreshRemotePinnedTasksForSession({ sessionId, workspacePath, workspaceIdentity, }: { sessionId: string; workspacePath: string; workspaceIdentity?: string; }): Promise<void> {
    const session = getRemoteWorkspaceSession(sessionId);
    if (!session) {
        logger.warn("[remotePinnedTaskStore] \u8FDC\u7AEF session \u5C1A\u672A\u6CE8\u518C\uFF0C\u8DF3\u8FC7 pinned \u8BFB\u53D6", { sessionId, workspacePath, workspaceIdentity, });
        return;
    }
    await useRemotePinnedTaskStore.getState().refreshWorkspace({ workspacePath, workspaceIdentity, lcodeTaskService: session.services.lcodeTaskService, });
}
