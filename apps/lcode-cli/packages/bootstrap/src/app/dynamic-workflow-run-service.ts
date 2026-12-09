import type { DwfRunSessionListItem } from "@lcode/adapters/storage";
import { verifyWorkflowImageRefs } from "./workflow-image-refs.js";
import type { DynamicWorkflowRunEvent, DynamicWorkflowRunArtifact, DynamicWorkflowRunArtifactBytes, DynamicWorkflowRunArtifactItem, DynamicWorkflowRunArtifactItemPage, DynamicWorkflowRunWorkspaceNode, DynamicWorkflowRunWorkspaceNodeResult, DynamicWorkflowRunWorkspaceNodeResultQuery, DynamicWorkflowRunEventPage, DynamicWorkflowResolveQuestionResult, DynamicWorkflowRunPort, DynamicWorkflowRunProgressPayload, DynamicWorkflowRunResumeResult, DynamicWorkflowRunSessionSummary, DynamicWorkflowRunSnapshot, DynamicWorkflowRunAmendRequest, DynamicWorkflowRunAmendResult, DynamicWorkflowRunCancelInitiator, DynamicWorkflowAskControlRequest, DynamicWorkflowAskControlResult, DynamicWorkflowAskRevisionRequest, DynamicWorkflowAskRevisionResult, DynamicWorkflowRunSubmitRequest, DynamicWorkflowRunSubmitResult } from "@lcode/contracts";
import { WORKFLOW_RUNS_LIMITS } from "@lcode/shared/lcode-protocol-v4";
import type { Caps } from "@lcode/dynamic-workflow";
import { toProtocolEvent } from "./dynamic-workflow-run-launch.js";
import { readWorkflowArtifactBytes } from "./dynamic-workflow-run-artifact-read.js";
import { reviseDynamicWorkflowAsk, workflowRevisionRunId } from "./dynamic-workflow-run-revision.js";
import { replayRunProgress } from "./dynamic-workflow-run-replay.js";
import { listArtifactItemsFrom } from "./dynamic-workflow-run-artifact-queries.js";
import { supportsRunEnumeration, supportsRunIntrospection } from "./dynamic-workflow-run-journal.js";
import { createRunIntrospectionMethods } from "./dynamic-workflow-run-introspection.js";
import { reconcileOrphanRuns } from "./dynamic-workflow-run-reconcile.js";
import { resumeDynamicWorkflowRun, amendDynamicWorkflowRun, submitDynamicWorkflowRun, type DynamicWorkflowRunEntryContext } from "./dynamic-workflow-run-submit.js";
import { listWorkspaceNodesFrom, readWorkspaceNodeResultFrom } from "./dynamic-workflow-run-workspace.js";
import { artifactsOf, settleOrAbort, snapshotOf, toSessionSummary, type RunRegistryEntry } from "./dynamic-workflow-run-observation.js";
import { createRunServiceLifecycle, type DynamicWorkflowRunSettledNotice } from "./dynamic-workflow-run-lifecycle.js";
import { resolveWorkflowConcurrencyCeiling } from "./workflow-concurrency-ceiling.js";
import { createWorkflowEscalationRegistry, type WorkflowEscalationRegistry } from "./workflow-escalation-registry.js";
import type { DynamicWorkflowRunServiceDeps } from "./dynamic-workflow-run-service-types.js";
const DEFAULT_LIST_RUNS_LIMIT = 16;
const MAX_LIST_RUNS_LIMIT = 64;
function clampRunConcurrency(requested: number | undefined, ceiling: number): number {
    if (requested === undefined || !Number.isFinite(requested))
        return ceiling;
    return Math.max(1, Math.min(ceiling, Math.floor(requested)));
}
export type { DynamicWorkflowActorRuntimeInput, DynamicWorkflowRunServiceDeps } from "./dynamic-workflow-run-service-types.js";
export { isDynamicWorkflowTaskLinkStore, resolveDynamicWorkflowJournalStore, supportsRunIntrospection, type DynamicWorkflowTaskLinkStore } from "./dynamic-workflow-run-journal.js";
interface DynamicWorkflowRunService extends DynamicWorkflowRunPort {
    countLiveRuns(): number;
    subscribeRunSettled(listener: (notice: DynamicWorkflowRunSettledNotice) => void): () => void;
    close(): Promise<void>;
}
export function createDynamicWorkflowRunService(deps: DynamicWorkflowRunServiceDeps): DynamicWorkflowRunService {
    const runs = new Map<string, RunRegistryEntry>();
    const revisionAdmissions = new Map<string, Promise<DynamicWorkflowAskRevisionResult>>();
    const escalations: WorkflowEscalationRegistry = createWorkflowEscalationRegistry();
    reconcileOrphanRuns(deps);
    const concurrencyCeiling = (): number => resolveWorkflowConcurrencyCeiling(deps.availableParallelism);
    const caps = (requested?: number): Caps => {
        return { maxConcurrency: clampRunConcurrency(requested, concurrencyCeiling()) };
    };
    const introspection = supportsRunIntrospection(deps.journal) ? deps.journal : undefined;
    const { countLiveRuns, subscribeRunSettled, trackSettlement, close, assertOpen, noteForeignTerminalRow, } = createRunServiceLifecycle({
        journal: deps.journal,
        ...(deps.logger === undefined ? {} : { logger: deps.logger }),
        parentSessionId: deps.parentSessionId,
        ...(deps.registerResidencyBlockingWork === undefined
            ? {}
            : { registerResidencyBlockingWork: deps.registerResidencyBlockingWork }),
        ...(deps.driverClock?.schedule === undefined
            ? {}
            : { cleanupRetrySchedule: deps.driverClock.schedule }),
        runs,
    });
    const entryContext: DynamicWorkflowRunEntryContext = { deps, runs, escalations, caps, trackSettlement, };
    return {
        countLiveRuns,
        subscribeRunSettled,
        close,
        async submit(request: DynamicWorkflowRunSubmitRequest): Promise<DynamicWorkflowRunSubmitResult> {
            assertOpen();
            return submitDynamicWorkflowRun(entryContext, request);
        },
        async amend(request: DynamicWorkflowRunAmendRequest): Promise<DynamicWorkflowRunAmendResult> {
            assertOpen();
            return amendDynamicWorkflowRun(entryContext, request);
        },
        concurrencyCeiling,
        async resume(runId: string): Promise<DynamicWorkflowRunResumeResult> {
            assertOpen();
            return resumeDynamicWorkflowRun(entryContext, runId);
        },
        async listRunsForSession(limit?: number): Promise<DynamicWorkflowRunSessionSummary[]> {
            if (!supportsRunEnumeration(deps.journal)) {
                return [];
            }
            const capped = Math.max(1, Math.min(limit ?? DEFAULT_LIST_RUNS_LIMIT, MAX_LIST_RUNS_LIMIT));
            let rows: DwfRunSessionListItem[];
            try {
                rows = deps.journal.listRunsByParentSession(deps.parentSessionId, capped);
            }
            catch (error) {
                deps.logger?.warn?.("Dynamic workflow run enumeration failed", {
                    errorMessage: error instanceof Error ? error.message : String(error),
                    event: "dynamic_workflow.run.list_failed",
                    module: "bootstrap.app",
                });
                return [];
            }
            return rows.map((row) => toSessionSummary(row, runs.get(row.runId)));
        },
        async replayProgressForSession(input: { excludeRunIds: ReadonlySet<string>; }): Promise<DynamicWorkflowRunProgressPayload[]> {
            if (!supportsRunEnumeration(deps.journal))
                return [];
            let rows: DwfRunSessionListItem[];
            try {
                rows = deps.journal.listRunsByParentSession(deps.parentSessionId, WORKFLOW_RUNS_LIMITS.maxRuns);
            }
            catch (error) {
                deps.logger?.warn?.("Dynamic workflow run replay enumeration failed", {
                    errorMessage: error instanceof Error ? error.message : String(error),
                    event: "dynamic_workflow.run.replay_failed",
                    module: "bootstrap.app",
                });
                return [];
            }
            const payloads: DynamicWorkflowRunProgressPayload[] = [];
            for (const row of [...rows].reverse()) {
                if (input.excludeRunIds.has(row.runId) || runs.has(row.runId))
                    continue;
                payloads.push(...replayRunProgress(row, deps.journal, concurrencyCeiling()));
            }
            return payloads;
        },
        async getTask(taskId: string): Promise<DynamicWorkflowRunSnapshot | undefined> {
            noteForeignTerminalRow(taskId);
            return snapshotOf(taskId, runs, deps.journal, escalations.pendingFor(taskId), concurrencyCeiling());
        },
        async getScript(runId: string): Promise<string | undefined> {
            return runs.get(runId)?.scriptText ?? deps.journal.getRun(runId)?.scriptText;
        },
        async waitForTask(taskId: string, options?: { signal?: AbortSignal; }): Promise<DynamicWorkflowRunSnapshot | undefined> {
            const entry = runs.get(taskId);
            if (entry === undefined) {
                return snapshotOf(taskId, runs, deps.journal, escalations.pendingFor(taskId), concurrencyCeiling());
            }
            if (entry.terminal === undefined)
                await settleOrAbort(entry.settlement, options?.signal);
            return snapshotOf(taskId, runs, deps.journal, escalations.pendingFor(taskId), concurrencyCeiling());
        },
        async resolveQuestion(qid: string, answer: string): Promise<DynamicWorkflowResolveQuestionResult> {
            return escalations.resolve(qid, answer);
        },
        async cancel(runId: string, initiator: DynamicWorkflowRunCancelInitiator = "user"): Promise<boolean> {
            const entry = runs.get(runId);
            if (entry === undefined || entry.terminal !== undefined)
                return false;
            entry.controller.abort(initiator);
            return true;
        },
        async controlAsk(request: DynamicWorkflowAskControlRequest): Promise<DynamicWorkflowAskControlResult> {
            const entry = runs.get(request.runId);
            if (entry === undefined ||
                (entry.parentSessionId !== undefined && entry.parentSessionId !== deps.parentSessionId))
                return { ok: false, reason: "not_found" };
            if (entry.terminal !== undefined || entry.controller.signal.aborted)
                return { ok: false, reason: "not_running" };
            if (entry.control === undefined)
                return { ok: false, reason: "not_ready" };
            const instance = { siteId: request.siteId, ordinal: request.ordinal, attempt: request.attempt, };
            if (request.action === "stop") {
                return entry.control.pauseAsk(instance)
                    ? { ok: true }
                    : { ok: false, reason: "not_active" };
            }
            if (!(await verifyWorkflowImageRefs(request.attachments, deps.artifactStore)))
                return { ok: false, reason: "not_ready" };
            entry.control.pauseAsk(instance);
            return entry.control.retryAsk(instance, request.supplement, request.attachments)
                ? { ok: true }
                : { ok: false, reason: "not_active" };
        },
        async reviseAsk(request: DynamicWorkflowAskRevisionRequest): Promise<DynamicWorkflowAskRevisionResult> {
            assertOpen();
            const runId = workflowRevisionRunId(request);
            const pending = revisionAdmissions.get(runId);
            if (pending !== undefined)
                return pending;
            const admission = reviseDynamicWorkflowAsk(entryContext, request);
            revisionAdmissions.set(runId, admission);
            try {
                return await admission;
            }
            finally {
                revisionAdmissions.delete(runId);
            }
        },
        async listEvents(runId: string, options: DynamicWorkflowRunEventPage): Promise<DynamicWorkflowRunEvent[]> {
            const page = deps.journal.listEvents(runId, {
                ...(options.afterSequence === undefined ? {} : { afterSequence: options.afterSequence }),
                ...(options.limit === undefined ? {} : { limit: options.limit }),
            });
            return page.map((stored) => toProtocolEvent(stored.sequence, stored.event));
        },
        async listArtifacts(runId: string): Promise<readonly DynamicWorkflowRunArtifact[] | undefined> {
            return artifactsOf(runId, deps.journal).artifacts;
        },
        async listArtifactItems(runId: string, artifactId: string, page: DynamicWorkflowRunArtifactItemPage): Promise<readonly DynamicWorkflowRunArtifactItem[]> {
            return listArtifactItemsFrom(deps.journal, runId, artifactId, { ...(page.afterSequence === undefined ? {} : { afterSequence: page.afterSequence }), limit: page.limit, });
        },
        async readArtifact(runId: string, artifactId: string, version: number): Promise<DynamicWorkflowRunArtifactBytes | undefined> {
            return readWorkflowArtifactBytes({
                journal: deps.journal,
                parentSessionId: deps.parentSessionId,
                ...(deps.artifactStore === undefined ? {} : { artifactStore: deps.artifactStore }),
            }, runId, artifactId, version);
        },
        async listWorkspaceNodes(runId: string): Promise<readonly DynamicWorkflowRunWorkspaceNode[] | undefined> {
            return listWorkspaceNodesFrom({ journal: deps.journal, parentSessionId: deps.parentSessionId }, runId);
        },
        async readWorkspaceNodeResult(runId: string, siteId: string, ordinal: number, query: DynamicWorkflowRunWorkspaceNodeResultQuery): Promise<DynamicWorkflowRunWorkspaceNodeResult | undefined> {
            return readWorkspaceNodeResultFrom({ journal: deps.journal, parentSessionId: deps.parentSessionId }, runId, siteId, ordinal, query);
        },
        ...(introspection === undefined
            ? {}
            : createRunIntrospectionMethods({
                introspection,
                journal: deps.journal,
                parentSessionId: deps.parentSessionId,
                runs,
                escalations,
                concurrencyCeiling,
            })),
    };
}
