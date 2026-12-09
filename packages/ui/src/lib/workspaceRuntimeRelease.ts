import type { ILCodeTaskService } from "@lcode/services";
import type { WorkspaceTabState } from "@/store/tabStore.js";
import { logger } from "@/logger.js";
export function releaseWorkspaceRuntimeAfterProjectRemoval({ tab, lcodeTaskService, }: {
    tab: Pick<WorkspaceTabState, "workspacePath" | "workspaceIdentity">;
    lcodeTaskService: Pick<ILCodeTaskService, "releaseWorkspacePreparation">;
}): void {
    const workspaceIdentity = tab.workspaceIdentity?.trim() || undefined;
    void lcodeTaskService
        .releaseWorkspacePreparation({ workspacePath: tab.workspacePath, ...(workspaceIdentity ? { workspaceIdentity } : {}), })
        .catch((error: unknown) => {
        logger.error("[WorkspaceSidebarItem] \u79FB\u9664 workspace \u540E\u91CA\u653E runtime \u5931\u8D25", { workspaceKey: workspaceIdentity ?? tab.workspacePath, error, });
    });
}
