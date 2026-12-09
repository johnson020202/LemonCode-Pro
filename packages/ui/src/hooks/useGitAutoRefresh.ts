import { useEffect, useMemo, useRef, useState } from "react";
import type { IDisposable } from "@lcode/rpc";
import type { GitRepositorySummary } from "@lcode/shared";
import { buildGitAutoRefreshWatchPaths, parseGitAutoRefreshWatchPaths, shouldEnableGitAutoRefreshForWorkspace, stringifyGitAutoRefreshWatchPaths } from "@/lib/gitAutoRefresh.js";
import { logger } from "@/logger.js";
import { useWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
const GIT_AUTO_REFRESH_DEBOUNCE_MS = 400;
const GIT_AUTO_REFRESH_MAX_WAIT_MS = 2000;
interface GitWatcherRegistration { subscription: IDisposable; unwatch: () => Promise<void>; }
export function useGitAutoRefresh({ workspacePath, workspaceIdentity, remoteSessionId, gitSummary, gitSummaryWorkspaceKey, enabled, onRefreshGit, livePanelVisible = false, }: {
    workspacePath: string;
    workspaceIdentity?: string | null;
    remoteSessionId?: string | null;
    gitSummary: GitRepositorySummary;
    gitSummaryWorkspaceKey: string;
    enabled: boolean;
    onRefreshGit: () => void;
    livePanelVisible?: boolean;
}) {
    const workspaceServices = useWorkspaceServices(workspacePath, remoteSessionId, workspaceIdentity);
    const { fileWatcherService, systemService } = workspaceServices;
    const refreshRef = useRef(onRefreshGit);
    const currentWorkspaceKey = workspaceIdentity?.trim() || workspacePath;
    const canWatchCurrentWorkspace = shouldEnableGitAutoRefreshForWorkspace({ enabled, currentWorkspaceKey, summaryWorkspaceKey: gitSummaryWorkspaceKey, });
    const [workspacePlatformState, setWorkspacePlatformState] = useState<{ service: typeof systemService; platform: string; } | null>(null);
    const workspacePlatform = workspacePlatformState?.service === systemService ? workspacePlatformState.platform : null;
    useEffect(() => {
        if (!canWatchCurrentWorkspace || !gitSummary.isGitAvailable || !gitSummary.isRepository) {
            return;
        }
        let cancelled = false;
        void systemService
            .info()
            .then((info) => {
            if (!cancelled) {
                setWorkspacePlatformState({ service: systemService, platform: info.platform });
            }
        })
            .catch(() => {
        });
        return () => {
            cancelled = true;
        };
    }, [canWatchCurrentWorkspace, gitSummary.isGitAvailable, gitSummary.isRepository, systemService]);
    const watchPathSignature = useMemo(() => stringifyGitAutoRefreshWatchPaths(canWatchCurrentWorkspace
        ? buildGitAutoRefreshWatchPaths(gitSummary, workspacePlatform ? { platform: workspacePlatform } : null)
        : []), [
        canWatchCurrentWorkspace,
        gitSummary.isGitAvailable,
        gitSummary.isRepository,
        gitSummary.repoRoot,
        gitSummary.workspacePath,
        gitSummary.autoRefreshWatchPaths,
        workspacePlatform,
    ]);
    const watchPaths = useMemo(() => parseGitAutoRefreshWatchPaths(watchPathSignature), [watchPathSignature]);
    refreshRef.current = onRefreshGit;
    useEffect(() => {
        if (!canWatchCurrentWorkspace ||
            !livePanelVisible ||
            workspacePlatform !== "linux" ||
            !gitSummary.isRepository ||
            !gitSummary.isGitAvailable)
            return;
        const timer = setInterval(() => {
            if (document.visibilityState === "visible")
                refreshRef.current();
        }, 2000);
        const onVisible = () => {
            if (document.visibilityState === "visible")
                refreshRef.current();
        };
        window.addEventListener("focus", onVisible);
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            clearInterval(timer);
            window.removeEventListener("focus", onVisible);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [
        canWatchCurrentWorkspace,
        currentWorkspaceKey,
        gitSummary.isGitAvailable,
        gitSummary.isRepository,
        livePanelVisible,
        workspacePlatform,
    ]);
    useEffect(() => {
        let cancelled = false;
        const registrations: GitWatcherRegistration[] = [];
        let debounceTimer: ReturnType<typeof setTimeout> | null = null;
        let maxWaitTimer: ReturnType<typeof setTimeout> | null = null;
        const clearTimers = () => {
            if (debounceTimer !== null)
                clearTimeout(debounceTimer);
            if (maxWaitTimer !== null)
                clearTimeout(maxWaitTimer);
            debounceTimer = maxWaitTimer = null;
        };
        const flushRefresh = () => {
            clearTimers();
            if (!cancelled)
                refreshRef.current();
        };
        const scheduleRefresh = (path: string) => {
            if (cancelled)
                return;
            if (debounceTimer !== null)
                clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
                logger.debug("[GitAutoRefresh] Git \u72B6\u6001\u53D8\u66F4\uFF0C\u5237\u65B0\u4ED3\u5E93\u72B6\u6001", { workspacePath, path, });
                flushRefresh();
            }, GIT_AUTO_REFRESH_DEBOUNCE_MS);
            maxWaitTimer ??= setTimeout(flushRefresh, GIT_AUTO_REFRESH_MAX_WAIT_MS);
        };
        const onVisible = () => {
            if (document.visibilityState === "visible")
                flushRefresh();
        };
        if (watchPaths.length > 0) {
            window.addEventListener("focus", onVisible);
            document.addEventListener("visibilitychange", onVisible);
        }
        for (const watchPath of watchPaths) {
            void fileWatcherService
                .watch({ path: watchPath.path, recursive: watchPath.recursive, })
                .then(({ id }) => {
                if (cancelled) {
                    void fileWatcherService.unwatch({ id });
                    return;
                }
                const subscription = fileWatcherService.onDynamicChange(id)((event) => {
                    scheduleRefresh(event.dirPath);
                });
                registrations.push({ subscription, unwatch: () => fileWatcherService.unwatch({ id }), });
            })
                .catch((error) => {
                if (cancelled) {
                    return;
                }
                logger.warn("[GitAutoRefresh] \u76D1\u542C Git \u5DE5\u4F5C\u533A\u5931\u8D25", {
                    workspacePath,
                    path: watchPath.path,
                    recursive: watchPath.recursive,
                    error: error instanceof Error ? error.message : String(error),
                });
            });
        }
        return () => {
            cancelled = true;
            clearTimers();
            window.removeEventListener("focus", onVisible);
            document.removeEventListener("visibilitychange", onVisible);
            for (const registration of registrations) {
                registration.subscription.dispose();
                void registration.unwatch().catch((error) => {
                    logger.warn("[GitAutoRefresh] \u505C\u6B62\u76D1\u542C Git \u5DE5\u4F5C\u533A\u5931\u8D25", { workspacePath, error: error instanceof Error ? error.message : String(error), });
                });
            }
        };
    }, [currentWorkspaceKey, fileWatcherService, watchPaths, workspacePath]);
}
