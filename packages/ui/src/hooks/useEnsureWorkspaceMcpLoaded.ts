import { useEffect } from "react";
import { useServices } from "@/hooks/useServices.js";
import { setMcpStoreDirectoryService, useMcpStore } from "@/store/mcpStore.js";
export function useEnsureWorkspaceMcpLoaded(workspaceAbsPath: string, workspaceIdentity: string | undefined, rpcReady: boolean) {
    const services = useServices();
    useEffect(() => {
        if (!rpcReady) {
            return;
        }
        setMcpStoreDirectoryService(services.mcpSyncService);
        return () => {
            setMcpStoreDirectoryService(null);
        };
    }, [rpcReady, services.mcpSyncService]);
    useEffect(() => {
        if (!rpcReady) {
            return;
        }
        void useMcpStore
            .getState()
            .ensureLoadedForWorkspace(workspaceAbsPath, services.mcpSyncService, workspaceIdentity);
    }, [rpcReady, services.mcpSyncService, workspaceAbsPath, workspaceIdentity]);
}
