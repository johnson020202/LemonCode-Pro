import { boundDynamicWorkflowRunEventPayload, LCODE_DWF_CHILD_COMMAND, type DynamicWorkflowRunEvent, type DynamicWorkflowRunProgressPayload, type SessionId } from "@lcode/contracts";
import { parseModelPickerValue, type ModelSelection } from "@lcode/shared/model-selection";
import { type ActorSubmitProfile, validate, type AskSpec, type Caps, type CausalityGraph, type ImportedRunCache, type JsonSchema, type WorkflowEngine, type RunEvent, type RunSettlement, type ValidateFn } from "@lcode/dynamic-workflow";
import { runWorkflowScript } from "@lcode/dynamic-workflow-runtime";
import { createJournalSequenceCapture } from "./dynamic-workflow-run-sequence-capture.js";
import type { DynamicWorkflowRunExecutionFailoverLineageLease } from "./dynamic-workflow-run-observation.js";
import { isResumableSettlement } from "./dynamic-workflow-run-observation.js";
import { readRunLaunch, readRunActorModelConfiguration, readRunSubagentModel, runActorModelConfigurationFromLaunch, type RunLaunch } from "./dynamic-workflow-run-launch-anchor.js";
import { resolveWorkflowConcurrencyCeiling } from "./workflow-concurrency-ceiling.js";
import { createAgentRuntimeWorkflowDriver, mintActorSessionId } from "./workflow-driver.js";
import { createWorkflowActorRuntimeFactory } from "./workflow-actor-runtime.js";
import type { WorkflowEscalationRegistry } from "./workflow-escalation-registry.js";
import type { DynamicWorkflowRunServiceDeps } from "./dynamic-workflow-run-service.js";
const validateFn: ValidateFn = (schema, value) => validate(schema as JsonSchema, value);
export interface CompiledDynamicWorkflowScript {
    lowered: string;
    scriptHash: string;
    askSpecs: Map<string, AskSpec>;
    declaredRunCommands: ReadonlySet<string>;
    actorSubmitProfiles: ReadonlyMap<string, ActorSubmitProfile>;
    causality: CausalityGraph;
}
interface LaunchDynamicWorkflowRunInput {
    caps: Caps;
    compiled: CompiledDynamicWorkflowScript;
    cwd: string;
    deps: DynamicWorkflowRunServiceDeps;
    name?: string;
    args?: Record<string, unknown>;
    parentSessionId?: string;
    runId: string;
    onControlReady?: (control: Pick<WorkflowEngine, "pauseAsk" | "retryAsk">) => void;
    scriptText: string;
    signal: AbortSignal;
    toolCallId?: string;
    resumedFrom?: string;
    importedCache?: ImportedRunCache;
    inheritedTokens?: number;
    launch?: RunLaunch;
    executionFailoverLineageLease?: Promise<DynamicWorkflowRunExecutionFailoverLineageLease | undefined>;
    escalationRegistry: WorkflowEscalationRegistry;
}
export async function launchDynamicWorkflowRun(input: LaunchDynamicWorkflowRunInput): Promise<RunSettlement> {
    const lease = await input.deps.acquireCheckoutWriterLease?.(input.runId, input.signal);
    try {
        return await executeDynamicWorkflowRun(input);
    }
    finally {
        await lease?.release();
    }
}
async function executeDynamicWorkflowRun(input: LaunchDynamicWorkflowRunInput): Promise<RunSettlement> {
    const { args, caps, compiled, cwd, deps, escalationRegistry, importedCache, name, parentSessionId, resumedFrom, runId, scriptText, signal, toolCallId, } = input;
    const executionFailoverLineageLease = await input.executionFailoverLineageLease;
    const executionFailoverLineageId = executionFailoverLineageLease?.foregroundExecutionId ??
        deps.resolveExecutionFailoverLineageId?.();
    const childSpawn = dynamicWorkflowChildSpawn();
    const launch = input.launch ?? readRunLaunch(deps.journal, runId);
    const lineageFrom = resumedFrom ?? deps.journal.getRun(runId)?.resumedFrom;
    const concurrencyCeiling = resolveWorkflowConcurrencyCeiling(deps.availableParallelism);
    const subagentModel = input.launch?.subagentModel ?? readRunSubagentModel(deps.journal, runId);
    const recordedActorModels = input.launch === undefined
        ? readRunActorModelConfiguration(deps.journal, runId)
        : runActorModelConfigurationFromLaunch(input.launch);
    const runSubagentModel = recordedActorModels.defaultSelection ??
        (recordedActorModels.defaultProvenance !== "runModel" || subagentModel === undefined
            ? undefined
            : parseModelPickerValue(subagentModel));
    const sequenceCapture = createJournalSequenceCapture(deps.journal);
    const makeDriver = createAgentRuntimeWorkflowDriver({
        journal: sequenceCapture.journal,
        emit: (event) => {
            try {
                if (deps.onRunEvent === undefined)
                    return;
                deps.onRunEvent(toProgressPayload({
                    event,
                    runId,
                    sequence: sequenceCapture.sequenceOf(event),
                    occurredAt: sequenceCapture.timeOf(event),
                    ...(toolCallId === undefined ? {} : { toolCallId }),
                    ...(launch === undefined ? {} : { launchInputId: launch.inputId }),
                    ...(lineageFrom === undefined ? {} : { resumedFrom: lineageFrom }),
                    concurrencyCeiling,
                    ...(subagentModel === undefined ? {} : { subagentModel }),
                    ...(runSubagentModel === undefined ? {} : { subagentSelection: runSubagentModel }),
                    ...(launch?.sessionSelection === undefined
                        ? {}
                        : { sessionSelection: launch.sessionSelection }),
                }), parentSessionId === undefined ? {} : { parentSessionId });
            }
            catch (error) {
                deps.logger?.warn?.("Dynamic workflow run event hook failed", {
                    errorMessage: error instanceof Error ? error.message : String(error),
                    event: "dynamic_workflow.run_event.hook_failed",
                    module: "bootstrap.app",
                    runId,
                });
            }
        },
        executionPort: deps.executionPort,
        fileSystemPort: deps.fileSystemPort,
        escalationRegistry,
        cwd,
        ...(deps.artifactStore === undefined
            ? {}
            : { artifactStore: deps.artifactStore, parentSessionId: deps.parentSessionId as SessionId, }),
        declaredRunCommands: compiled.declaredRunCommands,
        actorSubmitProfiles: compiled.actorSubmitProfiles,
        runId,
        ...(deps.actorTranscriptStore === undefined
            ? {}
            : { actorTranscriptStore: deps.actorTranscriptStore }),
        ...(deps.logger === undefined ? {} : { logger: deps.logger }),
        ...(deps.concurrency === undefined ? {} : { concurrency: deps.concurrency }),
        ...(deps.driverClock === undefined ? {} : { clock: deps.driverClock }),
        ...(deps.registerResidencyBlockingWork === undefined
            ? {}
            : { registerResidencyBlockingWork: deps.registerResidencyBlockingWork }),
        runtimeFactory: createWorkflowActorRuntimeFactory({
            deps,
            runId,
            recordedActorModels,
            ...(parentSessionId === undefined ? {} : { parentSessionId }),
            ...(executionFailoverLineageId === undefined ? {} : { executionFailoverLineageId }),
            ...(runSubagentModel === undefined ? {} : { runSubagentModel }),
        }),
    });
    return runWorkflowScript({
        askSpecs: compiled.askSpecs,
        caps,
        ...(childSpawn === undefined ? {} : { childSpawn }),
        cwd,
        lowered: compiled.lowered,
        makeDriver,
        ...(input.onControlReady === undefined ? {} : { onControlReady: input.onControlReady }),
        onWarning: (warning) => {
            deps.logger?.warn?.("Dynamic workflow entry file fell back to the OS temp dir", {
                event: "dynamic_workflow.entry_file.fallback",
                module: "bootstrap.app",
                runId,
                ...warning,
            });
        },
        ...(name === undefined ? {} : { name }),
        ...(args === undefined ? {} : { args }),
        ...(parentSessionId === undefined ? {} : { parentSessionId }),
        runId,
        scriptHash: compiled.scriptHash,
        scriptText,
        ...(toolCallId === undefined ? {} : { toolCallId }),
        ...(resumedFrom === undefined ? {} : { resumedFrom }),
        ...(importedCache === undefined ? {} : { importedCache }),
        ...(input.inheritedTokens === undefined ? {} : { inheritedTokens: input.inheritedTokens }),
        ...(launch === undefined ? {} : { launch }),
        signal,
        validate: validateFn,
    });
}
export function dynamicWorkflowChildSpawn(isSea: boolean = isSeaRuntime()): { argsPrefix: readonly string[]; } | undefined {
    return isSea ? { argsPrefix: [LCODE_DWF_CHILD_COMMAND] } : undefined;
}
function isSeaRuntime(): boolean {
    const getBuiltinModule = process.getBuiltinModule as ((id: "node:sea") => { isSea(): boolean; }) | undefined;
    try {
        return getBuiltinModule?.("node:sea").isSea() === true;
    }
    catch {
        return false;
    }
}
export { journalActorResolvedModel } from "./workflow-actor-runtime.js";
export function toProtocolEvent(sequence: number, event: RunEvent): DynamicWorkflowRunEvent {
    const { type, ...rest } = event;
    const { payload, truncated } = boundDynamicWorkflowRunEventPayload(rest as Record<string, unknown>);
    return { sequence, type, payload, ...(truncated ? { truncated } : {}) };
}
export function toProgressPayload(input: {
    event: RunEvent;
    runId: string;
    sequence: number;
    occurredAt?: number;
    toolCallId?: string;
    launchInputId?: string;
    resumedFrom?: string;
    concurrencyCeiling?: number;
    subagentModel?: string;
    subagentSelection?: ModelSelection;
    sessionSelection?: ModelSelection;
}): DynamicWorkflowRunProgressPayload {
    const { event, runId, sequence, toolCallId, launchInputId, resumedFrom, concurrencyCeiling, subagentModel, subagentSelection, sessionSelection, } = input;
    const protocolEvent = toProtocolEvent(sequence, event);
    return {
        runId,
        ...(toolCallId === undefined ? {} : { toolCallId }),
        sequence,
        ...(typeof input.occurredAt === "number" &&
            Number.isSafeInteger(input.occurredAt) &&
            input.occurredAt >= 0
            ? { occurredAt: input.occurredAt }
            : {}),
        eventType: protocolEvent.type,
        payload: event.type === "run-settled" && isResumableSettlement(event.status, event.stopReason)
            ? { ...protocolEvent.payload, resumable: true }
            : event.type === "run-started"
                ? {
                    ...protocolEvent.payload,
                    ...(resumedFrom === undefined ? {} : { resumedFrom }),
                    ...(concurrencyCeiling === undefined ? {} : { concurrencyCeiling }),
                    ...(subagentModel === undefined ? {} : { subagentModel }),
                    ...(subagentSelection === undefined ? {} : { subagentSelection }),
                    ...(sessionSelection === undefined ? {} : { sessionSelection }),
                }
                : protocolEvent.payload,
        ...(protocolEvent.truncated ? { truncated: true } : {}),
        ...(event.type === "actor-created"
            ? { actorSessionId: mintActorSessionId(runId, event.actor) }
            : {}),
        ...((event.type === "actor-created" || event.type === "run-settled") &&
            launchInputId !== undefined
            ? { launchInputId }
            : {}),
    };
}
