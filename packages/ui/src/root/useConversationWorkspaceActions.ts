import { useCallback } from "react";
import type { IServiceAccessor } from "@lcode/services";
import { logger } from "@/logger.js";
import type { TabStoreState } from "@/store/tabStore.js";
import { useLCodeSessionStore } from "@/store/lcodeSessionStore.js";
import { usePaneLayoutStore } from "@/v4/paneLayoutStore.js";
import { useWorkbenchGroupStore } from "@/v4/workbenchGroupStore.js";
export function useConversationWorkspaceActions({ services, addTab, setWorkspaceActionError, }: { services: IServiceAccessor; addTab: TabStoreState["addTab"]; setWorkspaceActionError: (error: string | null) => void; }) {
    const handleSelectConversationWorkspace = useCallback((path: string) => {
        logger.info("[Root] select conversation workspace", { path });
        addTab(path, { workspacePurpose: "conversation" });
        setWorkspaceActionError(null);
    }, [addTab, setWorkspaceActionError]);
    const handleResolveConversationWorkspace = useCallback(async () => {
        try {
            const result = await services.fileService.ensureConversationWorkspace();
            setWorkspaceActionError(null);
            return result.path;
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            logger.error("[Root] ensure conversation workspace failed", { error });
            setWorkspaceActionError(message);
            throw error;
        }
    }, [services.fileService, setWorkspaceActionError]);
    const handleEnsureConversationWorkspace = useCallback(async () => {
        const path = await handleResolveConversationWorkspace();
        handleSelectConversationWorkspace(path);
        return path;
    }, [handleResolveConversationWorkspace, handleSelectConversationWorkspace]);
    const handleCreateConversationTask = useCallback(async () => {
        try {
            const path = await handleResolveConversationWorkspace();
            handleSelectConversationWorkspace(path);
            useWorkbenchGroupStore.getState().deactivateActiveGroup();
            usePaneLayoutStore.getState().resetToPrimaryPane();
            useLCodeSessionStore.getState().startDraft(path);
        }
        catch {
        }
    }, [handleResolveConversationWorkspace, handleSelectConversationWorkspace]);
    return {
        handleSelectConversationWorkspace,
        handleResolveConversationWorkspace,
        handleEnsureConversationWorkspace,
        handleCreateConversationTask,
    };
}
