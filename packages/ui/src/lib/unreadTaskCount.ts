import { getVisibleTaskMetas } from "@/store/lcodeSessionStoreSelectors.js";
import type { WorkspaceLCodeUIState } from "@/store/lcodeSessionStoreTypes.js";
type WorkspaceUnreadState = Pick<WorkspaceLCodeUIState, "optimisticTaskListByTaskId" | "taskListCache"> & Partial<Pick<WorkspaceLCodeUIState, "taskUnreadByTaskId">>;
export function countAllUnreadTasks(workspaces: Record<string, WorkspaceUnreadState>): number {
    const countedTaskKeys = new Set<string>();
    const visitedWorkspaceStates = new WeakSet<object>();
    for (const [workspaceKey, workspace] of Object.entries(workspaces)) {
        if (visitedWorkspaceStates.has(workspace)) {
            continue;
        }
        visitedWorkspaceStates.add(workspace);
        const visibleTasks = getVisibleTaskMetas(workspace);
        for (const task of visibleTasks) {
            if (!task.unreadAt) {
                continue;
            }
            countedTaskKeys.add(`${task.workspaceIdentity?.trim() || task.workspacePath}::${task.taskId}`);
        }
        if (visibleTasks.length > 0) {
            continue;
        }
        for (const taskId of Object.keys(workspace.taskUnreadByTaskId ?? {})) {
            countedTaskKeys.add(`${workspaceKey}::${taskId}`);
        }
    }
    return countedTaskKeys.size;
}
