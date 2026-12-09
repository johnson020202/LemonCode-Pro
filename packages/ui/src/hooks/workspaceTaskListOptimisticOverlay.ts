import { useMemo } from "react";
import type { LCodeTaskMeta } from "@lcode/shared";
import type { WorkspaceTabState } from "@/store/tabStore.js";
import { buildTaskEntityKey, buildTaskWorkspaceKey } from "@/lib/taskQueryCache.js";
import { compareLCodeTaskListItems } from "@/lib/taskListOrdering.js";
import { mergeTaskWithOptimisticMeta } from "@/lib/lcodeTaskMetaMerge.js";
import { selectWorkspaceLCodeState, useLCodeSessionStore } from "@/store/lcodeSessionStore.js";
import type { GroupedDraftTaskState } from "@/store/lcodeSessionStoreTypes.js";
import { mergeTaskListMembershipFields } from "@/v4/taskListRowActivity.js";
export interface WorkspaceOptimisticTaskOverlay {
    activeTaskId: string | null;
    tasks: LCodeTaskMeta[];
    promotedGroupedDraftTaskByTaskId: Record<string, GroupedDraftTaskState>;
}
type WorkspaceTaskListSortBy = "created" | "updated";
interface WorkspaceOptimisticScope { workspacePath: string; workspaceIdentity?: string; workspaceKey: string; }
export function mergeWorkspaceTaskListItemsWithOptimistic(params: {
    items: readonly LCodeTaskMeta[];
    optimisticTasks: readonly LCodeTaskMeta[];
    activeTaskId: string | null;
    sortBy: WorkspaceTaskListSortBy;
    visibleLimit: number | null;
}): LCodeTaskMeta[] {
    const taskByKey = new Map(params.items.map((task) => [buildTaskEntityKey(task), task] as const));
    for (const optimisticTask of params.optimisticTasks) {
        const taskKey = buildTaskEntityKey(optimisticTask);
        const existingTask = taskByKey.get(taskKey);
        if (!existingTask && optimisticTask.taskId !== params.activeTaskId) {
            continue;
        }
        taskByKey.set(taskKey, existingTask
            ? mergeTaskListMembershipFields(existingTask, { ...mergeTaskWithOptimisticMeta(existingTask, optimisticTask), unreadAt: existingTask.unreadAt, })
            : optimisticTask);
    }
    const sortedItems = [...taskByKey.values()].sort((left, right) => compareLCodeTaskListItems(left, right, params.sortBy));
    return params.visibleLimit === null ? sortedItems : sortedItems.slice(0, params.visibleLimit);
}
export function useWorkspaceTaskOptimisticOverlayByWorkspaceKey(workspaceTabs: WorkspaceTabState[]): Map<string, WorkspaceOptimisticTaskOverlay> {
    const workspaceScopeSignature = JSON.stringify(workspaceTabs
        .map((tab) => ({
        workspacePath: tab.workspacePath,
        workspaceIdentity: tab.workspaceIdentity,
        workspaceKey: buildTaskWorkspaceKey(tab.workspacePath, tab.workspaceIdentity),
    }))
        .sort((left, right) => left.workspaceKey.localeCompare(right.workspaceKey)));
    const workspaceScopes = useMemo(() => JSON.parse(workspaceScopeSignature) as WorkspaceOptimisticScope[], [workspaceScopeSignature]);
    const optimisticTaskListSignature = useLCodeSessionStore((state) => JSON.stringify(workspaceScopes.map((scope) => {
        const workspaceState = selectWorkspaceLCodeState(state, scope.workspacePath, scope.workspaceIdentity);
        return [
            scope.workspaceKey,
            workspaceState.activeTaskId,
            Object.values(workspaceState.optimisticTaskListByTaskId)
                .map((task) => {
                const promotedDraft = workspaceState.promotedGroupedDraftTaskByTaskId[task.taskId];
                return [
                    task.taskId,
                    task.title,
                    task.createdAt,
                    task.updatedAt,
                    task.status,
                    task.unreadAt,
                    task.provider,
                    task.model,
                    promotedDraft?.createdAt,
                    promotedDraft?.placement.type,
                    promotedDraft?.placement.type === "group" ? promotedDraft.placement.groupId : null,
                ];
            })
                .sort(([leftTaskId], [rightTaskId]) => String(leftTaskId).localeCompare(String(rightTaskId))),
        ] as const;
    })));
    return useMemo(() => {
        const state = useLCodeSessionStore.getState();
        return new Map<string, WorkspaceOptimisticTaskOverlay>(workspaceScopes.map((scope) => {
            const workspaceState = selectWorkspaceLCodeState(state, scope.workspacePath, scope.workspaceIdentity);
            return [
                scope.workspaceKey,
                {
                    activeTaskId: workspaceState.activeTaskId,
                    tasks: Object.values(workspaceState.optimisticTaskListByTaskId),
                    promotedGroupedDraftTaskByTaskId: workspaceState.promotedGroupedDraftTaskByTaskId,
                },
            ];
        }));
    }, [optimisticTaskListSignature, workspaceScopes]);
}
