import type { DynamicWorkflowRunPendingQuestion, DynamicWorkflowRunSubagentAsk, DynamicWorkflowRunSubagentState, DynamicWorkflowRunSubagentView } from "@lcode/contracts";
import type { ActorRecord, NodeRecord } from "@lcode/dynamic-workflow";
import type { WorkflowRunNode, WorkflowRunState } from "@lcode/shared/lcode-protocol-v4";
import { instanceKey, laterOf, type RosterEventIndex, type RosterNodeTrace } from "./dynamic-workflow-run-roster-events.js";
export const NODE_ROW_RUNNING = "running";
function asksOf(nodes: readonly NodeRecord[], actor: Pick<ActorRecord, "siteId" | "ordinal">): NodeRecord[] {
    return nodes
        .filter((node) => node.actorSiteId === actor.siteId && node.actorOrdinal === actor.ordinal)
        .sort((left, right) => (left.actorSeq ?? 0) - (right.actorSeq ?? 0));
}
export function buildSubagentViews(input: {
    actors: readonly ActorRecord[];
    nodes: readonly NodeRecord[];
    run: WorkflowRunState | undefined;
    index: RosterEventIndex;
    terminal: boolean;
    pendingQuestions?: readonly DynamicWorkflowRunPendingQuestion[];
}): DynamicWorkflowRunSubagentView[] {
    const { actors, nodes, run, index, terminal, pendingQuestions } = input;
    const reduced = new Map<string, WorkflowRunNode>();
    for (const node of run?.nodes ?? [])
        reduced.set(instanceKey(node.siteId, node.ordinal), node);
    return actors.map((actor) => {
        const asks = asksOf(nodes, actor);
        const settled = asks.filter((ask) => ask.status !== NODE_ROW_RUNNING);
        const runningAsk = asks.find((ask) => ask.status === NODE_ROW_RUNNING);
        const currentNode = runningAsk === undefined
            ? undefined
            : reduced.get(instanceKey(runningAsk.siteId, runningAsk.ordinal));
        const trace = runningAsk === undefined
            ? undefined
            : index.nodes.get(instanceKey(runningAsk.siteId, runningAsk.ordinal));
        const wait = currentNode?.phase === "waiting" ? (currentNode.wait ?? trace?.wait) : undefined;
        const parkedOn = pendingQuestions?.find((question) => question.actor === instanceKey(actor.siteId, actor.ordinal))?.qid;
        const lastAskFailed = settled.at(-1)?.status === "failed";
        return {
            siteId: actor.siteId,
            ordinal: actor.ordinal,
            ...(actor.name === undefined ? {} : { name: actor.name }),
            state: subagentStateOf({
                terminal,
                running: runningAsk !== undefined,
                phase: currentNode?.phase,
                parked: parkedOn !== undefined,
                lastAskFailed,
            }),
            ...phaseNameField({ actor, runningAsk, settled, reduced, run }),
            ...(runningAsk === undefined ? {} : { currentAsk: currentAskOf(runningAsk, reduced, trace) }),
            ...(wait === undefined
                ? {}
                : {
                    wait: {
                        ...wait,
                        ...(trace?.wait?.retryAfterMs === undefined
                            ? {}
                            : { retryAfterMs: trace.wait.retryAfterMs }),
                    },
                }),
            ...(parkedOn === undefined ? {} : { parkedOn }),
            stepsSettled: settled.length,
            stepsFailed: settled.filter((ask) => ask.status === "failed").length,
            tokens: settled.reduce((total, ask) => total + (ask.stats?.tokens ?? 0), 0),
            ...lastProgressField(asks, index),
            ...lastDeliveryField(asks, index),
        };
    });
}
function subagentStateOf(input: { terminal: boolean; running: boolean; phase: WorkflowRunNode["phase"] | undefined; parked: boolean; lastAskFailed: boolean; }): DynamicWorkflowRunSubagentState {
    const { terminal, running, phase, parked, lastAskFailed } = input;
    if (terminal) {
        if (running)
            return "unfinished";
        return lastAskFailed ? "failed" : "done";
    }
    if (parked)
        return "parked";
    if (running) {
        return phase === "executing" || phase === "repairing" || phase === "nudged"
            ? "executing"
            : "waiting";
    }
    return lastAskFailed ? "failed" : "idle";
}
function currentAskOf(ask: NodeRecord, reduced: ReadonlyMap<string, WorkflowRunNode>, trace: RosterNodeTrace | undefined): DynamicWorkflowRunSubagentAsk {
    const node = reduced.get(instanceKey(ask.siteId, ask.ordinal));
    const lastTool = node?.lastTool;
    return {
        siteId: ask.siteId,
        ordinal: ask.ordinal,
        ...(ask.actorSeq === undefined ? {} : { actorSeq: ask.actorSeq }),
        ...(node?.instructionsHead === undefined ? {} : { instructionsHead: node.instructionsHead }),
        ...(trace?.dispatchedAt === undefined ? {} : { startedAt: trace.dispatchedAt }),
        ...(node?.turn === undefined ? {} : { turn: node.turn }),
        ...(node?.toolCalls === undefined ? {} : { toolCalls: node.toolCalls }),
        ...(node?.activity === undefined ? {} : { activity: node.activity }),
        ...(node?.phase === undefined ? {} : { phase: node.phase }),
        ...(node?.queue === undefined ? {} : { queue: node.queue }),
        ...(lastTool === undefined
            ? {}
            : {
                lastTool: {
                    name: lastTool.name,
                    ...(lastTool.target === undefined ? {} : { target: lastTool.target }),
                    ...(trace?.lastToolAt === undefined ? {} : { at: trace.lastToolAt }),
                },
            }),
    };
}
function phaseNameField(input: {
    actor: Pick<ActorRecord, "siteId" | "ordinal">;
    runningAsk: NodeRecord | undefined;
    settled: readonly NodeRecord[];
    reduced: ReadonlyMap<string, WorkflowRunNode>;
    run: WorkflowRunState | undefined;
}): Pick<DynamicWorkflowRunSubagentView, "phaseName"> {
    const { actor, runningAsk, settled, reduced, run } = input;
    const candidates = [runningAsk, settled.at(-1)];
    for (const ask of candidates) {
        if (ask === undefined)
            continue;
        const phaseName = reduced.get(instanceKey(ask.siteId, ask.ordinal))?.phaseName;
        if (phaseName !== undefined)
            return { phaseName };
    }
    const born = run?.actors.find((entry) => entry.siteId === actor.siteId && entry.ordinal === actor.ordinal)?.phaseName;
    return born === undefined ? {} : { phaseName: born };
}
function lastDeliveryField(asks: readonly NodeRecord[], index: RosterEventIndex): Pick<DynamicWorkflowRunSubagentView, "lastDeliveredAt"> {
    let latest: number | undefined;
    for (const ask of asks) {
        latest = laterOf(latest, index.nodes.get(instanceKey(ask.siteId, ask.ordinal))?.lastDeliveredAt);
    }
    return latest === undefined ? {} : { lastDeliveredAt: latest };
}
function lastProgressField(asks: readonly NodeRecord[], index: RosterEventIndex): Pick<DynamicWorkflowRunSubagentView, "lastProgressAt"> {
    let latest: number | undefined;
    for (const ask of asks) {
        latest = laterOf(latest, index.nodes.get(instanceKey(ask.siteId, ask.ordinal))?.lastActivityAt);
    }
    return latest === undefined ? {} : { lastProgressAt: latest };
}
