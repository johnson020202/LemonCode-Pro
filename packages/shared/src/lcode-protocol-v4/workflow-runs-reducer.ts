import { WORKFLOW_RUNS_LIMITS, type WorkflowRunActor, type WorkflowRunNode, type WorkflowRunPendingQuestion, type WorkflowRunReport, type WorkflowRunState, type WorkflowRunsState } from "./workflow-runs.js";
import { serializeWorkflowArtifact } from "./workflow-artifact.js";
import { countTaggedReport, upsertBoundedByArtifactId, workflowArtifactSummary } from "./workflow-runs-artifacts.js";
import { reduceConcurrencyChanged, withoutCooldown } from "./workflow-runs-concurrency.js";
import { readRunIdField, readWorkflowRunStopReason } from "./workflow-runs-lineage.js";
import { carryNodeProgress, reduceNodeProgress } from "./workflow-runs-node-progress.js";
import { carryNodeActivity, reduceNodeActivity } from "./workflow-runs-node-activity.js";
import { reduceNodeAdmission } from "./workflow-runs-node-admission.js";
import { upsertBoundedRunNode } from "./workflow-runs-node-window.js";
import { reducePhaseEntered, reduceRunLaunched } from "./workflow-runs-phases.js";
import { reduceRunStarted } from "./workflow-runs-started.js";
import { withDerivedWorkflowActorStatuses } from "./workflow-runs-actor-status.js";
const NODE_EVENT_PHASE: Readonly<Record<string, WorkflowRunNode["phase"]>> = {
    "node-queued": "queued",
    "node-dispatched": "dispatched",
    "node-executing": "executing",
    "node-waiting": "waiting",
    "node-repairing": "repairing",
    "node-nudged": "nudged",
    "node-paused": "paused",
    "node-retried": "queued",
    "node-settled": "settled",
};
export interface WorkflowRunProgressEnvelope {
    runId?: string;
    toolCallId?: string;
    sequence?: number;
    occurredAt?: number;
    eventType?: string;
    payload?: Record<string, unknown>;
    actorSessionId?: string;
}
export function reduceWorkflowRunsState(previous: WorkflowRunsState | undefined, envelope: WorkflowRunProgressEnvelope): WorkflowRunsState | null {
    const runId = envelope.runId;
    if (!runId || typeof envelope.eventType !== "string")
        return null;
    const sequence = typeof envelope.sequence === "number" ? envelope.sequence : 0;
    const payload = isPlainRecord(envelope.payload) ? envelope.payload : {};
    const prior: WorkflowRunsState = previous ?? { revision: 0, runs: [] };
    const existing = prior.runs.find((run) => run.runId === runId);
    if (typeof envelope.sequence === "number" && existing !== undefined &&
        sequence <= existing.lastEventSequence)
        return null;
    const base: WorkflowRunState = existing ?? {
        runId,
        ...(envelope.toolCallId ? { toolCallId: envelope.toolCallId } : {}),
        status: "pending",
        usage: { spentTokens: 0, nodesUsed: 0 },
        actors: [],
        nodes: [],
        lastEventSequence: sequence,
    };
    const next = applyWorkflowRunEvent(base, envelope.eventType, payload, {
        ...(envelope.actorSessionId === undefined ? {} : { actorSessionId: envelope.actorSessionId }),
        ...(envelope.toolCallId === undefined ? {} : { toolCallId: envelope.toolCallId }),
        ...(envelope.occurredAt === undefined ? {} : { occurredAt: envelope.occurredAt }),
        sequence: Math.max(base.lastEventSequence, sequence),
    });
    const sequenceAdvanced = Number.isSafeInteger(base.lastEventSequence) &&
        Number.isSafeInteger(next.lastEventSequence) &&
        next.lastEventSequence > base.lastEventSequence;
    if (existing !== undefined &&
        !sequenceAdvanced &&
        JSON.stringify(existing) === JSON.stringify(next))
        return null;
    const runs = existing
        ? prior.runs.map((run) => (run.runId === runId ? next : run))
        : [...prior.runs, next];
    const bounded = runs.length > WORKFLOW_RUNS_LIMITS.maxRuns
        ? runs.slice(runs.length - WORKFLOW_RUNS_LIMITS.maxRuns)
        : runs;
    return { revision: prior.revision + 1, runs: bounded };
}
function applyWorkflowRunEvent(base: WorkflowRunState, eventType: string, payload: Record<string, unknown>, derived: { actorSessionId?: string; toolCallId?: string; occurredAt?: number; sequence: number; }): WorkflowRunState {
    const run: WorkflowRunState = {
        ...base,
        ...(derived.toolCallId && !base.toolCallId ? { toolCallId: derived.toolCallId } : {}),
        lastEventSequence: derived.sequence,
    };
    switch (eventType) {
        case "run-started":
            return reduceRunStarted(run, payload);
        case "actor-created": {
            const ref = workflowInstanceRef(payload.actor);
            if (!ref)
                return run;
            const name = boundedActorName(nonEmptyString(payload.name));
            const phaseName = boundedPhaseName(nonEmptyString(payload.phaseName));
            const actor: WorkflowRunActor = {
                siteId: ref.siteId,
                ordinal: ref.ordinal,
                ...(name ? { name } : {}),
                ...(derived.actorSessionId ? { sessionId: derived.actorSessionId } : {}),
                ...(phaseName === undefined ? {} : { phaseName }),
                status: "waiting",
            };
            const upserted = upsertBoundedByInstance(run.actors, actor, WORKFLOW_RUNS_LIMITS.maxActors);
            return withDerivedWorkflowActorStatuses({
                ...run,
                actors: upserted.list,
                ...(upserted.truncated || run.truncated ? { truncated: true } : {}),
            });
        }
        case "node-queued":
        case "node-dispatched":
        case "node-executing":
        case "node-waiting":
        case "node-repairing":
        case "node-nudged":
        case "node-paused":
        case "node-retried":
        case "node-settled": {
            const ref = workflowInstanceRef(payload.instance);
            if (!ref)
                return run;
            const phase = NODE_EVENT_PHASE[eventType]!;
            const previousNode = run.nodes.find((node) => node.siteId === ref.siteId && node.ordinal === ref.ordinal);
            const incomingAttempt = readAttempt(payload.instance);
            if ((previousNode?.attempt ?? 1) > incomingAttempt)
                return run;
            if ((eventType === "node-waiting" || eventType === "node-executing") &&
                (previousNode?.phase === "paused" || previousNode?.phase === "settled" ||
                    (previousNode?.attempt ?? 1) !== incomingAttempt ||
                    (run.status !== "running" && run.status !== "pending")))
                return run;
            const actorRef = workflowInstanceRef(payload.actor);
            const kind = payload.kind === "ask" || payload.kind === "world-read" ? payload.kind : previousNode?.kind;
            const phaseName = boundedPhaseName(nonEmptyString(payload.phaseName)) ?? previousNode?.phaseName;
            const node: WorkflowRunNode = {
                siteId: ref.siteId,
                ordinal: ref.ordinal,
                ...(kind === undefined ? {} : { kind }),
                phase,
                ...(incomingAttempt > 1 ? { attempt: incomingAttempt } : {}),
                ...(payload.outcome === "ok" ||
                    payload.outcome === "failed" ||
                    payload.outcome === "cancelled"
                    ? { outcome: payload.outcome }
                    : {}),
                ...(payload.cached === true ? { cached: true } : {}),
                ...(actorRef
                    ? { actorSiteId: actorRef.siteId, actorOrdinal: actorRef.ordinal }
                    : previousNode?.actorSiteId !== undefined
                        ? { actorSiteId: previousNode.actorSiteId, actorOrdinal: previousNode.actorOrdinal }
                        : {}),
                ...(phaseName === undefined ? {} : { phaseName }),
                ...carryNodeProgress(eventType, payload, previousNode),
                ...carryNodeActivity(eventType, payload, previousNode, derived.occurredAt),
            };
            const upsertedNodes = upsertBoundedRunNode(run.nodes, node, WORKFLOW_RUNS_LIMITS.maxNodes);
            const firstDispatch = eventType === "node-dispatched" &&
                (previousNode === undefined || (previousNode.phase === "queued" && incomingAttempt === 1));
            return withDerivedWorkflowActorStatuses({
                ...run,
                ...(firstDispatch ? { usage: { ...run.usage, nodesUsed: run.usage.nodesUsed + 1 } } : {}),
                nodes: upsertedNodes.list,
                ...(upsertedNodes.truncated || run.truncated ? { truncated: true } : {}),
            });
        }
        case "node-admission": {
            const ref = workflowInstanceRef(payload.instance);
            if (!ref)
                return run;
            return reduceNodeAdmission(run, ref, readAttempt(payload.instance), payload, derived.occurredAt);
        }
        case "node-activity": {
            const ref = workflowInstanceRef(payload.instance);
            if (!ref)
                return run;
            return reduceNodeActivity(run, ref, readAttempt(payload.instance), payload.activity);
        }
        case "node-progress": {
            const ref = workflowInstanceRef(payload.instance);
            if (!ref)
                return run;
            const current = run.nodes.find((node) => node.siteId === ref.siteId && node.ordinal === ref.ordinal);
            if ((current?.attempt ?? 1) > readAttempt(payload.instance))
                return run;
            return reduceNodeProgress(run, ref, payload);
        }
        case "report": {
            const ref = workflowInstanceRef(payload.instance);
            if (!ref)
                return run;
            const artifactId = nonEmptyString(payload.artifactId);
            const report: WorkflowRunReport = {
                siteId: ref.siteId,
                ordinal: ref.ordinal,
                preview: workflowReportPreview(payload.item),
                ...(artifactId === undefined ? {} : { artifactId }),
            };
            const existingReports = run.reports ?? [];
            const firstSighting = !existingReports.some((item) => item.siteId === ref.siteId && item.ordinal === ref.ordinal);
            const upserted = upsertBoundedByInstance(existingReports, report, WORKFLOW_RUNS_LIMITS.maxReports);
            const counted = artifactId !== undefined && firstSighting
                ? countTaggedReport(run.artifacts, artifactId)
                : run.artifacts;
            return {
                ...run,
                reports: upserted.list,
                ...(counted === undefined ? {} : { artifacts: counted }),
                ...(upserted.truncated || run.truncated ? { truncated: true } : {}),
            };
        }
        case "artifact-published": {
            const summary = workflowArtifactSummary(payload.artifact);
            if (summary === undefined)
                return run;
            const upserted = upsertBoundedByArtifactId(run.artifacts ?? [], summary, WORKFLOW_RUNS_LIMITS.maxArtifacts);
            return {
                ...run,
                artifacts: upserted.list,
                ...(upserted.truncated || run.truncated ? { truncated: true } : {}),
            };
        }
        case "artifact-failed":
            return run;
        case "usage-updated": {
            if (typeof payload.spentTokens !== "number")
                return run;
            return { ...run, usage: { ...run.usage, spentTokens: payload.spentTokens } };
        }
        case "escalation-raised": {
            const qid = nonEmptyString(payload.qid);
            const question = nonEmptyString(payload.question);
            if (qid === undefined || question === undefined)
                return run;
            const actorRef = workflowInstanceRef(payload.actor);
            const actorName = boundedActorName(nonEmptyString(payload.actorName));
            const context = nonEmptyString(payload.context);
            const askedAt = typeof payload.askedAt === "number" && Number.isFinite(payload.askedAt)
                ? payload.askedAt
                : undefined;
            const pending: WorkflowRunPendingQuestion = {
                qid,
                ...(actorRef ? { actorSiteId: actorRef.siteId, actorOrdinal: actorRef.ordinal } : {}),
                ...(actorName === undefined ? {} : { actorName }),
                question: boundedQuestionText(question),
                ...(context === undefined ? {} : { context: boundedQuestionText(context) }),
                ...(askedAt === undefined ? {} : { askedAt }),
            };
            const upserted = upsertBoundedByQid(run.pendingQuestions ?? [], pending, WORKFLOW_RUNS_LIMITS.maxPendingQuestions);
            return {
                ...run,
                pendingQuestions: upserted.list,
                ...(upserted.truncated || run.truncated ? { truncated: true } : {}),
            };
        }
        case "escalation-resolved": {
            const qid = nonEmptyString(payload.qid);
            if (qid === undefined)
                return run;
            return withoutPendingQuestions(run, (pending) => pending.qid !== qid);
        }
        case "concurrency-changed":
            return reduceConcurrencyChanged(run, payload);
        case "phase-entered":
            return reducePhaseEntered(run, payload);
        case "run-launched":
            return reduceRunLaunched(run, payload);
        case "run-settled": {
            const status = payload.status;
            const error = isPlainRecord(payload.error) ? payload.error : undefined;
            const message = typeof error?.message === "string" ? error.message : undefined;
            const cleared = withoutCooldown(withoutPendingQuestions(run, () => false));
            const carriedStopReason = status === "stopped" ? readWorkflowRunStopReason(payload.stopReason) : undefined;
            const supersededBy = carriedStopReason === "superseded" ? readRunIdField(payload.supersededBy) : undefined;
            const terminal = status === "completed" || status === "errored" || status === "stopped";
            const settledMessage = terminal
                ? message
                : (message ?? `run settled with an unrecognized status: ${String(status)}`);
            return withDerivedWorkflowActorStatuses({
                ...cleared,
                status: terminal ? status : "errored",
                ...(carriedStopReason === undefined ? {} : { stopReason: carriedStopReason }),
                ...(supersededBy === undefined ? {} : { supersededBy }),
                ...(settledMessage === undefined
                    ? {}
                    : { error: settledMessage.slice(0, WORKFLOW_RUNS_LIMITS.maxErrorLength) }),
                ...(payload.resumable === true ? { resumable: true as const } : {}),
            });
        }
        default:
            return run;
    }
}
function workflowInstanceRef(value: unknown): { siteId: string; ordinal: number; } | null {
    if (!isPlainRecord(value))
        return null;
    const siteId = nonEmptyString(value.siteId);
    const ordinal = value.ordinal;
    if (siteId === undefined || typeof ordinal !== "number")
        return null;
    return { siteId, ordinal };
}
function upsertBoundedByInstance<T extends { siteId: string; ordinal: number; }>(list: readonly T[], entry: T, limit: number): { list: T[]; truncated: boolean; } {
    const index = list.findIndex((item) => item.siteId === entry.siteId && item.ordinal === entry.ordinal);
    if (index >= 0) {
        const next = [...list];
        next[index] = entry;
        return { list: next, truncated: false };
    }
    if (list.length >= limit)
        return { list: [...list], truncated: true };
    return { list: [...list, entry], truncated: false };
}
function upsertBoundedByQid(list: readonly WorkflowRunPendingQuestion[], entry: WorkflowRunPendingQuestion, limit: number): { list: WorkflowRunPendingQuestion[]; truncated: boolean; } {
    const index = list.findIndex((item) => item.qid === entry.qid);
    if (index >= 0) {
        const next = [...list];
        next[index] = entry;
        return { list: next, truncated: false };
    }
    if (list.length >= limit)
        return { list: [...list], truncated: true };
    return { list: [...list, entry], truncated: false };
}
function withoutPendingQuestions(run: WorkflowRunState, keep: (pending: WorkflowRunPendingQuestion) => boolean): WorkflowRunState {
    const current = run.pendingQuestions;
    if (current === undefined)
        return run;
    const remaining = current.filter(keep);
    if (remaining.length === current.length)
        return run;
    if (remaining.length > 0)
        return { ...run, pendingQuestions: remaining };
    const { pendingQuestions: _emptied, ...withoutKey } = run;
    return withoutKey;
}
function boundedQuestionText(text: string): string {
    const limit = WORKFLOW_RUNS_LIMITS.maxQuestionLength;
    return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}
function workflowReportPreview(item: unknown): string {
    const text = serializeWorkflowArtifact(item) ?? "";
    const limit = WORKFLOW_RUNS_LIMITS.maxReportPreviewLength;
    return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}
function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function readAttempt(instance: unknown): number {
    if (!isPlainRecord(instance))
        return 1;
    const attempt = instance.attempt;
    return typeof attempt === "number" && Number.isSafeInteger(attempt) && attempt > 0 ? attempt : 1;
}
function nonEmptyString(value: unknown): string | undefined {
    return typeof value === "string" && value.length > 0 ? value : undefined;
}
function boundedActorName(name: string | undefined): string | undefined {
    return name === undefined ? undefined : name.slice(0, WORKFLOW_RUNS_LIMITS.maxActorNameLength);
}
function boundedPhaseName(name: string | undefined): string | undefined {
    return name === undefined ? undefined : name.slice(0, WORKFLOW_RUNS_LIMITS.maxPhaseNameLength);
}
