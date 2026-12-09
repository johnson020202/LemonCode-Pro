import type { LCodeProvider } from "@lcode/shared";
import { useCallback } from "react";
import { usePlatform } from "@/hooks/usePlatform.js";
import { useTaskNativeSessionLogFile } from "@/hooks/useTaskNativeSessionLogFile.js";
import { useTaskSessionFilePath } from "@/hooks/useTaskSessionFilePath.js";
import { useWorkspaceOpenInEditorTarget } from "@/hooks/useWorkspaceOpenInEditorTarget.js";
import { logger } from "@/logger.js";
interface TaskPathState { loading: boolean; path: string | null; exists: boolean; }
interface TaskListItemContextActionsResult {
    taskSessionFile: TaskPathState;
    taskNativeSessionLogFile: TaskPathState;
    fileManagerLabel: string;
    handleCopyText: (label: string, value: string | null) => Promise<void>;
    handleOpenTaskPathInFileManager: () => Promise<void>;
}
export function useTaskListItemContextActions({ workspacePath, remoteSessionId, workspaceIdentity, taskId, provider, intl, loadTaskPaths = true, }: {
    workspacePath: string;
    remoteSessionId?: string;
    workspaceIdentity?: string;
    taskId: string;
    provider?: LCodeProvider;
    intl: { formatMessage: (desc: { id: string; }, values?: Record<string, string>) => string; };
    loadTaskPaths?: boolean;
}): TaskListItemContextActionsResult {
    const platform = usePlatform();
    const workspaceOpenTarget = useWorkspaceOpenInEditorTarget({ workspacePath, workspaceIdentity, workspaceRemoteSessionId: remoteSessionId, });
    const taskSessionFile = useTaskSessionFilePath(workspacePath, taskId, workspaceIdentity, { enabled: loadTaskPaths, });
    const taskNativeSessionLogFile = useTaskNativeSessionLogFile(workspacePath, taskId, provider ?? null, workspaceIdentity, { enabled: loadTaskPaths });
    const handleCopyText = useCallback(async (label: string, value: string | null) => {
        if (!value) {
            return;
        }
        try {
            await navigator.clipboard.writeText(value);
            logger.info(`[TaskListItem] ${label} 已复制: ${value}`);
        }
        catch (error) {
            logger.warn("[TaskListItem] \u590D\u5236\u6587\u672C\u5931\u8D25", { label, value, error: error instanceof Error ? error.message : String(error), });
        }
    }, []);
    const handleOpenTaskPathInFileManager = useCallback(async () => {
        const hasRemoteWorkspaceScope = Boolean(remoteSessionId || workspaceIdentity?.trim() || workspaceOpenTarget.isRemoteWorkspace);
        if (hasRemoteWorkspaceScope) {
            if (workspaceOpenTarget.remoteTarget?.kind !== "wsl") {
                logger.warn("[TaskListItem] \u8FDC\u7A0B workspace \u4E0D\u652F\u6301\u672C\u673A\u6587\u4EF6\u7BA1\u7406\u5668", {
                    taskId,
                    path: workspacePath,
                    remoteKind: workspaceOpenTarget.remoteTarget?.kind ?? "unresolved",
                });
                return;
            }
            const result = await platform.openInEditor("explorer", workspacePath, { pathKind: "directory", remoteTarget: workspaceOpenTarget.remoteTarget, workspaceIdentity, });
            if (!result.success) {
                logger.warn("[TaskListItem] \u6253\u5F00 WSL workspace \u8DEF\u5F84\u5931\u8D25", { taskId, path: workspacePath, error: result.error ?? "unknown-error", });
            }
            return;
        }
        const isMac = isMacLike();
        const isWindows = isWindowsLike();
        if (isMac || isWindows) {
            const editorId = isMac ? "finder" : "explorer";
            const result = await platform.openInEditor(editorId, workspacePath);
            if (result.success) {
                return;
            }
        }
        const result = await platform.openInFileManager(workspacePath);
        if (!result.success) {
            logger.warn("[TaskListItem] \u6253\u5F00 workspace \u8DEF\u5F84\u5931\u8D25", { taskId, path: workspacePath, error: result.error ?? "unknown-error", });
        }
    }, [
        platform,
        remoteSessionId,
        taskId,
        workspaceIdentity,
        workspaceOpenTarget.isRemoteWorkspace,
        workspaceOpenTarget.remoteTarget,
        workspacePath,
    ]);
    return {
        taskSessionFile,
        taskNativeSessionLogFile,
        fileManagerLabel: getFileManagerLabel(intl),
        handleCopyText,
        handleOpenTaskPathInFileManager,
    };
}
function isMacLike(): boolean {
    if (typeof navigator === "undefined") {
        return false;
    }
    return /mac/i.test(navigator.userAgent);
}
function isWindowsLike(): boolean {
    if (typeof navigator === "undefined") {
        return false;
    }
    return /windows/i.test(navigator.userAgent);
}
function getFileManagerLabel(intl: { formatMessage: (desc: { id: string; }, values?: Record<string, string>) => string; }) {
    if (isMacLike()) {
        return intl.formatMessage({ id: "appHeader.openInFinder" });
    }
    if (isWindowsLike()) {
        return intl.formatMessage({ id: "appHeader.openInFileExplorer" });
    }
    return intl.formatMessage({ id: "appHeader.openInFileManager" });
}
