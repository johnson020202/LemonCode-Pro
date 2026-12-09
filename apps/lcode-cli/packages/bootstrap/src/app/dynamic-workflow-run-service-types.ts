import type { TraceContext, DynamicWorkflowRunProgressPayload, ExecutionPort, FileSystemPort, Logger, SessionId, ModelRequestAdmission, ModelSelection, ToolArtifactStorePort, WorkflowEscalatePort, WorkflowSubmitPort } from "@lcode/contracts";
import type { AgentRuntime } from "@lcode/core";
import type { ActorModelProvenance, ActorSubmitProfile, ActorRef, JournalStorePort, PersonaSpec } from "@lcode/dynamic-workflow";
import { type DynamicWorkflowTaskLinkStore } from "./dynamic-workflow-run-journal.js";
import { type DynamicWorkflowRunExecutionFailoverLineageLease } from "./dynamic-workflow-run-observation.js";
import type { ActorTranscriptStore } from "./workflow-actor-transcript.js";
import type { WorkflowConcurrencyPort } from "./workflow-concurrency-governor.js";
import type { AgentRuntimeWorkflowDriverDeps } from "./workflow-driver-types.js";
export interface DynamicWorkflowActorRuntimeInput {
    runId: string;
    sessionId: SessionId;
    actor: ActorRef;
    persona: PersonaSpec;
    submitPort: WorkflowSubmitPort;
    submitProfile: ActorSubmitProfile;
    escalatePort: WorkflowEscalatePort;
    actorModelSelection?: ModelSelection;
    actorModelProvenance: ActorModelProvenance;
    modelRequestAdmission?: ModelRequestAdmission;
    onExecutionFailoverSelection?: (selection: ModelSelection) => Promise<void> | void;
    executionFailoverLineageId?: string;
}
export interface DynamicWorkflowRunServiceDeps {
    acquireCheckoutWriterLease?: (runId: string, signal: AbortSignal) => Promise<{ release(): Promise<void>; } | undefined>;
    journal: JournalStorePort;
    resolveLaunchInputId?: (trace: TraceContext) => string | undefined;
    resolveExecutionFailoverLineageId?: () => string | undefined;
    acquireExecutionFailoverLineageLease?: (leaseId: string) => Promise<DynamicWorkflowRunExecutionFailoverLineageLease | undefined>;
    parentSessionId: string;
    fileSystemPort: FileSystemPort;
    executionPort: ExecutionPort;
    artifactStore?: ToolArtifactStorePort;
    createActorRuntime: (input: DynamicWorkflowActorRuntimeInput) => AgentRuntime;
    getSessionModelSelection?: () => ModelSelection | undefined;
    taskLinkStore?: DynamicWorkflowTaskLinkStore;
    actorTranscriptStore?: ActorTranscriptStore;
    onRunEvent?: (progress: DynamicWorkflowRunProgressPayload, routing: { parentSessionId?: string; }) => void;
    logger?: Logger;
    availableParallelism?: () => number;
    concurrency?: WorkflowConcurrencyPort;
    registerResidencyBlockingWork?: (work: Promise<unknown>) => void;
    driverClock?: AgentRuntimeWorkflowDriverDeps["clock"];
}
