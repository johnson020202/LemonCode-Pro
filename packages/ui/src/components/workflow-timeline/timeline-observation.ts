import type { WorkflowRunState } from "@lcode/shared/lcode-protocol-v4";
import { phaseNameMatches } from "@/components/workflow-graph/phase-name.js";
import { workflowRunNodeIndex } from "@/components/workflow-graph/run-node-index.js";
import type { WorkflowCausalityGraphData } from "@/components/workflow-graph/types.js";
type PhaseEntry = NonNullable<WorkflowRunState["phases"]>[number];
export function phaseEntryFor(run: WorkflowRunState | undefined, name: string | undefined): PhaseEntry | undefined {
    const entries = run?.phases;
    if (entries === undefined || name === undefined)
        return undefined;
    return (entries.find((entry) => entry.name === name) ??
        entries.find((entry) => phaseNameMatches(name, entry.name)));
}
export function isCurrentPhase(run: WorkflowRunState | undefined, name: string | undefined): boolean {
    return phaseNameMatches(name, run?.currentPhase);
}
export function siteIdsOf(steps: readonly WorkflowCausalityGraphData["steps"][number][]): Set<string> {
    return new Set(steps.map((step) => step.source ?? step.id));
}
export function nodesBySiteOf(run: WorkflowRunState | undefined): ReadonlyMap<string, readonly WorkflowRunState["nodes"][number][]> {
    return workflowRunNodeIndex(run?.nodes).bySite;
}
export function observePhase(nodesBySite: ReadonlyMap<string, readonly WorkflowRunState["nodes"][number][]>, siteIds: ReadonlySet<string>, entry: PhaseEntry | undefined, belongs: (node: WorkflowRunState["nodes"][number]) => boolean): { visited: boolean; rounds: number; settled: number; observed: number; entered: boolean; } {
    const result = { entered: false, observed: 0, rounds: 0, settled: 0, visited: false };
    for (const siteId of siteIds) {
        for (const node of nodesBySite.get(siteId) ?? []) {
            if (!belongs(node))
                continue;
            result.visited = true;
            result.observed += 1;
            if (node.ordinal > result.rounds)
                result.rounds = node.ordinal;
            if (node.phase === "settled")
                result.settled += 1;
        }
    }
    if (entry !== undefined) {
        result.entered = true;
        result.visited = true;
        if (entry.rounds > result.rounds)
            result.rounds = entry.rounds;
    }
    return result;
}
