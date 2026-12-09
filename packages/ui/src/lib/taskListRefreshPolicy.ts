import type { LCodeWorkspaceTaskListChanged } from "@lcode/shared";
type TaskListMembershipWorkspaceEventReason = "task_archived" | "task_unarchived" | "task_pinned" | "task_unpinned";
const TASK_LIST_MEMBERSHIP_REASONS = new Set<LCodeWorkspaceTaskListChanged["reason"]>([ "task_archived", "task_unarchived", "task_pinned", "task_unpinned", ]);
function isTaskListMembershipWorkspaceEvent<T extends Pick<LCodeWorkspaceTaskListChanged, "reason">>(event: T): event is T & { reason: TaskListMembershipWorkspaceEventReason; } {
    return TASK_LIST_MEMBERSHIP_REASONS.has(event.reason);
}
export function shouldRefetchTaskListMembershipForWorkspaceEvent(event: Pick<LCodeWorkspaceTaskListChanged, "reason">): boolean {
    return (isTaskListMembershipWorkspaceEvent(event) ||
        event.reason === "task_created" ||
        event.reason === "task_meta_changed" ||
        event.reason === "task_deleted");
}
