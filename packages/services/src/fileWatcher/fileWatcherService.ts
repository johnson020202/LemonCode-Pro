import { watch, type FSWatcher } from "node:fs";
import { resolve } from "node:path";
import { Emitter, Event, type Event as RpcEvent } from "@lcode/rpc";
import type { FileWatchEvent } from "@lcode/shared";
import { createServiceLogger, type ServiceLogger } from "#src/logger/serviceLogger.js";
import type { IFileWatcherService } from "./fileWatcher.js";
import { registerMemoryDiagnosticsProvider } from "#src/memoryDiagnostics.js";
const DEBOUNCE_MS = 150;
const MAX_WAIT_MS = 500;
interface WatcherInstance {
  path: string;
  watcher: FSWatcher;
  changeEmitter: Emitter<FileWatchEvent>;
  debounceTimer: ReturnType<typeof setTimeout> | null;
  maxWaitTimer: ReturnType<typeof setTimeout> | null;
  pendingChangedPaths: Set<string>;
  hasUnknownChangedPath: boolean;
}
function resolveFileWatchChangedPath(
  watchedDirectoryPath: string,
  fileName: string | Buffer | null,
): string | undefined {
  if (fileName === null) {
    return undefined;
  }
  const normalizedFileName = fileName.toString().trim();
  return normalizedFileName ? resolve(watchedDirectoryPath, normalizedFileName) : undefined;
}
export function createFileWatcherService(options?: { logger?: ServiceLogger; }): IFileWatcherService {
  const log = options?.logger ?? createServiceLogger("file-watcher");
  const watchers = new Map<string, WatcherInstance>();
  let nextId = 0;
  const memoryDiagnostics = registerMemoryDiagnosticsProvider("fileWatcher", () => ({ open: watchers.size, }));
  function cleanup(id: string): void {
    const w = watchers.get(id);
    if (!w) return;
    if (w.debounceTimer) clearTimeout(w.debounceTimer);
    if (w.maxWaitTimer) clearTimeout(w.maxWaitTimer);
    w.watcher.close();
    w.changeEmitter.dispose();
    watchers.delete(id);
  }
  return {
    async watch(params: { path: string; recursive?: boolean }): Promise<{ id: string }> {
      const id = String(nextId++);
      const changeEmitter = new Emitter<FileWatchEvent>();
      const recursive = params.recursive ?? false;
      let fsWatcher: FSWatcher;
      try {
        fsWatcher = watch(params.path, { recursive }, (_eventType, fileName) => {
          const instance = watchers.get(id);
          if (!instance) return;
          const changedPath = resolveFileWatchChangedPath(instance.path, fileName);
          if (changedPath && !instance.hasUnknownChangedPath) {
            instance.pendingChangedPaths.add(changedPath);
            if (instance.pendingChangedPaths.size > 1) {
              instance.hasUnknownChangedPath = true;
              instance.pendingChangedPaths.clear();
            }
          } else if (!changedPath) {
            instance.hasUnknownChangedPath = true;
            instance.pendingChangedPaths.clear();
          }
          const flush = () => {
            if (instance.debounceTimer) clearTimeout(instance.debounceTimer);
            if (instance.maxWaitTimer) clearTimeout(instance.maxWaitTimer);
            instance.debounceTimer = instance.maxWaitTimer = null;
            const onlyChangedPath =
              !instance.hasUnknownChangedPath && instance.pendingChangedPaths.size === 1
                ? instance.pendingChangedPaths.values().next().value
                : undefined;
            instance.pendingChangedPaths.clear();
            instance.hasUnknownChangedPath = false;
            instance.changeEmitter.fire({ dirPath: instance.path, ...(onlyChangedPath ? { changedPath: onlyChangedPath } : {}), });
          };
          if (instance.debounceTimer) clearTimeout(instance.debounceTimer);
          instance.debounceTimer = setTimeout(flush, DEBOUNCE_MS);
          instance.maxWaitTimer ??= setTimeout(flush, MAX_WAIT_MS);
        });
      } catch (error) {
        changeEmitter.dispose();
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`无法监视目录 '${params.path}': ${message}`);
      }
      fsWatcher.on("error", (error) => {
        const instance = watchers.get(id);
        if (instance) {
          log.warn(undefined, "文件监听器异常，清理 watcher", { id, path: instance.path, error: error instanceof Error ? error.message : String(error), });
          instance.changeEmitter.fire({ dirPath: instance.path });
          cleanup(id);
        }
      });
      watchers.set(id, {
        path: params.path,
        watcher: fsWatcher,
        changeEmitter,
        debounceTimer: null,
        maxWaitTimer: null,
        pendingChangedPaths: new Set(),
        hasUnknownChangedPath: false,
      });
      return { id };
    },
    async unwatch(params: { id: string }): Promise<void> {
      cleanup(params.id);
    },
    disposeAll(): void {
      memoryDiagnostics.dispose();
      const ids = Array.from(watchers.keys());
      for (const id of ids) {
        cleanup(id);
      }
    },
    onDynamicChange(id: string): RpcEvent<FileWatchEvent> {
      const watcher = watchers.get(id);
      if (!watcher) {
        log.warn(undefined, "忽略已失效的文件监听订阅", { id });
        return Event.None;
      }
      return watcher.changeEmitter.event;
    },
  };
}
