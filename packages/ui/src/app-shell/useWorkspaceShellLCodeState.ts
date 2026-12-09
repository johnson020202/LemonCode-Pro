import { useShallow } from "zustand/react/shallow";
import { getWorkspaceDisplayedTaskState, selectWorkspaceLCodeState, useLCodeSessionStore, type WorkspaceLCodeUIState } from "@/store/lcodeSessionStore.js";
import { resolveWorkspaceModelConfigSyncScope } from "@/lib/modelConfigSync.js";
import { hasBusyTaskInWorkspaceProvider } from "@/lib/workspaceBusyTaskLock.js";
type WorkspaceShellLCodeState = Pick<WorkspaceLCodeUIState, "activeTaskId" | "draftFocusVersion" | "modelSwitchPending" | "modelSwitchStage" | "selectedProvider" | "selectedSupplierKey" | "configOptions" | "optimisticTaskListByTaskId" | "workspaceInit"> & ReturnType<typeof getWorkspaceDisplayedTaskState>;
export function useWorkspaceShellLCodeState(workspaceAbsPath: string, workspaceIdentity?: string) {
    const workspaceShellLCodeState = useLCodeSessionStore(useShallow((state): WorkspaceShellLCodeState => {
        const workspaceState = selectWorkspaceLCodeState(state, workspaceAbsPath, workspaceIdentity);
        const displayedTaskState = getWorkspaceDisplayedTaskState(workspaceState);
        return {
            activeTaskId: workspaceState.activeTaskId,
            draftFocusVersion: workspaceState.draftFocusVersion,
            modelSwitchPending: workspaceState.modelSwitchPending,
            modelSwitchStage: workspaceState.modelSwitchStage,
            selectedProvider: workspaceState.selectedProvider,
            selectedSupplierKey: workspaceState.selectedSupplierKey,
            configOptions: workspaceState.configOptions,
            optimisticTaskListByTaskId: workspaceState.optimisticTaskListByTaskId,
            workspaceInit: workspaceState.workspaceInit,
            taskStatus: displayedTaskState.taskStatus,
            taskError: displayedTaskState.taskError,
        };
    }));
    const reloadSessionDisabled = useLCodeSessionStore((state) => {
        const workspaceState = selectWorkspaceLCodeState(state, workspaceAbsPath, workspaceIdentity);
        const actionScope = resolveWorkspaceModelConfigSyncScope(workspaceState);
        return hasBusyTaskInWorkspaceProvider(actionScope.provider, workspaceState.taskRuntimeByTaskId, workspaceState.optimisticTaskListByTaskId, workspaceState.taskListCache, workspaceState.activeTaskId);
    });
    return { workspaceShellLCodeState, reloadSessionDisabled };
}
