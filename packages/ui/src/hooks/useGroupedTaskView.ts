import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LCodeTaskMeta } from "@lcode/shared";
import type { LCodeGroupedTaskView, LCodeGroupedTaskViewOrderInput, LCodeGroupedTaskViewStructure, LCodeGroupedTaskViewTopLevelNodeRef, LCodeTaskGroup, LCodeTaskGroupColor } from "@lcode/services";
import { useBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { useLocalWorkspaceScopes } from "@/hooks/useLocalWorkspaceScopes.js";
import type { WorkspaceTabState } from "@/store/tabStore.js";
import { logger } from "@/logger.js";
import { buildGroupedTaskViewFromSessions } from "@/lib/buildGroupedTaskViewFromSessions.js";
import { mergeTaskListMembershipFields } from "@/v4/taskListRowActivity.js";
import { fetchTaskListMembershipSets } from "@/lib/taskListMembershipSets.js";
import { useTaskListMembershipVersion } from "@/v4/taskListMembershipVersion.js";
import { useGlobalTaskList } from "@/hooks/useGlobalTaskList.js";
import { selectWorkspaceLCodeState, useLCodeSessionStore } from "@/store/lcodeSessionStore.js";
import { buildTaskEntityKey, buildTaskWorkspaceKey } from "@/lib/taskQueryCache.js";
import { mergeTaskWithOptimisticMeta } from "@/lib/lcodeTaskMetaMerge.js";
import { useWorkspaceTaskOptimisticOverlayByWorkspaceKey, type WorkspaceOptimisticTaskOverlay } from "@/hooks/workspaceTaskListOptimisticOverlay.js";
import { moveTaskToGroupStart } from "@/workspace-grouped-tasks/view.js";
import { areStabilizedValuesEquivalent } from "@/v4/taskListItemStabilization.js";
import { taskKey as groupedTaskKey } from "@/workspace-grouped-tasks/ids.js";
function applyPromotedGroupPlacements(view: LCodeGroupedTaskView, promotedDraftByTaskKey: ReadonlyMap<string, WorkspaceOptimisticTaskOverlay["promotedGroupedDraftTaskByTaskId"][string]>, optimisticTaskByKey: ReadonlyMap<string, LCodeTaskMeta>): LCodeGroupedTaskView {
    let nextView = view;
    for (const [taskKey, promotedDraft] of promotedDraftByTaskKey) {
        if (promotedDraft.placement.type === "top") {
            const rootIndex = nextView.nodes.findIndex((node) => node.type === "task" && buildTaskEntityKey(node.task) === taskKey);
            if (rootIndex <= 0)
                continue;
            const nodes = [...nextView.nodes];
            const [rootTask] = nodes.splice(rootIndex, 1);
            if (rootTask)
                nodes.unshift(rootTask);
            nextView = { nodes };
            continue;
        }
        const task = optimisticTaskByKey.get(taskKey);
        if (!task) {
            continue;
        }
        if (isTaskFirstInGroup(nextView, taskKey, promotedDraft.placement.groupId)) {
            continue;
        }
        nextView = moveTaskToGroupStart(nextView, { activeTaskKey: groupedTaskKey(task), groupId: promotedDraft.placement.groupId, });
    }
    return nextView;
}
function findTaskInGroupedView(view: LCodeGroupedTaskView, taskEntityKey: string): LCodeTaskMeta | undefined {
    for (const node of view.nodes) {
        if (node.type === "group") {
            const task = node.tasks.find((candidate) => buildTaskEntityKey(candidate) === taskEntityKey);
            if (task)
                return task;
            continue;
        }
        if (buildTaskEntityKey(node.task) === taskEntityKey)
            return node.task;
    }
    return undefined;
}
function isTaskFirstInGroup(view: LCodeGroupedTaskView, taskEntityKey: string, groupId: string): boolean {
    const group = view.nodes.find((node) => node.type === "group" && node.group.id === groupId);
    return Boolean(group?.type === "group" &&
        group.tasks[0] &&
        buildTaskEntityKey(group.tasks[0]) === taskEntityKey);
}
function buildWorkspaceScopes(workspaceTabs: WorkspaceTabState[]) {
    return workspaceTabs.map((tab) => ({ workspacePath: tab.workspacePath, workspaceIdentity: tab.workspaceIdentity, workspacePurpose: tab.workspacePurpose, }));
}
function collectViewWorkspaceScopes(view: LCodeGroupedTaskView): Array<{ workspacePath: string; workspaceIdentity?: string; }> {
    const workspaceScopes = new Map<string, { workspacePath: string; workspaceIdentity?: string; }>();
    const addTask = (task: LCodeTaskMeta) => {
        const workspaceKey = buildTaskWorkspaceKey(task.workspacePath, task.workspaceIdentity);
        workspaceScopes.set(workspaceKey, { workspacePath: task.workspacePath, workspaceIdentity: task.workspaceIdentity, });
    };
    for (const node of view.nodes) {
        if (node.type === "group") {
            node.tasks.forEach(addTask);
            continue;
        }
        addTask(node.task);
    }
    return [...workspaceScopes.values()];
}
function mergeGroupedTaskViewWithOptimistic(params: { view: LCodeGroupedTaskView; optimisticOverlays: Iterable<WorkspaceOptimisticTaskOverlay>; visibleMissingTaskKeys: ReadonlySet<string>; }): LCodeGroupedTaskView {
    const optimisticTaskByKey = new Map<string, LCodeTaskMeta>();
    const placementTaskByKey = new Map<string, LCodeTaskMeta>();
    const promotedDraftByTaskKey = new Map<string, WorkspaceOptimisticTaskOverlay["promotedGroupedDraftTaskByTaskId"][string]>();
    for (const node of params.view.nodes) {
        if (node.type === "group") {
            for (const task of node.tasks)
                placementTaskByKey.set(buildTaskEntityKey(task), task);
            continue;
        }
        placementTaskByKey.set(buildTaskEntityKey(node.task), node.task);
    }
    for (const overlay of params.optimisticOverlays) {
        for (const task of overlay.tasks) {
            const taskKey = buildTaskEntityKey(task);
            optimisticTaskByKey.set(taskKey, task);
            placementTaskByKey.set(taskKey, task);
        }
        for (const [taskId, promotedDraft] of Object.entries(overlay.promotedGroupedDraftTaskByTaskId ?? {})) {
            promotedDraftByTaskKey.set(buildTaskEntityKey({
                taskId,
                workspacePath: promotedDraft.workspacePath,
                workspaceIdentity: promotedDraft.workspaceIdentity,
            }), promotedDraft);
        }
    }
    if (optimisticTaskByKey.size === 0 && promotedDraftByTaskKey.size === 0) {
        return params.view;
    }
    const visibleTaskKeys = new Set<string>();
    let changed = false;
    const nodes = params.view.nodes.map((node) => {
        if (node.type === "group") {
            let tasksChanged = false;
            const tasks = node.tasks.map((task) => {
                const taskKey = buildTaskEntityKey(task);
                visibleTaskKeys.add(taskKey);
                const optimisticTask = optimisticTaskByKey.get(taskKey);
                if (!optimisticTask) {
                    return task;
                }
                tasksChanged = true;
                return mergeTaskListMembershipFields(task, mergeTaskWithOptimisticMeta(task, optimisticTask));
            });
            if (!tasksChanged) {
                return node;
            }
            changed = true;
            return { ...node, tasks };
        }
        const taskKey = buildTaskEntityKey(node.task);
        visibleTaskKeys.add(taskKey);
        const optimisticTask = optimisticTaskByKey.get(taskKey);
        if (!optimisticTask) {
            return node;
        }
        changed = true;
        return { ...node, task: mergeTaskListMembershipFields(node.task, mergeTaskWithOptimisticMeta(node.task, optimisticTask)), };
    });
    const missingVisibleTasks = [...optimisticTaskByKey.entries()]
        .filter(([taskKey]) => params.visibleMissingTaskKeys.has(taskKey) && !visibleTaskKeys.has(taskKey))
        .map(([, task]) => task)
        .sort((left, right) => {
        if (right.updatedAt !== left.updatedAt) {
            return right.updatedAt - left.updatedAt;
        }
        if (right.createdAt !== left.createdAt) {
            return right.createdAt - left.createdAt;
        }
        return right.taskId.localeCompare(left.taskId);
    });
    if (missingVisibleTasks.length === 0) {
        return applyPromotedGroupPlacements(changed ? { nodes } : params.view, promotedDraftByTaskKey, placementTaskByKey);
    }
    const groupMissingTasksByGroupId = new Map<string, LCodeTaskMeta[]>();
    const topMissingTasks: LCodeTaskMeta[] = [];
    for (const task of missingVisibleTasks) {
        const promotedDraft = promotedDraftByTaskKey.get(buildTaskEntityKey(task));
        if (promotedDraft?.placement.type === "group") {
            const groupTasks = groupMissingTasksByGroupId.get(promotedDraft.placement.groupId) ?? [];
            groupTasks.push(task);
            groupMissingTasksByGroupId.set(promotedDraft.placement.groupId, groupTasks);
            continue;
        }
        topMissingTasks.push(task);
    }
    const nodesWithGroupDraftTasks = nodes.map((node) => {
        if (node.type !== "group") {
            return node;
        }
        const groupTasks = groupMissingTasksByGroupId.get(node.group.id);
        if (!groupTasks?.length) {
            return node;
        }
        return { ...node, tasks: [...groupTasks, ...node.tasks] };
    });
    const missingGroupTasksWithoutGroup = [...groupMissingTasksByGroupId.entries()]
        .filter(([, tasks]) => tasks.length > 0)
        .flatMap(([groupId, tasks]) => nodes.some((node) => node.type === "group" && node.group.id === groupId) ? [] : tasks);
    return applyPromotedGroupPlacements({
        nodes: [
            ...topMissingTasks.concat(missingGroupTasksWithoutGroup).map((task) => ({ type: "task" as const, task, })),
            ...nodesWithGroupDraftTasks,
        ],
    }, promotedDraftByTaskKey, placementTaskByKey);
}
function collectGroupedViewTaskKeys(view: LCodeGroupedTaskView): Set<string> {
    const taskKeys = new Set<string>();
    for (const node of view.nodes) {
        if (node.type === "group") {
            for (const task of node.tasks) {
                taskKeys.add(buildTaskEntityKey(task));
            }
            continue;
        }
        taskKeys.add(buildTaskEntityKey(node.task));
    }
    return taskKeys;
}
export function shouldHideGroupedTaskContent(params: { initialized: boolean; loading: boolean; hasNodes: boolean; hasPaintedOnce?: boolean; }): boolean {
    if (params.hasPaintedOnce) {
        return false;
    }
    return !params.initialized || (params.loading && !params.hasNodes);
}
function isGroupedTaskViewInitialized(params: { remoteDataInitialized: boolean; hydratingEndpointKeys: readonly string[]; previouslyInitialized?: boolean; }): boolean {
    if (params.previouslyInitialized) {
        return true;
    }
    return params.remoteDataInitialized && params.hydratingEndpointKeys.length === 0;
}
class GroupedRemoteDataSingleFlight<T> {
    private generation = 0;
    private requestSequence = 0;
    private completed: { key: string; value: T; } | null = null;
    private readonly inFlightByKey = new Map<string, { generation: number; latestRequestSequence: number; promise: Promise<T> | null; }>();
    load(key: string, fetchValue: () => Promise<T>): Promise<T> {
        const requestSequence = this.requestSequence + 1;
        this.requestSequence = requestSequence;
        if (this.completed?.key === key) {
            return Promise.resolve(this.completed.value);
        }
        const generation = this.generation;
        const existing = this.inFlightByKey.get(key);
        if (existing?.generation === generation && existing.promise) {
            existing.latestRequestSequence = requestSequence;
            return existing.promise;
        }
        const inFlight = { generation, latestRequestSequence: requestSequence, promise: null as Promise<T> | null, };
        const promise = Promise.resolve()
            .then(fetchValue)
            .then((value) => {
            if (this.generation === generation &&
                this.requestSequence === inFlight.latestRequestSequence) {
                this.completed = { key, value };
            }
            return value;
        })
            .finally(() => {
            if (this.inFlightByKey.get(key)?.promise === promise) {
                this.inFlightByKey.delete(key);
            }
        });
        inFlight.promise = promise;
        this.inFlightByKey.set(key, inFlight);
        return promise;
    }
    isCurrent(key: string, value: T): boolean {
        return this.completed?.key === key && this.completed.value === value;
    }
    invalidate(): void {
        this.generation += 1;
        this.completed = null;
        this.inFlightByKey.clear();
    }
}
function prependTaskGroupToView(view: LCodeGroupedTaskView, group: LCodeTaskGroup): LCodeGroupedTaskView {
    if (view.nodes.some((node) => node.type === "group" && node.group.id === group.id)) {
        return view;
    }
    const minimumSortOrder = view.nodes.reduce((minimum, node) => Math.min(minimum, node.sortOrder ?? 0), 0);
    return {
        nodes: [
            { type: "group", group, tasks: [], sortOrder: minimumSortOrder - 1000, },
            ...view.nodes,
        ],
    };
}
function reconcileGroupedOptimisticTaskKeys(params: {
    view: LCodeGroupedTaskView;
    optimisticOverlays: Iterable<WorkspaceOptimisticTaskOverlay>;
    previousVisibleMissingTaskKeys: ReadonlySet<string>;
}): Set<string> {
    const groupedViewTaskKeys = collectGroupedViewTaskKeys(params.view);
    const optimisticTaskKeys = new Set<string>();
    const nextVisibleMissingTaskKeys = new Set<string>();
    for (const overlay of params.optimisticOverlays) {
        for (const task of overlay.tasks) {
            const taskKey = buildTaskEntityKey(task);
            optimisticTaskKeys.add(taskKey);
            if (overlay.activeTaskId === task.taskId && !groupedViewTaskKeys.has(taskKey)) {
                nextVisibleMissingTaskKeys.add(taskKey);
            }
        }
    }
    for (const taskKey of params.previousVisibleMissingTaskKeys) {
        if (groupedViewTaskKeys.has(taskKey) || !optimisticTaskKeys.has(taskKey)) {
            continue;
        }
        nextVisibleMissingTaskKeys.add(taskKey);
    }
    return nextVisibleMissingTaskKeys;
}
function groupedNodeIdentityKey(node: LCodeGroupedTaskView["nodes"][number]): string {
    if (node.type === "group") {
        return `group:${node.group.id}`;
    }
    return `task:${buildTaskWorkspaceKey(node.task.workspacePath, node.task.workspaceIdentity)}:${node.task.taskId}`;
}
function areGroupedNodesEquivalent(previous: LCodeGroupedTaskView["nodes"][number], next: LCodeGroupedTaskView["nodes"][number]): boolean {
    if (previous.type !== next.type || previous.sortOrder !== next.sortOrder) {
        return false;
    }
    if (previous.type === "group" && next.type === "group") {
        if (!areStabilizedValuesEquivalent(previous.group, next.group)) {
            return false;
        }
        return (previous.tasks.length === next.tasks.length &&
            next.tasks.every((task, index) => task === previous.tasks[index]));
    }
    return previous.type === "task" && next.type === "task" && previous.task === next.task;
}
function stabilizeGroupedView(previous: LCodeGroupedTaskView, next: LCodeGroupedTaskView): LCodeGroupedTaskView {
    if (previous.nodes.length === 0) {
        return next;
    }
    const previousByKey = new Map(previous.nodes.map((node) => [groupedNodeIdentityKey(node), node]));
    let identical = previous.nodes.length === next.nodes.length;
    const nodes = next.nodes.map((node, index) => {
        const previousNode = previousByKey.get(groupedNodeIdentityKey(node));
        if (previousNode && areGroupedNodesEquivalent(previousNode, node)) {
            if (identical && previous.nodes[index] !== previousNode) {
                identical = false;
            }
            return previousNode;
        }
        identical = false;
        return node;
    });
    return identical ? previous : { nodes };
}
function nodeToTopLevelRef(node: LCodeGroupedTaskView["nodes"][number]): LCodeGroupedTaskViewTopLevelNodeRef {
    if (node.type === "group") {
        return { type: "group", groupId: node.group.id };
    }
    return {
        type: "task",
        task: {
            workspacePath: node.task.workspacePath,
            workspaceIdentity: node.task.workspaceIdentity,
            taskId: node.task.taskId,
        },
    };
}
function viewToOrderInput(params: { view: LCodeGroupedTaskView; }): LCodeGroupedTaskViewOrderInput {
    return {
        workspaceScopes: collectViewWorkspaceScopes(params.view),
        topLevelNodes: params.view.nodes.map(nodeToTopLevelRef),
        groups: params.view.nodes
            .filter((node) => node.type === "group")
            .map((node) => ({
            groupId: node.group.id,
            taskRefs: node.tasks.map((task) => ({
                workspacePath: task.workspacePath,
                workspaceIdentity: task.workspaceIdentity,
                taskId: task.taskId,
            })),
        })),
    };
}
const GROUPED_VIEW_CACHE_MAX_KEYS = 8;
const groupedViewCacheBySignature = new Map<string, LCodeGroupedTaskView>();
function readCachedGroupedView(signature: string): LCodeGroupedTaskView | undefined {
    return groupedViewCacheBySignature.get(signature);
}
function writeCachedGroupedView(signature: string, view: LCodeGroupedTaskView): void {
    groupedViewCacheBySignature.delete(signature);
    groupedViewCacheBySignature.set(signature, view);
    while (groupedViewCacheBySignature.size > GROUPED_VIEW_CACHE_MAX_KEYS) {
        const oldestKey = groupedViewCacheBySignature.keys().next().value;
        if (oldestKey === undefined)
            break;
        groupedViewCacheBySignature.delete(oldestKey);
    }
}
export function useGroupedTaskView(params: { workspaceTabs: WorkspaceTabState[]; }) {
    const services = useBaseWorkspaceServices();
    const localWorkspaceTabs = useLocalWorkspaceScopes({ workspaceTabs: params.workspaceTabs, });
    const localWorkspaceScopeSignature = JSON.stringify(localWorkspaceTabs
        .map((tab) => [
        buildTaskWorkspaceKey(tab.workspacePath, tab.workspaceIdentity),
        tab.workspacePath,
        tab.workspaceIdentity ?? null,
        tab.workspacePurpose ?? null,
    ] as const)
        .sort(([leftKey, leftPath, leftIdentity, leftPurpose], [rightKey, rightPath, rightIdentity, rightPurpose]) => String(leftKey).localeCompare(String(rightKey)) ||
        String(leftPath).localeCompare(String(rightPath)) ||
        String(leftIdentity ?? "").localeCompare(String(rightIdentity ?? "")) ||
        String(leftPurpose ?? "").localeCompare(String(rightPurpose ?? ""))));
    const scopes = useMemo(() => buildWorkspaceScopes(localWorkspaceTabs), [localWorkspaceScopeSignature]);
    const sessionsIndexScopes = useMemo(() => scopes.map((scope) => ({ workspacePath: scope.workspacePath, ...(scope.workspaceIdentity ? { workspaceIdentity: scope.workspaceIdentity } : {}), })), [scopes]);
    const [view, setView] = useState<LCodeGroupedTaskView>(() => readCachedGroupedView(localWorkspaceScopeSignature) ?? { nodes: [] });
    const viewRef = useRef(view);
    viewRef.current = view;
    const [loading, setLoading] = useState(false);
    const [remoteDataInitialized, setRemoteDataInitialized] = useState(() => readCachedGroupedView(localWorkspaceScopeSignature) !== undefined);
    const [saving, setSaving] = useState(false);
    const requestIdRef = useRef(0);
    const taskListVersionSignature = useLCodeSessionStore((state) => JSON.stringify(params.workspaceTabs.map((tab) => {
        const workspaceKey = buildTaskWorkspaceKey(tab.workspacePath, tab.workspaceIdentity);
        const workspaceState = selectWorkspaceLCodeState(state, tab.workspacePath, tab.workspaceIdentity);
        return [workspaceKey, workspaceState.taskListVersion] as const;
    })));
    const controllerTaskFacts = useGlobalTaskList({
        kind: "active",
        workspaceTabs: localWorkspaceTabs,
        sortBy: "updated",
        searchQuery: "",
        expanded: true,
        collapsedLimit: 1,
    });
    const sessionsIndexItems = controllerTaskFacts.items;
    const initializedLatchRef = useRef(readCachedGroupedView(localWorkspaceScopeSignature) !== undefined);
    const initialized = isGroupedTaskViewInitialized({
        remoteDataInitialized,
        hydratingEndpointKeys: controllerTaskFacts.loading ? ["window-controller"] : [],
        previouslyInitialized: initializedLatchRef.current,
    });
    initializedLatchRef.current = initialized;
    const sessionsIndexItemsRef = useRef(sessionsIndexItems);
    sessionsIndexItemsRef.current = sessionsIndexItems;
    const membershipVersion = useTaskListMembershipVersion();
    const optimisticTaskOverlayByWorkspaceKey = useWorkspaceTaskOptimisticOverlayByWorkspaceKey(params.workspaceTabs);
    const clearPromotedGroupedDraftTask = useLCodeSessionStore((state) => state.clearPromotedGroupedDraftTask);
    const visibleMissingTaskKeysRef = useRef<Set<string>>(new Set());
    const promotedGroupPersistenceRef = useRef<Set<string>>(new Set());
    const displayedViewRef = useRef<LCodeGroupedTaskView>({ nodes: [] });
    const displayedView = useMemo(() => {
        const optimisticOverlays = [...optimisticTaskOverlayByWorkspaceKey.values()];
        const visibleMissingTaskKeys = reconcileGroupedOptimisticTaskKeys({ view, optimisticOverlays, previousVisibleMissingTaskKeys: visibleMissingTaskKeysRef.current, });
        visibleMissingTaskKeysRef.current = visibleMissingTaskKeys;
        const nextDisplayedView = stabilizeGroupedView(displayedViewRef.current, mergeGroupedTaskViewWithOptimistic({ view, optimisticOverlays, visibleMissingTaskKeys, }));
        displayedViewRef.current = nextDisplayedView;
        return nextDisplayedView;
    }, [optimisticTaskOverlayByWorkspaceKey, view]);
    const [remoteDataLoader] = useState(() => new GroupedRemoteDataSingleFlight<{ structure: LCodeGroupedTaskViewStructure; membership: Awaited<ReturnType<typeof fetchTaskListMembershipSets>>; }>());
    const invalidateRemoteData = useCallback(() => {
        remoteDataLoader.invalidate();
    }, [remoteDataLoader]);
    const refresh = useCallback(async () => {
        const requestId = requestIdRef.current + 1;
        requestIdRef.current = requestId;
        if (viewRef.current.nodes.length === 0) {
            setLoading(true);
        }
        try {
            const remoteDataKey = [
                membershipVersion,
                taskListVersionSignature,
                scopes
                    .map((scope) => buildTaskWorkspaceKey(scope.workspacePath, scope.workspaceIdentity))
                    .join("|"),
            ].join("::");
            const remoteData = await remoteDataLoader.load(remoteDataKey, async () => {
                const [structureResult, membershipResult] = await Promise.all([
                    services.lcodeTaskService.listGroupedTaskViewStructure({ workspaceScopes: scopes, }),
                    fetchTaskListMembershipSets({ service: services.lcodeTaskService, scopes: sessionsIndexScopes, }),
                ]);
                return { structure: structureResult, membership: membershipResult, };
            });
            if (requestIdRef.current === requestId &&
                remoteDataLoader.isCurrent(remoteDataKey, remoteData)) {
                const { structure, membership } = remoteData;
                const nextView = buildGroupedTaskViewFromSessions({
                    structure,
                    taskIndexItems: membership.taskIndexItems,
                    sessions: sessionsIndexItemsRef.current,
                    pinnedIds: membership.pinnedIds,
                    archivedIds: membership.archivedIds,
                    deletedIds: membership.deletedIds,
                });
                const stabilizedView = stabilizeGroupedView(viewRef.current, nextView);
                writeCachedGroupedView(localWorkspaceScopeSignature, stabilizedView);
                setView(stabilizedView);
            }
        }
        catch (error) {
            if (requestIdRef.current === requestId) {
                logger.error("[useGroupedTaskView] \u52A0\u8F7D grouped task \u89C6\u56FE\u5931\u8D25", error);
            }
        }
        finally {
            if (requestIdRef.current === requestId) {
                setLoading(false);
                setRemoteDataInitialized(true);
            }
        }
    }, [
        localWorkspaceScopeSignature,
        membershipVersion,
        remoteDataLoader,
        scopes,
        sessionsIndexScopes,
        services.lcodeTaskService,
        taskListVersionSignature,
    ]);
    const refreshRef = useRef(refresh);
    refreshRef.current = refresh;
    useEffect(() => {
        const authoritativeTaskKeys = collectGroupedViewTaskKeys(view);
        const promotedGroupTasks: LCodeTaskMeta[] = [];
        const settledRootTasks: LCodeTaskMeta[] = [];
        for (const overlay of optimisticTaskOverlayByWorkspaceKey.values()) {
            for (const [taskId, promotedDraft] of Object.entries(overlay.promotedGroupedDraftTaskByTaskId ?? {})) {
                const key = buildTaskEntityKey({
                    taskId,
                    workspacePath: promotedDraft.workspacePath,
                    workspaceIdentity: promotedDraft.workspaceIdentity,
                });
                const task = findTaskInGroupedView(displayedView, key);
                if (promotedDraft?.placement.type === "top") {
                    const firstNode = view.nodes[0];
                    if (task && firstNode?.type === "task" && buildTaskEntityKey(firstNode.task) === key) {
                        settledRootTasks.push(task);
                    }
                }
                else if (task &&
                    (authoritativeTaskKeys.has(key) || visibleMissingTaskKeysRef.current.has(key)) &&
                    !isTaskFirstInGroup(view, key, promotedDraft.placement.groupId)) {
                    promotedGroupTasks.push(task);
                }
            }
        }
        for (const task of settledRootTasks) {
            clearPromotedGroupedDraftTask(task.workspacePath, task.taskId, task.workspaceIdentity);
        }
        if (promotedGroupTasks.length === 0) {
            return;
        }
        const signature = promotedGroupTasks.map(buildTaskEntityKey).sort().join("|");
        if (promotedGroupPersistenceRef.current.has(signature)) {
            return;
        }
        promotedGroupPersistenceRef.current.add(signature);
        void services.lcodeTaskService
            .applyGroupedTaskViewOrder(viewToOrderInput({ view: displayedView }))
            .then(() => {
            invalidateRemoteData();
            return refreshRef.current().then(() => {
                for (const task of promotedGroupTasks) {
                    clearPromotedGroupedDraftTask(task.workspacePath, task.taskId, task.workspaceIdentity);
                }
            });
        })
            .catch((error) => {
            promotedGroupPersistenceRef.current.delete(signature);
            logger.error("[useGroupedTaskView] \u4FDD\u5B58 grouped \u8349\u7A3F\u63D0\u5347\u4F4D\u7F6E\u5931\u8D25", error);
        });
    }, [
        clearPromotedGroupedDraftTask,
        displayedView,
        invalidateRemoteData,
        optimisticTaskOverlayByWorkspaceKey,
        services.lcodeTaskService,
        view,
    ]);
    useEffect(() => {
        const disposables = scopes.map((scope) => services.lcodeTaskService.onDynamicWorkspaceEvent(scope)((event) => {
            if (event.type !== "workspace_task_list_changed" || event.reason !== "task_created") {
                return;
            }
            invalidateRemoteData();
            void refreshRef.current();
        }));
        return () => disposables.forEach((disposable) => disposable.dispose());
    }, [invalidateRemoteData, scopes, services.lcodeTaskService]);
    useEffect(() => {
        void refresh();
    }, [refresh, sessionsIndexItems]);
    const createGroup = useCallback(async (): Promise<LCodeTaskGroup> => {
        setSaving(true);
        try {
            const group = await services.lcodeTaskService.createTaskGroup();
            setView((current) => prependTaskGroupToView(current, group));
            invalidateRemoteData();
            await refresh();
            return group;
        }
        catch (error) {
            logger.error("[useGroupedTaskView] \u521B\u5EFA task group \u5931\u8D25", error);
            throw error;
        }
        finally {
            setSaving(false);
        }
    }, [invalidateRemoteData, refresh, services.lcodeTaskService]);
    const renameGroup = useCallback(async (groupId: string, title: string) => {
        const previousView = view;
        const groupNode = view.nodes.find((node) => node.type === "group" && node.group.id === groupId);
        const nextTitle = title.trim() || (groupNode?.type === "group" ? groupNode.group.title : "");
        if (!groupNode || groupNode.type !== "group" || groupNode.group.title === nextTitle) {
            return;
        }
        const optimisticView: LCodeGroupedTaskView = {
            nodes: view.nodes.map((node) => node.type === "group" && node.group.id === groupId
                ? {
                    ...node,
                    group: { ...node.group, title: nextTitle, updatedAt: Date.now(), },
                }
                : node),
        };
        setView(optimisticView);
        setSaving(true);
        try {
            const renamedGroup = await services.lcodeTaskService.renameTaskGroup({ groupId, title: nextTitle, workspaceScopes: collectViewWorkspaceScopes(optimisticView), });
            invalidateRemoteData();
            setView({
                nodes: optimisticView.nodes.map((node) => node.type === "group" && node.group.id === groupId
                    ? { ...node, group: renamedGroup }
                    : node),
            });
        }
        catch (error) {
            setView(previousView);
            logger.error("[useGroupedTaskView] \u91CD\u547D\u540D task group \u5931\u8D25", error);
            throw error;
        }
        finally {
            setSaving(false);
        }
    }, [invalidateRemoteData, scopes, services.lcodeTaskService, view]);
    const updateGroupColor = useCallback(async (groupId: string, color: LCodeTaskGroupColor) => {
        const previousView = view;
        const groupNode = view.nodes.find((node) => node.type === "group" && node.group.id === groupId);
        if (!groupNode || groupNode.type !== "group" || groupNode.group.color === color) {
            return;
        }
        const optimisticView: LCodeGroupedTaskView = {
            nodes: view.nodes.map((node) => node.type === "group" && node.group.id === groupId
                ? {
                    ...node,
                    group: { ...node.group, color, updatedAt: Date.now(), },
                }
                : node),
        };
        setView(optimisticView);
        setSaving(true);
        try {
            const updatedGroup = await services.lcodeTaskService.updateTaskGroupColor({ groupId, color, workspaceScopes: collectViewWorkspaceScopes(optimisticView), });
            invalidateRemoteData();
            setView({
                nodes: optimisticView.nodes.map((node) => node.type === "group" && node.group.id === groupId
                    ? { ...node, group: updatedGroup }
                    : node),
            });
        }
        catch (error) {
            setView(previousView);
            logger.error("[useGroupedTaskView] \u66F4\u65B0 task group \u989C\u8272\u5931\u8D25", error);
            throw error;
        }
        finally {
            setSaving(false);
        }
    }, [invalidateRemoteData, scopes, services.lcodeTaskService, view]);
    const applyOrder = useCallback(async (nextView: LCodeGroupedTaskView) => {
        const previousView = view;
        setView(nextView);
        setSaving(true);
        try {
            await services.lcodeTaskService.applyGroupedTaskViewOrder(viewToOrderInput({ view: nextView, }));
            invalidateRemoteData();
            await refreshRef.current();
        }
        catch (error) {
            setView(previousView);
            void refresh();
            logger.error("[useGroupedTaskView] \u4FDD\u5B58 grouped task \u987A\u5E8F\u5931\u8D25", error);
            throw error;
        }
        finally {
            setSaving(false);
        }
    }, [invalidateRemoteData, refresh, services.lcodeTaskService, view]);
    const ungroupGroup = useCallback(async (groupId: string) => {
        const groupNode = view.nodes.find((node) => node.type === "group" && node.group.id === groupId);
        if (!groupNode || groupNode.type !== "group") {
            return;
        }
        const nextView: LCodeGroupedTaskView = {
            nodes: view.nodes.flatMap((node) => node.type === "group" && node.group.id === groupId
                ? node.tasks.map((task) => ({ type: "task" as const, task }))
                : [node]),
        };
        setSaving(true);
        try {
            await applyOrder(nextView);
            await services.lcodeTaskService.deleteTaskGroup({ groupId, workspaceScopes: collectViewWorkspaceScopes(nextView), });
            invalidateRemoteData();
            await refresh();
        }
        catch (error) {
            logger.error("[useGroupedTaskView] \u53D6\u6D88 task group \u5206\u7EC4\u5931\u8D25", error);
            throw error;
        }
        finally {
            setSaving(false);
        }
    }, [applyOrder, invalidateRemoteData, refresh, scopes, services.lcodeTaskService, view]);
    return {
        view: displayedView,
        setView,
        loading,
        initialized,
        saving,
        refresh,
        createGroup,
        renameGroup,
        updateGroupColor,
        ungroupGroup,
        applyOrder,
    };
}
