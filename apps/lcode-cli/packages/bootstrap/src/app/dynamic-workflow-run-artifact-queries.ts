import type { DwfArtifactItem, DwfRunIntrospectionQueries } from "@lcode/adapters/storage";
import type { DynamicWorkflowRunArtifactItem } from "@lcode/contracts";
import type { JournalStorePort, NodeRecord } from "@lcode/dynamic-workflow";
interface ArtifactReadableJournal extends JournalStorePort, Pick<DwfRunIntrospectionQueries, "listArtifactItems" | "listArtifactRows"> { }
export function supportsArtifactReads(journal: JournalStorePort): journal is ArtifactReadableJournal {
    const candidate = journal as Partial<DwfRunIntrospectionQueries>;
    return (typeof candidate.listArtifactItems === "function" &&
        typeof candidate.listArtifactRows === "function");
}
export function listArtifactItemsFrom(journal: JournalStorePort, runId: string, artifactId: string, page: { afterSequence?: number; limit: number; }): DynamicWorkflowRunArtifactItem[] {
    if (!supportsArtifactReads(journal))
        return [];
    const rows = journal.listArtifactItems(runId, artifactId, { ...(page.afterSequence === undefined ? {} : { afterSequence: page.afterSequence }), limit: page.limit, });
    return rows.map(toArtifactItem);
}
function toArtifactItem(row: DwfArtifactItem): DynamicWorkflowRunArtifactItem {
    return { sequence: row.sequence, siteId: row.siteId, ordinal: row.ordinal, item: row.item, };
}
export function artifactRowId(row: NodeRecord): string | undefined {
    if (typeof row.artifactId === "string" && row.artifactId.length > 0)
        return row.artifactId;
    const record = row.result;
    if (record === null || typeof record !== "object" || Array.isArray(record))
        return undefined;
    const id = (record as Record<string, unknown>).id;
    return typeof id === "string" && id.length > 0 ? id : undefined;
}
