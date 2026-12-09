import { randomUUID } from "node:crypto";
import { CoreErrorType, type CreateSessionTaskLinkInput, type SessionId } from "@lcode/contracts";
import type { AgentRuntime } from "@lcode/core";
import { refToString, type ActorRef, type JournalStorePort, type WorkflowActorModelOverride } from "@lcode/dynamic-workflow";
import type { ModelSelection } from "@lcode/shared/model-selection";
import type { RunActorModelConfiguration } from "./dynamic-workflow-run-launch-anchor.js";
import type { DynamicWorkflowRunServiceDeps } from "./dynamic-workflow-run-service.js";
import { workflowActorModelPolicy, type WorkflowActorModelBinding } from "./workflow-actor-model.js";
import type { ActorRuntimeFactory } from "./workflow-driver-types.js";
type ActorRuntimeDeps = Pick<DynamicWorkflowRunServiceDeps, "journal" | "createActorRuntime" | "taskLinkStore" | "logger">;
export function createWorkflowActorRuntimeFactory(input: {
    deps: ActorRuntimeDeps;
    runId: string;
    parentSessionId?: string;
    executionFailoverLineageId?: string;
    recordedActorModels: RunActorModelConfiguration;
    runSubagentModel?: ModelSelection;
}): ActorRuntimeFactory {
    const { deps, runId, parentSessionId, executionFailoverLineageId, recordedActorModels, runSubagentModel, } = input;
    return async ({ sessionId, actor, persona, escalatePort, seed, submitPort, submitProfile, modelRequestAdmission, }) => {
        const approvedActorModel = matchActorModelOverride(recordedActorModels.overrides, actor, persona.name);
        const modelPolicy = workflowActorModelPolicy({
            ...(runSubagentModel === undefined ? {} : { runSelection: runSubagentModel }),
            ...(recordedActorModels.defaultProvenance === undefined
                ? {}
                : { runProvenance: recordedActorModels.defaultProvenance }),
            ...(persona.model === undefined ? {} : { scriptSelection: persona.model }),
            ...(approvedActorModel === undefined ? {} : { approvedSelection: approvedActorModel }),
        }, persistedActorModelBinding({ actor, journal: deps.journal, runId }), seedActorModelBinding(seed));
        const runtime = deps.createActorRuntime({
            runId,
            sessionId,
            actor,
            persona,
            submitPort,
            submitProfile,
            ...(executionFailoverLineageId ? { executionFailoverLineageId } : {}),
            ...(modelRequestAdmission === undefined ? {} : { modelRequestAdmission }),
            escalatePort,
            ...(modelPolicy.configOverrides.modelSelection === undefined
                ? {}
                : { actorModelSelection: modelPolicy.configOverrides.modelSelection }),
            actorModelProvenance: modelPolicy.provenance,
            onExecutionFailoverSelection: (selection) => journalActorResolvedModel({
                actor,
                journal: deps.journal,
                selection,
                modelProvenance: modelPolicy.provenance,
                runId,
            }),
        });
        journalActorResolvedModel({
            actor,
            journal: deps.journal,
            selection: requireActorModelSelection(runtime, actor),
            modelProvenance: modelPolicy.provenance,
            runId,
        });
        const attached = await attachActorSession({ actor, deps, runId, runtime, sessionId });
        if (attached === "rehydrated")
            return runtime;
        await persistActorSession({ actor, deps, parentSessionId, runId, runtime, sessionId });
        return runtime;
    };
}
async function attachActorSession(input: { actor: ActorRef; deps: ActorRuntimeDeps; runId: string; runtime: AgentRuntime; sessionId: SessionId; }): Promise<"fresh" | "rehydrated"> {
    const { actor, deps, runId, runtime } = input;
    const journaledSessionId = deps.journal.getActor(runId, actor.siteId, actor.ordinal)?.sessionId;
    if (journaledSessionId === undefined)
        return "fresh";
    try {
        await runtime.resumeFromStore();
        return "rehydrated";
    }
    catch (error) {
        if (!isSessionNotFound(error))
            throw error;
        deps.logger?.warn?.("Dynamic workflow actor session pruned; starting fresh", {
            actor: refToString(actor),
            event: "dynamic_workflow.actor.rehydrate_fallback",
            module: "bootstrap.app",
            runId,
            sessionId: input.sessionId,
        });
        return "fresh";
    }
}
function isSessionNotFound(error: unknown): boolean {
    return (typeof error === "object" &&
        error !== null &&
        (error as { type?: unknown; }).type === CoreErrorType.SessionNotFound);
}
async function persistActorSession(input: { actor: ActorRef; deps: ActorRuntimeDeps; parentSessionId?: string; runId: string; runtime: AgentRuntime; sessionId: SessionId; }): Promise<void> {
    const { actor, deps, parentSessionId, runId, runtime, sessionId } = input;
    const title = `workflow subagent ${refToString(actor)}`;
    await runtime.ensureSessionPersistedForExternalActivity(title);
    if (deps.taskLinkStore) {
        await deps.taskLinkStore.createSessionTaskLink({
            childSessionId: sessionId,
            id: `tasklink_${randomUUID()}`,
            path: `dwf/${runId}/${refToString(actor)}`,
            ...(parentSessionId === undefined ? {} : { parentSessionId: parentSessionId as SessionId }),
            role: "workflow_actor",
            status: "running",
        } satisfies CreateSessionTaskLinkInput);
    }
}
export function journalActorResolvedModel(input: {
    actor: ActorRef;
    journal: JournalStorePort;
    selection: ModelSelection;
    modelProvenance: NonNullable<WorkflowActorModelBinding["modelProvenance"]>;
    runId: string;
}): void {
    const { actor, journal, selection, modelProvenance, runId } = input;
    const existing = journal.getActor(runId, actor.siteId, actor.ordinal);
    journal.putActor({
        ...(existing ?? { runId, siteId: actor.siteId, ordinal: actor.ordinal }),
        resolvedModel: formatActorResolvedModel(selection),
        modelProvenance,
    });
}
function formatActorResolvedModel(selection: ModelSelection): string {
    return `selection:${JSON.stringify(selection)}`;
}
function matchActorModelOverride(overrides: readonly WorkflowActorModelOverride[], actor: ActorRef, name: string | undefined): ModelSelection | undefined {
    let winner: { score: number; selection: ModelSelection; } | undefined;
    for (const override of overrides) {
        if (override.siteId !== undefined && override.siteId !== actor.siteId)
            continue;
        if (override.ordinal !== undefined && override.ordinal !== actor.ordinal)
            continue;
        if (override.name !== undefined && override.name !== name)
            continue;
        const score = (override.ordinal === undefined ? 0 : 4) +
            (override.siteId === undefined ? 0 : 2) +
            (override.name === undefined ? 0 : 1);
        if (winner === undefined || score > winner.score) {
            winner = { score, selection: override.selection };
        }
    }
    return winner?.selection;
}
function requireActorModelSelection(runtime: AgentRuntime, actor: ActorRef): ModelSelection {
    const selection = runtime.getSessionModelSelection();
    if (selection === undefined) {
        throw new Error(`actor 会话没有模型选择，无法记录 resolvedModel: ${actor.siteId}#${actor.ordinal}`);
    }
    return selection;
}
function persistedActorModelBinding(input: { actor: ActorRef; journal: JournalStorePort; runId: string; }): WorkflowActorModelBinding | undefined {
    const record = input.journal.getActor(input.runId, input.actor.siteId, input.actor.ordinal);
    if (record?.resolvedModel === undefined)
        return undefined;
    return { resolvedModel: record.resolvedModel, ...(record.modelProvenance === undefined ? {} : { modelProvenance: record.modelProvenance }), };
}
function seedActorModelBinding(seed: { resolvedModel?: string; modelProvenance?: WorkflowActorModelBinding["modelProvenance"]; } | undefined): WorkflowActorModelBinding | undefined {
    if (seed?.resolvedModel === undefined)
        return undefined;
    return { resolvedModel: seed.resolvedModel, ...(seed.modelProvenance === undefined ? {} : { modelProvenance: seed.modelProvenance }), };
}
