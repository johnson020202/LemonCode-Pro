import type { GitChangeSourceId } from "@lcode/shared";
import { normalizeWorkspaceSidePaneState, type WorkspaceSidePaneState } from "@/lib/workspaceSidePane.js";
interface TaskSidePaneMemoryState {
    sidePaneState: WorkspaceSidePaneState | null;
    isSidePaneCollapsed: boolean;
    sidePaneCollapsedByOwner: Record<string, boolean>;
    activeGitSourceId: GitChangeSourceId;
    browserUrls: Record<string, string>;
    browserUrl: string | null;
}
const DEFAULT_TASK_SIDE_PANE_MEMORY_STATE: TaskSidePaneMemoryState = {
    sidePaneState: null,
    isSidePaneCollapsed: true,
    sidePaneCollapsedByOwner: {},
    activeGitSourceId: "unstaged",
    browserUrls: {},
    browserUrl: null,
};
const TASK_SIDE_PANE_MEMORY_MAX_ENTRIES = 50;
const DRAFT_SIDE_PANE_OWNER_KEY = "__draft__";
const taskSidePaneMemory = new Map<string, TaskSidePaneMemoryState>();
function touchTaskSidePaneMemoryEntry(key: string, state: TaskSidePaneMemoryState): TaskSidePaneMemoryState {
    taskSidePaneMemory.delete(key);
    taskSidePaneMemory.set(key, state);
    return state;
}
function pruneTaskSidePaneMemory(): void {
    while (taskSidePaneMemory.size > TASK_SIDE_PANE_MEMORY_MAX_ENTRIES) {
        const oldestKey = taskSidePaneMemory.keys().next().value;
        if (!oldestKey) {
            return;
        }
        taskSidePaneMemory.delete(oldestKey);
    }
}
export function buildTaskSidePaneMemoryKey({ workspacePath, workspaceIdentity, taskId, }: { workspacePath: string; workspaceIdentity?: string; taskId: string | null; }): string | null {
    void taskId;
    const workspaceKey = workspaceIdentity?.trim() || workspacePath;
    return workspaceKey.trim() ? workspaceKey : null;
}
export function readTaskSidePaneMemoryState(key: string | null): TaskSidePaneMemoryState {
    if (!key) {
        return DEFAULT_TASK_SIDE_PANE_MEMORY_STATE;
    }
    const state = taskSidePaneMemory.get(key);
    if (!state) {
        return DEFAULT_TASK_SIDE_PANE_MEMORY_STATE;
    }
    const normalizedState = {
        ...DEFAULT_TASK_SIDE_PANE_MEMORY_STATE,
        ...state,
        sidePaneState: normalizeWorkspaceSidePaneState(state.sidePaneState),
        sidePaneCollapsedByOwner: { ...DEFAULT_TASK_SIDE_PANE_MEMORY_STATE.sidePaneCollapsedByOwner, ...state.sidePaneCollapsedByOwner, },
    };
    return touchTaskSidePaneMemoryEntry(key, normalizedState);
}
export function saveTaskSidePaneMemoryState(key: string | null, patch: Partial<TaskSidePaneMemoryState>): void {
    if (!key) {
        return;
    }
    const nextState = {
        ...DEFAULT_TASK_SIDE_PANE_MEMORY_STATE,
        ...taskSidePaneMemory.get(key),
        ...patch,
        sidePaneCollapsedByOwner: {
            ...DEFAULT_TASK_SIDE_PANE_MEMORY_STATE.sidePaneCollapsedByOwner,
            ...taskSidePaneMemory.get(key)?.sidePaneCollapsedByOwner,
            ...patch.sidePaneCollapsedByOwner,
        },
    };
    nextState.sidePaneState = normalizeWorkspaceSidePaneState(nextState.sidePaneState);
    touchTaskSidePaneMemoryEntry(key, nextState);
    pruneTaskSidePaneMemory();
}
export function getSidePaneCollapsedPreference(state: TaskSidePaneMemoryState, ownerTaskId: string | null | undefined): boolean | undefined {
    return state.sidePaneCollapsedByOwner[ownerTaskId ?? DRAFT_SIDE_PANE_OWNER_KEY];
}
export function saveTaskSidePaneCollapsedPreference(key: string | null, ownerTaskId: string | null | undefined, isSidePaneCollapsed: boolean): void {
    if (!key)
        return;
    const state = readTaskSidePaneMemoryState(key);
    const ownerKey = ownerTaskId ?? DRAFT_SIDE_PANE_OWNER_KEY;
    saveTaskSidePaneMemoryState(key, {
        isSidePaneCollapsed,
        sidePaneCollapsedByOwner: { ...state.sidePaneCollapsedByOwner, [ownerKey]: isSidePaneCollapsed, },
    });
}
