import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { IServiceAccessor } from "@lcode/services";
import type { LCodeWorkspaceEvent } from "@lcode/shared";
import { logger } from "@/logger.js";
import { useBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { useLCodeSessionStore, selectWorkspaceLCodeState } from "@/store/lcodeSessionStore.js";
import type { WorkspaceTabState } from "@/store/tabStore.js";
import { buildTaskEntityKey, buildTaskListCacheDescriptor, buildTaskListCacheKeyFromDescriptor, buildTaskWorkspaceKey } from "@/lib/taskQueryCache.js";
import { markTaskQueryCacheScopesStale, useTaskQueryCacheStore } from "@/store/taskQueryCacheStore.js";
import { useRemoteWorkspaceSessionStore } from "@/store/remoteWorkspaceSessionStore.js";
import { isRemoteWorkspaceTarget, resolveWorkspaceRemoteSessionId, resolveWorkspaceServices } from "@/lib/workspaceServiceResolver.js";
import { useWorkspaceTaskOptimisticOverlayByWorkspaceKey } from "@/hooks/workspaceTaskListOptimisticOverlay.js";
import { buildWorkspaceTaskListDisplayGroups, type WorkspaceTaskListGroup } from "@/hooks/workspaceTaskListDisplayGroups.js";
import { buildWorkspaceRemoteSessionSignature, buildWorkspaceTaskListVersionSignature } from "@/hooks/workspaceTaskListRefreshSignatures.js";
import { shouldRefetchTaskListMembershipForWorkspaceEvent } from "@/lib/taskListRefreshPolicy.js";
import { syncTaskUnreadFromStatusWorkspaceEvent } from "@/lib/taskStatusUnreadSync.js";
import type { LCodeTaskMeta } from "@lcode/shared";
import { fetchTaskListMembershipSetsForEndpointsCached } from "@/lib/taskListMembershipSets.js";
import { buildTaskListResult } from "@/v4/buildTaskListResultFromSessions.js";
import { bumpTaskListMembershipVersionForWorkspaceEvent, useTaskListMembershipVersion } from "@/v4/taskListMembershipVersion.js";
import { buildWorkspaceSessionsIndexSourceKey, useWorkspaceSessionsIndexItems } from "@/v4/useWorkspaceSessionsIndexItems.js";
import { resolveWorkspaceTaskVisibleLimit } from "@/lib/workspaceTaskPagination.js";
interface WorkspaceTaskListQueryConfig {
    scope: { workspacePath: string; workspaceIdentity?: string; };
    workspaceKey: string;
    remoteSessionId?: string;
    isRemoteWorkspace: boolean;
    visibleLimit: number;
    descriptor: ReturnType<typeof buildTaskListCacheDescriptor>;
    queryKey: string;
}
interface WorkspaceTaskListEndpointShard { shardKey: string; services: IServiceAccessor; configs: WorkspaceTaskListQueryConfig[]; }
interface WorkspaceTaskListGroupResult {
    workspacePath: string;
    workspaceIdentity?: string;
    items: LCodeTaskMeta[];
    total: number;
    hasMore: boolean;
    unreadTaskKeys: string[];
}
interface WorkspaceTaskListRefreshFlight { requestId: number; signature: string; activityRevision: string; membershipVersion: number; }
function updateBlockingLoadingState(current: Record<string, boolean>, blockingWorkspaceKeys: string[]): Record<string, boolean> {
    const uniqueKeys = [...new Set(blockingWorkspaceKeys)];
    const currentKeys = Object.keys(current);
    if (currentKeys.length === uniqueKeys.length &&
        uniqueKeys.every((workspaceKey) => current[workspaceKey] === true)) {
        return current;
    }
    return Object.fromEntries(uniqueKeys.map((workspaceKey) => [workspaceKey, true]));
}
async function buildWorkspaceGroupsFromSessions(params: {
    service: IServiceAccessor["lcodeTaskService"];
    scopes: Array<{ workspacePath: string; workspaceIdentity?: string; }>;
    sessions: LCodeTaskMeta[];
    sortBy: "created" | "updated";
    membershipCacheKey: string;
}): Promise<Map<string, WorkspaceTaskListGroupResult>> {
    const { taskIndexItems, pinnedIds, archivedIds, deletedIds, unreadAtByTaskId, terminalStatusByTaskId, titleOverrideByTaskId, cronAutomationIdByTaskId, } = await fetchTaskListMembershipSetsForEndpointsCached({ cacheKey: params.membershipCacheKey, endpoints: [{ service: params.service, scopes: params.scopes }], });
    const map = new Map<string, WorkspaceTaskListGroupResult>();
    for (const scope of params.scopes) {
        const scopeKey = buildTaskWorkspaceKey(scope.workspacePath, scope.workspaceIdentity);
        const scopeSessions = params.sessions.filter((task) => buildTaskWorkspaceKey(task.workspacePath, task.workspaceIdentity) === scopeKey);
        const scopeTaskIndexItems = taskIndexItems.filter((task) => buildTaskWorkspaceKey(task.workspacePath, task.workspaceIdentity) === scopeKey);
        const result = buildTaskListResult({
            taskIndexItems: scopeTaskIndexItems,
            sessions: scopeSessions,
            kind: "timeline",
            pinnedIds,
            archivedIds,
            deletedIds,
            unreadAtByTaskId,
            terminalStatusByTaskId,
            titleOverrideByTaskId,
            cronAutomationIdByTaskId,
            sortBy: params.sortBy,
        });
        map.set(scopeKey, {
            workspacePath: scope.workspacePath,
            ...(scope.workspaceIdentity ? { workspaceIdentity: scope.workspaceIdentity } : {}),
            items: result.items,
            total: result.total,
            hasMore: false,
            unreadTaskKeys: result.items
                .filter((task) => typeof task.unreadAt === "number")
                .map((task) => buildTaskEntityKey(task)),
        });
    }
    return map;
}
function diffChangedWorkspaceKeys(previous: LCodeTaskMeta[], next: LCodeTaskMeta[]): Set<string> {
    const changed = new Set<string>();
    const previousSet = new Set(previous);
    const nextSet = new Set(next);
    for (const item of next) {
        if (!previousSet.has(item)) {
            changed.add(buildTaskWorkspaceKey(item.workspacePath, item.workspaceIdentity));
        }
    }
    for (const item of previous) {
        if (!nextSet.has(item)) {
            changed.add(buildTaskWorkspaceKey(item.workspacePath, item.workspaceIdentity));
        }
    }
    return changed;
}
function buildWorkspaceEventSubscriptionSignature(shards: WorkspaceTaskListEndpointShard[]): string {
    return shards
        .map((shard) => {
        const workspaceKeys = [...new Set(shard.configs.map((config) => config.workspaceKey))].sort((left, right) => left.localeCompare(right));
        return `${shard.shardKey}:${workspaceKeys.join("|")}`;
    })
        .join("||");
}
export function useWorkspaceTaskLists(params: {
    workspaceTabs: WorkspaceTabState[];
    activeWorkspacePath: string;
    activeWorkspaceIdentity?: string;
    sortBy: "created" | "updated";
    visibleLimitByWorkspaceKey: Readonly<Record<string, number>>;
    defaultVisibleLimit: number;
}) {
    const baseServices = useBaseWorkspaceServices();
    const sessionsById = useRemoteWorkspaceSessionStore((state) => state.sessionsById);
    const sessionIdByWorkspaceIdentity = useRemoteWorkspaceSessionStore((state) => state.sessionIdByWorkspaceIdentity);
    const sessionIdByWorkspacePath = useRemoteWorkspaceSessionStore((state) => state.sessionIdByWorkspacePath);
    const serviceResolverState = useMemo(() => ({ sessionsById, sessionIdByWorkspaceIdentity, sessionIdByWorkspacePath, }), [sessionIdByWorkspaceIdentity, sessionIdByWorkspacePath, sessionsById]);
    const setQueryResults = useTaskQueryCacheStore((state) => state.setQueryResults);
    const resultsByQueryKey = useTaskQueryCacheStore((state) => state.resultsByQueryKey);
    const taskMetaByEntityKey = useTaskQueryCacheStore((state) => state.taskMetaByEntityKey);
    const taskUnreadOverlayByEntityKey = useTaskQueryCacheStore((state) => state.taskUnreadOverlayByEntityKey);
    const inFlightRequestRef = useRef<WorkspaceTaskListRefreshFlight | null>(null);
    const nextRequestIdRef = useRef(0);
    const rerunRequestedRef = useRef(false);
    const groupCacheRef = useRef<Map<string, WorkspaceTaskListGroup>>(new Map());
    const taskListVersionSignature = useLCodeSessionStore((state) => buildWorkspaceTaskListVersionSignature(params.workspaceTabs.map((tab) => {
        const workspaceKey = buildTaskWorkspaceKey(tab.workspacePath, tab.workspaceIdentity);
        const workspaceState = selectWorkspaceLCodeState(state, tab.workspacePath, tab.workspaceIdentity);
        return [workspaceKey, workspaceState.taskListVersion] as const;
    })));
    const optimisticTaskOverlayByWorkspaceKey = useWorkspaceTaskOptimisticOverlayByWorkspaceKey(params.workspaceTabs);
    const taskListVersionByWorkspaceKey = useMemo(() => new Map<string, number>(JSON.parse(taskListVersionSignature) as Array<[
        string,
        number
    ]>), [taskListVersionSignature]);
    const remoteSessionSignature = useMemo(() => buildWorkspaceRemoteSessionSignature(params.workspaceTabs.map((tab) => {
        const workspaceKey = buildTaskWorkspaceKey(tab.workspacePath, tab.workspaceIdentity);
        const resolvedRemoteSessionId = resolveWorkspaceRemoteSessionId(tab, serviceResolverState);
        return {
            workspaceKey,
            remoteSessionId: resolvedRemoteSessionId,
            ready: resolvedRemoteSessionId ? Boolean(sessionsById[resolvedRemoteSessionId]) : true,
        };
    })), [params.workspaceTabs, serviceResolverState, sessionsById]);
    const activeWorkspaceKey = useMemo(() => buildTaskWorkspaceKey(params.activeWorkspacePath, params.activeWorkspaceIdentity), [params.activeWorkspaceIdentity, params.activeWorkspacePath]);
    const activeWorkspaceRef = useRef({
        workspacePath: params.activeWorkspacePath,
        ...(params.activeWorkspaceIdentity
            ? { workspaceIdentity: params.activeWorkspaceIdentity }
            : {}),
    });
    activeWorkspaceRef.current = {
        workspacePath: params.activeWorkspacePath,
        ...(params.activeWorkspaceIdentity
            ? { workspaceIdentity: params.activeWorkspaceIdentity }
            : {}),
    };
    const queryConfigs = useMemo(() => params.workspaceTabs.map((tab) => {
        const scope = { workspacePath: tab.workspacePath, workspaceIdentity: tab.workspaceIdentity, };
        const resolvedRemoteSessionId = resolveWorkspaceRemoteSessionId(tab, serviceResolverState);
        const isRemoteWorkspace = isRemoteWorkspaceTarget(tab, resolvedRemoteSessionId);
        const workspaceKey = buildTaskWorkspaceKey(scope.workspacePath, scope.workspaceIdentity);
        const visibleLimit = resolveWorkspaceTaskVisibleLimit(params.visibleLimitByWorkspaceKey, workspaceKey, params.defaultVisibleLimit);
        const descriptor = buildTaskListCacheDescriptor({
            kind: "workspace",
            workspaceScopes: [scope],
            sortBy: params.sortBy,
            search: "",
            expanded: false,
            visibleLimit,
        });
        return {
            scope,
            workspaceKey,
            remoteSessionId: resolvedRemoteSessionId,
            isRemoteWorkspace,
            visibleLimit,
            descriptor,
            queryKey: buildTaskListCacheKeyFromDescriptor(descriptor) +
                `::version=${taskListVersionByWorkspaceKey.get(workspaceKey) ?? 0}`,
        };
    }), [
        params.defaultVisibleLimit,
        params.sortBy,
        params.visibleLimitByWorkspaceKey,
        params.workspaceTabs,
        serviceResolverState,
        taskListVersionByWorkspaceKey,
    ]);
    const endpointShards = useMemo(() => {
        const shardMap = new Map<string, { services: IServiceAccessor; configs: WorkspaceTaskListQueryConfig[]; }>();
        for (const config of queryConfigs) {
            const resolvedServices = resolveWorkspaceServices({ ...config.scope, remoteSessionId: config.remoteSessionId, }, baseServices, serviceResolverState);
            if (!resolvedServices) {
                continue;
            }
            const shardKey = resolvedServices.remoteSessionId ?? "__base__";
            const shard = shardMap.get(shardKey) ?? { services: resolvedServices.services, configs: [], };
            shard.configs.push(config);
            shardMap.set(shardKey, shard);
        }
        return [...shardMap.entries()]
            .sort(([left], [right]) => left.localeCompare(right))
            .map<WorkspaceTaskListEndpointShard>(([shardKey, shard]) => ({ shardKey, services: shard.services, configs: shard.configs, }));
    }, [baseServices, queryConfigs, serviceResolverState]);
    const endpointShardsRef = useRef(endpointShards);
    endpointShardsRef.current = endpointShards;
    const workspaceEventSubscriptionSignature = useMemo(() => buildWorkspaceEventSubscriptionSignature(endpointShards), [endpointShards]);
    const sessionsIndexScopes = useMemo(() => endpointShards.flatMap((shard) => shard.configs.map((config) => ({
        workspacePath: config.scope.workspacePath,
        ...(config.scope.workspaceIdentity
            ? { workspaceIdentity: config.scope.workspaceIdentity }
            : {}),
        ...(shard.shardKey === "__base__" ? {} : { endpointKey: shard.shardKey }),
        agentService: shard.services.lcodeAgentService,
    }))), [endpointShards]);
    const { items: sessionsIndexItems, sourceRevisionByScopeKey } = useWorkspaceSessionsIndexItems(sessionsIndexScopes);
    const membershipVersion = useTaskListMembershipVersion();
    const [loading, setLoading] = useState<Record<string, boolean>>({});
    const [refreshTrigger, setRefreshTrigger] = useState(0);
    const pendingConfigs = useMemo(() => {
        const pending = queryConfigs.filter((config) => {
            const cachedResult = resultsByQueryKey[config.queryKey];
            return cachedResult == null || cachedResult.stale;
        });
        const activePending = pending.filter((config) => config.workspaceKey === activeWorkspaceKey);
        if (activePending.length > 0) {
            return activePending;
        }
        return pending;
    }, [activeWorkspaceKey, queryConfigs, resultsByQueryKey]);
    const sessionsIndexRevision = useMemo(() => pendingConfigs
        .map((config) => {
        const sourceKey = buildWorkspaceSessionsIndexSourceKey({
            workspacePath: config.scope.workspacePath,
            ...(config.scope.workspaceIdentity
                ? { workspaceIdentity: config.scope.workspaceIdentity }
                : {}),
            ...(config.remoteSessionId ? { endpointKey: config.remoteSessionId } : {}),
        });
        return `${sourceKey}=${sourceRevisionByScopeKey[sourceKey] ?? "missing"}`;
    })
        .sort()
        .join("|"), [pendingConfigs, sourceRevisionByScopeKey]);
    const requestSignature = useMemo(() => [
        params.sortBy,
        taskListVersionSignature,
        remoteSessionSignature,
        `activity=${sessionsIndexRevision}`,
        `membership=${membershipVersion}`,
        ...pendingConfigs.map((config) => `${config.workspaceKey}:${config.remoteSessionId ?? "base"}:limit=${config.visibleLimit}:${config.queryKey}:invalidation=${resultsByQueryKey[config.queryKey]?.invalidationVersion ?? 0}`),
    ].join("||"), [
        membershipVersion,
        pendingConfigs,
        params.sortBy,
        remoteSessionSignature,
        resultsByQueryKey,
        sessionsIndexRevision,
        taskListVersionSignature,
    ]);
    const latestRefreshInputRef = useRef({ requestSignature, sessionsIndexRevision, membershipVersion, });
    latestRefreshInputRef.current = { requestSignature, sessionsIndexRevision, membershipVersion, };
    const refresh = useCallback(async () => {
        if (pendingConfigs.length === 0) {
            if (inFlightRequestRef.current === null) {
                setLoading((current) => updateBlockingLoadingState(current, []));
            }
            return;
        }
        const currentFlight = inFlightRequestRef.current;
        if (currentFlight) {
            if (currentFlight.signature !== requestSignature) {
                rerunRequestedRef.current = true;
            }
            return;
        }
        const requestId = ++nextRequestIdRef.current;
        const flight: WorkspaceTaskListRefreshFlight = { requestId, signature: requestSignature, activityRevision: sessionsIndexRevision, membershipVersion, };
        inFlightRequestRef.current = flight;
        const sessionsForRequest = sessionsIndexItems;
        const expectedInvalidationVersionByQueryKey = new Map(pendingConfigs.map((config) => [ config.queryKey, resultsByQueryKey[config.queryKey]?.invalidationVersion ?? 0, ]));
        const blockingWorkspaceKeys = pendingConfigs
            .filter((config) => {
            if (resultsByQueryKey[config.queryKey] != null) {
                return false;
            }
            const previousGroup = groupCacheRef.current.get(config.workspaceKey);
            return !previousGroup || (previousGroup.items.length === 0 && previousGroup.total === 0);
        })
            .map((config) => config.workspaceKey);
        setLoading((current) => updateBlockingLoadingState(current, blockingWorkspaceKeys));
        try {
            const pendingConfigKeys = new Set(pendingConfigs.map((config) => config.queryKey));
            const entries = (await Promise.all(endpointShards.map(async (shard) => {
                const shardConfigs = shard.configs.filter((config) => pendingConfigKeys.has(config.queryKey));
                if (shardConfigs.length === 0) {
                    return [];
                }
                const groupByWorkspaceKey = await buildWorkspaceGroupsFromSessions({
                    service: shard.services.lcodeTaskService,
                    scopes: shardConfigs.map((config) => config.scope),
                    sessions: sessionsForRequest,
                    sortBy: params.sortBy,
                    membershipCacheKey: `${membershipVersion}::workspace::${shard.shardKey}::${shardConfigs
                        .map((config) => `${config.workspaceKey}@${taskListVersionSignature}`)
                        .join("|")}`,
                });
                return shardConfigs.map((config) => {
                    const group = groupByWorkspaceKey.get(config.workspaceKey) ?? {
                        workspacePath: config.scope.workspacePath,
                        workspaceIdentity: config.scope.workspaceIdentity,
                        items: [],
                        total: 0,
                        hasMore: false,
                        unreadTaskKeys: [],
                    };
                    const visibleItems = group.items.slice(0, config.visibleLimit);
                    return {
                        queryKey: config.queryKey,
                        descriptor: config.descriptor,
                        items: visibleItems,
                        total: group.total,
                        hasMore: group.total > visibleItems.length,
                        unreadTaskKeys: group.unreadTaskKeys,
                        expectedInvalidationVersion: expectedInvalidationVersionByQueryKey.get(config.queryKey),
                    };
                });
            }))).flat();
            const latestInput = latestRefreshInputRef.current;
            const canCommit = inFlightRequestRef.current?.requestId === requestId &&
                latestInput.requestSignature === flight.signature &&
                latestInput.sessionsIndexRevision === flight.activityRevision &&
                latestInput.membershipVersion === flight.membershipVersion;
            if (entries.length > 0 && canCommit) {
                setQueryResults(entries);
            }
            else if (!canCommit) {
                rerunRequestedRef.current = true;
            }
        }
        catch (error) {
            logger.error("[useWorkspaceTaskLists] \u52A0\u8F7D workspace task \u5217\u8868\u5931\u8D25", error);
        }
        finally {
            if (inFlightRequestRef.current?.requestId === requestId) {
                inFlightRequestRef.current = null;
                setLoading((current) => updateBlockingLoadingState(current, []));
                const latestInput = latestRefreshInputRef.current;
                const shouldRerun = rerunRequestedRef.current ||
                    latestInput.requestSignature !== flight.signature ||
                    latestInput.sessionsIndexRevision !== flight.activityRevision ||
                    latestInput.membershipVersion !== flight.membershipVersion;
                rerunRequestedRef.current = false;
                if (shouldRerun) {
                    setRefreshTrigger((generation) => generation + 1);
                }
            }
        }
    }, [
        endpointShards,
        membershipVersion,
        pendingConfigs,
        params.sortBy,
        requestSignature,
        resultsByQueryKey,
        sessionsIndexItems,
        sessionsIndexRevision,
        setQueryResults,
    ]);
    useEffect(() => {
        if (pendingConfigs.length === 0) {
            return;
        }
        void refresh();
    }, [pendingConfigs.length, refresh, refreshTrigger, requestSignature]);
    const lastSessionsRefreshRef = useRef<{ items: LCodeTaskMeta[]; membershipVersion: number; } | null>(null);
    useEffect(() => {
        if (sessionsIndexScopes.length === 0) {
            return;
        }
        const last = lastSessionsRefreshRef.current;
        if (last && last.items === sessionsIndexItems && last.membershipVersion === membershipVersion) {
            return;
        }
        const membershipChanged = !last || last.membershipVersion !== membershipVersion;
        const previousItems = last?.items ?? null;
        lastSessionsRefreshRef.current = { items: sessionsIndexItems, membershipVersion, };
        if (membershipChanged || previousItems === null) {
            markTaskQueryCacheScopesStale(sessionsIndexScopes);
            return;
        }
        const changedWorkspaceKeys = diffChangedWorkspaceKeys(previousItems, sessionsIndexItems);
        if (changedWorkspaceKeys.size === 0) {
            return;
        }
        const changedScopes = sessionsIndexScopes.filter((scope) => changedWorkspaceKeys.has(buildTaskWorkspaceKey(scope.workspacePath, scope.workspaceIdentity)));
        if (changedScopes.length > 0) {
            markTaskQueryCacheScopesStale(changedScopes);
        }
    }, [sessionsIndexItems, membershipVersion, sessionsIndexScopes]);
    useEffect(() => {
        const subscribedEndpointShards = endpointShardsRef.current;
        if (subscribedEndpointShards.length === 0) {
            return;
        }
        const disposables: Array<{ dispose(): void; }> = [];
        for (const shard of subscribedEndpointShards) {
            const configByWorkspaceKey = new Map(shard.configs.map((config) => [config.workspaceKey, config]));
            for (const config of configByWorkspaceKey.values()) {
                const disposable = shard.services.lcodeTaskService.onDynamicWorkspaceEvent({
                    workspacePath: config.scope.workspacePath,
                    ...(config.scope.workspaceIdentity
                        ? { workspaceIdentity: config.scope.workspaceIdentity }
                        : {}),
                })((event: LCodeWorkspaceEvent) => {
                    if (event.type !== "workspace_task_list_changed") {
                        return;
                    }
                    const eventWorkspaceKey = buildTaskWorkspaceKey(event.workspacePath, event.workspaceIdentity);
                    if (eventWorkspaceKey !== config.workspaceKey) {
                        return;
                    }
                    syncTaskUnreadFromStatusWorkspaceEvent({
                        activeWorkspace: activeWorkspaceRef.current,
                        event,
                        service: shard.services.lcodeTaskService,
                    });
                    if (!shouldRefetchTaskListMembershipForWorkspaceEvent(event)) {
                        return;
                    }
                    logger.info(`[useWorkspaceTaskLists] 收到无法增量处理的 workspace_task_list_changed，刷新 workspace 行 workspace=${config.scope.workspacePath} reason=${event.reason}`);
                    bumpTaskListMembershipVersionForWorkspaceEvent(event);
                    markTaskQueryCacheScopesStale([config.scope]);
                });
                disposables.push(disposable);
            }
        }
        return () => {
            for (const disposable of disposables) {
                disposable.dispose();
            }
        };
    }, [workspaceEventSubscriptionSignature]);
    const groups = useMemo(() => {
        const result = buildWorkspaceTaskListDisplayGroups({
            queryConfigs,
            resultsByQueryKey,
            taskMetaByEntityKey,
            taskUnreadOverlayByEntityKey,
            optimisticTaskOverlayByWorkspaceKey,
            previousGroupsByWorkspaceKey: groupCacheRef.current,
            sortBy: params.sortBy,
        });
        groupCacheRef.current = result.cache;
        return result.groups;
    }, [
        optimisticTaskOverlayByWorkspaceKey,
        params.sortBy,
        queryConfigs,
        resultsByQueryKey,
        taskMetaByEntityKey,
        taskUnreadOverlayByEntityKey,
    ]);
    return { groups, loadingByWorkspaceKey: loading, refresh, };
}
