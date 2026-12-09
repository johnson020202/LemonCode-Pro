import type { LCodeProvider } from "@lcode/shared";
import { selectWorkspaceLCodeState, useLCodeSessionStore } from "@/store/lcodeSessionStore.js";
import type { WorkspaceLCodeUIState } from "@/store/lcodeSessionStoreTypes.js";
import { useTabStore } from "@/store/TabStoreProvider.js";
import { isWorkspaceTab } from "@/store/tabStore.js";
function resolveChatViewActiveTaskProvider(taskId: string | null, workspaceState: Pick<WorkspaceLCodeUIState, "selectedProvider" | "taskListCache" | "optimisticTaskListByTaskId">): LCodeProvider {
    if (!taskId) {
        return workspaceState.selectedProvider;
    }
    return (workspaceState.optimisticTaskListByTaskId[taskId]?.provider ??
        workspaceState.taskListCache?.find((task) => task.taskId === taskId)?.provider ??
        workspaceState.selectedProvider);
}
export function useChatViewActiveTaskProvider(taskId: string | null, workspacePath: string, workspaceIdentity?: string) {
    const activeTabWorkspaceIdentity = useTabStore((state) => {
        if (!state.activeTabId) {
            return undefined;
        }
        const activeTab = state.tabs.find((tab) => tab.id === state.activeTabId);
        if (!activeTab || !isWorkspaceTab(activeTab) || activeTab.workspacePath !== workspacePath) {
            return undefined;
        }
        return activeTab.workspaceIdentity;
    });
    const resolvedWorkspaceIdentity = workspaceIdentity ?? activeTabWorkspaceIdentity;
    return useLCodeSessionStore((state) => {
        const workspaceState = selectWorkspaceLCodeState(state, workspacePath, resolvedWorkspaceIdentity);
        return resolveChatViewActiveTaskProvider(taskId, workspaceState);
    });
}
