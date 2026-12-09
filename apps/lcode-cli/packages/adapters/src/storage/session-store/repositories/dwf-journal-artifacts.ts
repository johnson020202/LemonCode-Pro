import type { DatabaseSync } from "node:sqlite";
import type { NodeRecord } from "@lcode/dynamic-workflow";
import { decodeNode, type DwfEventRow, type DwfNodeRow } from "./dwf-journal-codecs.js";
export interface DwfArtifactItemsQuery { afterSequence?: number; limit: number; }
export interface DwfArtifactItem { item: unknown; ordinal: number; sequence: number; siteId: string; }
export function listArtifactRows(db: DatabaseSync, runId: string): NodeRecord[] {
    const rows = db
        .prepare("select * from dwf_node where run_id = ? and kind = 'artifact' order by id")
        .all(runId) as unknown as DwfNodeRow[];
    return rows.map(decodeNode);
}
export function listArtifactItems(db: DatabaseSync, runId: string, artifactId: string, query: DwfArtifactItemsQuery): DwfArtifactItem[] {
    if (query.limit <= 0)
        return [];
    const after = query.afterSequence;
    const cursor = after === undefined ? "" : " and sequence > ?";
    const rows = db
        .prepare(`
      select sequence, payload_json from dwf_event
      where run_id = ?
        and type = 'report'
        and json_extract(payload_json, '$.artifactId') = ?${cursor}
      order by sequence
      limit ?
      `)
        .all(runId, artifactId, ...(after === undefined ? [] : [after]), query.limit) as unknown as Pick<DwfEventRow, "payload_json" | "sequence">[];
    return rows.map((row) => {
        const payload = JSON.parse(row.payload_json) as { instance: { ordinal: number; siteId: string; }; item: unknown; };
        return {
            sequence: row.sequence,
            siteId: payload.instance.siteId,
            ordinal: payload.instance.ordinal,
            item: payload.item,
        };
    });
}
