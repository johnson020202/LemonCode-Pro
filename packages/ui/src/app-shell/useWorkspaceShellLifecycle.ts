import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import type { IServiceAccessor } from "@lcode/services";
import type { TaskChatMessage as TestChatMessage } from "@/lib/taskChatMessageTypes.js";
import type { BrowserNavigationRequest } from "@/hooks/useAppPanels.js";
import { logger } from "@/logger.js";
import { getWorkspaceDisplayedTaskState, getWorkspaceInitState, useLCodeSessionStore } from "@/store/lcodeSessionStore.js";
export function useWorkspaceShellLifecycle({ workspaceAbsPath, workspaceIdentity, services, setBrowserNavigationRequest, setTestMessages, }: {
    workspaceAbsPath: string;
    workspaceIdentity?: string;
    services: IServiceAccessor;
    setBrowserNavigationRequest: Dispatch<SetStateAction<BrowserNavigationRequest | null>>;
    setTestMessages: Dispatch<SetStateAction<TestChatMessage[] | null>>;
}) {
    const previousWorkspaceAbsPathRef = useRef(workspaceAbsPath);
    useEffect(() => {
        if (previousWorkspaceAbsPathRef.current === workspaceAbsPath) {
            return;
        }
        previousWorkspaceAbsPathRef.current = workspaceAbsPath;
        setBrowserNavigationRequest(null);
        setTestMessages(null);
    }, [setBrowserNavigationRequest, setTestMessages, workspaceAbsPath]);
    useEffect(() => {
        return () => {
            const currentWorkspaceState = useLCodeSessionStore
                .getState()
                .getWorkspaceState(workspaceAbsPath);
            const displayedTaskState = getWorkspaceDisplayedTaskState(currentWorkspaceState);
            if (currentWorkspaceState.activeTaskId ||
                displayedTaskState.taskStatus === "creating" ||
                displayedTaskState.taskStatus === "streaming") {
                return;
            }
            const workspaceInitState = getWorkspaceInitState(currentWorkspaceState);
            if (workspaceInitState.status === "idle") {
                return;
            }
            const provider = currentWorkspaceState.selectedProvider;
            logger.info(`[App] 回退 workspace 预热状态 workspace=${workspaceAbsPath} provider=${provider}`);
            useLCodeSessionStore
                .getState()
                .setWorkspaceInitAttempts(workspaceAbsPath, 0, workspaceIdentity);
            useLCodeSessionStore
                .getState()
                .setWorkspaceInitState(workspaceAbsPath, "idle", null, workspaceIdentity);
            void services.lcodeTaskService
                .releaseWorkspacePreparation({ workspacePath: workspaceAbsPath, ...(workspaceIdentity ? { workspaceIdentity } : {}), provider, })
                .catch((error: unknown) => {
                logger.error(`[App] 释放 workspace 预热态失败 workspace=${workspaceAbsPath} provider=${provider}:`, error);
            });
        };
    }, [services.lcodeTaskService, workspaceIdentity, workspaceAbsPath]);
}
