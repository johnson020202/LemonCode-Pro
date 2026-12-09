import type { LCodeTaskRuntimeStatus, LCodeTaskMeta } from "@lcode/shared";
import { mergeTaskWithOptimisticMeta } from "@/lib/lcodeTaskMetaMerge.js";
import { DEFAULT_TASK_UI_STATE, DEFAULT_WORKSPACE_INIT_STATE, DEFAULT_TASK_RUNTIME_STATE, createDefaultWorkspaceState, getDefaultWorkspaceState, type LCodeSessionStoreState, type WorkspaceInitState, type TaskRuntimeState, type WorkspaceLCodeUIState } from "./lcodeSessionStoreTypes.js";
export function resolveWorkspaceStateKey(workspacePath: string, workspaceIdentity?: string): string {
    return workspaceIdentity?.trim() || workspacePath;
}
function copyTaskRecordEntries<T>(record: Record<string, T>, taskIds: ReadonlySet<string>): Record<string, T> {
    const entries = Object.entries(record).filter(([taskId]) => taskIds.has(taskId));
    return entries.length > 0 ? Object.fromEntries(entries) : {};
}
function collectIdentityTaskIds(baseState: WorkspaceLCodeUIState, workspaceIdentity: string): Set<string> {
    const normalizedIdentity = workspaceIdentity.trim();
    const taskIds = new Set<string>();
    for (const task of baseState.taskListCache ?? []) {
        if (task.workspaceIdentity?.trim() === normalizedIdentity) {
            taskIds.add(task.taskId);
        }
    }
    for (const task of Object.values(baseState.optimisticTaskListByTaskId)) {
        if (task.workspaceIdentity?.trim() === normalizedIdentity) {
            taskIds.add(task.taskId);
        }
    }
    return taskIds;
}
function createIdentityWorkspaceStateSeed(baseState: WorkspaceLCodeUIState | undefined, workspaceIdentity?: string): WorkspaceLCodeUIState {
    if (!baseState) {
        return createDefaultWorkspaceState(getDefaultWorkspaceState().selectedProvider);
    }
    const seededState = createDefaultWorkspaceState(baseState.selectedProvider);
    const migratedTaskIds = workspaceIdentity
        ? collectIdentityTaskIds(baseState, workspaceIdentity)
        : new Set<string>();
    const migratedTaskListCache = baseState.taskListCache?.filter((task) => migratedTaskIds.has(task.taskId)) ?? null;
    return {
        ...seededState,
        selectedSupplierKey: baseState.selectedSupplierKey,
        isGhostSupplier: baseState.isGhostSupplier,
        supplierMismatchReason: baseState.supplierMismatchReason,
        configOptions: baseState.configOptions,
        configOptionsStatus: baseState.configOptionsStatus,
        slashCommands: baseState.slashCommands,
        ...(migratedTaskIds.size > 0
            ? {
                activeTaskId: baseState.activeTaskId && migratedTaskIds.has(baseState.activeTaskId)
                    ? baseState.activeTaskId
                    : seededState.activeTaskId,
                optimisticTaskListByTaskId: copyTaskRecordEntries(baseState.optimisticTaskListByTaskId, migratedTaskIds),
                taskConfigOptionsByTaskId: copyTaskRecordEntries(baseState.taskConfigOptionsByTaskId, migratedTaskIds),
                taskConfigOptionsStatusByTaskId: copyTaskRecordEntries(baseState.taskConfigOptionsStatusByTaskId, migratedTaskIds),
                taskListCache: migratedTaskListCache,
                taskListVersion: baseState.taskListVersion,
                taskRuntimeByTaskId: copyTaskRecordEntries(baseState.taskRuntimeByTaskId, migratedTaskIds),
                taskUiByTaskId: copyTaskRecordEntries(baseState.taskUiByTaskId, migratedTaskIds),
                taskUnreadByTaskId: copyTaskRecordEntries(baseState.taskUnreadByTaskId, migratedTaskIds),
            }
            : {}),
    };
}
export function getWorkspaceState(state: LCodeSessionStoreState, workspacePath: string, workspaceIdentity?: string): WorkspaceLCodeUIState {
    const baseState = state.workspaces[workspacePath] ?? getDefaultWorkspaceState();
    const workspaceKey = resolveWorkspaceStateKey(workspacePath, workspaceIdentity);
    if (workspaceKey === workspacePath) {
        return baseState;
    }
    const identityState = state.workspaces[workspaceKey];
    if (!identityState) {
        return baseState;
    }
    return identityState;
}
export function updateWorkspaceState(state: LCodeSessionStoreState, workspacePath: string, updater: (current: WorkspaceLCodeUIState) => WorkspaceLCodeUIState, workspaceIdentity?: string): Pick<LCodeSessionStoreState, "workspaces"> {
    const workspaceKey = resolveWorkspaceStateKey(workspacePath, workspaceIdentity);
    const current = workspaceKey === workspacePath
        ? getWorkspaceState(state, workspacePath, workspaceIdentity)
        : (state.workspaces[workspaceKey] ??
            createIdentityWorkspaceStateSeed(state.workspaces[workspacePath], workspaceIdentity));
    const nextWorkspaceState = updater(current);
    if (nextWorkspaceState === current) {
        return { workspaces: state.workspaces };
    }
    if (workspaceKey === workspacePath) {
        return { workspaces: { ...state.workspaces, [workspacePath]: nextWorkspaceState, }, };
    }
    return { workspaces: { ...state.workspaces, [workspaceKey]: nextWorkspaceState, }, };
}
export function getTaskRuntimeState(workspaceState: WorkspaceLCodeUIState, taskId: string): TaskRuntimeState {
    return workspaceState.taskRuntimeByTaskId[taskId] ?? DEFAULT_TASK_RUNTIME_STATE;
}
interface WorkspaceDisplayedTaskState { taskStatus: LCodeTaskRuntimeStatus; taskError: string | null; }
export function getWorkspaceDisplayedTaskState(workspaceState: WorkspaceLCodeUIState): WorkspaceDisplayedTaskState {
    if (!workspaceState.activeTaskId) {
        return { taskStatus: workspaceState.draftRuntime.status, taskError: workspaceState.draftRuntime.error, };
    }
    const runtimeState = getTaskRuntimeState(workspaceState, workspaceState.activeTaskId);
    return { taskStatus: runtimeState.status, taskError: runtimeState.error, };
}
export function getTaskUiState(workspaceState: WorkspaceLCodeUIState, taskId: string) {
    return workspaceState.taskUiByTaskId[taskId] ?? DEFAULT_TASK_UI_STATE;
}
export function getTaskMeta(workspaceState: WorkspaceLCodeUIState | Partial<Pick<WorkspaceLCodeUIState, "optimisticTaskListByTaskId" | "taskListCache">>, taskId: string): LCodeTaskMeta | null {
    const optimisticTask = workspaceState.optimisticTaskListByTaskId?.[taskId];
    const cachedTask = workspaceState.taskListCache?.find((task) => task.taskId === taskId) ?? null;
    if (!optimisticTask) {
        return cachedTask;
    }
    if (!cachedTask) {
        return optimisticTask;
    }
    return mergeTaskWithOptimisticMeta(cachedTask, optimisticTask);
}
export function getVisibleTaskMetas(workspaceState: WorkspaceLCodeUIState | Partial<Pick<WorkspaceLCodeUIState, "optimisticTaskListByTaskId" | "taskListCache">>): LCodeTaskMeta[] {
    const taskById = new Map<string, LCodeTaskMeta>();
    for (const task of workspaceState.taskListCache ?? []) {
        taskById.set(task.taskId, task);
    }
    for (const task of Object.values(workspaceState.optimisticTaskListByTaskId ?? {})) {
        taskById.set(task.taskId, getTaskMeta(workspaceState, task.taskId) ?? task);
    }
    return Array.from(taskById.values());
}
const RUNNING_WORKSPACE_TASK_STATUSES = new Set(["creating", "restoring", "streaming"]);
export function hasRunningWorkspaceTask(workspaceState: Pick<WorkspaceLCodeUIState, "taskRuntimeByTaskId" | "optimisticTaskListByTaskId" | "taskListCache">): boolean {
    const runtimeBusy = Object.values(workspaceState.taskRuntimeByTaskId).some((runtime) => RUNNING_WORKSPACE_TASK_STATUSES.has(runtime.status) || Boolean(runtime.activeInputId?.trim()));
    if (runtimeBusy)
        return true;
    return getVisibleTaskMetas(workspaceState).some((task) => task.status === "running");
}
export function getTaskUnreadIndicator(workspaceState: WorkspaceLCodeUIState | Partial<Pick<WorkspaceLCodeUIState, "optimisticTaskListByTaskId" | "taskListCache" | "taskUnreadByTaskId">>, taskId: string, fallbackTask?: Pick<LCodeTaskMeta, "unreadAt">): boolean {
    const storedTask = getTaskMeta(workspaceState, taskId);
    return (Boolean((storedTask ?? fallbackTask)?.unreadAt) ||
        workspaceState.taskUnreadByTaskId?.[taskId] === true);
}
export function selectWorkspaceLCodeState(state: LCodeSessionStoreState, workspacePath: string, workspaceIdentity?: string) {
    return getWorkspaceState(state, workspacePath, workspaceIdentity);
}
export function getWorkspaceInitState(workspaceState: Pick<WorkspaceLCodeUIState, "workspaceInit">): WorkspaceInitState {
    return workspaceState.workspaceInit ?? DEFAULT_WORKSPACE_INIT_STATE;
}
