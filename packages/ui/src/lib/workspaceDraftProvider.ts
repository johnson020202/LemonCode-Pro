import type { LCodeProvider } from "@lcode/shared";
import type { WorkspaceLCodeUIState } from "@/store/lcodeSessionStore.js";
interface ResolveWorkspaceSwitchDraftProviderOptions {
    currentSelectedProvider: LCodeProvider;
    targetWorkspacePath: string;
    targetWorkspaceIdentity?: string;
    workspaces: Record<string, WorkspaceLCodeUIState | undefined>;
}
export function resolveWorkspaceSwitchDraftProvider({ currentSelectedProvider, targetWorkspacePath, targetWorkspaceIdentity, workspaces, }: ResolveWorkspaceSwitchDraftProviderOptions): LCodeProvider {
    const workspaceKey = targetWorkspaceIdentity?.trim() || targetWorkspacePath;
    const targetWorkspaceState = workspaces[workspaceKey] ?? workspaces[targetWorkspacePath];
    return targetWorkspaceState?.selectedProvider ?? currentSelectedProvider;
}
