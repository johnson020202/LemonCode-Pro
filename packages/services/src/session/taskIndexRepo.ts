import { isTasksStorageMigrated, isTasksStoragePrepared } from "#src/session/tasksDatabase/prepared.js";
import { mkdir } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import { isRemoteWorkspaceIdentity, LCODE_AGENT_PROVIDER, lcodeTaskMetaSchema, resolveWorkspaceKey, resolveWorktreeProjectScope, CRON_DEFAULT_GROUP_ID, OFF_PEAK_DEFAULT_GROUP_ID, type LCodeProvider, type LCodeTaskMeta, type LCodeWorkspaceRef } from "@lcode/shared";
import type { LCodeTaskListQuery, LCodeTaskListResult, LCodeTaskListItem } from "#src/session/lcodeTaskListTypes.js";
import type { LCodeGroupedTaskRef, LCodeGroupedTaskView, LCodeGroupedTaskViewNode, LCodeGroupedTaskViewOrderInput, LCodeGroupedTaskViewQuery, LCodeGroupedTaskViewStructure, LCodeGroupedTaskViewStructureMember, LCodeGroupedTaskViewStructureTopOrder, LCodeGroupedTaskViewTopLevelNodeRef, LCodeTaskGroup, LCodeTaskGroupColor } from "#src/session/lcodeTaskListTypes.js";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import { getTasksIndexDatabasePath } from "#src/paths.js";
import { runTasksDatabaseMigrations } from "#src/session/tasksDatabase/migrations.js";
const require = createRequire(import.meta.url);
const { DatabaseSync } = require("node:sqlite") as typeof import("node:sqlite");
function appendLCodeAgentIndexedProviderFilter(where: string[], args: Array<string | number>, provider: LCodeProvider): void {
    where.push("provider = ?");
    args.push(provider);
}
type DatabaseSyncInstance = InstanceType<typeof DatabaseSync>;
interface TaskIndexRow {
    workspace_key: string;
    workspace_path: string;
    workspace_identity: string | null;
    task_id: string;
    title: string;
    task_status: string | null;
    provider: string | null;
    mode: string;
    model: string | null;
    migration_source: string | null;
    forked_from_task_id: string | null;
    cron_automation_id: string | null;
    off_peak_task_id: string | null;
    created_at: number;
    updated_at: number;
    unread_at: number | null;
    last_unread_at: number;
    pinned: number;
    archived: number;
    deleted: number;
    title_overridden: number;
    searchable_text: string;
    meta_json: string;
}
interface TaskGroupRow { group_id: string; title: string; color: string; created_at: number; updated_at: number; }
interface TaskGroupMemberRow {
    group_id: string;
    workspace_key: string;
    workspace_path: string;
    workspace_identity: string | null;
    task_id: string;
    sort_order: number | null;
    added_at: number;
    created_at: number;
    updated_at: number;
}
interface TaskGroupViewNodeOrderRow {
    node_type: "group" | "task";
    node_key: string;
    sort_order: number;
    created_at: number;
    updated_at: number;
}
interface TaskGroupWorkspaceBootstrapRow { workspace_key: string; group_id: string | null; }
interface WorkspaceBootstrapScope { workspaceKey: string; workspacePath: string; workspaceIdentity?: string; }
interface TaskIndexWriteRecord {
    meta: LCodeTaskMeta;
    pinned: boolean;
    archived: boolean;
    deleted: boolean;
    titleOverridden: boolean;
    writeUnreadAt?: boolean;
    searchableText?: string;
}
interface TaskIndexStatePatch {
    pinned?: boolean;
    archived?: boolean;
    deleted?: boolean;
    title?: string;
    titleOverridden?: boolean;
    unreadAt?: number;
    model?: string;
    status?: LCodeTaskMeta["status"];
    lastError?: LCodeTaskMeta["lastError"];
    target?: LCodeTaskMeta["target"];
    updatedAt?: number;
}
const TASK_SEARCH_TEXT_MAX_CHARS = 200000;
const TASK_SEARCH_SNIPPET_PREFIX_RADIUS = 20;
const TASK_SEARCH_SNIPPET_SUFFIX_RADIUS = 72;
const TASK_SEARCH_SNIPPET_MAX_CHARS = 140;
const TASK_SEARCH_SNIPPET_LIMIT = 4;
const GROUPED_TASK_ORDER_STEP = 1000;
const GROUPED_WORKSPACE_BOOTSTRAP_ONCE_KEY = "__lcode_internal_grouped_workspace_bootstrap_once__";
const DEFAULT_TASK_GROUP_COLOR: LCodeTaskGroupColor = "gray";
const WORKSPACE_BOOTSTRAP_TASK_GROUP_COLORS = [ "red", "orange", "yellow", "green", "blue", "purple", ] satisfies LCodeTaskGroupColor[];
const logger = createServiceLogger("task-index-repo");
function workspaceKey(params: { workspacePath: string; workspaceIdentity?: string; }): string {
    return resolveWorkspaceKey(params);
}
function isTerminalTaskStatus(status: LCodeTaskMeta["status"]): boolean {
    return status === "completed" || status === "error";
}
function shouldPreserveNewerTerminalStatus(existingMeta: LCodeTaskMeta | null, incomingMeta: LCodeTaskMeta): boolean {
    if (!existingMeta || !isTerminalTaskStatus(existingMeta.status)) {
        return false;
    }
    if (incomingMeta.status && incomingMeta.status !== "running") {
        return false;
    }
    return existingMeta.updatedAt > incomingMeta.updatedAt;
}
function resolveTaskIndexRowWorkspaceIdentity(row: TaskIndexRow): string | undefined {
    const columnIdentity = row.workspace_identity?.trim();
    if (columnIdentity === row.workspace_key) {
        return columnIdentity;
    }
    if (isRemoteWorkspaceIdentity(row.workspace_key)) {
        return row.workspace_key;
    }
    return undefined;
}
function rowToMeta(row: TaskIndexRow): LCodeTaskMeta {
    const workspaceIdentity = resolveTaskIndexRowWorkspaceIdentity(row);
    try {
        const parsed = lcodeTaskMetaSchema.safeParse(JSON.parse(row.meta_json));
        if (parsed.success) {
            return {
                ...(parsed.data as LCodeTaskMeta),
                taskId: row.task_id,
                workspacePath: row.workspace_path,
                workspaceIdentity,
                unreadAt: row.unread_at ?? undefined,
                cronAutomationId: parsed.data.cronAutomationId ?? row.cron_automation_id ?? undefined,
                offPeakTaskId: parsed.data.offPeakTaskId ?? row.off_peak_task_id ?? undefined,
                titleOverridden: row.title_overridden === 1,
            };
        }
        logger.warn(undefined, `读取 task index meta_json 非法 taskId=${row.task_id}`, parsed.error.flatten());
    }
    catch (error) {
        logger.warn(undefined, `读取 task index meta_json 失败 taskId=${row.task_id}`, error);
    }
    return {
        taskId: row.task_id,
        traceId: `lcode-${row.task_id}`,
        title: row.title,
        titleOverridden: row.title_overridden === 1,
        workspacePath: row.workspace_path,
        workspaceIdentity,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        mode: row.mode as LCodeTaskMeta["mode"],
        model: row.model ?? undefined,
        provider: row.provider === LCODE_AGENT_PROVIDER ? LCODE_AGENT_PROVIDER : undefined,
        migrationSource: (row.migration_source as LCodeTaskMeta["migrationSource"]) ?? undefined,
        forkedFromTaskId: row.forked_from_task_id ?? undefined,
        cronAutomationId: row.cron_automation_id ?? undefined,
        offPeakTaskId: row.off_peak_task_id ?? undefined,
        unreadAt: row.unread_at ?? undefined,
        status: (row.task_status as LCodeTaskMeta["status"]) ?? undefined,
    };
}
function serializeMetaJson(meta: LCodeTaskMeta): string {
    return JSON.stringify(meta);
}
function normalizeLimit(limit: number | undefined): number | null {
    return typeof limit === "number" && Number.isFinite(limit) && limit > 0
        ? Math.floor(limit)
        : null;
}
function normalizeWorkspaceKeys(scopes: Array<{ workspacePath: string; workspaceIdentity?: string; }>): string[] {
    return [ ...new Set(scopes.map((scope) => workspaceKey(scope)).filter((key) => key.trim().length > 0)), ].sort((left, right) => left.localeCompare(right));
}
function normalizeWorkspaceBootstrapScopes(scopes: Array<{ workspacePath: string; workspaceIdentity?: string; workspacePurpose?: import("@lcode/shared").WorkspacePurpose; }>): WorkspaceBootstrapScope[] {
    const seen = new Set<string>();
    const result: WorkspaceBootstrapScope[] = [];
    for (const scope of scopes) {
        if (scope.workspacePurpose === "conversation") {
            continue;
        }
        const key = workspaceKey(scope);
        if (!key.trim() || seen.has(key)) {
            continue;
        }
        seen.add(key);
        result.push({ workspaceKey: key, workspacePath: scope.workspacePath, workspaceIdentity: scope.workspaceIdentity, });
    }
    return result;
}
function normalizeSearchSnippetText(text: string): string {
    return text.replace(/\s+/g, " ").trim().slice(0, TASK_SEARCH_SNIPPET_MAX_CHARS);
}
function buildSearchSnippets(searchableText: string, search: string | null): string[] {
    if (!search || !searchableText.trim()) {
        return [];
    }
    const normalizedSearch = search.toLocaleLowerCase();
    const normalizedText = searchableText.toLocaleLowerCase();
    const snippets: string[] = [];
    const snippetRanges: Array<{ start: number; end: number; }> = [];
    let searchStart = 0;
    while (snippets.length < TASK_SEARCH_SNIPPET_LIMIT && searchStart < normalizedText.length) {
        const matchIndex = normalizedText.indexOf(normalizedSearch, searchStart);
        if (matchIndex < 0) {
            break;
        }
        const start = Math.max(0, matchIndex - TASK_SEARCH_SNIPPET_PREFIX_RADIUS);
        const end = Math.min(searchableText.length, matchIndex + normalizedSearch.length + TASK_SEARCH_SNIPPET_SUFFIX_RADIUS);
        const prefix = start > 0 ? "..." : "";
        const suffix = end < searchableText.length ? "..." : "";
        const snippet = normalizeSearchSnippetText(`${prefix}${searchableText.slice(start, end)}${suffix}`);
        const overlapsExistingSnippet = snippetRanges.some((range) => Math.min(range.end, end) - Math.max(range.start, start) > 0);
        if (snippet && !overlapsExistingSnippet) {
            snippets.push(snippet);
            snippetRanges.push({ start, end });
        }
        searchStart = matchIndex + normalizedSearch.length;
    }
    if (snippets.length === 0) {
        const fallbackSnippet = normalizeSearchSnippetText(searchableText);
        return fallbackSnippet ? [fallbackSnippet] : [];
    }
    return snippets;
}
function rowToTaskListItem(row: TaskIndexRow, search: string | null): LCodeTaskListItem {
    const meta = rowToMeta(row);
    const snippets = buildSearchSnippets(row.searchable_text, search);
    if (snippets.length === 0) {
        return meta;
    }
    return { ...meta, searchSnippet: snippets[0], searchSnippets: snippets };
}
function isTaskGroupColor(value: string): value is LCodeTaskGroupColor {
    return (value === "gray" ||
        value === "red" ||
        value === "orange" ||
        value === "yellow" ||
        value === "green" ||
        value === "blue" ||
        value === "purple");
}
function rowToTaskGroup(row: TaskGroupRow): LCodeTaskGroup {
    return {
        id: row.group_id,
        title: row.title,
        color: isTaskGroupColor(row.color) ? row.color : DEFAULT_TASK_GROUP_COLOR,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}
function workspaceGroupId(targetWorkspaceKey: string): string {
    const hash = createHash("sha256").update(targetWorkspaceKey).digest("hex");
    return `workspace-group-${hash.slice(0, 24)}`;
}
function workspaceGroupTitle(workspacePath: string): string {
    const normalized = workspacePath.replace(/[\\/]+$/u, "");
    const leaf = normalized.split(/[\\/]/u).filter(Boolean).at(-1);
    return leaf?.trim() || normalized.trim() || "Workspace";
}
function workspaceGroupColor(targetWorkspaceKey: string): LCodeTaskGroupColor {
    const hash = createHash("sha256").update(targetWorkspaceKey).digest();
    const colorIndex = hash.readUInt8(0) % WORKSPACE_BOOTSTRAP_TASK_GROUP_COLORS.length;
    return WORKSPACE_BOOTSTRAP_TASK_GROUP_COLORS[colorIndex] ?? DEFAULT_TASK_GROUP_COLOR;
}
function taskNodeKey(params: { workspacePath: string; workspaceIdentity?: string; taskId: string; }): string {
    return `${workspaceKey(params)}\u0000${params.taskId}`;
}
function taskOrderNodeKey(params: { workspacePath: string; workspaceIdentity?: string; taskId: string; }): string {
    return JSON.stringify([workspaceKey(params), params.taskId]);
}
function groupedTopNodeOrderRef(node: LCodeGroupedTaskViewNode): { nodeType: "group" | "task"; nodeKey: string; mapKey: string; } {
    if (node.type === "group") {
        return { nodeType: "group", nodeKey: node.group.id, mapKey: `group:${node.group.id}`, };
    }
    const nodeKey = taskOrderNodeKey(node.task);
    return { nodeType: "task", nodeKey, mapKey: `task:${nodeKey}`, };
}
function compareGroupedNodes(left: LCodeGroupedTaskViewNode, right: LCodeGroupedTaskViewNode): number {
    const leftOrder = left.sortOrder ?? 0;
    const rightOrder = right.sortOrder ?? 0;
    if (leftOrder !== rightOrder) {
        return leftOrder - rightOrder;
    }
    return groupedTopNodeOrderRef(left).mapKey.localeCompare(groupedTopNodeOrderRef(right).mapKey);
}
function compareCronGroupTasks(left: LCodeTaskListItem, right: LCodeTaskListItem): number {
    if (right.createdAt !== left.createdAt) {
        return right.createdAt - left.createdAt;
    }
    return taskNodeKey(right).localeCompare(taskNodeKey(left));
}
function compareGroupTasks(left: LCodeTaskListItem, right: LCodeTaskListItem, memberByTaskKey: Map<string, TaskGroupMemberRow>): number {
    const leftMember = memberByTaskKey.get(taskNodeKey(left));
    const rightMember = memberByTaskKey.get(taskNodeKey(right));
    const leftOrder = leftMember?.sort_order ?? 0;
    const rightOrder = rightMember?.sort_order ?? 0;
    if (leftOrder !== rightOrder) {
        return leftOrder - rightOrder;
    }
    return taskNodeKey(left).localeCompare(taskNodeKey(right));
}
export class TaskIndexRepo {
    constructor(private readonly startupDbPath?: string, private readonly startupBusyTimeoutMs = 5000) { }
    private db: DatabaseSyncInstance | null = null;
    private dbPath: string | null = null;
    private initializePromise: Promise<void> | null = null;
    private readonly writeChains = new Map<string, Promise<void>>();
    async ensureReady(): Promise<void> {
        const path = this.startupDbPath ?? getTasksIndexDatabasePath();
        if (this.dbPath && this.dbPath !== path) {
            this.close();
        }
        if (!this.initializePromise) {
            this.initializePromise = this.initialize(path).catch((error) => {
                this.close();
                throw error;
            });
        }
        await this.initializePromise;
    }
    close(options?: { throwOnError?: boolean; }): void {
        let closeError: unknown;
        try {
            this.db?.close();
        }
        catch (error) {
            closeError = error;
        }
        this.db = null;
        this.dbPath = null;
        this.initializePromise = null;
        this.writeChains.clear();
        if (options?.throwOnError && closeError)
            throw closeError;
    }
    private async initialize(path: string): Promise<void> {
        await mkdir(dirname(path), { recursive: true });
        if (!this.db) {
            this.db = new DatabaseSync(path);
            this.dbPath = path;
            this.db.exec(`PRAGMA busy_timeout = ${this.startupBusyTimeoutMs}`);
            this.db.exec("PRAGMA foreign_keys = ON");
            this.db.exec("PRAGMA journal_mode = WAL");
            this.db.exec("PRAGMA synchronous = NORMAL");
        }
        if (isTasksStoragePrepared(path, this.db))
            return;
        if (!isTasksStorageMigrated(path, this.db))
            runTasksDatabaseMigrations(this.db);
        this.backfillOffPeakTaskMarkers();
        this.backfillOffPeakGroupMemberships();
        this.cleanupDeletedTaskGroupingReferences();
    }
    private backfillOffPeakTaskMarkers(): void {
        const database = this.getDatabase();
        const hasOffPeakTable = database
            .prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'off_peak_tasks'`)
            .get();
        if (!hasOffPeakTable) {
            return;
        }
        database
            .prepare(`UPDATE tasks SET off_peak_task_id = (
          SELECT o.off_peak_task_id FROM off_peak_tasks o
          WHERE o.session_id = tasks.task_id AND o.workspace_key = tasks.workspace_key
        )
        WHERE off_peak_task_id IS NULL
          AND EXISTS (
            SELECT 1 FROM off_peak_tasks o
            WHERE o.session_id = tasks.task_id AND o.workspace_key = tasks.workspace_key
          )`)
            .run();
    }
    private backfillOffPeakGroupMemberships(): void {
        const database = this.getDatabase();
        const rows = database
            .prepare(`SELECT workspace_key, workspace_path, workspace_identity, task_id FROM tasks
         WHERE off_peak_task_id IS NOT NULL AND deleted = 0`)
            .all() as Array<{ workspace_key: string; workspace_path: string; workspace_identity: string | null; task_id: string; }>;
        for (const row of rows) {
            if (isRemoteWorkspaceIdentity(row.workspace_key)) {
                continue;
            }
            this.ensureOffPeakGroupMembership({
                workspacePath: row.workspace_path,
                workspaceIdentity: row.workspace_identity ?? undefined,
                taskId: row.task_id,
            });
        }
    }
    private deleteTaskGroupingReferencesReady(workspaceKeyValue: string, taskId: string): void {
        const database = this.getDatabase();
        database
            .prepare(`DELETE FROM task_group_members
        WHERE workspace_key = ? AND task_id = ?`)
            .run(workspaceKeyValue, taskId);
        database
            .prepare(`DELETE FROM task_group_view_node_orders
        WHERE node_type = 'task' AND (node_key = ? OR node_key = ?)`)
            .run(JSON.stringify([workspaceKeyValue, taskId]), workspaceKeyValue);
    }
    private cleanupDeletedTaskGroupingReferences(): void {
        const database = this.getDatabase();
        const rows = database
            .prepare(`SELECT workspace_key, task_id
        FROM tasks
        WHERE deleted = 1`)
            .all() as Array<{ workspace_key: string; task_id: string; }>;
        if (rows.length === 0) {
            return;
        }
        database.exec("BEGIN IMMEDIATE");
        try {
            for (const row of rows) {
                this.deleteTaskGroupingReferencesReady(row.workspace_key, row.task_id);
            }
            database.exec("COMMIT");
        }
        catch (error) {
            database.exec("ROLLBACK");
            throw error;
        }
    }
    private getDatabase(): DatabaseSyncInstance {
        if (!this.db) {
            throw new Error("task index sqlite \u5C1A\u672A\u521D\u59CB\u5316");
        }
        return this.db;
    }
    private writeKey(params: { workspacePath: string; workspaceIdentity?: string; taskId: string; }): string {
        return `${workspaceKey(params)}\u0000${params.taskId}`;
    }
    private enqueueWrite<T>(params: { workspacePath: string; workspaceIdentity?: string; taskId: string; }, operation: () => Promise<T> | T): Promise<T> {
        const key = this.writeKey(params);
        const previous = this.writeChains.get(key) ?? Promise.resolve();
        const result = previous.catch(() => undefined).then(operation);
        const completion = result.then(() => undefined, () => undefined);
        this.writeChains.set(key, completion);
        void completion.finally(() => {
            if (this.writeChains.get(key) === completion) {
                this.writeChains.delete(key);
            }
        });
        return result;
    }
    private getTaskRow(params: { workspacePath: string; workspaceIdentity?: string; taskId: string; }): TaskIndexRow | null {
        const row = this.getDatabase()
            .prepare(`SELECT
          workspace_key,
          workspace_path,
          workspace_identity,
          task_id,
          title,
          task_status,
          provider,
          mode,
          model,
          migration_source,
          forked_from_task_id,
          cron_automation_id,
          off_peak_task_id,
          created_at,
          updated_at,
          unread_at,
          last_unread_at,
          pinned,
          archived,
          deleted,
          title_overridden,
          searchable_text,
          meta_json
        FROM tasks
        WHERE workspace_key = ? AND task_id = ?`)
            .get(workspaceKey(params), params.taskId) as TaskIndexRow | undefined;
        return row ?? null;
    }
    private getNextGroupedTopSortOrder(): number {
        const row = this.getDatabase()
            .prepare(`SELECT MIN(sort_order) AS min_sort_order
        FROM task_group_view_node_orders`)
            .get() as { min_sort_order: number | null; } | undefined;
        return (row?.min_sort_order ?? GROUPED_TASK_ORDER_STEP * 2) - GROUPED_TASK_ORDER_STEP;
    }
    private upsertGroupedTopOrder(params: { nodeType: "group" | "task"; nodeKey: string; sortOrder: number; now: number; }): void {
        this.getDatabase()
            .prepare(`INSERT INTO task_group_view_node_orders (
          node_type,
          node_key,
          sort_order,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(node_type, node_key) DO UPDATE SET
          sort_order = excluded.sort_order,
          updated_at = excluded.updated_at`)
            .run(params.nodeType, params.nodeKey, params.sortOrder, params.now, params.now);
    }
    private normalizeGroupedTopNodeOrders(nodes: LCodeGroupedTaskViewNode[], orderByNodeKey: Map<string, TaskGroupViewNodeOrderRow>): void {
        const missingNodes = nodes
            .filter((node) => !orderByNodeKey.has(groupedTopNodeOrderRef(node).mapKey))
            .sort((left, right) => {
            const leftCreated = left.type === "group" ? left.group.createdAt : left.task.createdAt;
            const rightCreated = right.type === "group" ? right.group.createdAt : right.task.createdAt;
            if (rightCreated !== leftCreated) {
                return rightCreated - leftCreated;
            }
            return groupedTopNodeOrderRef(left).mapKey.localeCompare(groupedTopNodeOrderRef(right).mapKey);
        });
        if (missingNodes.length === 0) {
            return;
        }
        const row = this.getDatabase()
            .prepare(`SELECT MAX(sort_order) AS max_sort_order
        FROM task_group_view_node_orders`)
            .get() as { max_sort_order: number | null; } | undefined;
        let nextSortOrder = row?.max_sort_order ?? 0;
        const now = Date.now();
        const insertOrder = this.getDatabase().prepare(`INSERT INTO task_group_view_node_orders (
        node_type,
        node_key,
        sort_order,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?)`);
        this.getDatabase().exec("BEGIN IMMEDIATE");
        try {
            for (const node of missingNodes) {
                nextSortOrder += GROUPED_TASK_ORDER_STEP;
                const ref = groupedTopNodeOrderRef(node);
                insertOrder.run(ref.nodeType, ref.nodeKey, nextSortOrder, now, now);
                const rowValue: TaskGroupViewNodeOrderRow = {
                    node_type: ref.nodeType,
                    node_key: ref.nodeKey,
                    sort_order: nextSortOrder,
                    created_at: now,
                    updated_at: now,
                };
                orderByNodeKey.set(ref.mapKey, rowValue);
                node.sortOrder = nextSortOrder;
            }
            this.getDatabase().exec("COMMIT");
        }
        catch (error) {
            this.getDatabase().exec("ROLLBACK");
            throw error;
        }
    }
    private normalizeGroupMemberOrders(groupId: string, tasks: LCodeTaskListItem[], memberByTaskKey: Map<string, TaskGroupMemberRow>): void {
        const missingTasks = tasks
            .filter((task) => {
            const member = memberByTaskKey.get(taskNodeKey(task));
            return Boolean(member) && member?.sort_order === null;
        })
            .sort((left, right) => {
            const leftMember = memberByTaskKey.get(taskNodeKey(left));
            const rightMember = memberByTaskKey.get(taskNodeKey(right));
            const leftAdded = leftMember?.added_at ?? left.createdAt;
            const rightAdded = rightMember?.added_at ?? right.createdAt;
            if (rightAdded !== leftAdded) {
                return rightAdded - leftAdded;
            }
            return taskNodeKey(left).localeCompare(taskNodeKey(right));
        });
        if (missingTasks.length === 0) {
            return;
        }
        const row = this.getDatabase()
            .prepare(`SELECT MAX(sort_order) AS max_sort_order
        FROM task_group_members
        WHERE group_id = ?`)
            .get(groupId) as { max_sort_order: number | null; } | undefined;
        let nextSortOrder = row?.max_sort_order ?? 0;
        const now = Date.now();
        const updateMemberOrder = this.getDatabase().prepare(`UPDATE task_group_members
      SET sort_order = ?, updated_at = ?
      WHERE workspace_key = ? AND task_id = ?`);
        this.getDatabase().exec("BEGIN IMMEDIATE");
        try {
            for (const task of missingTasks) {
                const memberKey = taskNodeKey(task);
                const member = memberByTaskKey.get(memberKey);
                if (!member) {
                    continue;
                }
                nextSortOrder += GROUPED_TASK_ORDER_STEP;
                updateMemberOrder.run(nextSortOrder, now, member.workspace_key, member.task_id);
                member.sort_order = nextSortOrder;
                member.updated_at = now;
            }
            this.getDatabase().exec("COMMIT");
        }
        catch (error) {
            this.getDatabase().exec("ROLLBACK");
            throw error;
        }
    }
    async hasGroupedWorkspaceBootstrapRun(): Promise<boolean> {
        await this.ensureReady();
        return this.hasGroupedWorkspaceBootstrapRunSync();
    }
    async archiveStaleTasks(params: { workspacePath: string; workspaceIdentity?: string; olderThanDays: number; provider?: LCodeProvider; }): Promise<LCodeTaskMeta[]> {
        await this.ensureReady();
        const normalizedDays = Math.max(1, Math.floor(params.olderThanDays));
        const cutoff = Date.now() - normalizedDays * 24 * 60 * 60 * 1000;
        const where = [
            "workspace_key = ?",
            "deleted = 0",
            "archived = 0",
            "pinned = 0",
            "unread_at IS NULL",
            "updated_at < ?",
            "task_status = 'completed'",
        ];
        const args: Array<string | number> = [workspaceKey(params), cutoff];
        if (params.provider) {
            appendLCodeAgentIndexedProviderFilter(where, args, params.provider);
        }
        const rows = this.getDatabase()
            .prepare(`SELECT
          workspace_key,
          workspace_path,
          workspace_identity,
          task_id,
          title,
          task_status,
          provider,
          mode,
          model,
          migration_source,
          forked_from_task_id,
          cron_automation_id,
          off_peak_task_id,
          created_at,
          updated_at,
          unread_at,
          last_unread_at,
          pinned,
          archived,
          deleted,
          title_overridden,
          searchable_text,
          meta_json
        FROM tasks
        WHERE ${where.join(" AND ")}
        ORDER BY updated_at DESC, created_at DESC, task_id DESC`)
            .all(...args) as unknown as TaskIndexRow[];
        if (rows.length === 0) {
            return [];
        }
        const archiveTask = this.getDatabase().prepare(`UPDATE tasks
      SET archived = 1
      WHERE workspace_key = ? AND task_id = ?`);
        this.getDatabase().exec("BEGIN IMMEDIATE");
        try {
            for (const row of rows) {
                archiveTask.run(row.workspace_key, row.task_id);
            }
            this.getDatabase().exec("COMMIT");
        }
        catch (error) {
            this.getDatabase().exec("ROLLBACK");
            throw error;
        }
        return rows.map(rowToMeta);
    }
    private hasGroupedWorkspaceBootstrapRunSync(): boolean {
        const row = this.getDatabase()
            .prepare(`SELECT 1 AS found
        FROM task_group_workspace_bootstraps
        LIMIT 1`)
            .get() as { found: number; } | undefined;
        return Boolean(row);
    }
    private bootstrapWorkspaceGroupsForActiveTasks(params: { scopes: WorkspaceBootstrapScope[]; activeTasks: TaskIndexRow[]; }): void {
        if (params.scopes.length === 0 || this.hasGroupedWorkspaceBootstrapRunSync()) {
            return;
        }
        const database = this.getDatabase();
        const candidateRowsByWorkspaceKey = new Map<string, TaskIndexRow[]>();
        for (const row of params.activeTasks) {
            const rows = candidateRowsByWorkspaceKey.get(row.workspace_key) ?? [];
            rows.push(row);
            candidateRowsByWorkspaceKey.set(row.workspace_key, rows);
        }
        const now = Date.now();
        const markBootstrapRun = database.prepare(`INSERT INTO task_group_workspace_bootstraps (
        workspace_key,
        group_id,
        created_at,
        updated_at
      ) VALUES (?, NULL, ?, ?)
      ON CONFLICT(workspace_key) DO UPDATE SET
        updated_at = excluded.updated_at`);
        if (candidateRowsByWorkspaceKey.size === 0) {
            markBootstrapRun.run(GROUPED_WORKSPACE_BOOTSTRAP_ONCE_KEY, now, now);
            return;
        }
        const existingGroupOrderKeys = new Set((database
            .prepare(`SELECT node_key
            FROM task_group_view_node_orders
            WHERE node_type = 'group'`)
            .all() as Array<{ node_key: string; }>).map((row) => row.node_key));
        const maxOrderRow = database
            .prepare(`SELECT MAX(sort_order) AS max_sort_order
        FROM task_group_view_node_orders`)
            .get() as { max_sort_order: number | null; } | undefined;
        let nextGroupSortOrder = maxOrderRow?.max_sort_order ?? 0;
        const insertGroup = database.prepare(`INSERT OR IGNORE INTO task_groups (
        group_id,
        title,
        color,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?)`);
        const insertGroupOrder = database.prepare(`INSERT OR IGNORE INTO task_group_view_node_orders (
        node_type,
        node_key,
        sort_order,
        created_at,
        updated_at
      ) VALUES ('group', ?, ?, ?, ?)`);
        const deleteExistingMember = database.prepare(`DELETE FROM task_group_members
      WHERE workspace_key = ? AND task_id = ?`);
        const insertMember = database.prepare(`INSERT INTO task_group_members (
        group_id,
        workspace_key,
        workspace_path,
        workspace_identity,
        task_id,
        sort_order,
        added_at,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(workspace_key, task_id) DO UPDATE SET
        group_id = excluded.group_id,
        workspace_path = excluded.workspace_path,
        workspace_identity = excluded.workspace_identity,
        sort_order = excluded.sort_order,
        updated_at = excluded.updated_at`);
        const deleteTopTaskOrder = database.prepare(`DELETE FROM task_group_view_node_orders
      WHERE node_type = 'task' AND node_key = ?`);
        const insertBootstrap = database.prepare(`INSERT INTO task_group_workspace_bootstraps (
        workspace_key,
        group_id,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?)
      ON CONFLICT(workspace_key) DO UPDATE SET
        group_id = excluded.group_id,
        updated_at = excluded.updated_at`);
        const deleteEmptyGroups = database.prepare(`DELETE FROM task_groups
      WHERE group_id NOT IN (
        SELECT DISTINCT group_id
        FROM task_group_members
      )`);
        const deleteDanglingGroupOrders = database.prepare(`DELETE FROM task_group_view_node_orders
      WHERE node_type = 'group'
        AND node_key NOT IN (
          SELECT group_id
          FROM task_groups
        )`);
        database.exec("BEGIN IMMEDIATE");
        try {
            markBootstrapRun.run(GROUPED_WORKSPACE_BOOTSTRAP_ONCE_KEY, now, now);
            for (const scope of params.scopes) {
                const rows = candidateRowsByWorkspaceKey.get(scope.workspaceKey);
                if (!rows) {
                    continue;
                }
                const groupedRows = rows.sort((left, right) => {
                    if (right.updated_at !== left.updated_at) {
                        return right.updated_at - left.updated_at;
                    }
                    if (right.created_at !== left.created_at) {
                        return right.created_at - left.created_at;
                    }
                    return left.task_id.localeCompare(right.task_id);
                });
                if (groupedRows.length === 0) {
                    continue;
                }
                const groupId = workspaceGroupId(scope.workspaceKey);
                const title = workspaceGroupTitle(scope.workspacePath);
                insertGroup.run(groupId, title, workspaceGroupColor(scope.workspaceKey), now, now);
                if (!existingGroupOrderKeys.has(groupId)) {
                    nextGroupSortOrder += GROUPED_TASK_ORDER_STEP;
                    insertGroupOrder.run(groupId, nextGroupSortOrder, now, now);
                    existingGroupOrderKeys.add(groupId);
                }
                groupedRows.forEach((row, index) => {
                    deleteExistingMember.run(row.workspace_key, row.task_id);
                    insertMember.run(groupId, row.workspace_key, row.workspace_path, row.workspace_identity, row.task_id, (index + 1) * GROUPED_TASK_ORDER_STEP, now, now, now);
                    deleteTopTaskOrder.run(taskOrderNodeKey({
                        workspacePath: row.workspace_path,
                        workspaceIdentity: row.workspace_identity ?? undefined,
                        taskId: row.task_id,
                    }));
                });
                insertBootstrap.run(scope.workspaceKey, groupId, now, now);
            }
            deleteEmptyGroups.run();
            deleteDanglingGroupOrders.run();
            database.exec("COMMIT");
        }
        catch (error) {
            database.exec("ROLLBACK");
            throw error;
        }
    }
    private writeRecord(record: TaskIndexWriteRecord): LCodeTaskMeta {
        if (this.getDatabase()
            .prepare("SELECT 1 FROM task_history_deletions WHERE workspace_key=? AND task_id=?")
            .get(workspaceKey(record.meta), record.meta.taskId)) {
            const tombstone = this.getTaskRow(record.meta);
            if (!tombstone)
                throw new Error("Permanent task deletion tombstone is missing");
            return rowToMeta(tombstone);
        }
        const existing = record.searchableText === undefined
            ? this.getTaskRow({
                workspacePath: record.meta.workspacePath,
                workspaceIdentity: record.meta.workspaceIdentity,
                taskId: record.meta.taskId,
            })
            : null;
        const searchableText = record.searchableText !== undefined
            ? record.searchableText.slice(0, TASK_SEARCH_TEXT_MAX_CHARS)
            : (existing?.searchable_text ?? "");
        this.getDatabase()
            .prepare(`INSERT INTO tasks (
          workspace_key,
          workspace_path,
          workspace_identity,
          task_id,
          title,
          task_status,
          provider,
          mode,
          model,
          migration_source,
          forked_from_task_id,
          cron_automation_id,
          off_peak_task_id,
          created_at,
          updated_at,
          unread_at,
          last_unread_at,
          pinned,
          archived,
          deleted,
          title_overridden,
          searchable_text,
          meta_json
        ) VALUES (
          @workspace_key,
          @workspace_path,
          @workspace_identity,
          @task_id,
          @title,
          @task_status,
          @provider,
          @mode,
          @model,
          @migration_source,
          @forked_from_task_id,
          @cron_automation_id,
          @off_peak_task_id,
          @created_at,
          @updated_at,
          @unread_at,
          @last_unread_at,
          @pinned,
          @archived,
          @deleted,
          @title_overridden,
          @searchable_text,
          @meta_json
        )
        ON CONFLICT(workspace_key, task_id) DO UPDATE SET
          workspace_path = excluded.workspace_path,
          workspace_identity = excluded.workspace_identity,
          title = excluded.title,
          task_status = excluded.task_status,
          provider = excluded.provider,
          mode = excluded.mode,
          model = excluded.model,
          migration_source = excluded.migration_source,
          forked_from_task_id = excluded.forked_from_task_id,
          cron_automation_id = excluded.cron_automation_id,
          off_peak_task_id = excluded.off_peak_task_id,
          created_at = excluded.created_at,
          updated_at = excluded.updated_at,
          unread_at = CASE
            WHEN @write_unread_at = 1 THEN excluded.unread_at
            ELSE tasks.unread_at
          END,
          last_unread_at = MAX(
            tasks.last_unread_at,
            COALESCE(tasks.unread_at, 0),
            CASE WHEN @write_unread_at = 1 THEN excluded.last_unread_at ELSE 0 END
          ),
          pinned = excluded.pinned,
          archived = excluded.archived,
          deleted = excluded.deleted,
          title_overridden = excluded.title_overridden,
          searchable_text = excluded.searchable_text,
          meta_json = excluded.meta_json`)
            .run({
            workspace_key: workspaceKey(record.meta),
            workspace_path: record.meta.workspacePath,
            workspace_identity: record.meta.workspaceIdentity ?? null,
            task_id: record.meta.taskId,
            title: record.meta.title,
            task_status: record.meta.status ?? null,
            provider: record.meta.provider ?? null,
            mode: record.meta.mode,
            model: record.meta.model ?? null,
            migration_source: record.meta.migrationSource ?? null,
            forked_from_task_id: record.meta.forkedFromTaskId ?? null,
            cron_automation_id: record.meta.cronAutomationId ?? null,
            off_peak_task_id: record.meta.offPeakTaskId ?? null,
            created_at: record.meta.createdAt,
            updated_at: record.meta.updatedAt,
            unread_at: record.meta.unreadAt ?? null,
            last_unread_at: record.meta.unreadAt ?? 0,
            write_unread_at: record.writeUnreadAt ? 1 : 0,
            pinned: record.pinned ? 1 : 0,
            archived: record.archived ? 1 : 0,
            deleted: record.deleted ? 1 : 0,
            title_overridden: record.titleOverridden ? 1 : 0,
            searchable_text: searchableText,
            meta_json: serializeMetaJson(record.meta),
        });
        const persisted = this.getTaskRow(record.meta);
        if (!persisted) {
            throw new Error(`task index 写入后缺少 task: ${record.meta.taskId}`);
        }
        return rowToMeta(persisted);
    }
    async reconcileWorktreeTaskScope(params: {
        taskId: string;
        workspace: Pick<LCodeWorkspaceRef, "workspacePath" | "workspaceIdentity" | "executionBindingId" | "originWorkspacePath" | "originWorkspaceIdentity">;
    }): Promise<boolean> {
        if (!params.workspace.executionBindingId || !params.workspace.originWorkspacePath)
            return false;
        const source = { ...params.workspace, taskId: params.taskId };
        const target = { ...resolveWorktreeProjectScope(params.workspace), taskId: params.taskId };
        if (workspaceKey(source) === workspaceKey(target))
            return false;
        await this.ensureReady();
        return this.enqueueWrite(target, () => {
            const row = this.getTaskRow(source);
            if (!row)
                return false;
            const database = this.getDatabase();
            database.exec("BEGIN IMMEDIATE");
            try {
                if (!this.getTaskRow(target)) {
                    this.writeRecord({
                        meta: {
                            ...rowToMeta(row),
                            workspacePath: target.workspacePath,
                            workspaceIdentity: target.workspaceIdentity,
                        },
                        pinned: row.pinned === 1,
                        archived: row.archived === 1,
                        deleted: row.deleted === 1,
                        titleOverridden: row.title_overridden === 1,
                        searchableText: row.searchable_text,
                    });
                    database
                        .prepare("UPDATE tasks SET last_unread_at = ? WHERE workspace_key = ? AND task_id = ?")
                        .run(row.last_unread_at, workspaceKey(target), params.taskId);
                }
                database
                    .prepare(`UPDATE OR IGNORE task_group_members
          SET workspace_key = ?, workspace_path = ?, workspace_identity = ?
          WHERE workspace_key = ? AND task_id = ?`)
                    .run(workspaceKey(target), target.workspacePath, target.workspaceIdentity ?? null, workspaceKey(source), params.taskId);
                database
                    .prepare("DELETE FROM task_group_members WHERE workspace_key = ? AND task_id = ?")
                    .run(workspaceKey(source), params.taskId);
                for (const oldKey of [taskOrderNodeKey(source), taskNodeKey(source)]) {
                    database
                        .prepare("UPDATE OR IGNORE task_group_view_node_orders SET node_key = ? WHERE node_type = 'task' AND node_key = ?")
                        .run(taskOrderNodeKey(target), oldKey);
                    database
                        .prepare("DELETE FROM task_group_view_node_orders WHERE node_type = 'task' AND node_key = ?")
                        .run(oldKey);
                }
                database
                    .prepare("DELETE FROM tasks WHERE workspace_key = ? AND task_id = ?")
                    .run(workspaceKey(source), params.taskId);
                database.exec("COMMIT");
                return true;
            }
            catch (error) {
                database.exec("ROLLBACK");
                throw error;
            }
        });
    }
    async syncTaskMeta(params: {
        meta: LCodeTaskMeta;
        pinned?: boolean;
        archived?: boolean;
        deleted?: boolean;
        titleOverridden?: boolean;
        searchableText?: string;
    }): Promise<LCodeTaskMeta> {
        const result = await this.syncTaskMetaWithGroupedAdmission(params, false);
        return result.meta;
    }
    async syncTaskMetaAtGroupedTop(params: {
        meta: LCodeTaskMeta;
        pinned?: boolean;
        archived?: boolean;
        deleted?: boolean;
        titleOverridden?: boolean;
        searchableText?: string;
    }): Promise<{ meta: LCodeTaskMeta; initializedGroupedOrder: boolean; }> {
        return this.syncTaskMetaWithGroupedAdmission(params, true);
    }
    private async syncTaskMetaWithGroupedAdmission(params: {
        meta: LCodeTaskMeta;
        pinned?: boolean;
        archived?: boolean;
        deleted?: boolean;
        titleOverridden?: boolean;
        searchableText?: string;
    }, initializeGroupedAtTop: boolean): Promise<{ meta: LCodeTaskMeta; initializedGroupedOrder: boolean; }> {
        await this.ensureReady();
        return this.enqueueWrite(params.meta, () => {
            const database = this.getDatabase();
            if (initializeGroupedAtTop)
                database.exec("BEGIN IMMEDIATE");
            try {
                const existing = this.getTaskRow(params.meta);
                const existingMeta = existing ? rowToMeta(existing) : null;
                const titleOverridden = params.titleOverridden ?? existing?.title_overridden === 1;
                const updatedAt = Math.max(params.meta.updatedAt, existingMeta?.updatedAt ?? 0);
                const preserveExistingTerminalStatus = shouldPreserveNewerTerminalStatus(existingMeta, params.meta);
                const meta: LCodeTaskMeta = {
                    ...params.meta,
                    title: titleOverridden && existingMeta ? existingMeta.title : params.meta.title,
                    titleOverridden,
                    status: preserveExistingTerminalStatus ? existingMeta?.status : params.meta.status,
                    lastError: preserveExistingTerminalStatus
                        ? existingMeta?.lastError
                        : params.meta.lastError,
                    target: Object.prototype.hasOwnProperty.call(params.meta, "target")
                        ? params.meta.target
                        : existingMeta?.target,
                    migrationSource: params.meta.migrationSource ?? existingMeta?.migrationSource,
                    cronAutomationId: params.meta.cronAutomationId ?? existingMeta?.cronAutomationId,
                    offPeakTaskId: params.meta.offPeakTaskId ?? existingMeta?.offPeakTaskId,
                    updatedAt,
                    unreadAt: params.meta.unreadAt ?? existingMeta?.unreadAt,
                };
                const persistedMeta = this.writeRecord({
                    meta,
                    pinned: params.pinned ?? existing?.pinned === 1,
                    archived: params.archived ?? existing?.archived === 1,
                    deleted: params.deleted ?? existing?.deleted === 1,
                    titleOverridden,
                    searchableText: params.searchableText,
                });
                if (meta.cronAutomationId && !existingMeta?.cronAutomationId) {
                    this.ensureCronGroupMembership(meta);
                }
                if (meta.offPeakTaskId && !existingMeta?.offPeakTaskId) {
                    this.ensureOffPeakGroupMembership(meta);
                }
                const initializedGroupedOrder = initializeGroupedAtTop
                    ? this.initializeGroupedTaskAtTopReady(meta)
                    : false;
                if (initializeGroupedAtTop)
                    database.exec("COMMIT");
                return { meta: persistedMeta, initializedGroupedOrder };
            }
            catch (error) {
                if (initializeGroupedAtTop)
                    database.exec("ROLLBACK");
                throw error;
            }
        });
    }
    private ensureCronGroupMembership(meta: LCodeTaskMeta): void {
        this.ensureSystemGroupMembership(meta, { groupId: CRON_DEFAULT_GROUP_ID, title: "cron", color: "blue", });
    }
    private ensureOffPeakGroupMembership(meta: Pick<LCodeTaskMeta, "workspacePath" | "workspaceIdentity" | "taskId">): void {
        if (meta.workspaceIdentity && isRemoteWorkspaceIdentity(meta.workspaceIdentity)) {
            return;
        }
        this.ensureSystemGroupMembership(meta, { groupId: OFF_PEAK_DEFAULT_GROUP_ID, title: "off-peak", color: "purple", });
    }
    private ensureSystemGroupMembership(meta: Pick<LCodeTaskMeta, "workspacePath" | "workspaceIdentity" | "taskId">, params: { groupId: string; title: string; color: string; }): void {
        const database = this.getDatabase();
        const now = Date.now();
        database
            .prepare(`INSERT OR IGNORE INTO task_groups (group_id, title, color, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?)`)
            .run(params.groupId, params.title, params.color, now, now);
        database
            .prepare(`INSERT OR IGNORE INTO task_group_view_node_orders (node_type, node_key, sort_order, created_at, updated_at)
        VALUES ('group', ?, ?, ?, ?)`)
            .run(params.groupId, this.getNextGroupedTopSortOrder(), now, now);
        database
            .prepare(`INSERT OR IGNORE INTO task_group_members (
          group_id,
          workspace_key,
          workspace_path,
          workspace_identity,
          task_id,
          sort_order,
          added_at,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`)
            .run(params.groupId, workspaceKey(meta), meta.workspacePath, meta.workspaceIdentity ?? null, meta.taskId, now, now, now);
    }
    async seedTaskMetaIfMissing(meta: LCodeTaskMeta): Promise<LCodeTaskMeta> {
        await this.ensureReady();
        return this.enqueueWrite(meta, () => {
            const existing = this.getTaskRow(meta);
            if (existing) {
                return rowToMeta(existing);
            }
            return this.writeRecord({
                meta,
                pinned: false,
                archived: false,
                deleted: false,
                titleOverridden: meta.titleOverridden ?? false,
            });
        });
    }
    async clearTaskUnreadIfMatches(params: { workspacePath: string; workspaceIdentity?: string; taskId: string; expectedUnreadAt: number; }): Promise<{ meta: LCodeTaskMeta; cleared: boolean; }> {
        await this.ensureReady();
        return this.enqueueWrite(params, () => {
            const database = this.getDatabase();
            database.exec("BEGIN IMMEDIATE");
            try {
                const row = this.getTaskRow(params);
                if (!row || row.deleted === 1) {
                    throw new Error(`task index 中不存在 task: ${params.taskId}`);
                }
                const current = rowToMeta(row);
                if (current.unreadAt !== params.expectedUnreadAt) {
                    database.exec("COMMIT");
                    return { meta: current, cleared: false };
                }
                const nextMeta: LCodeTaskMeta = { ...current, unreadAt: undefined, };
                const persistedMeta = this.writeRecord({
                    meta: nextMeta,
                    pinned: row.pinned === 1,
                    archived: row.archived === 1,
                    deleted: false,
                    titleOverridden: row.title_overridden === 1,
                    writeUnreadAt: true,
                });
                database.exec("COMMIT");
                return { meta: persistedMeta, cleared: true };
            }
            catch (error) {
                database.exec("ROLLBACK");
                throw error;
            }
        });
    }
    async deleteArchivedTask(params: { workspacePath: string; workspaceIdentity?: string; taskId: string; }): Promise<LCodeTaskMeta | null> {
        await this.ensureReady();
        return this.enqueueWrite(params, () => {
            const database = this.getDatabase();
            database.exec("BEGIN IMMEDIATE");
            try {
                const row = this.getTaskRow(params);
                if (!row || row.deleted === 1 || row.archived !== 1) {
                    database.exec("COMMIT");
                    return null;
                }
                const meta = this.writeRecord({
                    meta: rowToMeta(row),
                    pinned: row.pinned === 1,
                    archived: true,
                    deleted: true,
                    titleOverridden: row.title_overridden === 1,
                });
                this.deleteTaskGroupingReferencesReady(row.workspace_key, row.task_id);
                database.exec("COMMIT");
                return meta;
            }
            catch (error) {
                database.exec("ROLLBACK");
                throw error;
            }
        });
    }
    async purgeTaskHistory(params: { workspacePath: string; workspaceIdentity?: string; taskId: string; }): Promise<LCodeTaskMeta> {
        await this.ensureReady();
        return this.enqueueWrite(params, () => {
            const database = this.getDatabase();
            database.exec("BEGIN IMMEDIATE");
            try {
                const row = this.getTaskRow(params);
                const meta = this.writeRecord({
                    meta: {
                        ...params,
                        traceId: `lcode-${params.taskId}`,
                        title: "",
                        mode: "edit",
                        createdAt: row?.created_at ?? Date.now(),
                        updatedAt: Date.now(),
                    },
                    pinned: false,
                    archived: false,
                    deleted: true,
                    titleOverridden: false,
                    searchableText: "",
                    writeUnreadAt: true,
                });
                this.deleteTaskGroupingReferencesReady(workspaceKey(params), params.taskId);
                database
                    .prepare("INSERT OR IGNORE INTO task_history_deletions VALUES(?,?)")
                    .run(workspaceKey(params), params.taskId);
                database.exec("COMMIT");
                return meta;
            }
            catch (error) {
                database.exec("ROLLBACK");
                throw error;
            }
        });
    }
    async updateTaskState(params: { workspacePath: string; workspaceIdentity?: string; taskId: string; patch: TaskIndexStatePatch; }): Promise<LCodeTaskMeta> {
        await this.ensureReady();
        return this.enqueueWrite(params, () => {
            const database = this.getDatabase();
            const deleting = params.patch.deleted === true;
            const requestedUnreadAt = params.patch.unreadAt;
            const allocatingUnreadAt = typeof requestedUnreadAt === "number";
            const mutatingUnreadAt = "unreadAt" in params.patch;
            const transactional = deleting || mutatingUnreadAt;
            if (transactional) {
                database.exec("BEGIN IMMEDIATE");
            }
            try {
                const row = this.getTaskRow(params);
                if (!row || row.deleted === 1) {
                    throw new Error(`task index 中不存在 task: ${params.taskId}`);
                }
                const current = rowToMeta(row);
                const lastUnreadAt = Math.max(row.last_unread_at, row.unread_at ?? 0, current.unreadAt ?? 0);
                const unreadAt = allocatingUnreadAt
                    ? Math.max(requestedUnreadAt, lastUnreadAt + 1)
                    : "unreadAt" in params.patch
                        ? undefined
                        : current.unreadAt;
                const nextMeta: LCodeTaskMeta = {
                    ...current,
                    title: params.patch.title ?? current.title,
                    titleOverridden: params.patch.titleOverridden ?? current.titleOverridden,
                    model: params.patch.model ?? current.model,
                    updatedAt: params.patch.updatedAt ?? current.updatedAt,
                    unreadAt,
                    status: params.patch.status ?? current.status,
                    lastError: "lastError" in params.patch ? params.patch.lastError : current.lastError,
                    target: "target" in params.patch ? params.patch.target : current.target,
                };
                const persistedMeta = this.writeRecord({
                    meta: nextMeta,
                    pinned: params.patch.pinned ?? row.pinned === 1,
                    archived: params.patch.archived ?? row.archived === 1,
                    deleted: params.patch.deleted ?? row.deleted === 1,
                    titleOverridden: params.patch.titleOverridden ?? row.title_overridden === 1,
                    writeUnreadAt: mutatingUnreadAt,
                });
                if (deleting) {
                    this.deleteTaskGroupingReferencesReady(row.workspace_key, row.task_id);
                }
                if (transactional)
                    database.exec("COMMIT");
                return persistedMeta;
            }
            catch (error) {
                if (transactional)
                    database.exec("ROLLBACK");
                throw error;
            }
        });
    }
    async applyAgentPatch(params: {
        workspacePath: string;
        workspaceIdentity?: string;
        taskId: string;
        patch: Pick<TaskIndexStatePatch, "title" | "status" | "lastError" | "target" | "updatedAt">;
    }): Promise<LCodeTaskMeta | null> {
        await this.ensureReady();
        return this.enqueueWrite(params, () => {
            const row = this.getTaskRow(params);
            if (!row || row.deleted === 1) {
                return null;
            }
            const current = rowToMeta(row);
            const canAcceptAgentTitle = row.title_overridden !== 1;
            const nextMeta: LCodeTaskMeta = {
                ...current,
                title: canAcceptAgentTitle && params.patch.title ? params.patch.title : current.title,
                titleOverridden: row.title_overridden === 1,
                updatedAt: params.patch.updatedAt ?? current.updatedAt,
                status: params.patch.status ?? current.status,
                lastError: "lastError" in params.patch ? params.patch.lastError : current.lastError,
                target: "target" in params.patch ? params.patch.target : current.target,
            };
            return this.writeRecord({
                meta: nextMeta,
                pinned: row.pinned === 1,
                archived: row.archived === 1,
                deleted: row.deleted === 1,
                titleOverridden: row.title_overridden === 1,
            });
        });
    }
    async listTaskMetas(params: {
        workspacePath?: string;
        workspaceIdentity?: string;
        provider?: LCodeProvider;
        pinned?: boolean;
        archived?: boolean;
        includeDeleted?: boolean;
    }): Promise<LCodeTaskMeta[]> {
        await this.ensureReady();
        const targetWorkspaceKey = params.workspacePath
            ? workspaceKey({ workspacePath: params.workspacePath, workspaceIdentity: params.workspaceIdentity, })
            : null;
        const rows = this.getDatabase()
            .prepare(`SELECT
          workspace_key,
          workspace_path,
          workspace_identity,
          task_id,
          title,
          task_status,
          provider,
          mode,
          model,
          migration_source,
          forked_from_task_id,
          cron_automation_id,
          off_peak_task_id,
          created_at,
          updated_at,
          unread_at,
          pinned,
          archived,
          deleted,
          title_overridden,
          searchable_text,
          meta_json
        FROM tasks
        WHERE (@workspace_key IS NULL OR workspace_key = @workspace_key)
          AND (@include_deleted = 1 OR deleted = 0)
          -- 按请求指定的 runtime provider 过滤；迁移来源另存于 migration_source。
          AND (@provider IS NULL OR provider = @provider)
          AND (@pinned IS NULL OR pinned = @pinned)
          AND (@archived IS NULL OR archived = @archived)
        ORDER BY updated_at DESC, created_at DESC, task_id DESC`)
            .all({
            workspace_key: targetWorkspaceKey,
            include_deleted: params.includeDeleted ? 1 : 0,
            provider: params.provider ?? null,
            pinned: typeof params.pinned === "boolean" ? (params.pinned ? 1 : 0) : null,
            archived: typeof params.archived === "boolean" ? (params.archived ? 1 : 0) : null,
        }) as unknown as TaskIndexRow[];
        return rows.map(rowToMeta);
    }
    async listDeletedTaskIds(params: { workspacePath: string; workspaceIdentity?: string; provider?: LCodeProvider; }): Promise<string[]> {
        await this.ensureReady();
        const workspaceKeyValue = workspaceKey({ workspacePath: params.workspacePath, workspaceIdentity: params.workspaceIdentity, });
        const rows = this.getDatabase()
            .prepare(`SELECT task_id
        FROM tasks
        WHERE workspace_key = @workspace_key
          AND deleted = 1
          AND (@provider IS NULL OR provider = @provider)
        ORDER BY task_id`)
            .all({ workspace_key: workspaceKeyValue, provider: params.provider ?? null, }) as Array<{ task_id: string; }>;
        return rows.map((row) => row.task_id);
    }
    async listSessionsByAutomation(automationId: string): Promise<LCodeTaskMeta[]> {
        await this.ensureReady();
        const rows = this.getDatabase()
            .prepare(`SELECT
          workspace_key,
          workspace_path,
          workspace_identity,
          task_id,
          title,
          task_status,
          provider,
          mode,
          model,
          migration_source,
          forked_from_task_id,
          cron_automation_id,
          off_peak_task_id,
          created_at,
          updated_at,
          unread_at,
          pinned,
          archived,
          deleted,
          title_overridden,
          searchable_text,
          meta_json
        FROM tasks
        WHERE cron_automation_id = @automation_id
          AND deleted = 0
        ORDER BY created_at DESC, task_id DESC`)
            .all({ automation_id: automationId }) as unknown as TaskIndexRow[];
        return rows.map(rowToMeta);
    }
    async queryTaskList(params: LCodeTaskListQuery & { provider?: LCodeProvider; }): Promise<LCodeTaskListResult> {
        await this.ensureReady();
        const workspaceKeys = normalizeWorkspaceKeys(params.workspaceScopes);
        if (workspaceKeys.length === 0) {
            return { items: [], total: 0, hasMore: false };
        }
        const search = params.search?.trim();
        const normalizedSearchLike = search && search.length > 0 ? `%${search.toLocaleLowerCase()}%` : null;
        const where = ["deleted = 0", `workspace_key IN (${workspaceKeys.map(() => "?").join(", ")})`];
        const args: Array<string | number> = [...workspaceKeys];
        if (params.provider) {
            appendLCodeAgentIndexedProviderFilter(where, args, params.provider);
        }
        if (params.kind === "pinned") {
            where.push("pinned = 1", "archived = 0");
        }
        else if (params.kind === "archived") {
            where.push("archived = 1");
        }
        else {
            where.push("pinned = 0", "archived = 0");
        }
        if (normalizedSearchLike) {
            where.push("(LOWER(title) LIKE ? OR LOWER(searchable_text) LIKE ?)");
        }
        if (normalizedSearchLike) {
            args.push(normalizedSearchLike, normalizedSearchLike);
        }
        const whereClause = where.join(" AND ");
        const totalRow = this.getDatabase()
            .prepare(`SELECT COUNT(1) AS total FROM tasks WHERE ${whereClause}`)
            .get(...args) as { total: number; } | undefined;
        const total = totalRow?.total ?? 0;
        const limit = normalizeLimit(params.limit);
        const listArgs: Array<string | number> = [...args];
        if (limit !== null) {
            listArgs.push(limit);
        }
        const orderBy = params.sortBy === "created"
            ? "created_at DESC, updated_at DESC, task_id DESC"
            : "updated_at DESC, created_at DESC, task_id DESC";
        const rows = this.getDatabase()
            .prepare(`SELECT
          workspace_key,
          workspace_path,
          workspace_identity,
          task_id,
          title,
          task_status,
          provider,
          mode,
          model,
          migration_source,
          forked_from_task_id,
          cron_automation_id,
          off_peak_task_id,
          created_at,
          updated_at,
          unread_at,
          pinned,
          archived,
          deleted,
          title_overridden,
          searchable_text,
          meta_json
        FROM tasks
        WHERE ${whereClause}
        ORDER BY ${orderBy}${limit === null ? "" : " LIMIT ?"}`)
            .all(...listArgs) as unknown as TaskIndexRow[];
        const workspacePurposeByKey = new Map(params.workspaceScopes.flatMap((scope) => scope.workspacePurpose ? [[workspaceKey(scope), scope.workspacePurpose] as const] : []));
        return {
            items: rows.map((row) => {
                const item = rowToTaskListItem(row, search ?? null);
                const workspacePurpose = workspacePurposeByKey.get(row.workspace_key);
                return workspacePurpose ? { ...item, workspacePurpose } : item;
            }),
            total,
            hasMore: total > rows.length,
        };
    }
    async createTaskGroup(params?: { title?: string; color?: LCodeTaskGroupColor; }): Promise<LCodeTaskGroup> {
        await this.ensureReady();
        const now = Date.now();
        const id = `task-group-${randomUUID()}`;
        const title = params?.title?.trim() || "New Group";
        const color = params?.color ?? DEFAULT_TASK_GROUP_COLOR;
        this.getDatabase()
            .prepare(`INSERT INTO task_groups (
          group_id,
          title,
          color,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?)`)
            .run(id, title, color, now, now);
        this.upsertGroupedTopOrder({ nodeType: "group", nodeKey: id, sortOrder: this.getNextGroupedTopSortOrder(), now, });
        return { id, title, color, createdAt: now, updatedAt: now, };
    }
    async renameTaskGroup(params: { groupId: string; title: string; }): Promise<LCodeTaskGroup> {
        await this.ensureReady();
        const title = params.title.trim() || "New Group";
        const now = Date.now();
        const database = this.getDatabase();
        const result = database
            .prepare(`UPDATE task_groups
        SET title = ?, updated_at = ?
        WHERE group_id = ?`)
            .run(title, now, params.groupId);
        if (result.changes === 0) {
            throw new Error("Task group \u4E0D\u5B58\u5728\uFF0C\u65E0\u6CD5\u91CD\u547D\u540D");
        }
        const row = database
            .prepare(`SELECT
          group_id,
          title,
          color,
          created_at,
          updated_at
        FROM task_groups
        WHERE group_id = ?`)
            .get(params.groupId) as TaskGroupRow | undefined;
        if (!row) {
            throw new Error("Task group \u91CD\u547D\u540D\u540E\u8BFB\u53D6\u5931\u8D25");
        }
        return rowToTaskGroup(row);
    }
    async updateTaskGroupColor(params: { groupId: string; color: LCodeTaskGroupColor; }): Promise<LCodeTaskGroup> {
        await this.ensureReady();
        if (!isTaskGroupColor(params.color)) {
            throw new Error("Task group \u989C\u8272\u65E0\u6548");
        }
        const now = Date.now();
        const database = this.getDatabase();
        const result = database
            .prepare(`UPDATE task_groups
        SET color = ?, updated_at = ?
        WHERE group_id = ?`)
            .run(params.color, now, params.groupId);
        if (result.changes === 0) {
            throw new Error("Task group \u4E0D\u5B58\u5728\uFF0C\u65E0\u6CD5\u66F4\u65B0\u989C\u8272");
        }
        const row = database
            .prepare(`SELECT
          group_id,
          title,
          color,
          created_at,
          updated_at
        FROM task_groups
        WHERE group_id = ?`)
            .get(params.groupId) as TaskGroupRow | undefined;
        if (!row) {
            throw new Error("Task group \u66F4\u65B0\u989C\u8272\u540E\u8BFB\u53D6\u5931\u8D25");
        }
        return rowToTaskGroup(row);
    }
    async deleteTaskGroup(params: { groupId: string; }): Promise<void> {
        await this.ensureReady();
        const database = this.getDatabase();
        database.exec("BEGIN IMMEDIATE");
        try {
            const result = database
                .prepare("DELETE FROM task_groups WHERE group_id = ?")
                .run(params.groupId);
            if (result.changes === 0) {
                throw new Error("Task group \u4E0D\u5B58\u5728\uFF0C\u65E0\u6CD5\u5220\u9664");
            }
            database
                .prepare(`DELETE FROM task_group_view_node_orders
          WHERE node_type = 'group' AND node_key = ?`)
                .run(params.groupId);
            database.exec("COMMIT");
        }
        catch (error) {
            database.exec("ROLLBACK");
            throw error;
        }
    }
    async initializeGroupedTaskAtTop(params: LCodeGroupedTaskRef): Promise<boolean> {
        await this.ensureReady();
        return this.initializeGroupedTaskAtTopReady(params);
    }
    private initializeGroupedTaskAtTopReady(params: LCodeGroupedTaskRef): boolean {
        const row = this.getTaskRow(params);
        if (!row || row.deleted === 1 || row.archived === 1 || row.pinned === 1) {
            return false;
        }
        const database = this.getDatabase();
        const existingMember = database
            .prepare(`SELECT 1 AS found
        FROM task_group_members
        WHERE workspace_key = ? AND task_id = ?
        LIMIT 1`)
            .get(workspaceKey(params), params.taskId) as { found: number; } | undefined;
        const nodeKey = taskOrderNodeKey(params);
        const existingTopOrder = database
            .prepare(`SELECT 1 AS found
        FROM task_group_view_node_orders
        WHERE node_type = 'task' AND node_key = ?
        LIMIT 1`)
            .get(nodeKey) as { found: number; } | undefined;
        if (existingMember || existingTopOrder) {
            return false;
        }
        const now = Date.now();
        this.upsertGroupedTopOrder({ nodeType: "task", nodeKey, sortOrder: this.getNextGroupedTopSortOrder(), now, });
        return true;
    }
    async queryGroupedTaskView(params: LCodeGroupedTaskViewQuery & { provider?: LCodeProvider; }): Promise<LCodeGroupedTaskView> {
        await this.ensureReady();
        const includeAllWorkspaces = params.includeAllWorkspaces === true;
        const requestedWorkspaceScopes = normalizeWorkspaceBootstrapScopes(params.workspaceScopes);
        const workspaceKeys = normalizeWorkspaceKeys(params.workspaceScopes);
        const activeTaskWhere = [
            "deleted = 0",
            "archived = 0",
            "pinned = 0",
            ...(includeAllWorkspaces
                ? []
                : [`workspace_key IN (${workspaceKeys.map(() => "?").join(", ")})`]),
        ];
        const activeTaskArgs: Array<string | number> = includeAllWorkspaces ? [] : [...workspaceKeys];
        if (params.provider) {
            appendLCodeAgentIndexedProviderFilter(activeTaskWhere, activeTaskArgs, params.provider);
        }
        const activeTasks = !includeAllWorkspaces && workspaceKeys.length === 0
            ? []
            : (this.getDatabase()
                .prepare(`SELECT
                workspace_key,
                workspace_path,
                workspace_identity,
                task_id,
                title,
                task_status,
                provider,
                mode,
                model,
                migration_source,
                forked_from_task_id,
                cron_automation_id,
                created_at,
                updated_at,
                unread_at,
                pinned,
                archived,
                deleted,
                title_overridden,
                searchable_text,
                meta_json
              FROM tasks
              WHERE ${activeTaskWhere.join(" AND ")}`)
                .all(...activeTaskArgs) as unknown as TaskIndexRow[]);
        const workspaceScopes = includeAllWorkspaces
            ? normalizeWorkspaceBootstrapScopes(activeTasks.map((row) => ({ workspacePath: row.workspace_path, workspaceIdentity: row.workspace_identity ?? undefined, })))
            : requestedWorkspaceScopes;
        this.bootstrapWorkspaceGroupsForActiveTasks({ scopes: workspaceScopes, activeTasks, });
        const bootstrapRows = this.getDatabase()
            .prepare(`SELECT workspace_key, group_id
        FROM task_group_workspace_bootstraps
        WHERE group_id IS NOT NULL`)
            .all() as unknown as TaskGroupWorkspaceBootstrapRow[];
        const bootstrapWorkspaceKeyByGroupId = new Map(bootstrapRows
            .filter((row) => row.group_id)
            .map((row) => [row.group_id as string, row.workspace_key]));
        const visibleWorkspaceKeys = new Set(includeAllWorkspaces ? activeTasks.map((task) => task.workspace_key) : workspaceKeys);
        const groupRows = this.getDatabase()
            .prepare(`SELECT
          group_id,
          title,
          color,
          created_at,
          updated_at
        FROM task_groups`)
            .all() as unknown as TaskGroupRow[];
        const groups = groupRows
            .filter((row) => {
            const bootstrapWorkspaceKey = bootstrapWorkspaceKeyByGroupId.get(row.group_id);
            return !bootstrapWorkspaceKey || visibleWorkspaceKeys.has(bootstrapWorkspaceKey);
        })
            .map(rowToTaskGroup);
        const members = this.getDatabase()
            .prepare(`SELECT
          group_id,
          workspace_key,
          workspace_path,
          workspace_identity,
          task_id,
          sort_order,
          added_at,
          created_at,
          updated_at
        FROM task_group_members`)
            .all() as unknown as TaskGroupMemberRow[];
        const orderRows = this.getDatabase()
            .prepare(`SELECT
          node_type,
          node_key,
          sort_order,
          created_at,
          updated_at
        FROM task_group_view_node_orders`)
            .all() as unknown as TaskGroupViewNodeOrderRow[];
        const orderByNodeKey = new Map(orderRows.map((row) => [`${row.node_type}:${row.node_key}`, row]));
        const memberByTaskKey = new Map(members.map((member) => [`${member.workspace_key}\u0000${member.task_id}`, member]));
        const membersByGroupId = new Map<string, TaskGroupMemberRow[]>();
        for (const member of members) {
            const groupMembers = membersByGroupId.get(member.group_id) ?? [];
            groupMembers.push(member);
            membersByGroupId.set(member.group_id, groupMembers);
        }
        const activeTaskByKey = new Map(activeTasks.map((row) => [ `${row.workspace_key}\u0000${row.task_id}`, rowToTaskListItem(row, null), ]));
        const groupedVisibleTaskKeys = new Set<string>();
        const nodes: LCodeGroupedTaskViewNode[] = groups.map((group) => {
            const groupTasks = (membersByGroupId.get(group.id) ?? [])
                .map((member) => activeTaskByKey.get(`${member.workspace_key}\u0000${member.task_id}`))
                .filter((task): task is LCodeTaskListItem => Boolean(task));
            if (group.id === CRON_DEFAULT_GROUP_ID) {
                groupTasks.sort(compareCronGroupTasks);
            }
            else {
                this.normalizeGroupMemberOrders(group.id, groupTasks, memberByTaskKey);
                groupTasks.sort((left, right) => compareGroupTasks(left, right, memberByTaskKey));
            }
            for (const task of groupTasks) {
                groupedVisibleTaskKeys.add(taskNodeKey(task));
            }
            const order = orderByNodeKey.get(`group:${group.id}`);
            return {
                type: "group",
                group,
                tasks: groupTasks,
                ...(order ? { sortOrder: order.sort_order } : {}),
            };
        });
        for (const task of activeTaskByKey.values()) {
            const key = taskNodeKey(task);
            if (memberByTaskKey.has(key) || groupedVisibleTaskKeys.has(key)) {
                continue;
            }
            const order = orderByNodeKey.get(`task:${taskOrderNodeKey(task)}`);
            nodes.push({ type: "task", task, ...(order ? { sortOrder: order.sort_order } : {}), });
        }
        this.normalizeGroupedTopNodeOrders(nodes, orderByNodeKey);
        nodes.sort(compareGroupedNodes);
        return { nodes };
    }
    async queryGroupedTaskViewStructure(params: { workspaceScopes: Array<{ workspacePath: string; workspaceIdentity?: string; }>; }): Promise<LCodeGroupedTaskViewStructure> {
        await this.ensureReady();
        const visibleWorkspaceKeys = new Set(normalizeWorkspaceKeys(params.workspaceScopes));
        const bootstrapRows = this.getDatabase()
            .prepare(`SELECT workspace_key, group_id
        FROM task_group_workspace_bootstraps
        WHERE group_id IS NOT NULL`)
            .all() as unknown as TaskGroupWorkspaceBootstrapRow[];
        const bootstrapWorkspaceKeyByGroupId = new Map(bootstrapRows
            .filter((row) => row.group_id)
            .map((row) => [row.group_id as string, row.workspace_key]));
        const groupRows = this.getDatabase()
            .prepare(`SELECT
          group_id,
          title,
          color,
          created_at,
          updated_at
        FROM task_groups`)
            .all() as unknown as TaskGroupRow[];
        const groups = groupRows
            .filter((row) => {
            const bootstrapWorkspaceKey = bootstrapWorkspaceKeyByGroupId.get(row.group_id);
            return !bootstrapWorkspaceKey || visibleWorkspaceKeys.has(bootstrapWorkspaceKey);
        })
            .map(rowToTaskGroup);
        const memberRows = this.getDatabase()
            .prepare(`SELECT
          group_id,
          workspace_key,
          workspace_path,
          workspace_identity,
          task_id,
          sort_order,
          added_at,
          created_at,
          updated_at
        FROM task_group_members`)
            .all() as unknown as TaskGroupMemberRow[];
        const members: LCodeGroupedTaskViewStructureMember[] = memberRows.map((row) => ({
            groupId: row.group_id,
            workspaceKey: row.workspace_key,
            workspacePath: row.workspace_path,
            ...(row.workspace_identity ? { workspaceIdentity: row.workspace_identity } : {}),
            taskId: row.task_id,
            sortOrder: row.sort_order,
            addedAt: row.added_at,
        }));
        const orderRows = this.getDatabase()
            .prepare(`SELECT
          node_type,
          node_key,
          sort_order,
          created_at,
          updated_at
        FROM task_group_view_node_orders`)
            .all() as unknown as TaskGroupViewNodeOrderRow[];
        const topLevelOrders: LCodeGroupedTaskViewStructureTopOrder[] = [];
        for (const row of orderRows) {
            if (row.node_type === "group") {
                topLevelOrders.push({ type: "group", groupId: row.node_key, sortOrder: row.sort_order, });
                continue;
            }
            try {
                const parsed = JSON.parse(row.node_key) as unknown;
                if (Array.isArray(parsed) &&
                    typeof parsed[0] === "string" &&
                    typeof parsed[1] === "string") {
                    topLevelOrders.push({
                        type: "task",
                        workspaceKey: parsed[0],
                        taskId: parsed[1],
                        sortOrder: row.sort_order,
                    });
                }
            }
            catch {
            }
        }
        return { groups, members, topLevelOrders };
    }
    async applyGroupedTaskViewOrder(params: LCodeGroupedTaskViewOrderInput & { provider?: LCodeProvider; }): Promise<LCodeGroupedTaskView> {
        await this.ensureReady();
        const workspaceKeys = new Set(normalizeWorkspaceKeys(params.workspaceScopes));
        const now = Date.now();
        const database = this.getDatabase();
        const groupIds = new Set((database.prepare("SELECT group_id FROM task_groups").all() as Array<{ group_id: string; }>).map((row) => row.group_id));
        const validateTaskRef = (task: LCodeGroupedTaskRef): string | null => {
            const key = workspaceKey(task);
            if (!workspaceKeys.has(key)) {
                throw new Error("Grouped task order \u5305\u542B\u5F53\u524D scope \u5916\u7684 task");
            }
            const row = this.getTaskRow(task);
            if (!row || row.deleted === 1 || row.archived === 1 || row.pinned === 1) {
                throw new Error("Grouped task order \u5305\u542B\u4E0D\u53EF\u89C1 task");
            }
            if (params.provider && row.provider !== params.provider) {
                return null;
            }
            return key;
        };
        const topLevelTaskKeys = new Set<string>();
        const groupedTaskKeys = new Set<string>();
        const visibleTopLevelNodes: LCodeGroupedTaskViewTopLevelNodeRef[] = [];
        const visibleGroups: Array<{ groupId: string; taskRefs: LCodeGroupedTaskRef[]; }> = [];
        for (const node of params.topLevelNodes) {
            if (node.type === "group") {
                if (!groupIds.has(node.groupId)) {
                    throw new Error("Grouped task order \u5305\u542B\u4E0D\u5B58\u5728\u7684 group");
                }
                visibleTopLevelNodes.push(node);
                continue;
            }
            const workspaceKey = validateTaskRef(node.task);
            if (!workspaceKey) {
                continue;
            }
            const key = `${workspaceKey}\u0000${node.task.taskId}`;
            topLevelTaskKeys.add(key);
            visibleTopLevelNodes.push(node);
        }
        for (const group of params.groups) {
            if (!groupIds.has(group.groupId)) {
                throw new Error("Grouped task order \u5305\u542B\u4E0D\u5B58\u5728\u7684 group");
            }
            const visibleTaskRefs: LCodeGroupedTaskRef[] = [];
            for (const taskRef of group.taskRefs) {
                const workspaceKey = validateTaskRef(taskRef);
                if (!workspaceKey) {
                    continue;
                }
                const key = `${workspaceKey}\u0000${taskRef.taskId}`;
                if (groupedTaskKeys.has(key)) {
                    throw new Error("Grouped task order \u4E0D\u80FD\u8BA9\u540C\u4E00\u4E2A task \u8FDB\u5165\u591A\u4E2A group");
                }
                groupedTaskKeys.add(key);
                visibleTaskRefs.push(taskRef);
            }
            visibleGroups.push({ groupId: group.groupId, taskRefs: visibleTaskRefs });
        }
        const scopedTaskOrderKeys = workspaceKeys.size === 0
            ? []
            : (database
                .prepare(`SELECT workspace_key, task_id
              FROM tasks
              WHERE workspace_key IN (${[...workspaceKeys].map(() => "?").join(", ")})`)
                .all(...workspaceKeys) as Array<{ workspace_key: string; task_id: string; }>).map((row) => `${row.workspace_key}\u0000${row.task_id}`);
        database.exec("BEGIN IMMEDIATE");
        try {
            const markWorkspaceBootstrapDisabled = database.prepare(`INSERT INTO task_group_workspace_bootstraps (
          workspace_key,
          group_id,
          created_at,
          updated_at
        ) VALUES (?, NULL, ?, ?)
        ON CONFLICT(workspace_key) DO UPDATE SET
          updated_at = excluded.updated_at`);
            markWorkspaceBootstrapDisabled.run(GROUPED_WORKSPACE_BOOTSTRAP_ONCE_KEY, now, now);
            const deleteMembership = database.prepare(`DELETE FROM task_group_members
        WHERE workspace_key = ? AND task_id = ?`);
            const upsertMembership = database.prepare(`INSERT INTO task_group_members (
          group_id,
          workspace_key,
          workspace_path,
          workspace_identity,
          task_id,
          sort_order,
          added_at,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(workspace_key, task_id) DO UPDATE SET
          group_id = excluded.group_id,
          workspace_path = excluded.workspace_path,
          workspace_identity = excluded.workspace_identity,
          sort_order = excluded.sort_order,
          updated_at = excluded.updated_at`);
            for (const key of topLevelTaskKeys) {
                const [targetWorkspaceKey, taskId] = key.split("\0");
                if (!targetWorkspaceKey || !taskId) {
                    throw new Error("Grouped task order \u9876\u5C42 task key \u975E\u6CD5");
                }
                deleteMembership.run(targetWorkspaceKey, taskId);
            }
            for (const group of visibleGroups) {
                group.taskRefs.forEach((taskRef, index) => {
                    const targetWorkspaceKey = workspaceKey(taskRef);
                    upsertMembership.run(group.groupId, targetWorkspaceKey, taskRef.workspacePath, taskRef.workspaceIdentity ?? null, taskRef.taskId, (index + 1) * GROUPED_TASK_ORDER_STEP, now, now, now);
                });
            }
            database.prepare("DELETE FROM task_group_view_node_orders WHERE node_type = 'group'").run();
            const deleteTaskOrder = database.prepare(`DELETE FROM task_group_view_node_orders
        WHERE node_type = 'task' AND (node_key = ? OR node_key = ?)`);
            for (const nodeKey of scopedTaskOrderKeys) {
                const [targetWorkspaceKey, taskId] = nodeKey.split("\0");
                if (!targetWorkspaceKey || !taskId) {
                    continue;
                }
                deleteTaskOrder.run(JSON.stringify([targetWorkspaceKey, taskId]), targetWorkspaceKey);
            }
            const insertOrder = database.prepare(`INSERT INTO task_group_view_node_orders (
          node_type,
          node_key,
          sort_order,
          created_at,
          updated_at
        ) VALUES (?, ?, ?, ?, ?)`);
            visibleTopLevelNodes.forEach((node, index) => {
                const nodeType = node.type;
                const nodeKey = node.type === "group" ? node.groupId : taskOrderNodeKey(node.task);
                insertOrder.run(nodeType, nodeKey, (index + 1) * GROUPED_TASK_ORDER_STEP, now, now);
            });
            database.exec("COMMIT");
        }
        catch (error) {
            database.exec("ROLLBACK");
            throw error;
        }
        return this.queryGroupedTaskView({ workspaceScopes: params.workspaceScopes, provider: params.provider, });
    }
    async getTaskMeta(params: { workspacePath: string; workspaceIdentity?: string; taskId: string; }): Promise<LCodeTaskMeta | null> {
        await this.ensureReady();
        const row = this.getTaskRow(params);
        if (!row || row.deleted === 1) {
            return null;
        }
        return rowToMeta(row);
    }
}
