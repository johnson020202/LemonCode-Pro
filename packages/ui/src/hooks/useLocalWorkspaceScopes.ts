import { useMemo } from "react";
import { isWorkspaceTab, type WorkspaceTabState } from "@/store/tabStore.js";
function isLocalWorkspaceTab(tab: WorkspaceTabState): boolean {
    return !tab.remoteSessionId && !tab.remoteTarget && !tab.workspaceIdentity;
}
export function useLocalWorkspaceScopes({ workspaceTabs, }: { workspaceTabs: WorkspaceTabState[]; }): WorkspaceTabState[] {
    return useMemo(() => workspaceTabs.filter((tab) => {
        return isWorkspaceTab(tab) && isLocalWorkspaceTab(tab);
    }), [workspaceTabs]);
}
