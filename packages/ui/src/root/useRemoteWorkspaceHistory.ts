import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { AppSettings, IPlatformService, RemoteSessionClosedEvent, RemoteWorkspaceSessionEntry } from "@lcode/shared";
import { buildSshRemoteHostKey, createUuid, stripRemoteTargetSecrets } from "@lcode/shared";
import type { IServiceAccessor } from "@lcode/services";
import { bindRemoteWorkspaceIdentity, bindRemoteWorkspacePath, getRemoteWorkspaceSession, type RemoteWorkspaceSession, unregisterRemoteWorkspaceSession } from "@/store/remoteWorkspaceSessionStore.js";
import { useLCodeSessionStore } from "@/store/lcodeSessionStore.js";
import { refreshRemotePinnedTasksForSession } from "@/store/remotePinnedTaskStore.js";
import { refreshRemoteTimelineTasksForSession } from "@/store/remoteTimelineTaskStore.js";
import { toast } from "@/components/ui/toast.js";
import { buildRemoteWorkspaceIdentity, buildRemoteWorkspaceSessionMutation, buildWorkspaceSessionKey, createRemoteTargetFromSnapshot, getRemoteWorkspaceSessionEntries, removeRemoteWorkspaceSessionEntries } from "@/lib/remoteWorkspaceHistory.js";
import { getErrorMessage } from "@/lib/errorMessage.js";
import { logger } from "@/logger.js";
import { isWorkspaceTab, type TabStoreState, type WindowTabState } from "@/store/tabStore.js";
import { buildRemoteWorkspacePersistPatch, restorePersistedRemoteWorkspaceSessions } from "@/root/remoteWorkspaceSessionPersistence.js";
import { useReconnectingRemoteWorkspaceLogs } from "@/root/useReconnectingRemoteWorkspaceLogs.js";
import { reconnectRemoteWorkspaceHistoryEntry, type BindRemoteWorkspaceSessionContextFn, type ReconnectRemoteWorkspaceOptions, type SshReconnectCredentials } from "@/root/reconnectRemoteWorkspaceHistoryEntry.js";
import { useRemoteConnectionEntryVisibility } from "@/hooks/useRemoteConnectionEntryVisibility.js";
import { markRemoteWorkspaceRunningTasksFailed } from "@/lib/remoteWorkspaceSessionRuntime.js";
export { reconnectRemoteWorkspaceHistoryEntry };
async function bindRemoteWorkspaceContextAndGetSession(params: { platform: Pick<IPlatformService, "bindRemoteWorkspaceSessionContext">; sessionId: string; workspacePath: string; workspaceIdentity?: string; }): Promise<RemoteWorkspaceSession> {
    if (!getRemoteWorkspaceSession(params.sessionId)) {
        throw new Error(`远程 workspace session 不存在: ${params.sessionId}`);
    }
    await params.platform.bindRemoteWorkspaceSessionContext?.({ remoteSessionId: params.sessionId, workspacePath: params.workspacePath, workspaceIdentity: params.workspaceIdentity, });
    const currentSession = getRemoteWorkspaceSession(params.sessionId);
    if (!currentSession) {
        throw new Error(`远程 workspace session 不存在: ${params.sessionId}`);
    }
    return currentSession;
}
function shouldPersistRemoteWorkspaceFailure(params: { pendingReconnectRequestIds: ReadonlyMap<string, string>; sessionEntry: RemoteWorkspaceSessionEntry; workspaceKey: string; }): boolean {
    if (params.sessionEntry.target.kind !== "wsl") {
        return true;
    }
    return !params.pendingReconnectRequestIds.has(params.workspaceKey);
}
interface RemoteWorkspaceTabStoreReader { getState(): { tabs: WindowTabState[]; }; }
interface OpenRemoteWorkspaceFromHistoryParams {
    workspaceKey: string;
    tabStoreApi: RemoteWorkspaceTabStoreReader;
    getRemoteSessions: () => RemoteWorkspaceSessionEntry[];
    inflightReconnectWorkspaceKeys: Set<string>;
    activateTabByPath: (workspacePath: string, options?: { workspaceIdentity?: string; }) => boolean;
    setReconnectingRemoteWorkspaceKeys: Dispatch<SetStateAction<string[]>>;
    loadCredential: IServiceAccessor["credentialService"]["load"];
    connectRemoteWorkspaceTarget: (target: Parameters<IPlatformService["connectRemote"]>[0], requestId?: string) => Promise<string>;
    resolveRemoteWorkspaceCanonicalPath: (sessionId: string, workspacePath: string) => Promise<string>;
    disposeRemoteWorkspaceSession: (sessionId: string) => Promise<void>;
    bindRemoteWorkspaceSessionContext: BindRemoteWorkspaceSessionContextFn;
    addTab: (workspacePath: string, options?: {
        remoteSessionId?: string;
        remoteTarget?: Parameters<IPlatformService["connectRemote"]>[0];
        workspaceIdentity?: string;
        localWorkspacePath?: string;
    }) => void;
    commitRemoteWorkspaceSessionMutation: (mutation: ReturnType<typeof buildRemoteWorkspaceSessionMutation>) => Promise<RemoteWorkspaceSessionEntry>;
    resetLogsForWorkspaceKey: (workspaceKey: string) => void;
    onWorkspaceActivated?: (target: { workspacePath: string; workspaceIdentity: string; }) => void;
    createReconnectRequestId?: () => string;
    pendingReconnectRequestIds?: Map<string, string>;
    reconnectImpl?: typeof reconnectRemoteWorkspaceHistoryEntry;
}
interface ReconnectRemoteWorkspaceByKeyParams {
    workspaceKey: string;
    canUseRemoteWorkspace: boolean;
    getRemoteSessions: () => RemoteWorkspaceSessionEntry[];
    runReconnectRemoteWorkspace: (sessionEntry: RemoteWorkspaceSessionEntry, options?: ReconnectRemoteWorkspaceOptions) => Promise<void>;
    options?: ReconnectRemoteWorkspaceOptions;
}
async function reconnectRemoteWorkspaceByKey({ workspaceKey, canUseRemoteWorkspace, getRemoteSessions, runReconnectRemoteWorkspace, options, }: ReconnectRemoteWorkspaceByKeyParams): Promise<boolean> {
    if (!canUseRemoteWorkspace) {
        throw new Error("Remote workspace is disabled in this mode");
    }
    const sessionEntry = getRemoteSessions().find((entry) => buildWorkspaceSessionKey(entry) === workspaceKey);
    if (!sessionEntry) {
        throw new Error(`远程 workspace 不在当前窗口中，无法重连: ${workspaceKey}`);
    }
    await runReconnectRemoteWorkspace(sessionEntry, options);
    return true;
}
function collectSshReconnectGroup(params: { selected: RemoteWorkspaceSessionEntry; sessions: RemoteWorkspaceSessionEntry[]; tabs: WindowTabState[]; }): RemoteWorkspaceSessionEntry[] {
    if (params.selected.target.kind !== "ssh") {
        return [params.selected];
    }
    const remoteHostKey = buildSshRemoteHostKey(params.selected.target);
    const disconnectedWorkspaceKeys = new Set(params.tabs.flatMap((tab) => {
        if (!isWorkspaceTab(tab) || tab.remoteSessionId) {
            return [];
        }
        return [buildWorkspaceSessionKey(tab)];
    }));
    const reconnectGroup = params.sessions.filter((entry) => entry.target.kind === "ssh" &&
        buildSshRemoteHostKey(entry.target) === remoteHostKey &&
        disconnectedWorkspaceKeys.has(buildWorkspaceSessionKey(entry)));
    const selectedWorkspaceKey = buildWorkspaceSessionKey(params.selected);
    if (!reconnectGroup.some((entry) => buildWorkspaceSessionKey(entry) === selectedWorkspaceKey)) {
        return [params.selected];
    }
    return [ params.selected, ...reconnectGroup.filter((entry) => buildWorkspaceSessionKey(entry) !== selectedWorkspaceKey), ];
}
async function reconnectRemoteWorkspaceGroup(params: {
    selected: RemoteWorkspaceSessionEntry;
    reconnectGroup: RemoteWorkspaceSessionEntry[];
    reconnectEntry: (entry: RemoteWorkspaceSessionEntry, options?: ReconnectRemoteWorkspaceOptions) => Promise<boolean>;
    options?: ReconnectRemoteWorkspaceOptions;
}): Promise<void> {
    const selectedWorkspaceKey = buildWorkspaceSessionKey(params.selected);
    const siblings = params.reconnectGroup.filter((entry) => buildWorkspaceSessionKey(entry) !== selectedWorkspaceKey);
    if (params.selected.target.kind !== "ssh") {
        try {
            await params.reconnectEntry(params.selected, { ...params.options, throwOnFailure: true, });
        }
        catch (error) {
            if (params.options?.throwOnFailure) {
                throw error;
            }
        }
        return;
    }
    type InitiatorHostGate = { status: "ready"; credentials: SshReconnectCredentials; } | { status: "skipped"; } | { status: "failed"; error: unknown; };
    let hostReadyCredentials: SshReconnectCredentials | undefined;
    let resolveHostReady!: (result: InitiatorHostGate) => void;
    const hostReadyPromise = new Promise<InitiatorHostGate>((resolve) => {
        resolveHostReady = resolve;
    });
    const initiatorPromise = params.reconnectEntry(params.selected, {
        ...params.options,
        throwOnFailure: true,
        onSshHostReady: (credentials) => {
            if (hostReadyCredentials) {
                return;
            }
            hostReadyCredentials = credentials;
            resolveHostReady({ status: "ready", credentials });
        },
    });
    const initiatorFinishedBeforeReady = initiatorPromise.then<InitiatorHostGate, InitiatorHostGate>((didReconnect) => {
        if (hostReadyCredentials) {
            return { status: "ready", credentials: hostReadyCredentials };
        }
        return didReconnect
            ? { status: "failed", error: new Error("SSH initiator completed without reporting Host ready"), }
            : { status: "skipped" };
    }, (error: unknown) => hostReadyCredentials
        ? { status: "ready", credentials: hostReadyCredentials }
        : { status: "failed", error });
    const hostGate = await Promise.race([hostReadyPromise, initiatorFinishedBeforeReady]);
    if (hostGate.status !== "ready") {
        if (hostGate.status === "failed" && params.options?.throwOnFailure) {
            throw hostGate.error;
        }
        return;
    }
    const siblingPromise = Promise.allSettled(siblings.map((entry) => params.reconnectEntry(entry, { ...params.options, activateWorkspaceAfterReconnect: false, sshCredentialsOverride: hostGate.credentials, })));
    const [initiatorResult] = await Promise.all([
        initiatorPromise.then(() => ({ status: "fulfilled" as const }), (error: unknown) => ({ status: "rejected" as const, error })),
        siblingPromise,
    ]);
    if (initiatorResult.status === "rejected" && params.options?.throwOnFailure) {
        throw initiatorResult.error;
    }
}
function shouldKeepRemoteWorkspaceInTabs(params: { tabStoreApi: RemoteWorkspaceTabStoreReader; workspacePath: string; workspaceIdentity?: string; }): boolean {
    const reconnectWorkspaceKey = params.workspaceIdentity?.trim() || params.workspacePath;
    return params.tabStoreApi
        .getState()
        .tabs.some((tab): tab is import("@/store/tabStore.js").WorkspaceTabState => isWorkspaceTab(tab) &&
        ((tab.workspaceIdentity?.trim() || tab.workspacePath) === reconnectWorkspaceKey ||
            tab.workspacePath === params.workspacePath));
}
async function cancelPendingRemoteReconnectsForWorkspaceKeys(params: {
    workspaceKeys: string[];
    pendingRequestIds: Map<string, string>;
    cancelPendingRemoteConnection?: (requestId?: string) => Promise<void>;
    logger: Pick<typeof logger, "warn">;
}): Promise<void> {
    const requestIds = params.workspaceKeys.flatMap((workspaceKey) => {
        const requestId = params.pendingRequestIds.get(workspaceKey);
        if (!requestId) {
            return [];
        }
        params.pendingRequestIds.delete(workspaceKey);
        return [requestId];
    });
    if (!params.cancelPendingRemoteConnection || requestIds.length === 0) {
        return;
    }
    await Promise.all(requestIds.map(async (requestId) => {
        try {
            await params.cancelPendingRemoteConnection?.(requestId);
        }
        catch (error) {
            params.logger.warn("[Root] \u53D6\u6D88\u8FDC\u7A0B workspace \u91CD\u8FDE\u5931\u8D25", { requestId, error, });
        }
    }));
}
async function openRemoteWorkspaceFromHistoryEntry({ workspaceKey, tabStoreApi, getRemoteSessions, inflightReconnectWorkspaceKeys, activateTabByPath, setReconnectingRemoteWorkspaceKeys, loadCredential, connectRemoteWorkspaceTarget, resolveRemoteWorkspaceCanonicalPath, disposeRemoteWorkspaceSession, bindRemoteWorkspaceSessionContext, addTab, commitRemoteWorkspaceSessionMutation, resetLogsForWorkspaceKey, createReconnectRequestId, pendingReconnectRequestIds, reconnectImpl = reconnectRemoteWorkspaceHistoryEntry, onWorkspaceActivated, }: OpenRemoteWorkspaceFromHistoryParams): Promise<void> {
    const sessionEntry = getRemoteSessions().find((entry) => buildWorkspaceSessionKey(entry) === workspaceKey);
    if (!sessionEntry) {
        return;
    }
    if (inflightReconnectWorkspaceKeys.has(workspaceKey)) {
        return;
    }
    const existingWorkspaceTab = tabStoreApi
        .getState()
        .tabs.find((tab): tab is import("@/store/tabStore.js").WorkspaceTabState => isWorkspaceTab(tab) && buildWorkspaceSessionKey(tab) === workspaceKey);
    if (existingWorkspaceTab?.remoteSessionId) {
        activateTabByPath(existingWorkspaceTab.workspacePath, { workspaceIdentity: existingWorkspaceTab.workspaceIdentity, });
        return;
    }
    resetLogsForWorkspaceKey(workspaceKey);
    inflightReconnectWorkspaceKeys.add(workspaceKey);
    const requestId = createReconnectRequestId?.();
    if (requestId) {
        pendingReconnectRequestIds?.set(workspaceKey, requestId);
    }
    try {
        await reconnectImpl({
            sessionEntry,
            activateTabByPath,
            setReconnectingRemoteWorkspaceKeys,
            loadCredential,
            connectRemoteWorkspaceTarget,
            resolveRemoteWorkspaceCanonicalPath,
            disposeRemoteWorkspaceSession,
            bindRemoteWorkspaceSessionContext,
            bindRemoteWorkspacePath,
            bindRemoteWorkspaceIdentity,
            upsertWorkspaceTab: addTab,
            commitRemoteWorkspaceSessionMutation,
            getRemoteSessions,
            logger,
            toast,
            shouldKeepReconnectedWorkspace: ({ workspacePath, workspaceIdentity }) => shouldKeepRemoteWorkspaceInTabs({ tabStoreApi, workspacePath, workspaceIdentity, }),
            onWorkspaceActivated: (target) => {
                logger.debug("[Root] \u8FDC\u7A0B\u5386\u53F2 workspace ready\uFF0C\u63D0\u4EA4 tab \u4E0E draft \u6FC0\u6D3B", target);
                onWorkspaceActivated?.(target);
            },
            options: { activateWorkspaceAfterReconnect: true, showErrorToast: true, requestId, },
        });
    }
    finally {
        inflightReconnectWorkspaceKeys.delete(workspaceKey);
        if (requestId && pendingReconnectRequestIds?.get(workspaceKey) === requestId) {
            pendingReconnectRequestIds.delete(workspaceKey);
        }
    }
}
async function selectRemoteWorkspaceProjectFromDialog({ canUseRemoteWorkspace, sessionId, path, localWorkspacePath, loadingMessage, getRemoteWorkspaceSession, connectionTarget, getWorkspaceTabs, resolveRemoteWorkspaceCanonicalPath, activateTabByPath, handleCancelRemoteProject, bindRemoteWorkspaceSessionContext, commitRemoteWorkspaceSessionMutation, getRemoteSessions, bindRemoteWorkspacePath, bindRemoteWorkspaceIdentity, addTab, onWorkspaceActivated, refreshPinnedTasks, refreshTimelineTasks, }: {
    canUseRemoteWorkspace: boolean;
    sessionId: string;
    path: string;
    localWorkspacePath?: string;
    loadingMessage: string;
    getRemoteWorkspaceSession: (sessionId: string) => RemoteWorkspaceSession | null;
    connectionTarget?: Parameters<IPlatformService["connectRemote"]>[0];
    getWorkspaceTabs: () => WindowTabState[];
    resolveRemoteWorkspaceCanonicalPath: (sessionId: string, workspacePath: string) => Promise<string>;
    activateTabByPath: (workspacePath: string, options?: { workspaceIdentity?: string; }) => boolean;
    handleCancelRemoteProject: (sessionId: string) => Promise<void>;
    bindRemoteWorkspaceSessionContext: BindRemoteWorkspaceSessionContextFn;
    commitRemoteWorkspaceSessionMutation: (mutation: ReturnType<typeof buildRemoteWorkspaceSessionMutation>) => Promise<RemoteWorkspaceSessionEntry>;
    getRemoteSessions: () => RemoteWorkspaceSessionEntry[];
    bindRemoteWorkspacePath: (workspacePath: string, sessionId: string) => void;
    bindRemoteWorkspaceIdentity: (workspaceIdentity: string, sessionId: string) => void;
    addTab: (workspacePath: string, options?: {
        remoteSessionId?: string;
        remoteTarget?: Parameters<IPlatformService["connectRemote"]>[0];
        workspaceIdentity?: string;
        localWorkspacePath?: string;
    }) => void;
    onWorkspaceActivated?: (target: { workspacePath: string; workspaceIdentity: string; }) => void;
    refreshPinnedTasks: (params: { sessionId: string; workspacePath: string; workspaceIdentity?: string; }) => Promise<void>;
    refreshTimelineTasks: (params: { sessionId: string; workspacePath: string; workspaceIdentity?: string; }) => Promise<void>;
}): Promise<void> {
    if (!canUseRemoteWorkspace) {
        throw new Error("Remote workspace is disabled in this mode");
    }
    const remoteSession = getRemoteWorkspaceSession(sessionId);
    if (!remoteSession) {
        throw new Error(loadingMessage);
    }
    const remoteTarget = connectionTarget ?? remoteSession.target;
    if (!remoteTarget) {
        throw new Error(`远程 workspace session 缺少连接目标: ${sessionId}`);
    }
    const canonicalPath = await resolveRemoteWorkspaceCanonicalPath(sessionId, path);
    const workspaceIdentity = buildRemoteWorkspaceIdentity(canonicalPath, remoteTarget);
    const existingWorkspaceTab = getWorkspaceTabs().find((tab): tab is import("@/store/tabStore.js").WorkspaceTabState => isWorkspaceTab(tab) &&
        tab.workspacePath === canonicalPath &&
        (tab.workspaceIdentity?.trim() || tab.workspacePath) === workspaceIdentity);
    if (existingWorkspaceTab?.remoteSessionId &&
        activateTabByPath(canonicalPath, { workspaceIdentity })) {
        onWorkspaceActivated?.({ workspacePath: canonicalPath, workspaceIdentity });
        await handleCancelRemoteProject(sessionId);
        return;
    }
    try {
        await bindRemoteWorkspaceSessionContext({ sessionId, workspacePath: canonicalPath, workspaceIdentity, });
    }
    catch (error) {
        await handleCancelRemoteProject(sessionId);
        throw error;
    }
    await commitRemoteWorkspaceSessionMutation(buildRemoteWorkspaceSessionMutation({
        remoteSessions: getRemoteSessions(),
        workspacePath: canonicalPath,
        localWorkspacePath,
        workspaceIdentity,
        target: remoteTarget,
        lastConnectionStatus: "connected",
        touchOpenedAt: true,
    }));
    bindRemoteWorkspacePath(canonicalPath, sessionId);
    bindRemoteWorkspaceIdentity(workspaceIdentity, sessionId);
    addTab(canonicalPath, { remoteSessionId: sessionId, remoteTarget: stripRemoteTargetSecrets(remoteTarget), workspaceIdentity, localWorkspacePath, });
    onWorkspaceActivated?.({ workspacePath: canonicalPath, workspaceIdentity });
    await Promise.all([
        refreshPinnedTasks({ sessionId, workspacePath: canonicalPath, workspaceIdentity, }),
        refreshTimelineTasks({ sessionId, workspacePath: canonicalPath, workspaceIdentity, }),
    ]);
}
export function useRemoteWorkspaceHistory({ intl, services, platform, supportsSettings, allowRemoteWorkspace = true, ensureConversationWorkspaceOnRestore = false, deferInactiveWorkspaceRestore = false, unavailableWorkspacePath, tabStoreApi, activateTabByPath, addTab, onWorkspaceActivated, }: {
    intl: ReturnType<typeof import("@/i18n/IntlProvider.js").useLCodeIntl>["intl"];
    services: IServiceAccessor;
    platform: IPlatformService;
    supportsSettings: boolean;
    allowRemoteWorkspace?: boolean;
    ensureConversationWorkspaceOnRestore?: boolean;
    deferInactiveWorkspaceRestore?: boolean;
    unavailableWorkspacePath?: string;
    tabStoreApi: ReturnType<typeof import("@/store/TabStoreProvider.js").useTabStoreApi>;
    activateTabByPath: (workspacePath: string, options?: { workspaceIdentity?: string; }) => boolean;
    addTab: (workspacePath: string, options?: {
        remoteSessionId?: string;
        remoteTarget?: Parameters<IPlatformService["connectRemote"]>[0];
        workspaceIdentity?: string;
        localWorkspacePath?: string;
    }) => void;
    onWorkspaceActivated?: (target: { workspacePath: string; workspaceIdentity: string; }) => void;
}) {
    const showRemoteConnectionEntry = useRemoteConnectionEntryVisibility();
    const canUseRemoteWorkspace = allowRemoteWorkspace && showRemoteConnectionEntry;
    const allowRemoteWorkspaceRestore = canUseRemoteWorkspace;
    const [remoteWorkspaceSessions, setRemoteWorkspaceSessions] = useState<RemoteWorkspaceSessionEntry[]>([]);
    const remoteWorkspaceSessionsRef = useRef<RemoteWorkspaceSessionEntry[]>([]);
    const [reconnectingRemoteWorkspaceKeys, setReconnectingRemoteWorkspaceKeys] = useState<string[]>([]);
    const inflightReconnectWorkspaceKeysRef = useRef<Set<string>>(new Set());
    const pendingReconnectRequestIdsRef = useRef<Map<string, string>>(new Map());
    const pendingConnectionTargetsBySessionIdRef = useRef<Map<string, Parameters<IPlatformService["connectRemote"]>[0]>>(new Map());
    const remoteStartupReconnectRefreshCompatibilityRef = useRef<null>(null);
    void remoteStartupReconnectRefreshCompatibilityRef;
    const { logsByWorkspaceKey: reconnectingRemoteWorkspaceLogsByWorkspaceKey, resetLogsForWorkspaceKey, } = useReconnectingRemoteWorkspaceLogs({
        platform,
        reconnectingWorkspaceKeys: reconnectingRemoteWorkspaceKeys,
        resolveWorkspaceTargetByKey: (workspaceKey) => remoteWorkspaceSessionsRef.current.find((entry) => buildWorkspaceSessionKey(entry) === workspaceKey)?.target ?? null,
        resolveWorkspaceRequestIdByKey: (workspaceKey) => pendingReconnectRequestIdsRef.current.get(workspaceKey) ?? null,
    });
    const syncPersistedWorkspaceSession = useCallback(async (nextRemoteSessions: readonly RemoteWorkspaceSessionEntry[]) => {
        setRemoteWorkspaceSessions([...nextRemoteSessions]);
        remoteWorkspaceSessionsRef.current = [...nextRemoteSessions];
        if (!supportsSettings) {
            return;
        }
        await services.settingService.update(buildRemoteWorkspacePersistPatch(tabStoreApi.getState(), nextRemoteSessions));
    }, [services.settingService, supportsSettings, tabStoreApi]);
    const commitRemoteWorkspaceSessionMutation = useCallback(async (mutation: ReturnType<typeof buildRemoteWorkspaceSessionMutation>) => {
        for (const credentialKey of mutation.credentialKeysToDelete) {
            try {
                await services.credentialService.delete(credentialKey);
            }
            catch (error) {
                logger.warn("[Root] \u5220\u9664\u8FDC\u7A0B workspace \u51ED\u636E\u5931\u8D25", { credentialKey, error, });
            }
        }
        for (const credential of mutation.credentialsToSave) {
            await services.credentialService.save(credential.key, credential.value);
        }
        await syncPersistedWorkspaceSession(mutation.nextRemoteSessions);
        return mutation.entry;
    }, [services.credentialService, syncPersistedWorkspaceSession]);
    const waitForRemoteWorkspaceSessionReady = useCallback(async (sessionId: string) => {
        if (getRemoteWorkspaceSession(sessionId)) {
            return;
        }
        await new Promise<void>((resolve, reject) => {
            const startedAt = Date.now();
            const pollTimer = window.setInterval(() => {
                if (getRemoteWorkspaceSession(sessionId)) {
                    window.clearInterval(pollTimer);
                    resolve();
                    return;
                }
                if (Date.now() - startedAt >= 3000) {
                    window.clearInterval(pollTimer);
                    reject(new Error(`等待远程 workspace session 就绪超时: ${sessionId}`));
                }
            }, 50);
        });
    }, []);
    const connectRemoteWorkspaceTarget = useCallback(async (target: Parameters<IPlatformService["connectRemote"]>[0], requestId?: string, context?: Parameters<IPlatformService["connectRemote"]>[2]) => {
        const result = await platform.connectRemote(target, requestId, context);
        if (!result.success) {
            throw new Error(getErrorMessage(result.error || "Connection failed"));
        }
        if (!result.sessionId) {
            throw new Error("Remote session was not created");
        }
        await waitForRemoteWorkspaceSessionReady(result.sessionId);
        if (!context) {
            pendingConnectionTargetsBySessionIdRef.current.set(result.sessionId, target);
        }
        return result.sessionId;
    }, [platform, waitForRemoteWorkspaceSessionReady]);
    const resolveRemoteWorkspaceCanonicalPath = useCallback(async (sessionId: string, workspacePath: string): Promise<string> => {
        const remoteSession = getRemoteWorkspaceSession(sessionId);
        if (!remoteSession) {
            return workspacePath;
        }
        try {
            return await remoteSession.services.fileService.resolvePath({ path: workspacePath, });
        }
        catch {
            return workspacePath;
        }
    }, []);
    const buildPersistedTabPatch = useCallback((state: TabStoreState) => buildRemoteWorkspacePersistPatch(state, remoteWorkspaceSessionsRef.current), []);
    const handleCancelRemoteProject = useCallback(async (sessionId: string) => {
        try {
            await platform.disposeRemoteSession(sessionId);
        }
        finally {
            pendingConnectionTargetsBySessionIdRef.current.delete(sessionId);
            unregisterRemoteWorkspaceSession(sessionId);
        }
    }, [platform]);
    const bindRemoteWorkspaceSessionContext = useCallback<BindRemoteWorkspaceSessionContextFn>(async ({ sessionId, workspacePath, workspaceIdentity }) => {
        await bindRemoteWorkspaceContextAndGetSession({ platform, sessionId, workspacePath, workspaceIdentity, });
    }, [platform]);
    const runReconnectRemoteWorkspaceEntry = useCallback(async (sessionEntry: RemoteWorkspaceSessionEntry, options?: ReconnectRemoteWorkspaceOptions): Promise<boolean> => {
        const workspaceKey = buildWorkspaceSessionKey(sessionEntry);
        if (inflightReconnectWorkspaceKeysRef.current.has(workspaceKey)) {
            return false;
        }
        const workspaceTab = tabStoreApi
            .getState()
            .tabs.find((tab): tab is import("@/store/tabStore.js").WorkspaceTabState => isWorkspaceTab(tab) && buildWorkspaceSessionKey(tab) === workspaceKey);
        if (!workspaceTab || workspaceTab.remoteSessionId) {
            return false;
        }
        resetLogsForWorkspaceKey(workspaceKey);
        inflightReconnectWorkspaceKeysRef.current.add(workspaceKey);
        const requestId = createUuid();
        pendingReconnectRequestIdsRef.current.set(workspaceKey, requestId);
        try {
            const upsertWorkspaceTab = tabStoreApi.getState().ensureWorkspaceTab;
            logger.debug("[Root] \u8FDC\u7A0B workspace \u91CD\u8FDE\u4E2D\uFF0C\u4FDD\u7559\u5F53\u524D conversation", { workspaceKey, });
            await reconnectRemoteWorkspaceHistoryEntry({
                sessionEntry,
                activateTabByPath,
                setReconnectingRemoteWorkspaceKeys,
                loadCredential: services.credentialService.load,
                connectRemoteWorkspaceTarget,
                resolveRemoteWorkspaceCanonicalPath,
                disposeRemoteWorkspaceSession: handleCancelRemoteProject,
                bindRemoteWorkspaceSessionContext,
                bindRemoteWorkspacePath,
                bindRemoteWorkspaceIdentity,
                upsertWorkspaceTab,
                commitRemoteWorkspaceSessionMutation,
                getRemoteSessions: () => remoteWorkspaceSessionsRef.current,
                logger,
                toast,
                shouldKeepReconnectedWorkspace: ({ workspacePath, workspaceIdentity }) => shouldKeepRemoteWorkspaceInTabs({ tabStoreApi, workspacePath, workspaceIdentity, }),
                onWorkspaceActivated: (target) => {
                    logger.debug("[Root] \u8FDC\u7A0B workspace ready\uFF0C\u63D0\u4EA4 tab \u4E0E draft \u6FC0\u6D3B", target);
                    onWorkspaceActivated?.(target);
                },
                options: { ...options, requestId, },
            });
            return true;
        }
        finally {
            inflightReconnectWorkspaceKeysRef.current.delete(workspaceKey);
            if (pendingReconnectRequestIdsRef.current.get(workspaceKey) === requestId) {
                pendingReconnectRequestIdsRef.current.delete(workspaceKey);
            }
        }
    }, [
        activateTabByPath,
        bindRemoteWorkspaceSessionContext,
        commitRemoteWorkspaceSessionMutation,
        connectRemoteWorkspaceTarget,
        handleCancelRemoteProject,
        onWorkspaceActivated,
        resolveRemoteWorkspaceCanonicalPath,
        resetLogsForWorkspaceKey,
        services.credentialService,
        tabStoreApi,
    ]);
    const runReconnectRemoteWorkspace = useCallback(async (sessionEntry: RemoteWorkspaceSessionEntry, options?: ReconnectRemoteWorkspaceOptions) => {
        const reconnectGroup = collectSshReconnectGroup({ selected: sessionEntry, sessions: remoteWorkspaceSessionsRef.current, tabs: tabStoreApi.getState().tabs, });
        await reconnectRemoteWorkspaceGroup({ selected: sessionEntry, reconnectGroup, reconnectEntry: runReconnectRemoteWorkspaceEntry, options, });
    }, [runReconnectRemoteWorkspaceEntry, tabStoreApi]);
    useEffect(() => {
        const preserveRemoteStartupReconnectEffectSlot = true;
        void preserveRemoteStartupReconnectEffectSlot;
    }, []);
    const restorePersistedSession = useCallback(async (settings: AppSettings) => {
        const persistedRemoteSessions = getRemoteWorkspaceSessionEntries(settings);
        setRemoteWorkspaceSessions(persistedRemoteSessions);
        remoteWorkspaceSessionsRef.current = persistedRemoteSessions;
        let conversationWorkspacePath: string | undefined;
        if (ensureConversationWorkspaceOnRestore) {
            try {
                conversationWorkspacePath = (await services.fileService.ensureConversationWorkspace())
                    .path;
            }
            catch (error) {
                logger.warn("[Root] \u6062\u590D\u9636\u6BB5\u89E3\u6790 conversation workspace \u5931\u8D25", { error });
            }
        }
        const workspaceRestore = restorePersistedRemoteWorkspaceSessions({
            settings,
            tabStoreApi,
            allowRemoteWorkspaceRestore,
            unavailableWorkspacePath,
            conversationWorkspacePath,
            restoreMode: deferInactiveWorkspaceRestore ? "active-first" : "all",
        });
        return {
            ...(conversationWorkspacePath
                ? { excludedRecentProjectPaths: [conversationWorkspacePath] }
                : {}),
            ...(workspaceRestore?.deferredRestore
                ? { deferredRestore: workspaceRestore.deferredRestore }
                : {}),
        };
    }, [
        allowRemoteWorkspaceRestore,
        deferInactiveWorkspaceRestore,
        ensureConversationWorkspaceOnRestore,
        services.fileService,
        tabStoreApi,
        unavailableWorkspacePath,
    ]);
    const handleSelectRemoteProject = useCallback(async (sessionId: string, path: string, localWorkspacePath?: string) => {
        try {
            await selectRemoteWorkspaceProjectFromDialog({
                canUseRemoteWorkspace,
                sessionId,
                path,
                localWorkspacePath,
                loadingMessage: intl.formatMessage({ id: "common.loading" }),
                getRemoteWorkspaceSession,
                connectionTarget: pendingConnectionTargetsBySessionIdRef.current.get(sessionId),
                getWorkspaceTabs: () => tabStoreApi.getState().tabs,
                resolveRemoteWorkspaceCanonicalPath,
                activateTabByPath,
                handleCancelRemoteProject,
                bindRemoteWorkspaceSessionContext,
                commitRemoteWorkspaceSessionMutation,
                getRemoteSessions: () => remoteWorkspaceSessionsRef.current,
                bindRemoteWorkspacePath,
                bindRemoteWorkspaceIdentity,
                addTab,
                onWorkspaceActivated,
                refreshPinnedTasks: refreshRemotePinnedTasksForSession,
                refreshTimelineTasks: refreshRemoteTimelineTasksForSession,
            });
        }
        finally {
            pendingConnectionTargetsBySessionIdRef.current.delete(sessionId);
        }
    }, [
        activateTabByPath,
        addTab,
        bindRemoteWorkspaceSessionContext,
        tabStoreApi,
        commitRemoteWorkspaceSessionMutation,
        handleCancelRemoteProject,
        intl,
        onWorkspaceActivated,
        resolveRemoteWorkspaceCanonicalPath,
        canUseRemoteWorkspace,
    ]);
    const handleConnectRemote = useCallback(async (options: Parameters<IPlatformService["connectRemote"]>[0], requestId?: string, context?: Parameters<IPlatformService["connectRemote"]>[2]) => {
        if (!canUseRemoteWorkspace) {
            throw new Error("Remote workspace is disabled in this mode");
        }
        return connectRemoteWorkspaceTarget(options, requestId, context);
    }, [canUseRemoteWorkspace, connectRemoteWorkspaceTarget]);
    const handleReconnectRemoteWorkspace = useCallback(async (workspaceKey: string, options?: ReconnectRemoteWorkspaceOptions) => {
        await reconnectRemoteWorkspaceByKey({
            workspaceKey,
            canUseRemoteWorkspace,
            getRemoteSessions: () => remoteWorkspaceSessionsRef.current,
            runReconnectRemoteWorkspace,
            options: {
                activateWorkspaceAfterReconnect: true,
                showErrorToast: true,
                throwOnFailure: false,
                ...options,
            },
        });
    }, [canUseRemoteWorkspace, runReconnectRemoteWorkspace]);
    const handleOpenRemoteWorkspaceFromHistory = useCallback(async (workspaceKey: string) => {
        if (!canUseRemoteWorkspace) {
            return;
        }
        await openRemoteWorkspaceFromHistoryEntry({
            workspaceKey,
            tabStoreApi,
            getRemoteSessions: () => remoteWorkspaceSessionsRef.current,
            inflightReconnectWorkspaceKeys: inflightReconnectWorkspaceKeysRef.current,
            activateTabByPath,
            setReconnectingRemoteWorkspaceKeys,
            loadCredential: services.credentialService.load,
            connectRemoteWorkspaceTarget,
            resolveRemoteWorkspaceCanonicalPath,
            disposeRemoteWorkspaceSession: handleCancelRemoteProject,
            bindRemoteWorkspaceSessionContext,
            addTab,
            commitRemoteWorkspaceSessionMutation,
            createReconnectRequestId: createUuid,
            pendingReconnectRequestIds: pendingReconnectRequestIdsRef.current,
            resetLogsForWorkspaceKey,
            onWorkspaceActivated,
        });
    }, [
        activateTabByPath,
        addTab,
        bindRemoteWorkspaceSessionContext,
        commitRemoteWorkspaceSessionMutation,
        connectRemoteWorkspaceTarget,
        handleCancelRemoteProject,
        resolveRemoteWorkspaceCanonicalPath,
        resetLogsForWorkspaceKey,
        onWorkspaceActivated,
        services.credentialService,
        tabStoreApi,
        canUseRemoteWorkspace,
    ]);
    const handleRemoteWorkspaceSessionClosed = useCallback(async (event: RemoteSessionClosedEvent) => {
        const sessionId = event.sessionId.trim();
        if (!sessionId) {
            return;
        }
        const matchedTabs = tabStoreApi
            .getState()
            .tabs.filter((tab): tab is import("@/store/tabStore.js").WorkspaceTabState => isWorkspaceTab(tab) && tab.remoteSessionId === sessionId);
        if (matchedTabs.length === 0) {
            unregisterRemoteWorkspaceSession(sessionId);
            return;
        }
        tabStoreApi.setState((state) => ({
            tabs: state.tabs.map((tab) => isWorkspaceTab(tab) && tab.remoteSessionId === sessionId
                ? { ...tab, remoteSessionId: undefined }
                : tab),
        }));
        unregisterRemoteWorkspaceSession(sessionId);
        const matchedWorkspaceKeys = [ ...new Set(matchedTabs.map((tab) => buildWorkspaceSessionKey(tab))), ];
        const reason = [
            "\u8FDC\u7A0B\u8FDE\u63A5\u5DF2\u65AD\u5F00",
            event.exitCode != null ? `exitCode=${event.exitCode}` : null,
            event.signal ? `signal=${event.signal}` : null,
        ]
            .filter(Boolean)
            .join(" ");
        const lcodeSessionStore = useLCodeSessionStore.getState();
        const failedTaskCount = markRemoteWorkspaceRunningTasksFailed({
            tabs: matchedTabs,
            getWorkspaceState: lcodeSessionStore.getWorkspaceState,
            setTaskRuntimeState: lcodeSessionStore.setTaskRuntimeState,
            reason,
        });
        logger.warn("[Root] \u8FDC\u7A0B workspace session \u5DF2\u5173\u95ED", {
            sessionId,
            reason: event.reason,
            exitCode: event.exitCode,
            signal: event.signal,
            matchedWorkspaceKeys,
            failedTaskCount,
        });
        for (const workspaceKey of matchedWorkspaceKeys) {
            const sessionEntry = remoteWorkspaceSessionsRef.current.find((entry) => buildWorkspaceSessionKey(entry) === workspaceKey);
            if (!sessionEntry) {
                continue;
            }
            const pendingReconnectRequestId = pendingReconnectRequestIdsRef.current.get(workspaceKey);
            if (!shouldPersistRemoteWorkspaceFailure({ pendingReconnectRequestIds: pendingReconnectRequestIdsRef.current, sessionEntry, workspaceKey, })) {
                logger.info("[Root] WSL workspace session \u5173\u95ED\u65F6\u8DF3\u8FC7\u5931\u8D25\u843D\u76D8\uFF0C\u7B49\u5F85\u91CD\u8FDE\u7ED3\u679C", {
                    pendingReconnectRequestId,
                    sessionId,
                    workspaceIdentity: sessionEntry.workspaceIdentity ?? null,
                    workspacePath: sessionEntry.workspacePath,
                    workspaceKey,
                });
                continue;
            }
            await commitRemoteWorkspaceSessionMutation(buildRemoteWorkspaceSessionMutation({
                remoteSessions: remoteWorkspaceSessionsRef.current,
                workspacePath: sessionEntry.workspacePath,
                workspaceIdentity: sessionEntry.workspaceIdentity,
                target: createRemoteTargetFromSnapshot(sessionEntry.target, { password: null, privateKeyPassphrase: null, }),
                lastConnectionStatus: "failed",
                lastConnectionError: reason,
                touchOpenedAt: false,
            }));
        }
    }, [commitRemoteWorkspaceSessionMutation, tabStoreApi]);
    useEffect(() => {
        return platform.onRemoteSessionClosed((event) => {
            void handleRemoteWorkspaceSessionClosed(event);
        });
    }, [handleRemoteWorkspaceSessionClosed, platform]);
    const handleRemoteWorkspaceTabsClosed = useCallback((workspaceKeys: string[]) => {
        if (workspaceKeys.length === 0) {
            return;
        }
        const workspaceKeySet = new Set(workspaceKeys);
        void (async () => {
            await cancelPendingRemoteReconnectsForWorkspaceKeys({
                workspaceKeys,
                pendingRequestIds: pendingReconnectRequestIdsRef.current,
                cancelPendingRemoteConnection: platform.cancelPendingRemoteConnection
                    ? (requestId) => platform.cancelPendingRemoteConnection?.(requestId) ?? Promise.resolve()
                    : undefined,
                logger,
            });
            setReconnectingRemoteWorkspaceKeys((currentKeys) => currentKeys.filter((key) => !workspaceKeySet.has(key)));
            const removal = removeRemoteWorkspaceSessionEntries(remoteWorkspaceSessionsRef.current, workspaceKeys);
            if (removal.nextRemoteSessions.length === remoteWorkspaceSessionsRef.current.length &&
                removal.credentialKeysToDelete.length === 0) {
                return;
            }
            await syncPersistedWorkspaceSession(removal.nextRemoteSessions);
            for (const credentialKey of removal.credentialKeysToDelete) {
                try {
                    await services.credentialService.delete(credentialKey);
                }
                catch (error) {
                    logger.warn("[Root] \u5220\u9664\u5DF2\u79FB\u9664\u8FDC\u7A0B workspace \u51ED\u636E\u5931\u8D25", { credentialKey, error, });
                }
            }
        })();
    }, [platform, services.credentialService, syncPersistedWorkspaceSession]);
    const remoteWorkspaceErrorByWorkspaceKey = useMemo(() => Object.fromEntries(remoteWorkspaceSessions.flatMap((entry) => entry.lastConnectionError?.trim()
        ? [[buildWorkspaceSessionKey(entry), entry.lastConnectionError] as const]
        : [])), [remoteWorkspaceSessions]);
    return {
        remoteWorkspaceSessions,
        reconnectingRemoteWorkspaceKeys,
        remoteWorkspaceErrorByWorkspaceKey,
        reconnectingRemoteWorkspaceLogsByWorkspaceKey,
        buildPersistedTabPatch,
        restorePersistedSession,
        handleCancelRemoteProject,
        handleSelectRemoteProject,
        handleConnectRemote,
        handleReconnectRemoteWorkspace,
        handleOpenRemoteWorkspaceFromHistory,
        handleRemoteWorkspaceTabsClosed,
    };
}
