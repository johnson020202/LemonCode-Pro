import type { ExecutionPort, FileSystemPort, Logger, ModelRequestAdmission, SessionId, SubmitVerdict as ContractsSubmitVerdict, ToolArtifactStorePort, WorkflowEscalatePort, WorkflowSubmitPort } from "@lcode/contracts";
import type { AgentRuntime } from "@lcode/core";
import type { ActorSubmitProfile, ActorRef, ActorSessionSeed, InstanceRef, JournalStorePort, PersonaSpec, RunEvent, SessionRef } from "@lcode/dynamic-workflow";
import type { ActorTranscriptStore } from "./workflow-actor-transcript.js";
import type { WorkflowConcurrencyPort } from "./workflow-concurrency-governor.js";
import type { ActorModelActivity, WorkflowClock } from "./workflow-driver-concurrency.js";
import type { WorkflowEscalationRegistry } from "./workflow-escalation-registry.js";
export interface Deferred<T> { promise: Promise<T>; resolve: (value: T) => void; reject: (reason: unknown) => void; }
export type ActorRuntimeFactory = (input: {
  sessionId: SessionId;
  actor: ActorRef;
  persona: PersonaSpec;
  submitPort: WorkflowSubmitPort;
  submitProfile: ActorSubmitProfile;
  escalatePort: WorkflowEscalatePort;
  seed?: ActorSessionSeed;
  modelRequestAdmission?: ModelRequestAdmission;
}) => AgentRuntime | Promise<AgentRuntime>;
export interface AgentRuntimeWorkflowDriverDeps {
  journal: JournalStorePort;
  emit: (event: RunEvent) => void;
  fileSystemPort: FileSystemPort;
  executionPort: ExecutionPort;
  escalationRegistry: WorkflowEscalationRegistry;
  cwd: string;
  artifactStore?: ToolArtifactStorePort;
  parentSessionId?: SessionId;
  declaredRunCommands?: ReadonlySet<string>;
  actorSubmitProfiles?: ReadonlyMap<string, ActorSubmitProfile>;
  runtimeFactory: ActorRuntimeFactory;
  registerResidencyBlockingWork?: (work: Promise<unknown>) => void;
  concurrency?: WorkflowConcurrencyPort;
  actorTranscriptStore?: ActorTranscriptStore;
  logger?: Logger;
  runId?: string;
  clock?: WorkflowClock & { stallAfterMs?: number; random?: () => number };
}
export interface SessionState {
  readonly ref: SessionRef;
  readonly sessionId: SessionId;
  readonly runtime: AgentRuntime;
  submitProfile: ActorSubmitProfile;
  currentInstance?: InstanceRef;
  currentTyped: boolean;
  pendingSubmit?: Deferred<ContractsSubmitVerdict>;
  readonly pendingEscalations: Map<string, Deferred<string>>;
  escalationsUsed: number;
  abortController?: AbortController;
  accepted: boolean;
  cancelled: boolean;
  turnGeneration: number;
  turn?: Promise<void>;
  runtimeCloseReady?: boolean;
  runtimeCloseWaitingForTurn?: boolean;
  runtimeCloseInFlight?: Promise<void>;
  runtimeCloseCompletion?: Deferred<void>;
  cancelRuntimeCloseRetry?: () => void;
  modelActivity: ActorModelActivity;
  readonly actor: ActorRef;
  readonly actorName: string | undefined;
  transientAttempts: number;
  cancelRedrive?: () => void;
}
