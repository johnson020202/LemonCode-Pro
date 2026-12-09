import type { LCodeTaskMeta } from "@lcode/shared";
import { getPathLeaf } from "@/lib/path.js";
import { buildTaskWorkspaceKey } from "@/lib/taskQueryCache.js";
import type { WorkspaceTabState } from "@/store/tabStore.js";
interface TaskFileTreeTarget { workspacePath: string; workspaceName: string; workspaceIdentity?: string; workspaceRemoteSessionId?: string; }
function resolveTaskFileTreeTarget(task: LCodeTaskMeta, tab: WorkspaceTabState | undefined): TaskFileTreeTarget | null {
    const taskIsRemote = Boolean(task.workspaceIdentity?.trim());
    const tabIsRemote = Boolean(tab?.workspaceIdentity?.trim() || tab?.remoteTarget || tab?.remoteSessionId);
    const matchingTab = tab &&
        buildTaskWorkspaceKey(tab.workspacePath, tab.workspaceIdentity) ===
            buildTaskWorkspaceKey(task.workspacePath, task.workspaceIdentity) &&
        taskIsRemote === tabIsRemote
        ? tab
        : undefined;
    if (tab && !matchingTab) {
        return null;
    }
    const isRemoteWorkspace = Boolean(task.workspaceIdentity?.trim() || matchingTab?.remoteTarget || matchingTab?.remoteSessionId);
    if (isRemoteWorkspace && !matchingTab?.remoteSessionId) {
        return null;
    }
    return {
        workspacePath: task.workspacePath,
        workspaceName: matchingTab?.label || getPathLeaf(task.workspacePath) || task.workspacePath,
        ...(task.workspaceIdentity?.trim() ? { workspaceIdentity: task.workspaceIdentity } : {}),
        ...(matchingTab?.remoteSessionId
            ? { workspaceRemoteSessionId: matchingTab.remoteSessionId }
            : {}),
    };
}
export function resolveTaskFileTreeTargetFromTabs(task: LCodeTaskMeta, tabs: readonly WorkspaceTabState[]): TaskFileTreeTarget | null {
    for (const tab of tabs) {
        const target = resolveTaskFileTreeTarget(task, tab);
        if (target) {
            return target;
        }
    }
    if (!task.workspaceIdentity?.trim()) {
        return resolveTaskFileTreeTarget(task, undefined);
    }
    return null;
}
