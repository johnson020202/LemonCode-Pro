import type { LCodeTaskMeta } from "@lcode/shared";
import { isTaskListRowActive } from "@/v4/taskListRowActivity.js";
type TaskListTimeSortBy = "created" | "updated";
interface TaskListSortableItem { taskId: string; createdAt: number; updatedAt: number; }
function compareTaskListItemsByTime(left: TaskListSortableItem, right: TaskListSortableItem, sortBy: TaskListTimeSortBy): number {
    if (sortBy === "created") {
        if (right.createdAt !== left.createdAt) {
            return right.createdAt - left.createdAt;
        }
        if (right.updatedAt !== left.updatedAt) {
            return right.updatedAt - left.updatedAt;
        }
        return right.taskId.localeCompare(left.taskId);
    }
    if (right.updatedAt !== left.updatedAt) {
        return right.updatedAt - left.updatedAt;
    }
    if (right.createdAt !== left.createdAt) {
        return right.createdAt - left.createdAt;
    }
    return right.taskId.localeCompare(left.taskId);
}
function compareTaskListItemsWithRunningFirst<T extends TaskListSortableItem>(left: T, right: T, sortBy: TaskListTimeSortBy, isRunning: (task: T) => boolean): number {
    const leftRunning = isRunning(left);
    const rightRunning = isRunning(right);
    if (leftRunning !== rightRunning) {
        return leftRunning ? -1 : 1;
    }
    if (leftRunning) {
        if (right.createdAt !== left.createdAt) {
            return right.createdAt - left.createdAt;
        }
        return right.taskId.localeCompare(left.taskId);
    }
    return compareTaskListItemsByTime(left, right, sortBy);
}
export function compareLCodeTaskListItems(left: LCodeTaskMeta, right: LCodeTaskMeta, sortBy: TaskListTimeSortBy): number {
    return compareTaskListItemsWithRunningFirst(left, right, sortBy, isTaskListRowActive);
}
