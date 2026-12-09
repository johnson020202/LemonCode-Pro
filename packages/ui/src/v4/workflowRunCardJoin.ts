import type { ConversationRow, WorkflowRunState } from "@lcode/shared/lcode-protocol-v4";
import type { WorkflowCausalityGraphData } from "@/components/workflow-graph/types.js";
import type { WorkflowRunCardSummary } from "@/ToolCallBlocks/shared.js";
export function workflowRunStepCounts(run: WorkflowRunState): { nodesSettled: number; nodesTotal: number; } {
    let nodesSettled = 0;
    for (const node of run.nodes) {
        if (node.phase === "settled")
            nodesSettled += 1;
    }
    return { nodesSettled, nodesTotal: run.nodes.length };
}
export function buildWorkflowRunByToolCallId(runs: readonly WorkflowRunState[] | undefined): ReadonlyMap<string, WorkflowRunCardSummary> {
    const byToolCallId = new Map<string, WorkflowRunCardSummary>();
    for (const run of runs ?? []) {
        if (!run.toolCallId)
            continue;
        const { nodesSettled, nodesTotal } = workflowRunStepCounts(run);
        byToolCallId.set(run.toolCallId, {
            runId: run.runId,
            status: run.status,
            ...(run.stopReason === undefined ? {} : { stopReason: run.stopReason }),
            nodesSettled,
            nodesTotal,
            agents: run.actors.length,
            run,
            ...(run.resumable === true ? { resumable: true as const } : {}),
        });
    }
    return byToolCallId;
}
export function buildWorkflowRunByRunId(runs: readonly WorkflowRunState[] | undefined): ReadonlyMap<string, WorkflowRunCardSummary> {
    const byRunId = new Map<string, WorkflowRunCardSummary>();
    for (const run of runs ?? []) {
        const { nodesSettled, nodesTotal } = workflowRunStepCounts(run);
        byRunId.set(run.runId, {
            runId: run.runId,
            status: run.status,
            ...(run.stopReason === undefined ? {} : { stopReason: run.stopReason }),
            nodesSettled,
            nodesTotal,
            agents: run.actors.length,
            run,
            ...(run.resumable === true ? { resumable: true as const } : {}),
            ...(run.toolCallId ? { toolCallId: run.toolCallId } : {}),
        });
    }
    return byRunId;
}
export function resolveWorkflowRunOpenToolCallId(rowToolCallId: string, workflowRun: WorkflowRunCardSummary | undefined): string {
    return workflowRun?.toolCallId ?? rowToolCallId;
}
export function buildWorkflowRunPendingQuestionsByRunId(runs: readonly WorkflowRunState[] | undefined): ReadonlyMap<string, ReadonlySet<string>> {
    const byRunId = new Map<string, ReadonlySet<string>>();
    for (const run of runs ?? []) {
        byRunId.set(run.runId, new Set((run.pendingQuestions ?? []).map((question) => question.qid)));
    }
    return byRunId;
}
function workflowGraphOfRow(row: ConversationRow): { toolCallId: string; graph: WorkflowCausalityGraphData; } | undefined {
    if (row.kind === "toolCall") {
        const display = row.display;
        if (display?.kind !== "create_workflow")
            return undefined;
        const graph = display.causalityGraph;
        return graph !== undefined && graph.steps.length > 0
            ? { toolCallId: row.toolCallId, graph }
            : undefined;
    }
    if (row.kind === "turnHeader" || row.kind === "userInput") {
        const launch = row.workflowLaunch;
        const display = launch?.display;
        if (launch === undefined || display?.kind !== "create_workflow")
            return undefined;
        const graph = display.causalityGraph;
        return graph !== undefined && graph.steps.length > 0
            ? { toolCallId: launch.toolCallId, graph }
            : undefined;
    }
    return undefined;
}
export function buildWorkflowGraphByToolCallId(rows: readonly ConversationRow[] | undefined): ReadonlyMap<string, WorkflowCausalityGraphData> {
    const byToolCallId = new Map<string, WorkflowCausalityGraphData>();
    for (const row of rows ?? []) {
        const found = workflowGraphOfRow(row);
        if (found !== undefined && !byToolCallId.has(found.toolCallId)) {
            byToolCallId.set(found.toolCallId, found.graph);
        }
    }
    return byToolCallId;
}
const WORKFLOW_SETTINGS_TOOL_CALL_PREFIX = "settings-";
export function resolveWorkflowRunGraph(graphs: ReadonlyMap<string, WorkflowCausalityGraphData>, toolCallId: string, runs: readonly WorkflowRunState[] | undefined): WorkflowCausalityGraphData | undefined {
    const visited = new Set<string>();
    let current: string | undefined = toolCallId;
    while (current !== undefined && !visited.has(current)) {
        visited.add(current);
        const graph = graphs.get(current);
        if (graph !== undefined)
            return graph;
        if (!current.startsWith(WORKFLOW_SETTINGS_TOOL_CALL_PREFIX))
            return undefined;
        const settingsToolCallId: string = current;
        const run: WorkflowRunState | undefined = runs?.find((candidate) => candidate.toolCallId === settingsToolCallId);
        const predecessorId: string | undefined = run?.resumedFrom;
        current =
            predecessorId === undefined
                ? undefined
                : runs?.find((candidate) => candidate.runId === predecessorId)?.toolCallId;
    }
    return undefined;
}
