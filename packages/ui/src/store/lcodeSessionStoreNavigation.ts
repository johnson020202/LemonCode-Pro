import { createTaskNavigationHistory, goBack as navGoBack, goForward as navGoForward, pushAutomationsNavEntry, pushPluginStoreNavEntry, removeTaskFromHistory, type AutomationsNavigationTab, type WorkspaceNavEntry } from "@/lib/taskNavigationHistory.js";
import type { LCodeSessionStoreState } from "./lcodeSessionStoreTypes.js";
type SetFn = (partial: LCodeSessionStoreState | Partial<LCodeSessionStoreState> | ((state: LCodeSessionStoreState) => LCodeSessionStoreState | Partial<LCodeSessionStoreState>)) => void;
type GetFn = () => LCodeSessionStoreState;
export function createNavigationSlice(set: SetFn, get: GetFn) {
    return {
        taskNavHistory: createTaskNavigationHistory(),
        taskNavPushAutomations: (workspacePath: string, workspaceIdentity?: string, automationId?: string, automationTab?: AutomationsNavigationTab) => {
            set((state) => ({ taskNavHistory: pushAutomationsNavEntry(state.taskNavHistory, workspacePath, workspaceIdentity, automationId, automationTab), }));
        },
        taskNavPushPluginStore: (workspacePath: string, workspaceIdentity?: string) => {
            set((state) => ({ taskNavHistory: pushPluginStoreNavEntry(state.taskNavHistory, workspacePath, workspaceIdentity), }));
        },
        taskNavGoBack: (): WorkspaceNavEntry | null => {
            const state = get();
            const result = navGoBack(state.taskNavHistory);
            if (!result) {
                return null;
            }
            set({ taskNavHistory: result.history });
            return result.entry;
        },
        taskNavGoForward: (): WorkspaceNavEntry | null => {
            const state = get();
            const result = navGoForward(state.taskNavHistory);
            if (!result) {
                return null;
            }
            set({ taskNavHistory: result.history });
            return result.entry;
        },
        removeTaskFromNavHistory: (taskId: string) => {
            set((state) => ({ taskNavHistory: removeTaskFromHistory(state.taskNavHistory, taskId), }));
        },
    };
}
