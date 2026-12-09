import { reduceRunStartedConcurrency } from "./workflow-runs-concurrency.js";
import { modelSelectionSchema } from "../model-selection.js";
import { readRunIdField } from "./workflow-runs-lineage.js";
import { WORKFLOW_RUNS_LIMITS, type WorkflowRunState } from "./workflow-runs.js";
function readSubagentModel(value: unknown): string | undefined {
    if (typeof value !== "string")
        return undefined;
    const text = value.trim();
    return text.length > 0 && text.length <= WORKFLOW_RUNS_LIMITS.maxSubagentModelLength
        ? text
        : undefined;
}
export function reduceRunStarted(run: WorkflowRunState, payload: Record<string, unknown>): WorkflowRunState {
    const { error: staleError, resultPreview: staleResultPreview, pendingQuestions: staleQuestions, resumable: staleResumable, stopReason: staleStopReason, ...rebased } = run;
    void [staleError, staleResultPreview, staleQuestions, staleResumable, staleStopReason];
    const resumedFrom = readRunIdField(payload.resumedFrom) ?? rebased.resumedFrom;
    const subagentModel = readSubagentModel(payload.subagentModel) ?? rebased.subagentModel;
    const parsedSelection = modelSelectionSchema.safeParse(payload.subagentSelection);
    const subagentSelection = parsedSelection.success
        ? parsedSelection.data
        : rebased.subagentSelection;
    const parsedSession = modelSelectionSchema.safeParse(payload.sessionSelection);
    const sessionSelection = parsedSession.success ? parsedSession.data : rebased.sessionSelection;
    return reduceRunStartedConcurrency({
        ...rebased,
        ...(resumedFrom === undefined ? {} : { resumedFrom }),
        ...(subagentModel === undefined ? {} : { subagentModel }),
        ...(subagentSelection === undefined ? {} : { subagentSelection }),
        ...(sessionSelection === undefined ? {} : { sessionSelection }),
        status: "running",
        usage: { spentTokens: 0, nodesUsed: 0 },
    }, payload);
}
