import { useEffect, useState } from "react";
import type { IDisposable } from "@lcode/rpc";
import type { IFileWatcherService } from "@lcode/services";
import type { FileWatchEvent } from "@lcode/shared";
import { logger } from "@/logger.js";
import { getContainingDirectoryPath } from "@/lib/path.js";
interface PptxFileWatchSnapshot {
    filePath: string | null;
    fileWatcherService: IFileWatcherService | null;
    ready: boolean;
    reloadGeneration: number;
}
function normalizeFileWatchPathForCompare(path: string): string {
    const normalized = path.trim().replaceAll("\\", "/").replace(/\/+$/, "");
    return /^[a-zA-Z]:\//.test(normalized) || normalized.startsWith("//")
        ? normalized.toLowerCase()
        : normalized;
}
function shouldReloadPptxPreviewForWatchEvent(event: FileWatchEvent, filePath: string): boolean {
    if (!event.changedPath) {
        return true;
    }
    return (normalizeFileWatchPathForCompare(event.changedPath) ===
        normalizeFileWatchPathForCompare(filePath));
}
export function usePptxFileWatch({ filePath, fileWatcherService, }: { filePath: string | null; fileWatcherService: IFileWatcherService; }): { ready: boolean; reloadGeneration: number; } {
    const [snapshot, setSnapshot] = useState<PptxFileWatchSnapshot>({ filePath: null, fileWatcherService: null, ready: false, reloadGeneration: 0, });
    useEffect(() => {
        let cancelled = false;
        let watcherId: string | null = null;
        let subscription: IDisposable | null = null;
        setSnapshot({ filePath, fileWatcherService, ready: false, reloadGeneration: 0, });
        if (!filePath) {
            return () => {
                cancelled = true;
            };
        }
        const directoryPath = getContainingDirectoryPath(filePath);
        if (!directoryPath) {
            setSnapshot({ filePath, fileWatcherService, ready: true, reloadGeneration: 0, });
            return () => {
                cancelled = true;
            };
        }
        void fileWatcherService
            .watch({ path: directoryPath })
            .then(({ id }) => {
            if (cancelled) {
                void fileWatcherService.unwatch({ id });
                return;
            }
            watcherId = id;
            subscription = fileWatcherService.onDynamicChange(id)((event) => {
                if (!shouldReloadPptxPreviewForWatchEvent(event, filePath)) {
                    return;
                }
                logger.debug("[PptxFileWatch] \u6E90\u6587\u4EF6\u53D1\u751F\u53D8\u5316\uFF0C\u5237\u65B0\u5DF2\u6253\u5F00\u9884\u89C8", { path: filePath, changedPath: event.changedPath, });
                setSnapshot((current) => current.filePath === filePath && current.fileWatcherService === fileWatcherService
                    ? {
                        ...current,
                        ready: true,
                        reloadGeneration: current.reloadGeneration + 1,
                    }
                    : current);
            });
            setSnapshot((current) => current.filePath === filePath && current.fileWatcherService === fileWatcherService
                ? { ...current, ready: true }
                : current);
        })
            .catch((error: unknown) => {
            if (cancelled) {
                return;
            }
            logger.warn("[PptxFileWatch] \u76D1\u542C PPTX \u6240\u5728\u76EE\u5F55\u5931\u8D25", { path: filePath, directoryPath, error: error instanceof Error ? error.message : String(error), });
            setSnapshot((current) => current.filePath === filePath && current.fileWatcherService === fileWatcherService
                ? { ...current, ready: true }
                : current);
        });
        return () => {
            cancelled = true;
            subscription?.dispose();
            if (watcherId) {
                void fileWatcherService.unwatch({ id: watcherId }).catch((error: unknown) => {
                    logger.warn("[PptxFileWatch] \u505C\u6B62\u76D1\u542C PPTX \u6240\u5728\u76EE\u5F55\u5931\u8D25", { path: filePath, error: error instanceof Error ? error.message : String(error), });
                });
            }
        };
    }, [filePath, fileWatcherService]);
    return snapshot.filePath === filePath && snapshot.fileWatcherService === fileWatcherService
        ? { ready: snapshot.ready, reloadGeneration: snapshot.reloadGeneration, }
        : { ready: false, reloadGeneration: 0 };
}
