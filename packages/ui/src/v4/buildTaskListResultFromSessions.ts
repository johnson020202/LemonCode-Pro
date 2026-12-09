import type { LCodeTaskMeta } from "@lcode/shared";
import { matchesTaskListMembershipKind } from "@lcode/shared/lcode-protocol-v4";
import { buildTaskEntityKey } from "@/lib/taskQueryCache.js";
import { compareLCodeTaskListItems } from "@/lib/taskListOrdering.js";
import { attachTaskListRowActivity, getTaskListRowActivity } from "@/v4/taskListRowActivity.js";
type TaskListKind = "pinned" | "archived" | "timeline" | "active";
type TaskListSortBy = "created" | "updated";
interface BuildTaskListParams {
    taskIndexItems: LCodeTaskMeta[];
    sessions: LCodeTaskMeta[];
    kind: TaskListKind;
    pinnedIds: ReadonlySet<string>;
    archivedIds: ReadonlySet<string>;
    deletedIds?: ReadonlySet<string>;
    search?: string;
    sortBy: TaskListSortBy;
    limit?: number;
    unreadAtByTaskId?: ReadonlyMap<string, number>;
    terminalStatusByTaskId?: ReadonlyMap<string, Extract<LCodeTaskMeta["status"], "completed" | "error">>;
    titleOverrideByTaskId?: ReadonlyMap<string, string>;
    cronAutomationIdByTaskId?: ReadonlyMap<string, string>;
}
interface BuildTaskListResult { items: LCodeTaskMeta[]; total: number; }
function mergeTaskIndexRowWithSession(taskIndexTask: LCodeTaskMeta, sessionTask: LCodeTaskMeta): LCodeTaskMeta {
    const activity = getTaskListRowActivity(sessionTask);
    const sessionTitle = sessionTask.title.trim();
    const sessionTitleWins = sessionTitle.length > 0 &&
        (sessionTask.titleOverridden === true || taskIndexTask.titleOverridden !== true);
    const titleOverridden = sessionTask.titleOverridden === true || taskIndexTask.titleOverridden === true
        ? true
        : undefined;
    const merged: LCodeTaskMeta = {
        ...taskIndexTask,
        title: sessionTitleWins ? sessionTask.title : taskIndexTask.title,
        titleOverridden,
        createdAt: sessionTask.createdAt || taskIndexTask.createdAt,
        updatedAt: (activity?.lastActivityAt ?? sessionTask.updatedAt) || taskIndexTask.updatedAt,
        status: sessionTask.status ?? taskIndexTask.status,
        forkedFromTaskId: sessionTask.forkedFromTaskId ?? taskIndexTask.forkedFromTaskId,
        pendingInteraction: sessionTask.pendingInteraction,
        executionBindingId: sessionTask.executionBindingId,
    };
    return activity ? attachTaskListRowActivity(merged, activity) : merged;
}
export function mergeTaskIndexRowsWithSessions(params: { taskIndexItems: LCodeTaskMeta[]; sessions: LCodeTaskMeta[]; }): LCodeTaskMeta[] {
    const sessionByEntityKey = new Map(params.sessions.map((session) => [buildTaskEntityKey(session), session]));
    return params.taskIndexItems.map((task) => {
        const session = sessionByEntityKey.get(buildTaskEntityKey(task));
        return session ? mergeTaskIndexRowWithSession(task, session) : task;
    });
}
export function joinTaskListUnreadAt(tasks: LCodeTaskMeta[], unreadAtByTaskId: ReadonlyMap<string, number> | undefined): LCodeTaskMeta[] {
    return joinTaskListMembershipMeta(tasks, { unreadAtByTaskId });
}
function joinTaskListMembershipMeta(tasks: LCodeTaskMeta[], params: {
    unreadAtByTaskId?: ReadonlyMap<string, number>;
    terminalStatusByTaskId?: ReadonlyMap<string, Extract<LCodeTaskMeta["status"], "completed" | "error">>;
    titleOverrideByTaskId?: ReadonlyMap<string, string>;
    cronAutomationIdByTaskId?: ReadonlyMap<string, string>;
}): LCodeTaskMeta[] {
    const { unreadAtByTaskId, terminalStatusByTaskId, titleOverrideByTaskId, cronAutomationIdByTaskId, } = params;
    if (unreadAtByTaskId === undefined &&
        (!terminalStatusByTaskId || terminalStatusByTaskId.size === 0) &&
        (!titleOverrideByTaskId || titleOverrideByTaskId.size === 0) &&
        (!cronAutomationIdByTaskId || cronAutomationIdByTaskId.size === 0)) {
        return tasks;
    }
    return tasks.map((task) => {
        const activity = getTaskListRowActivity(task);
        const unreadAt = unreadAtByTaskId?.get(task.taskId);
        const terminalStatus = terminalStatusByTaskId?.get(task.taskId);
        const titleOverride = task.titleOverridden === true ? undefined : titleOverrideByTaskId?.get(task.taskId);
        const cronAutomationId = cronAutomationIdByTaskId?.get(task.taskId);
        const shouldUpdateUnread = unreadAtByTaskId !== undefined &&
            (unreadAt !== task.unreadAt || (unreadAt === undefined && task.unreadAt !== undefined));
        const shouldUpdateStatus = activity === null &&
            terminalStatus !== undefined &&
            (task.status === undefined || (terminalStatus === "error" && task.status === "completed"));
        const shouldUpdateTitle = titleOverride !== undefined &&
            (task.title !== titleOverride || task.titleOverridden !== true);
        const shouldUpdateCronAutomationId = cronAutomationId !== undefined && cronAutomationId !== task.cronAutomationId;
        if (!shouldUpdateUnread &&
            !shouldUpdateStatus &&
            !shouldUpdateTitle &&
            !shouldUpdateCronAutomationId) {
            return task;
        }
        return {
            ...task,
            ...(shouldUpdateUnread ? { unreadAt } : {}),
            ...(shouldUpdateStatus ? { status: terminalStatus } : {}),
            ...(shouldUpdateTitle ? { title: titleOverride, titleOverridden: true } : {}),
            ...(shouldUpdateCronAutomationId ? { cronAutomationId } : {}),
        };
    });
}
export function buildTaskListResult(params: BuildTaskListParams): BuildTaskListResult {
    const query = params.search?.trim().toLocaleLowerCase() ?? "";
    const rows = mergeTaskIndexRowsWithSessions({ taskIndexItems: params.taskIndexItems, sessions: params.sessions, });
    const tasks = joinTaskListMembershipMeta(rows, {
        unreadAtByTaskId: params.unreadAtByTaskId,
        terminalStatusByTaskId: params.terminalStatusByTaskId,
        titleOverrideByTaskId: params.titleOverrideByTaskId,
        cronAutomationIdByTaskId: params.cronAutomationIdByTaskId,
    });
    const filtered = tasks.filter((task) => {
        if (params.deletedIds?.has(task.taskId))
            return false;
        const pinned = params.pinnedIds.has(task.taskId);
        const archived = params.archivedIds.has(task.taskId);
        if (!matchesTaskListMembershipKind({ pinned, archived }, params.kind))
            return false;
        if (query && !task.title.toLocaleLowerCase().includes(query))
            return false;
        return true;
    });
    filtered.sort((a, b) => compareLCodeTaskListItems(a, b, params.sortBy));
    const total = filtered.length;
    const items = params.limit === undefined ? filtered : filtered.slice(0, params.limit);
    return { items, total };
}
