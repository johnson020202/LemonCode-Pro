import { useMemo } from "react";
import type { WorkspacePurpose } from "@lcode/shared";
import { useTabStore } from "@/store/TabStoreProvider.js";
import { isWorkspaceTab, type WorkspaceTabState } from "@/store/tabStore.js";
import { useLocalWorkspaceScopes } from "@/hooks/useLocalWorkspaceScopes.js";
interface AutomationProjectOption { workspacePath: string; label: string; workspacePurpose?: WorkspacePurpose; }
export function isRemoteAutomationWorkspace(tab: WorkspaceTabState | undefined): boolean {
    return Boolean(tab?.remoteSessionId || tab?.remoteTarget || tab?.workspaceIdentity);
}
interface AutomationProjectOptionsConfig { includeConversationWorkspace?: boolean; }
function resolveAutomationProjectOptions(workspaceTabs: WorkspaceTabState[], config: AutomationProjectOptionsConfig = {}): AutomationProjectOption[] {
    const result: AutomationProjectOption[] = [];
    let conversationWorkspaceIncluded = false;
    for (const tab of workspaceTabs) {
        if (tab.availability === "unavailable-local-directory")
            continue;
        if (tab.workspacePurpose === "conversation") {
            if (!config.includeConversationWorkspace || conversationWorkspaceIncluded) {
                continue;
            }
            conversationWorkspaceIncluded = true;
            result.push({ workspacePath: tab.workspacePath, label: "default", workspacePurpose: "conversation", });
            continue;
        }
        result.push({ workspacePath: tab.workspacePath, label: tab.label || workspaceBasename(tab.workspacePath), });
    }
    return result;
}
export function useAutomationProjectOptions(config: AutomationProjectOptionsConfig = {}): AutomationProjectOption[] {
    const tabs = useTabStore((state) => state.tabs);
    const workspaceTabs = useMemo(() => tabs.filter(isWorkspaceTab), [tabs]);
    const localWorkspaceTabs = useLocalWorkspaceScopes({ workspaceTabs });
    const includeConversationWorkspace = config.includeConversationWorkspace === true;
    return useMemo(() => resolveAutomationProjectOptions(localWorkspaceTabs, { includeConversationWorkspace, }), [includeConversationWorkspace, localWorkspaceTabs]);
}
function workspaceBasename(path: string): string {
    return path.replace(/\\/g, "/").split("/").filter(Boolean).pop() ?? path;
}
