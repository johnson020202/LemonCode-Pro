import { AgentRuntime } from "@lcode/core";
import { completeNewModelSelection } from "@lcode/provider";
import { type TraceContext } from "@lcode/contracts";
import { createDynamicWorkflowRunService, isDynamicWorkflowTaskLinkStore, resolveDynamicWorkflowJournalStore } from "./dynamic-workflow-run-service.js";
import { createDynamicWorkflowRunProgressSink } from "./dynamic-workflow-run-progress-sink.js";
import { createScriptWorkflowAgentRuntime } from "./script-workflow-child-runtime.js";
import { createWorkflowToolOperationAdmission } from "./workflow-tool-operation-admission.js";
import { workflowActorExecutionFailoverScope } from "./workflow-actor-model.js";
import { workflowActorToolPolicy } from "./workflow-actor-tools.js";
import type { ScriptWorkflowAgentRuntimeDeps } from "./script-workflow-child-runtime.js";
import type { ExecutionPort, ToolArtifactStorePort } from "@lcode/contracts";
import type { WorkflowConcurrencyPort } from "./workflow-concurrency-governor.js";
type AppDynamicWorkflowDeps = Omit<ScriptWorkflowAgentRuntimeDeps, "runtime"> & {
    artifactStore: ToolArtifactStorePort;
    executionPort: ExecutionPort;
    traceContext: TraceContext;
    getRuntime(): AgentRuntime;
    workflowConcurrencyGovernor: WorkflowConcurrencyPort;
};
export function createAppDynamicWorkflowPort(input: AppDynamicWorkflowDeps): ReturnType<typeof createDynamicWorkflowRunService> | undefined {
    const { appOptions: options, appVersion, artifactStore, configResult, fileSystemPort, httpClientPort, imageProcessorPort, logger, mcpPort, modelFactory, permissionService, runtimeConfig, sessionId, sessionStore, storageRoot, workingDirectory, skillPort, traceContext, getRuntime, executionPort, workflowConcurrencyGovernor, agentTelemetry, } = input;
    const dynamicWorkflowJournal = resolveDynamicWorkflowJournalStore(sessionStore, logger);
    const workflowToolOperationAdmission = createWorkflowToolOperationAdmission();
    const dynamicWorkflowRunPort = dynamicWorkflowJournal === undefined
        ? undefined
        : createDynamicWorkflowRunService({
            concurrency: workflowConcurrencyGovernor,
            createActorRuntime: ({ persona, actorModelSelection, actorModelProvenance, onExecutionFailoverSelection, executionFailoverLineageId, sessionId: actorSessionId, submitPort, submitProfile, escalatePort, modelRequestAdmission, }) => {
                const parentRuntime = getRuntime();
                const executionFailoverScope = workflowActorExecutionFailoverScope({
                    childSessionId: actorSessionId,
                    foregroundExecutionId: executionFailoverLineageId,
                    provenance: actorModelProvenance,
                });
                const requestedSelection = actorModelSelection;
                const effectiveSelection = requestedSelection === undefined
                    ? undefined
                    : (() => {
                        const defaults = completeNewModelSelection(options.providerRegistry.getView(), requestedSelection);
                        if (defaults === undefined)
                            return undefined;
                        return {
                            ...defaults,
                            options: { ...defaults.options, ...requestedSelection.options },
                        };
                    })();
                if (requestedSelection !== undefined && effectiveSelection === undefined) {
                    throw new Error(`Workflow actor model is unavailable: ${requestedSelection.providerId}/${requestedSelection.modelId}`);
                }
                if (effectiveSelection !== undefined) {
                    const validation = options.providerRegistry.validateSelection(effectiveSelection);
                    if (!validation.ok) {
                        throw new Error(`Workflow actor model options are invalid (${validation.code}): ${effectiveSelection.providerId}/${effectiveSelection.modelId}`);
                    }
                }
                return createScriptWorkflowAgentRuntime({
                    childSessionId: actorSessionId,
                    configOverrides: {
                        workflowActor: {
                            ...(persona.name === undefined ? {} : { name: persona.name }),
                            ...(persona.system === undefined ? {} : { persona: persona.system }),
                        },
                        ...workflowActorToolPolicy(),
                        ...(effectiveSelection === undefined ? {} : { modelSelection: effectiveSelection }),
                    },
                    deps: {
                        skillPort,
                        agentTelemetry: agentTelemetry,
                        appOptions: options,
                        appVersion,
                        artifactStore,
                        configResult,
                        fileSystemPort,
                        httpClientPort,
                        imageProcessorPort,
                        logger,
                        mcpPort,
                        modelFactory,
                        permissionService,
                        runtime: parentRuntime,
                        runtimeConfig,
                        sessionId,
                        sessionStore,
                        storageRoot,
                        workingDirectory,
                    },
                    request: { opts: {} } as never,
                    traceContext,
                    ...(executionFailoverScope === undefined
                        ? {}
                        : {
                            executionFailover: {
                                ...(onExecutionFailoverSelection
                                    ? { onSelectionActivated: onExecutionFailoverSelection }
                                    : {}),
                                policyPort: parentRuntime.getExecutionFailoverPolicyPort(),
                                scope: executionFailoverScope,
                            },
                        }),
                    ...(submitProfile.kind === "untyped" ? {} : { workflowSubmitPort: submitPort }),
                    ...(submitProfile.kind === "mono"
                        ? { workflowSubmitSchema: { ...submitProfile.schema } }
                        : {}),
                    workflowEscalatePort: escalatePort,
                    ...(modelRequestAdmission === undefined ? {} : { modelRequestAdmission }),
                    toolOperationAdmission: workflowToolOperationAdmission,
                });
            },
            actorTranscriptStore: sessionStore,
            artifactStore,
            executionPort,
            fileSystemPort,
            journal: dynamicWorkflowJournal,
            getSessionModelSelection: () => getRuntime().getSessionModelSelection(),
            logger,
            onRunEvent: createDynamicWorkflowRunProgressSink({ getRuntime, logger, sessionId, }),
            parentSessionId: sessionId,
            registerResidencyBlockingWork: (work) => {
                getRuntime().retainSessionStoreDependentCloseWork(work);
            },
            resolveLaunchInputId: (trace) => {
                const active = getRuntime().getActiveTurnInfo();
                return active !== undefined && active.turnId === trace.turnId
                    ? active.inputId
                    : undefined;
            },
            resolveExecutionFailoverLineageId: () => getRuntime().getExecutionFailoverLineageId(),
            acquireCheckoutWriterLease: (runId, signal) => getRuntime().acquireCheckoutWriterLease(`workflow:${runId}`, signal),
            acquireExecutionFailoverLineageLease: async (leaseId) => {
                const policyPort = getRuntime().getExecutionFailoverPolicyPort();
                const lease = await policyPort.acquireLineageLease(leaseId);
                return lease === undefined
                    ? undefined
                    : { ...lease, release: () => policyPort.releaseLineageLease(lease.leaseId), };
            },
            ...(isDynamicWorkflowTaskLinkStore(sessionStore) ? { taskLinkStore: sessionStore } : {}),
        });
    return dynamicWorkflowRunPort;
}
