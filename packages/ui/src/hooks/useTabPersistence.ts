import { useEffect, useRef } from "react";
import { useState } from "react";
import type { AppSettings } from "@lcode/shared";
import type { ISettingService } from "@lcode/services";
import { readPersistedWorkspaceSessionEntries } from "@/lib/remoteWorkspaceHistory.js";
import { useTabStoreApi } from "../store/TabStoreProvider.js";
import { isWorkspaceTab, type TabStoreState } from "../store/tabStore.js";
import { logger } from "../logger.js";
const DEBOUNCE_MS = 300;
interface TabPersistenceRestoreLifecycle {
    settingService?: ISettingService;
    restoreSession: boolean;
    completed: boolean;
    fullyCompleted: boolean;
}
interface TabPersistenceRestoreResult { excludedRecentProjectPaths?: readonly string[]; deferredRestore?: () => void; }
function scheduleDeferredRestore(callback: () => void): () => void {
    if (typeof globalThis.requestIdleCallback === "function") {
        const idleCallbackId = globalThis.requestIdleCallback(() => callback(), { timeout: 1000, });
        return () => globalThis.cancelIdleCallback(idleCallbackId);
    }
    const timer = globalThis.setTimeout(callback, 0);
    return () => globalThis.clearTimeout(timer);
}
function hasCompletedTabPersistenceInitialRestore({ settingService, restoreSession, restoreLifecycle, }: { settingService?: ISettingService; restoreSession: boolean; restoreLifecycle: TabPersistenceRestoreLifecycle; }): boolean {
    const shouldRestoreSession = Boolean(settingService && restoreSession);
    return (!shouldRestoreSession ||
        (restoreLifecycle.settingService === settingService &&
            restoreLifecycle.restoreSession === restoreSession &&
            restoreLifecycle.completed));
}
function getRecentProjectPathsFromSettings(settings: Pick<AppSettings, "lastWorkspaceSession">, excludedPaths: readonly string[] = []): string[] {
    const excludedPathSet = new Set(excludedPaths);
    return readPersistedWorkspaceSessionEntries(settings)
        .flatMap((entry) => entry.kind === "local" &&
        entry.workspacePurpose !== "conversation" &&
        !excludedPathSet.has(entry.workspacePath)
        ? [entry.workspacePath]
        : [])
        .slice(0, 10);
}
function buildRestoredRecentProjectPaths(settings: Pick<AppSettings, "lastWorkspaceSession" | "recentProjects">, excludedPaths: readonly string[] = []): string[] {
    const excludedPathSet = new Set(excludedPaths);
    const existingRecent = (settings.recentProjects ?? []).filter((path) => !excludedPathSet.has(path));
    const restoredProjects = getRecentProjectPathsFromSettings(settings, excludedPaths);
    return [...new Set([...existingRecent, ...restoredProjects])].slice(0, 10);
}
function buildDefaultPersistPatch(state: TabStoreState): Partial<AppSettings> {
    const workspaceTabs = state.tabs.filter(isWorkspaceTab).filter((tab) => !tab.remoteSessionId);
    const activeIndex = state.activeWorkspacePath
        ? workspaceTabs.findIndex((tab) => tab.workspacePath === state.activeWorkspacePath)
        : 0;
    return {
        lastWorkspaceSession: workspaceTabs.map((tab) => ({
            kind: "local" as const,
            workspacePath: tab.workspacePath,
            ...(tab.workspacePurpose ? { workspacePurpose: tab.workspacePurpose } : {}),
            ...(tab.localProjectId ? { localProjectId: tab.localProjectId } : {}),
        })),
        lastActiveTabIndex: Math.max(activeIndex, 0),
    };
}
export function useTabPersistence({ settingService, restoreSession = true, persistSession = restoreSession, restorePersistedSession, buildPersistPatch, }: {
    settingService?: ISettingService;
    restoreSession?: boolean;
    persistSession?: boolean;
    restorePersistedSession?: (settings: AppSettings) => Promise<TabPersistenceRestoreResult | void> | TabPersistenceRestoreResult | void;
    buildPersistPatch?: (state: TabStoreState) => Partial<AppSettings>;
}) {
    const store = useTabStoreApi();
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const shouldRestoreSession = Boolean(settingService && restoreSession);
    const initialRestoreFullyCompletedRef = useRef(!shouldRestoreSession);
    const [restoreLifecycle, setRestoreLifecycle] = useState<TabPersistenceRestoreLifecycle>(() => ({ settingService, restoreSession, completed: !shouldRestoreSession, fullyCompleted: !shouldRestoreSession, }));
    const hasCompletedInitialRestore = hasCompletedTabPersistenceInitialRestore({ settingService, restoreSession, restoreLifecycle, });
    const hasCompletedFullRestore = !shouldRestoreSession ||
        (restoreLifecycle.settingService === settingService &&
            restoreLifecycle.restoreSession === restoreSession &&
            restoreLifecycle.fullyCompleted);
    const isRestoring = shouldRestoreSession && !hasCompletedInitialRestore;
    useEffect(() => {
        if (!settingService || !restoreSession) {
            initialRestoreFullyCompletedRef.current = true;
            setRestoreLifecycle({ settingService, restoreSession, completed: true, fullyCompleted: true, });
            return;
        }
        let cancelled = false;
        let cancelDeferredRestore: (() => void) | null = null;
        initialRestoreFullyCompletedRef.current = false;
        setRestoreLifecycle({ settingService, restoreSession, completed: false, fullyCompleted: false, });
        settingService
            .get()
            .then(async (settings) => {
            let restoreResult: TabPersistenceRestoreResult | void = undefined;
            if (restorePersistedSession) {
                restoreResult = await restorePersistedSession(settings);
            }
            else {
                const tabs = readPersistedWorkspaceSessionEntries(settings).flatMap((entry) => entry.kind === "local"
                    ? [
                        entry.workspacePurpose
                            ? {
                                workspacePath: entry.workspacePath,
                                workspacePurpose: entry.workspacePurpose,
                                ...(entry.localProjectId ? { localProjectId: entry.localProjectId } : {}),
                            }
                            : entry.workspacePath,
                    ]
                    : []);
                const activeIndex = settings.lastActiveTabIndex ?? 0;
                if (tabs.length > 0) {
                    logger.info("[useTabPersistence] \u6062\u590D\u6807\u7B7E\u9875:", tabs);
                    store.getState().restoreTabs(tabs, activeIndex);
                }
            }
            const excludedRecentProjectPaths = restoreResult?.excludedRecentProjectPaths ?? [];
            const merged = buildRestoredRecentProjectPaths(settings, excludedRecentProjectPaths);
            const persistedRecent = settings.recentProjects ?? [];
            if (merged.length !== persistedRecent.length ||
                merged.some((p, i) => p !== persistedRecent[i])) {
                settingService.update({ recentProjects: merged }).catch((err) => {
                    logger.error("[useTabPersistence] \u540C\u6B65 recentProjects \u5931\u8D25:", err);
                });
            }
            if (!cancelled) {
                const deferredRestore = restoreResult?.deferredRestore;
                setRestoreLifecycle({
                    settingService,
                    restoreSession,
                    completed: true,
                    fullyCompleted: !deferredRestore,
                });
                if (deferredRestore) {
                    cancelDeferredRestore = scheduleDeferredRestore(() => {
                        if (cancelled) {
                            return;
                        }
                        initialRestoreFullyCompletedRef.current = true;
                        try {
                            deferredRestore();
                        }
                        catch (error) {
                            logger.error("[useTabPersistence] \u8865\u9F50 inactive workspace \u5931\u8D25:", error);
                        }
                        finally {
                            if (!cancelled) {
                                setRestoreLifecycle({
                                    settingService,
                                    restoreSession,
                                    completed: true,
                                    fullyCompleted: true,
                                });
                            }
                        }
                    });
                }
                else {
                    initialRestoreFullyCompletedRef.current = true;
                }
            }
        })
            .catch((err) => {
            logger.error("[useTabPersistence] \u6062\u590D\u6807\u7B7E\u9875\u5931\u8D25:", err);
            if (!cancelled) {
                initialRestoreFullyCompletedRef.current = true;
                setRestoreLifecycle({
                    settingService,
                    restoreSession,
                    completed: true,
                    fullyCompleted: true,
                });
            }
        });
        return () => {
            cancelled = true;
            cancelDeferredRestore?.();
        };
    }, [restorePersistedSession, settingService, restoreSession, store]);
    useEffect(() => {
        if (!settingService || !persistSession)
            return;
        const unsubscribe = store.subscribe((state) => {
            if (!initialRestoreFullyCompletedRef.current) {
                return;
            }
            if (timerRef.current)
                clearTimeout(timerRef.current);
            timerRef.current = setTimeout(() => {
                settingService
                    .update((buildPersistPatch ?? buildDefaultPersistPatch)(state))
                    .catch((err) => {
                    logger.error("[useTabPersistence] \u6301\u4E45\u5316\u5931\u8D25:", err);
                });
            }, DEBOUNCE_MS);
        });
        return () => {
            unsubscribe();
            if (timerRef.current)
                clearTimeout(timerRef.current);
        };
    }, [buildPersistPatch, persistSession, store, settingService]);
    return { isRestoring, hasCompletedInitialRestore, hasCompletedFullRestore };
}
