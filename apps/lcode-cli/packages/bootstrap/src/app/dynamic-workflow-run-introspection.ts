import type { DynamicWorkflowRunDetail, DynamicWorkflowRunLifecycleStatus, DynamicWorkflowRunListItem, DynamicWorkflowRunListQuery, DynamicWorkflowRunListResult, DynamicWorkflowRunPendingQuestion, DynamicWorkflowRunPort } from "@lcode/contracts";
import type { JournalStorePort } from "@lcode/dynamic-workflow";
import { reduceWorkflowRunsState, type WorkflowRunsState } from "@lcode/shared/lcode-protocol-v4";
import type { DynamicWorkflowIntrospectableJournal } from "./dynamic-workflow-run-journal.js";
import { readRunScriptPath, readRunSubagentModel } from "./dynamic-workflow-run-launch-anchor.js";
import { artifactsOf, journalRunSummary, registryRunSummary, runConcurrencyField, runScriptPathField, runSubagentModelField, terminalErrorField, terminalResultField, toLogTailEntry, TERMINAL_RUN_STATUSES, type RunRegistryEntry } from "./dynamic-workflow-run-observation.js";
import { replayRunProgressFromEvents } from "./dynamic-workflow-run-replay.js";
import { buildWorkflowRunRoster } from "./dynamic-workflow-run-roster.js";
import type { WorkflowEscalationRegistry } from "./workflow-escalation-registry.js";
const DEFAULT_LOG_TAIL_LIMIT = 20;
interface DynamicWorkflowRunIntrospectionContext {
    introspection: DynamicWorkflowIntrospectableJournal;
    journal: JournalStorePort;
    parentSessionId: string;
    runs: ReadonlyMap<string, RunRegistryEntry>;
    escalations: WorkflowEscalationRegistry;
    concurrencyCeiling: () => number;
}
export function createRunIntrospectionMethods(ctx: DynamicWorkflowRunIntrospectionContext): Required<Pick<DynamicWorkflowRunPort, "listRuns" | "getRunDetail">> {
    const { introspection, journal, parentSessionId, runs, escalations, concurrencyCeiling } = ctx;
    return {
        async listRuns(query: DynamicWorkflowRunListQuery): Promise<DynamicWorkflowRunListResult> {
            const limit = Math.max(0, query.limit);
            const rows = introspection.listRuns({
                cwd: query.cwd,
                limit: limit + 1,
                ...(query.statuses === undefined ? {} : { statuses: query.statuses }),
            });
            const journalItems = rows.map((row) => ({ ...journalRunSummary(row, runs.get(row.runId), parentSessionId), spentTokens: row.spentTokens, }));
            const listed = new Set(rows.map((row) => row.runId));
            const gapItems: DynamicWorkflowRunListItem[] = [];
            for (const [runId, entry] of runs) {
                if (listed.has(runId) || entry.cwd !== query.cwd)
                    continue;
                if (journal.getRun(runId) !== undefined)
                    continue;
                const summary = registryRunSummary(runId, entry);
                if (query.statuses !== undefined && !query.statuses.includes(summary.status))
                    continue;
                gapItems.push({ ...summary, spentTokens: entry.inheritedTokens ?? 0 });
            }
            gapItems.sort((left, right) => right.createdAt - left.createdAt);
            const merged = [...gapItems, ...journalItems];
            const truncated = merged.length > limit;
            return { runs: truncated ? merged.slice(0, limit) : merged, ...(truncated ? { truncated: true } : {}), };
        },
        async getRunDetail(runId: string): Promise<DynamicWorkflowRunDetail | undefined> {
            const row = introspection.getRunRow(runId);
            const entry = runs.get(runId);
            if (row === undefined) {
                if (entry === undefined)
                    return undefined;
                const gapSummary = registryRunSummary(runId, entry);
                const gapRoster = buildWorkflowRunRoster({
                    run: undefined,
                    events: [],
                    nodes: [],
                    actors: [],
                    status: gapSummary.status,
                    pendingQuestions: escalations.pendingFor(runId),
                    now: Date.now(),
                });
                return {
                    ...gapSummary,
                    ...runConcurrencyField(entry.maxConcurrency, concurrencyCeiling()),
                    ...runSubagentModelField(entry.subagentModel),
                    ...runScriptPathField(entry.scriptPath),
                    usage: {
                        spentTokens: entry.inheritedTokens ?? 0,
                        nodesObserved: 0,
                        nodesRunning: 0,
                        nodesCompleted: 0,
                        nodesFailed: 0,
                    },
                    actors: [],
                    logTail: [],
                    ...gapRoster,
                    ...terminalResultField(gapSummary.status, entry),
                    ...terminalErrorField(gapSummary.status, entry),
                    ...pendingQuestionsField(escalations, runId),
                    ...artifactsOf(runId, journal),
                };
            }
            const summary = journalRunSummary(row, entry, parentSessionId);
            const counts = introspection.countNodesByStatus(runId);
            const stored = journal.listEvents(runId, {});
            const pendingQuestions = pendingQuestionsOf(escalations, runId, summary.status, entry);
            return {
                ...summary,
                ...runConcurrencyField(row.caps.maxConcurrency, concurrencyCeiling()),
                ...runSubagentModelField(entry === undefined ? readRunSubagentModel(journal, runId) : entry.subagentModel),
                ...runScriptPathField(entry === undefined ? readRunScriptPath(journal, runId) : entry.scriptPath),
                usage: {
                    spentTokens: row.spentTokens,
                    nodesObserved: counts.running + counts.completed + counts.failed,
                    nodesRunning: counts.running,
                    nodesCompleted: counts.completed,
                    nodesFailed: counts.failed,
                },
                actors: journal.listActors(runId).map((actor) => ({
                    siteId: actor.siteId,
                    ordinal: actor.ordinal,
                    ...(actor.name === undefined ? {} : { name: actor.name }),
                })),
                logTail: introspection
                    .listRecentLogEvents(runId, DEFAULT_LOG_TAIL_LIMIT)
                    .map(toLogTailEntry),
                ...buildWorkflowRunRoster({
                    run: reduceRunState(row, stored, concurrencyCeiling()),
                    events: stored,
                    nodes: journal.listNodes(runId),
                    actors: journal.listActors(runId),
                    status: summary.status,
                    ...(pendingQuestions === undefined ? {} : { pendingQuestions }),
                    now: Date.now(),
                }),
                ...terminalResultField(summary.status, entry, row),
                ...terminalErrorField(summary.status, entry, row),
                ...(pendingQuestions === undefined || pendingQuestions.length === 0
                    ? {}
                    : { pendingQuestions }),
                ...artifactsOf(runId, journal),
            };
        },
    };
}
function pendingQuestionsField(escalations: WorkflowEscalationRegistry, runId: string): Pick<DynamicWorkflowRunDetail, "pendingQuestions"> {
    const pendingQuestions = escalations.pendingFor(runId);
    return pendingQuestions.length === 0 ? {} : { pendingQuestions };
}
function pendingQuestionsOf(escalations: WorkflowEscalationRegistry, runId: string, status: DynamicWorkflowRunLifecycleStatus, entry: RunRegistryEntry | undefined): readonly DynamicWorkflowRunPendingQuestion[] | undefined {
    const known = entry !== undefined || TERMINAL_RUN_STATUSES.has(status);
    return known ? escalations.pendingFor(runId) : undefined;
}
function reduceRunState(row: Parameters<typeof replayRunProgressFromEvents>[0], stored: Parameters<typeof replayRunProgressFromEvents>[1], concurrencyCeiling: number): WorkflowRunsState["runs"][number] | undefined {
    let state: WorkflowRunsState | undefined;
    for (const payload of replayRunProgressFromEvents(row, stored, concurrencyCeiling)) {
        state = reduceWorkflowRunsState(state, payload) ?? state;
    }
    return state?.runs.find((run) => run.runId === row.runId);
}
