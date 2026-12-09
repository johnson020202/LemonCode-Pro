import { useLCodeSessionStore, selectWorkspaceLCodeState } from "../store/lcodeSessionStore.js";
export function useSlashCommands(workspacePath: string, workspaceIdentity?: string) {
    return useLCodeSessionStore((state) => selectWorkspaceLCodeState(state, workspacePath, workspaceIdentity).slashCommands);
}
