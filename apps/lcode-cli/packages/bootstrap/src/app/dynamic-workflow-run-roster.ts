import type { DynamicWorkflowRunHealth, DynamicWorkflowRunLifecycleStatus, DynamicWorkflowRunPendingQuestion, DynamicWorkflowRunPhaseView, DynamicWorkflowRunSubagentView } from "@lcode/contracts";
import type { ActorRecord, NodeRecord, StoredEvent } from "@lcode/dynamic-workflow";
import type { WorkflowRunState } from "@lcode/shared/lcode-protocol-v4";
import { TERMINAL_RUN_STATUSES } from "./dynamic-workflow-run-observation.js";
import { indexRosterEvents, instanceKey, type RosterEventIndex } from "./dynamic-workflow-run-roster-events.js";
import { buildPhaseViews } from "./dynamic-workflow-run-roster-phases.js";
import { buildSubagentViews, NODE_ROW_RUNNING } from "./dynamic-workflow-run-roster-subagents.js";
const ASK_NODE_KIND = "ask";
interface WorkflowRunRosterInput {
    run: WorkflowRunState | undefined;
    events: readonly StoredEvent[];
    nodes: readonly NodeRecord[];
    actors: readonly ActorRecord[];
    status: DynamicWorkflowRunLifecycleStatus;
    pendingQuestions?: readonly DynamicWorkflowRunPendingQuestion[];
    now: number;
}
interface WorkflowRunRoster {
    phases?: DynamicWorkflowRunPhaseView[];
    subagents: DynamicWorkflowRunSubagentView[];
    health: DynamicWorkflowRunHealth;
}
export function buildWorkflowRunRoster(input: WorkflowRunRosterInput): WorkflowRunRoster {
    const { run, events, nodes, actors, status, pendingQuestions, now } = input;
    const terminal = TERMINAL_RUN_STATUSES.has(status);
    const index = indexRosterEvents(events, now);
    const phases = buildPhaseViews({ run, index, terminal });
    return {
        ...(phases === undefined ? {} : { phases }),
        subagents: buildSubagentViews({
            actors,
            nodes,
            run,
            index,
            terminal,
            ...(pendingQuestions === undefined ? {} : { pendingQuestions }),
        }),
        health: buildHealth({ run, nodes, index, terminal, pendingQuestions }),
    };
}
function buildHealth(input: {
    run: WorkflowRunState | undefined;
    nodes: readonly NodeRecord[];
    index: RosterEventIndex;
    terminal: boolean;
    pendingQuestions?: readonly DynamicWorkflowRunPendingQuestion[];
}): DynamicWorkflowRunHealth {
    const { run, nodes, index, terminal, pendingQuestions } = input;
    const leftoverRunning = terminal
        ? nodes.filter((node) => node.status === NODE_ROW_RUNNING).length
        : 0;
    return {
        ...(index.lastProgressAt === undefined ? {} : { lastProgressAt: index.lastProgressAt }),
        ...(index.stalledSince === undefined ? {} : { stalledSince: index.stalledSince }),
        ...concurrencyField(run, index),
        consecutiveFailures: countTrailingFailures(nodes, index),
        cachedSteps: index.settlements.filter((settlement) => settlement.cached).length,
        ...(leftoverRunning === 0 ? {} : { leftoverRunning }),
        pendingQuestionsKnown: pendingQuestions !== undefined,
    };
}
function concurrencyField(run: WorkflowRunState | undefined, index: RosterEventIndex): Pick<DynamicWorkflowRunHealth, "concurrency"> {
    const concurrency = run?.concurrency;
    if (concurrency === undefined)
        return {};
    const cap = concurrency.limit ?? concurrency.ceiling;
    const effective = Math.min(concurrency.cap, cap);
    if (effective >= cap)
        return {};
    return {
        concurrency: {
            effective,
            cap,
            ...(index.concurrencyReason === undefined ? {} : { reason: index.concurrencyReason }),
            ...(index.concurrencySince === undefined ? {} : { since: index.concurrencySince }),
        },
    };
}
function countTrailingFailures(nodes: readonly NodeRecord[], index: RosterEventIndex): number {
    const askKeys = new Set(nodes
        .filter((node) => node.kind === ASK_NODE_KIND)
        .map((node) => instanceKey(node.siteId, node.ordinal)));
    let failures = 0;
    for (let position = index.settlements.length - 1; position >= 0; position -= 1) {
        const settlement = index.settlements[position]!;
        if (!askKeys.has(settlement.key))
            continue;
        if (settlement.outcome !== "failed")
            break;
        failures += 1;
    }
    return failures;
}
