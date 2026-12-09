import type { AppSettings, RemoteWorkspaceSessionEntry } from "@lcode/shared";
import { resolveStartupLocalWorkspaceSessionIndex } from "@lcode/shared";
import { buildPersistedWorkspaceSessionEntries, buildRemoteWorkspaceSessionEntryMap, buildWorkspaceSessionKey, readPersistedWorkspaceSessionEntries, resolveRemoteWorkspaceSessionIdentity } from "@/lib/remoteWorkspaceHistory.js";
import { logger } from "@/logger.js";
import { isWorkspaceTab, type RestorableWorkspaceTab, type TabStore, type TabStoreState } from "@/store/tabStore.js";
function getRestorableWorkspaceKey(tab: string | RestorableWorkspaceTab): string {
    if (typeof tab === "string") {
        return tab;
    }
    return tab.workspaceIdentity?.trim() || tab.workspacePath;
}
export function buildRemoteWorkspacePersistPatch(state: TabStoreState, remoteSessions: readonly RemoteWorkspaceSessionEntry[]): Partial<AppSettings> {
    const remoteSessionMap = buildRemoteWorkspaceSessionEntryMap(remoteSessions);
    const serializedWorkspaceSessions = buildPersistedWorkspaceSessionEntries(state.tabs, remoteSessionMap);
    const serializedRemoteWorkspaceKeys = new Set(serializedWorkspaceSessions.flatMap((entry) => entry.kind === "remote" ? [buildWorkspaceSessionKey(entry)] : []));
    const pendingRemoteSessions = remoteSessions.filter((entry) => !serializedRemoteWorkspaceKeys.has(buildWorkspaceSessionKey(entry)));
    const workspaceTabs = state.tabs.filter((tab) => tab.kind === "workspace");
    const activeIndex = state.activeWorkspacePath
        ? workspaceTabs.findIndex((tab) => tab.workspacePath === state.activeWorkspacePath)
        : 0;
    return { lastWorkspaceSession: [...serializedWorkspaceSessions, ...pendingRemoteSessions], lastActiveTabIndex: Math.max(activeIndex, 0), };
}
export function restorePersistedRemoteWorkspaceSessions({ settings, tabStoreApi, allowRemoteWorkspaceRestore = true, unavailableWorkspacePath, conversationWorkspacePath, restoreMode = "all", }: {
    settings: AppSettings;
    tabStoreApi: TabStore;
    allowRemoteWorkspaceRestore?: boolean;
    unavailableWorkspacePath?: string;
    conversationWorkspacePath?: string;
    restoreMode?: "all" | "active-first";
}): { deferredRestore?: () => void; } | undefined {
    const persistedSessions = readPersistedWorkspaceSessionEntries(settings);
    if (persistedSessions.length === 0 && !conversationWorkspacePath) {
        return;
    }
    const restoredTabs: Array<string | RestorableWorkspaceTab> = [];
    const seenLocalWorkspacePaths = new Set<string>();
    const seenRemoteWorkspaceKeys = new Set<string>();
    const activeSessionIndex = resolveStartupLocalWorkspaceSessionIndex(persistedSessions, settings.lastActiveTabIndex);
    let restoredActiveIndex = 0;
    let canonicalConversationRestoredIndex: number | null = null;
    let shouldActivateCanonicalConversation = false;
    for (const [index, persistedEntry] of persistedSessions.entries()) {
        if (persistedEntry.kind === "local") {
            const normalizedPath = persistedEntry.workspacePath.replace(/\\/g, "/");
            if (normalizedPath.endsWith("/Contents/Resources/runtime") ||
                normalizedPath.endsWith("/LemonCode-Pro/dist/windows/runtime")) {
                logger.warn("[Root] \u8DF3\u8FC7\u5E94\u7528\u5185\u90E8 runtime \u76EE\u5F55 workspace \u6062\u590D", { workspacePath: persistedEntry.workspacePath });
                if (index === activeSessionIndex) {
                    shouldActivateCanonicalConversation = true;
                }
                continue;
            }
            const isStaleConversationWorkspace = Boolean(conversationWorkspacePath &&
                persistedEntry.workspacePurpose === "conversation" &&
                persistedEntry.workspacePath !== conversationWorkspacePath);
            if (isStaleConversationWorkspace) {
                logger.warn("[Root] \u8DF3\u8FC7\u975E canonical conversation workspace \u6062\u590D", { workspacePath: persistedEntry.workspacePath, conversationWorkspacePath, });
                if (index === activeSessionIndex) {
                    shouldActivateCanonicalConversation = true;
                    if (canonicalConversationRestoredIndex !== null) {
                        restoredActiveIndex = canonicalConversationRestoredIndex;
                    }
                }
                continue;
            }
            if (seenLocalWorkspacePaths.has(persistedEntry.workspacePath)) {
                logger.warn("[Root] \u8DF3\u8FC7\u91CD\u590D\u7684\u672C\u5730 workspace \u6062\u590D", { workspacePath: persistedEntry.workspacePath, });
                continue;
            }
            const isConversationWorkspace = persistedEntry.workspacePath === conversationWorkspacePath;
            const workspacePurpose = isConversationWorkspace
                ? "conversation"
                : persistedEntry.workspacePurpose;
            const availability = !isConversationWorkspace && persistedEntry.workspacePath === unavailableWorkspacePath
                ? "unavailable-local-directory"
                : undefined;
            restoredTabs.push(workspacePurpose || availability || persistedEntry.localProjectId
                ? {
                    workspacePath: persistedEntry.workspacePath,
                    workspacePurpose,
                    availability,
                    ...(persistedEntry.localProjectId
                        ? { localProjectId: persistedEntry.localProjectId }
                        : {}),
                }
                : persistedEntry.workspacePath);
            seenLocalWorkspacePaths.add(persistedEntry.workspacePath);
            const restoredIndex = restoredTabs.length - 1;
            if (isConversationWorkspace) {
                canonicalConversationRestoredIndex = restoredIndex;
            }
            if (index === activeSessionIndex ||
                (isConversationWorkspace && shouldActivateCanonicalConversation)) {
                restoredActiveIndex = restoredIndex;
            }
            continue;
        }
        const workspaceIdentity = resolveRemoteWorkspaceSessionIdentity(persistedEntry);
        const workspaceKey = workspaceIdentity?.trim() || persistedEntry.workspacePath;
        if (seenRemoteWorkspaceKeys.has(workspaceKey)) {
            logger.warn("[Root] \u8DF3\u8FC7\u8EAB\u4EFD\u51B2\u7A81\u7684\u8FDC\u7A0B workspace \u6062\u590D", { workspacePath: persistedEntry.workspacePath, workspaceIdentity, });
            continue;
        }
        if (!allowRemoteWorkspaceRestore) {
            continue;
        }
        restoredTabs.push({ workspacePath: persistedEntry.workspacePath, remoteTarget: persistedEntry.target, workspaceIdentity, });
        seenRemoteWorkspaceKeys.add(workspaceKey);
    }
    if (conversationWorkspacePath && !seenLocalWorkspacePaths.has(conversationWorkspacePath)) {
        restoredTabs.push({ workspacePath: conversationWorkspacePath, workspacePurpose: "conversation", });
        canonicalConversationRestoredIndex = restoredTabs.length - 1;
        if (shouldActivateCanonicalConversation) {
            restoredActiveIndex = canonicalConversationRestoredIndex;
        }
    }
    if (restoredTabs.length > 0) {
        if (restoreMode === "active-first" && restoredTabs.length > 1) {
            const activeTab = restoredTabs[restoredActiveIndex];
            if (activeTab) {
                const activeWorkspaceKey = getRestorableWorkspaceKey(activeTab);
                logger.info("[Root] \u4F18\u5148\u6062\u590D active workspace", { deferredCount: restoredTabs.length - 1, });
                tabStoreApi.getState().restoreTabs([activeTab], 0);
                return {
                    deferredRestore: () => {
                        const startupActiveStillOpen = tabStoreApi
                            .getState()
                            .tabs.filter(isWorkspaceTab)
                            .some((tab) => (tab.workspaceIdentity?.trim() || tab.workspacePath) === activeWorkspaceKey);
                        const tabsToComplete = startupActiveStillOpen
                            ? restoredTabs
                            : restoredTabs.filter((restoredTab) => getRestorableWorkspaceKey(restoredTab) !== activeWorkspaceKey);
                        logger.info("[Root] \u9996\u5E27\u540E\u8865\u9F50 inactive workspace", { count: tabsToComplete.length - (startupActiveStillOpen ? 1 : 0), });
                        tabStoreApi.getState().completeTabRestore(tabsToComplete);
                    },
                };
            }
        }
        logger.info("[Root] \u6062\u590D\u7EC4\u5408 workspace \u4F1A\u8BDD", { count: restoredTabs.length, activeIndex: restoredActiveIndex, });
        tabStoreApi.getState().restoreTabs(restoredTabs, restoredActiveIndex);
    }
    return undefined;
}
