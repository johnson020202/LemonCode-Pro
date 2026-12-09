import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { WindowHostControllerTaskListItem, LCodeTaskListKind, LCodeTaskListWorkspaceScope } from "@lcode/services";
import { logger } from "@/logger.js";
import { useBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import type { WorkspaceTabState } from "@/store/tabStore.js";
import { selectWorkspaceLCodeState, useLCodeSessionStore } from "@/store/lcodeSessionStore.js";
import { attachTaskListRowActivity } from "@/v4/taskListRowActivity.js";
import { stabilizeTaskListItems } from "@/v4/taskListItemStabilization.js";
import { getWindowControllerTaskListRegistry } from "@/v4/windowControllerTaskListRegistry.js";
import type { WindowControllerTaskListVersion } from "@/v4/windowControllerTaskListRegistry.js";
type GlobalTaskListItem = WindowHostControllerTaskListItem;
const subscribeToNothing = () => () => { };
const zeroRevision = () => 0;
function buildWorkspaceScopes(workspaceTabs: WorkspaceTabState[]): LCodeTaskListWorkspaceScope[] {
    const scopes = new Map<string, LCodeTaskListWorkspaceScope>();
    for (const tab of workspaceTabs) {
        const scope = { workspacePath: tab.workspacePath, ...(tab.workspaceIdentity ? { workspaceIdentity: tab.workspaceIdentity } : {}), };
        scopes.set(JSON.stringify([tab.workspaceIdentity?.trim() || tab.workspacePath, tab.workspacePath]), scope);
    }
    return Array.from(scopes.values());
}
export function useGlobalTaskList(params: {
    kind: LCodeTaskListKind;
    workspaceTabs: WorkspaceTabState[];
    sortBy: "created" | "updated";
    searchQuery: string;
    expanded: boolean;
    collapsedLimit: number;
}) {
    const baseServices = useBaseWorkspaceServices();
    const controller = baseServices.windowControllerService;
    const controllerRegistry = useMemo(() => (controller ? getWindowControllerTaskListRegistry(controller) : null), [controller]);
    const controllerRevision = useSyncExternalStore(controllerRegistry?.subscribe ?? subscribeToNothing, controllerRegistry?.getRevision ?? zeroRevision, controllerRegistry?.getRevision ?? zeroRevision);
    const workspaceSignature = JSON.stringify(params.workspaceTabs
        .map((tab) => [tab.workspaceIdentity?.trim() || tab.workspacePath, tab.workspacePath] as const)
        .sort(([leftKey, leftPath], [rightKey, rightPath]) => leftKey.localeCompare(rightKey) || leftPath.localeCompare(rightPath)));
    const workspaceSourceGenerationSignature = JSON.stringify(params.workspaceTabs
        .map((tab) => [ tab.workspaceIdentity?.trim() || tab.workspacePath, tab.workspacePath, tab.remoteSessionId?.trim() || null, ] as const)
        .sort(([leftKey, leftPath, leftSession], [rightKey, rightPath, rightSession]) => leftKey.localeCompare(rightKey) ||
        leftPath.localeCompare(rightPath) ||
        (leftSession ?? "").localeCompare(rightSession ?? "")));
    const workspaceScopes = useMemo(() => buildWorkspaceScopes(params.workspaceTabs), [workspaceSignature]);
    const taskListVersionSignature = useLCodeSessionStore((state) => JSON.stringify(params.workspaceTabs
        .map((tab) => {
        const workspace = selectWorkspaceLCodeState(state, tab.workspacePath, tab.workspaceIdentity);
        return [ tab.workspaceIdentity?.trim() || tab.workspacePath, workspace.taskListVersion, ] as const;
    })
        .sort(([left], [right]) => left.localeCompare(right))));
    const [items, setItems] = useState<GlobalTaskListItem[]>([]);
    const itemsRef = useRef<GlobalTaskListItem[]>(items);
    const [total, setTotal] = useState(0);
    const [hasMore, setHasMore] = useState(false);
    const [loading, setLoading] = useState(workspaceScopes.length > 0);
    const requestSerialRef = useRef(0);
    const manualRefreshSerialRef = useRef(0);
    const query = useMemo(() => ({
        kind: params.kind,
        workspaceScopes,
        sortBy: params.sortBy,
        search: params.searchQuery.trim() || undefined,
        limit: params.expanded ? undefined : params.collapsedLimit,
    }), [ params.collapsedLimit, params.expanded, params.kind, params.searchQuery, params.sortBy, workspaceScopes, ]);
    const queryKey = useMemo(() => JSON.stringify(query), [query]);
    const load = useCallback(async (version: WindowControllerTaskListVersion) => {
        const requestSerial = ++requestSerialRef.current;
        if (workspaceScopes.length === 0) {
            setItems([]);
            itemsRef.current = [];
            setTotal(0);
            setHasMore(false);
            setLoading(false);
            return;
        }
        if (!controllerRegistry) {
            logger.error("[useGlobalTaskList] window Host Controller channel unavailable");
            setLoading(false);
            return;
        }
        setLoading(true);
        try {
            let result: Awaited<ReturnType<typeof controllerRegistry.list>>;
            try {
                result = await controllerRegistry.list(queryKey, version, query);
            }
            catch {
                const fallback = await baseServices.lcodeTaskService.listTaskList(query);
                result = {
                    ...fallback,
                    items: fallback.items.map((item) => ({
                        ...item,
                        sourceAvailability: "online" as const,
                        liveStatus: item.status === "running" ? "running" : item.status === "error" ? "error" : "idle",
                    })),
                };
            }
            if (requestSerialRef.current !== requestSerial) {
                return;
            }
            const nextItems = stabilizeTaskListItems(itemsRef.current, result.items.map((item) => item.activity ? attachTaskListRowActivity(item, item.activity) : item));
            itemsRef.current = nextItems;
            setItems(nextItems);
            setTotal(result.total);
            setHasMore(result.hasMore);
        }
        catch (error) {
            if (requestSerialRef.current === requestSerial) {
                logger.error(`[useGlobalTaskList] Controller 加载 ${params.kind} 列表失败`, error);
            }
        }
        finally {
            if (requestSerialRef.current === requestSerial) {
                setLoading(false);
            }
        }
    }, [controllerRegistry, params.kind, query, queryKey, workspaceScopes]);
    const refresh = useCallback(async () => {
        manualRefreshSerialRef.current += 1;
        await load({
            controllerRevision,
            taskListVersionSignature,
            workspaceSourceGenerationSignature,
            manualRefreshSerial: manualRefreshSerialRef.current,
        });
    }, [controllerRevision, load, taskListVersionSignature, workspaceSourceGenerationSignature]);
    useEffect(() => {
        void load({ controllerRevision, taskListVersionSignature, workspaceSourceGenerationSignature, });
    }, [controllerRevision, load, taskListVersionSignature, workspaceSourceGenerationSignature]);
    const hasRemoteScope = params.workspaceTabs.some((tab) => Boolean(tab.workspaceIdentity));
    return { items, total, hasMore, loading, syncingRemoteWorkspaces: loading && hasRemoteScope, refresh, };
}
