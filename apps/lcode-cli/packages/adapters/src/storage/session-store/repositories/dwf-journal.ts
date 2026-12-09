import type { DatabaseSync } from "node:sqlite";
import type { ActorRecord, JournalStorePort, ListEventsOptions, NodeRecord, RunEvent, RunRecord, RunSettlementRecord, RunStatus, StoredEvent } from "@lcode/dynamic-workflow";
import { encodeJson } from "../json.js";
import { listArtifactItems, listArtifactRows, type DwfArtifactItem, type DwfArtifactItemsQuery } from "./dwf-journal-artifacts.js";
import { decodeActor, decodeEvent, decodeNode, decodeRun, encodeResultJson, encodeRunSettlement, type DwfActorRow, type DwfEventRow, type DwfNodeRow, type DwfWorldNodeRow, type DwfRunDetailRow, type DwfRunListItem, type DwfRunRow, type DwfRunSessionListItem } from "./dwf-journal-codecs.js";
import { countNodesByStatus, getRunRow, listRecentLogEvents, listRuns, listRunsByParentSession, listWorldNodes, type DwfListRunsQuery, type DwfNodeStatusCounts, type DwfRunIntrospectionQueries } from "./dwf-journal-introspection.js";
export type { DwfArtifactItem, DwfArtifactItemsQuery } from "./dwf-journal-artifacts.js";
export type { DwfListRunsQuery, DwfNodeStatusCounts, DwfRunIntrospectionQueries } from "./dwf-journal-introspection.js";
class SqliteDwfJournalStore implements JournalStorePort, DwfRunIntrospectionQueries {
    constructor(private readonly db: DatabaseSync) { }
    createRun(record: RunRecord): void {
        const now = Date.now();
        const settlement = encodeRunSettlement(record.status, record);
        try {
            this.db
                .prepare(`
          insert into dwf_run (
            id, parent_session_id, cwd, name, script_text, script_hash, tool_call_id,
            args_json, resumed_from, caps_max_concurrency,
            spent_tokens, status, failure_json, result_json, time_created, time_updated
          ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
                .run(record.runId, record.parentSessionId ?? null, record.cwd ?? null, record.name ?? null, record.scriptText ?? null, record.scriptHash ?? null, record.toolCallId ?? null, encodeJson(record.args), record.resumedFrom ?? null, record.caps.maxConcurrency, record.spentTokens, settlement.status, settlement.failureJson, encodeResultJson(record.result), now, now);
        }
        catch (error) {
            if (this.getRun(record.runId) !== undefined) {
                throw new Error(`dwf journal: run already exists: ${record.runId}`, { cause: error });
            }
            throw error;
        }
    }
    getRun(runId: string): RunRecord | undefined {
        const row = this.db.prepare("select * from dwf_run where id = ?").get(runId) as DwfRunRow | undefined;
        return row ? decodeRun(row) : undefined;
    }
    updateRunStatus(runId: string, status: RunStatus, settlement?: RunSettlementRecord): void {
        const now = Date.now();
        if (status === "pending" || status === "running") {
            const { changes } = this.db
                .prepare(`
          update dwf_run set
            status = ?,
            failure_json = null,
            result_json = null,
            time_updated = ?
          where id = ?
          `)
                .run(status, now, runId);
            this.assertRunTouched(changes, runId);
            return;
        }
        const encoded = encodeRunSettlement(status, settlement);
        const { changes } = this.db
            .prepare(`
        update dwf_run set
          status = ?,
          failure_json = ?,
          result_json = coalesce(?, result_json),
          time_updated = ?
        where id = ?
        `)
            .run(encoded.status, encoded.failureJson, encodeResultJson(settlement?.result), now, runId);
        this.assertRunTouched(changes, runId);
    }
    updateRunUsage(runId: string, spentTokens: number): void {
        const { changes } = this.db
            .prepare("update dwf_run set spent_tokens = ?, time_updated = ? where id = ?")
            .run(spentTokens, Date.now(), runId);
        this.assertRunTouched(changes, runId);
    }
    listNonTerminalRuns(parentSessionId: string): RunRecord[] {
        const rows = this.db
            .prepare(`
        select * from dwf_run
        where parent_session_id = ?
          and status not in ('completed', 'failed', 'cancelled')
        order by id
        `)
            .all(parentSessionId) as unknown as DwfRunRow[];
        return rows.map(decodeRun);
    }
    listRuns(query: DwfListRunsQuery): DwfRunListItem[] {
        return listRuns(this.db, query);
    }
    getRunRow(runId: string): DwfRunDetailRow | undefined {
        return getRunRow(this.db, runId);
    }
    countNodesByStatus(runId: string): DwfNodeStatusCounts {
        return countNodesByStatus(this.db, runId);
    }
    listRecentLogEvents(runId: string, limit: number): StoredEvent[] {
        return listRecentLogEvents(this.db, runId, limit);
    }
    listRunsByParentSession(parentSessionId: string, limit: number): DwfRunSessionListItem[] {
        return listRunsByParentSession(this.db, parentSessionId, limit);
    }
    putActor(record: ActorRecord): void {
        const now = Date.now();
        this.db
            .prepare(`
        insert into dwf_actor (
          run_id, site_id, ordinal, name, persona_json, session_id, resolved_model,
          model_provenance, time_created, time_updated
        ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        on conflict(run_id, site_id, ordinal) do update set
          name = excluded.name,
          persona_json = excluded.persona_json,
          session_id = excluded.session_id,
          resolved_model = excluded.resolved_model,
          model_provenance = excluded.model_provenance,
          time_updated = excluded.time_updated
        `)
            .run(record.runId, record.siteId, record.ordinal, record.name ?? null, encodeJson(record.persona), record.sessionId ?? null, record.resolvedModel ?? null, record.modelProvenance ?? null, now, now);
    }
    getActor(runId: string, siteId: string, ordinal: number): ActorRecord | undefined {
        const row = this.db
            .prepare("select * from dwf_actor where run_id = ? and site_id = ? and ordinal = ?")
            .get(runId, siteId, ordinal) as DwfActorRow | undefined;
        return row ? decodeActor(row) : undefined;
    }
    listActors(runId: string): ActorRecord[] {
        const rows = this.db
            .prepare("select * from dwf_actor where run_id = ? order by id")
            .all(runId) as unknown as DwfActorRow[];
        return rows.map(decodeActor);
    }
    putNode(record: NodeRecord): void {
        const now = Date.now();
        this.db
            .prepare(`
        insert into dwf_node (
          run_id, site_id, ordinal, kind, actor_site_id, actor_ordinal, actor_seq,
          input_hash, status, result_json, error_json, stats_json, message_boundary,
          artifact_id, input_json, time_created, time_updated
        ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        on conflict(run_id, site_id, ordinal) do update set
          kind = excluded.kind,
          actor_site_id = excluded.actor_site_id,
          actor_ordinal = excluded.actor_ordinal,
          actor_seq = excluded.actor_seq,
          input_hash = excluded.input_hash,
          status = excluded.status,
          result_json = excluded.result_json,
          error_json = excluded.error_json,
          stats_json = excluded.stats_json,
          message_boundary = excluded.message_boundary,
          artifact_id = excluded.artifact_id,
          input_json = excluded.input_json,
          time_updated = excluded.time_updated
        `)
            .run(record.runId, record.siteId, record.ordinal, record.kind, record.actorSiteId ?? null, record.actorOrdinal ?? null, record.actorSeq ?? null, record.inputHash, record.status, encodeResultJson(record.result), encodeJson(record.error), encodeJson(record.stats), record.messageBoundary ?? null, record.artifactId ?? null, encodeJson(record.input), now, now);
    }
    getNode(runId: string, siteId: string, ordinal: number): NodeRecord | undefined {
        const row = this.db
            .prepare("select * from dwf_node where run_id = ? and site_id = ? and ordinal = ?")
            .get(runId, siteId, ordinal) as DwfNodeRow | undefined;
        return row ? decodeNode(row) : undefined;
    }
    listNodes(runId: string): NodeRecord[] {
        const rows = this.db
            .prepare("select * from dwf_node where run_id = ? order by id")
            .all(runId) as unknown as DwfNodeRow[];
        return rows.map(decodeNode);
    }
    listArtifactRows(runId: string): NodeRecord[] {
        return listArtifactRows(this.db, runId);
    }
    listWorldNodes(runId: string): DwfWorldNodeRow[] {
        return listWorldNodes(this.db, runId);
    }
    listArtifactItems(runId: string, artifactId: string, query: DwfArtifactItemsQuery): DwfArtifactItem[] {
        return listArtifactItems(this.db, runId, artifactId, query);
    }
    appendEvent(runId: string, event: RunEvent): StoredEvent {
        const timeCreated = Date.now();
        const row = this.db
            .prepare(`
        insert into dwf_event (run_id, sequence, type, payload_json, time_created)
        values (
          ?,
          coalesce((select max(sequence) + 1 from dwf_event where run_id = ?), 0),
          ?, ?, ?
        )
        returning sequence
        `)
            .get(runId, runId, event.type, JSON.stringify(event), timeCreated) as Pick<DwfEventRow, "sequence"> | undefined;
        if (row === undefined) {
            throw new Error(`dwf journal: event insert returned no sequence for run: ${runId}`);
        }
        return { sequence: row.sequence, event, timeCreated };
    }
    listEvents(runId: string, opts?: ListEventsOptions): StoredEvent[] {
        const after = opts?.afterSequence;
        const limit = opts?.limit;
        const where = after === undefined ? "run_id = ?" : "run_id = ? and sequence > ?";
        const params: Array<string | number> = after === undefined ? [runId] : [runId, after];
        const rows = this.db
            .prepare(`select * from dwf_event where ${where} order by sequence limit ?`)
            .all(...params, limit === undefined ? -1 : Math.max(0, limit)) as unknown as DwfEventRow[];
        return rows.map(decodeEvent);
    }
    private assertRunTouched(changes: number | bigint, runId: string): void {
        if (Number(changes) === 0)
            throw new Error(`dwf journal: unknown run: ${runId}`);
    }
}
export function createDwfJournalStore(db: DatabaseSync): JournalStorePort {
    return new SqliteDwfJournalStore(db);
}
