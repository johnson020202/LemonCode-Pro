import { useCallback } from "react";
import type { OpenInEditorRemoteTarget } from "@lcode/shared";
import { toast } from "@/components/ui/toast.js";
import { usePlatform } from "@/hooks/usePlatform.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { getContainingDirectoryPath } from "@/lib/path.js";
import { logger } from "@/logger.js";
interface FileContextActionOptions {
    canOpenLocalFileManager?: boolean;
    isRemoteWorkspace?: boolean;
    remoteTarget?: OpenInEditorRemoteTarget;
    workspaceIdentity?: string;
    openFailedMessage?: string;
}
interface FileContextActionTarget { path: string; relativePath?: string; deleted?: boolean; kind?: "file" | "directory"; }
function resolveFileManagerOpenPath(target: FileContextActionTarget): string {
    if (target.kind === "directory") {
        return target.path;
    }
    return getContainingDirectoryPath(target.path) ?? target.path;
}
export function useFileContextActions(options: FileContextActionOptions = {}) {
    const platform = usePlatform();
    const { intl } = useLCodeIntl();
    const canOpenLocalFileManager = Boolean(options.canOpenLocalFileManager);
    const isRemoteWorkspace = Boolean(options.isRemoteWorkspace);
    const remoteTarget = options.remoteTarget;
    const workspaceIdentity = options.workspaceIdentity;
    const openFailedMessage = options.openFailedMessage ?? intl.formatMessage({ id: "appHeader.openInFileManagerFailed" });
    const canRevealInFileManager = useCallback((target: FileContextActionTarget) => canOpenLocalFileManager &&
        !target.deleted &&
        (!isRemoteWorkspace || remoteTarget?.kind === "wsl"), [canOpenLocalFileManager, isRemoteWorkspace, remoteTarget?.kind]);
    const copyPathText = useCallback(async (path: string) => {
        if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
            logger.warn("[FileContextActions] \u590D\u5236\u6587\u4EF6\u8DEF\u5F84\u5931\u8D25", { path, error: "clipboard-unavailable", });
            return;
        }
        try {
            await navigator.clipboard.writeText(path);
            logger.info("[FileContextActions] \u6587\u4EF6\u8DEF\u5F84\u5DF2\u590D\u5236", { path });
        }
        catch (error) {
            logger.warn("[FileContextActions] \u590D\u5236\u6587\u4EF6\u8DEF\u5F84\u5931\u8D25", { path, error: error instanceof Error ? error.message : String(error), });
        }
    }, []);
    const copyPath = useCallback((target: FileContextActionTarget) => copyPathText(target.path), [copyPathText]);
    const copyAbsolutePath = copyPath;
    const copyRelativePath = useCallback((target: FileContextActionTarget) => copyPathText(target.relativePath ?? target.path), [copyPathText]);
    const revealInFileManager = useCallback(async (target: FileContextActionTarget) => {
        if (!canRevealInFileManager(target)) {
            return;
        }
        const openPath = resolveFileManagerOpenPath(target);
        const result = remoteTarget?.kind === "wsl"
            ? await platform.openInEditor("explorer", openPath, { pathKind: "directory", remoteTarget, workspaceIdentity, })
            : await platform.openInFileManager(openPath);
        if (result.success) {
            return;
        }
        logger.warn("[FileContextActions] \u5728\u6587\u4EF6\u7BA1\u7406\u5668\u4E2D\u663E\u793A\u6761\u76EE\u5931\u8D25", { path: target.path, openPath, error: result.error ?? "unknown-error", });
        toast(openFailedMessage);
    }, [canRevealInFileManager, openFailedMessage, platform, remoteTarget, workspaceIdentity]);
    return { canRevealInFileManager, copyAbsolutePath, copyPath, copyRelativePath, revealInFileManager, };
}
