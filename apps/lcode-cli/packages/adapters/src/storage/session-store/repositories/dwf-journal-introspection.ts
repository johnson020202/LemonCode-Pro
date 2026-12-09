import type { DatabaseSync } from "node:sqlite";
import type { NodeRecord, NodeRecordStatus, RunStatus, StoredEvent } from "@lcode/dynamic-workflow";
import type { DwfArtifactItem, DwfArtifactItemsQuery } from "./dwf-journal-artifacts.js";
import { decodeEvent, decodeNode, decodeRunDetailRow, decodeRunListItem, decodeRunSessionListItem, type DwfEventRow, type DwfNodeRow, type DwfWorldNodeRow, type DwfRunDetailRow, type DwfRunListItem, type DwfRunMetadataRow, type DwfRunRow, type DwfRunSessionListItem, type DwfRunSessionRow, encodeRunStatusPredicate } from "./dwf-journal-codecs.js";
export interface DwfListRunsQuery { cwd?: string; limit: number; statuses?: readonly RunStatus[]; name?: string; }
export interface DwfNodeStatusCounts { completed: number; failed: number; running: number; }
export interface DwfRunIntrospectionQueries {
    countNodesByStatus(runId: string): DwfNodeStatusCounts;
    getRunRow(runId: string): DwfRunDetailRow | undefined;
    listArtifactItems(runId: string, artifactId: string, query: DwfArtifactItemsQuery): DwfArtifactItem[];
    listArtifactRows(runId: string): NodeRecord[];
    listRecentLogEvents(runId: string, limit: number): StoredEvent[];
    listRuns(query: DwfListRunsQuery): DwfRunListItem[];
    listWorldNodes(runId: string): DwfWorldNodeRow[];
}
export function listRuns(db: DatabaseSync, query: DwfListRunsQuery): DwfRunListItem[] {
    if (query.statuses !== undefined && query.statuses.length === 0)
        return [];
    if (query.limit <= 0)
        return [];
    const cwdFilter = query.cwd === undefined ? "" : " and cwd = ?";
    const statusPredicate = query.statuses === undefined ? undefined : encodeRunStatusPredicate(query.statuses);
    const statusFilter = statusPredicate === undefined ? "" : ` and ${statusPredicate.sql}`;
    const nameFilter = query.name === undefined ? "" : " and name = ?";
    const rows = db
        .prepare(`
      select
        id, parent_session_id, cwd, name, script_text, script_hash, tool_call_id,
        args_json, resumed_from, caps_max_concurrency,
        spent_tokens, status, failure_json, time_created, time_updated
      from dwf_run
      where 1 = 1${cwdFilter}${statusFilter}${nameFilter}
      order by time_updated desc
      limit ?
      `)
        .all(...(query.cwd === undefined ? [] : [query.cwd]), ...(statusPredicate?.params ?? []), ...(query.name === undefined ? [] : [query.name]), query.limit) as unknown as DwfRunMetadataRow[];
    return rows.map(decodeRunListItem);
}
export function getRunRow(db: DatabaseSync, runId: string): DwfRunDetailRow | undefined {
    const row = db.prepare("select * from dwf_run where id = ?").get(runId) as DwfRunRow | undefined;
    return row ? decodeRunDetailRow(row) : undefined;
}
export function countNodesByStatus(db: DatabaseSync, runId: string): DwfNodeStatusCounts {
    const rows = db
        .prepare("select status, count(*) as total from dwf_node where run_id = ? group by status")
        .all(runId) as unknown as { status: NodeRecordStatus; total: number; }[];
    const counts: DwfNodeStatusCounts = { running: 0, completed: 0, failed: 0 };
    for (const row of rows)
        counts[row.status] = Number(row.total);
    return counts;
}
export function listRecentLogEvents(db: DatabaseSync, runId: string, limit: number): StoredEvent[] {
    if (limit <= 0)
        return [];
    const rows = db
        .prepare("select * from dwf_event where run_id = ? and type = 'log' order by sequence desc limit ?")
        .all(runId, limit) as unknown as DwfEventRow[];
    return rows.reverse().map(decodeEvent);
}
export function listRunsByParentSession(db: DatabaseSync, parentSessionId: string, limit: number): DwfRunSessionListItem[] {
    const rows = db
        .prepare(`
      select
        id, parent_session_id, cwd, name, script_text, script_hash, tool_call_id,
        args_json, resumed_from, caps_max_concurrency,
        spent_tokens, status, failure_json, time_created, time_updated
      from dwf_run
      where parent_session_id = ?
      order by time_updated desc, id desc
      limit ?
      `)
        .all(parentSessionId, Math.max(0, limit)) as unknown as DwfRunSessionRow[];
    return rows.map(decodeRunSessionListItem);
}
export function listWorldNodes(db: DatabaseSync, runId: string): DwfWorldNodeRow[] {
    const rows = db
        .prepare(`
      select
        run_id, site_id, ordinal, kind, actor_site_id, actor_ordinal, actor_seq, input_hash,
        status, error_json, stats_json, message_boundary, artifact_id, input_json,
        length(cast(result_json as blob)) as result_bytes,
        case when json_type(result_json) = 'array' then json_array_length(result_json) end
          as result_count,
        case when json_type(result_json) = 'object' then json_extract(result_json, '$.exitCode') end
          as exit_code,
        case when json_type(result_json) = 'object'
          then length(cast(json_extract(result_json, '$.stdout') as blob)) end as stdout_bytes,
        case when json_type(result_json) = 'object'
          then length(cast(json_extract(result_json, '$.stderr') as blob)) end as stderr_bytes,
        time_created, time_updated
      from dwf_node
      where run_id = ? and kind in ('world-read', 'world-run')
      order by id
      `)
        .all(runId) as unknown as (Omit<DwfNodeRow, "id" | "result_json"> & {
        result_bytes: number | null;
        result_count: number | null;
        exit_code: number | null;
        stdout_bytes: number | null;
        stderr_bytes: number | null;
    })[];
    return rows.map((row) => {
        const record = decodeNode({ ...row, id: 0, result_json: null });
        return {
            ...record,
            timeCreated: row.time_created,
            timeUpdated: row.time_updated,
            ...(row.result_bytes === null ? {} : { resultBytes: row.result_bytes }),
            ...(row.result_count === null ? {} : { resultCount: row.result_count }),
            ...(typeof row.exit_code === "number" ? { exitCode: row.exit_code } : {}),
            ...(row.stdout_bytes === null ? {} : { stdoutBytes: row.stdout_bytes }),
            ...(row.stderr_bytes === null ? {} : { stderrBytes: row.stderr_bytes }),
        };
    });
}
