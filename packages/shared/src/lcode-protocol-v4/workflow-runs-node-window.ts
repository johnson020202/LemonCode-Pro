import type { WorkflowRunNode } from "./workflow-runs.js";
export function upsertBoundedRunNode(nodes: readonly WorkflowRunNode[], incoming: WorkflowRunNode, limit: number): { list: WorkflowRunNode[]; truncated: boolean; } {
    const existing = nodes.findIndex((node) => node.siteId === incoming.siteId && node.ordinal === incoming.ordinal);
    if (existing >= 0) {
        const list = [...nodes];
        list[existing] = incoming;
        return { list, truncated: false };
    }
    if (nodes.length < limit)
        return { list: [...nodes, incoming], truncated: false };
    const finished = nodes.findIndex((node) => node.phase === "settled");
    if (finished < 0)
        return { list: [...nodes], truncated: true };
    return { list: [...nodes.slice(0, finished), ...nodes.slice(finished + 1), incoming], truncated: true, };
}
