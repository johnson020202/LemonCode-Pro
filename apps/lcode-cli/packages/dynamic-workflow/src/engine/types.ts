import type { WorkflowAskRevision } from "./workflow-ask-revision.js";
import type { WorkflowImageRef } from "./workflow-image-ref.js";
import type { ActorSessionSeed } from "./actor-record.js";
import type { PersonaSpec, WorkflowActorModelOverride, WorkflowModelSelection, WorkflowRunModelProvenance } from "./actor-model-provenance.js";
export type { ActorRecord, ActorSessionSeed } from "./actor-record.js";
export type { ActorModelBinding, ActorModelProvenance, PersonaSpec, WorkflowActorModelOverride, WorkflowModelSelection, WorkflowRunModelProvenance } from "./actor-model-provenance.js";
export type { WorkflowAskRevision } from "./workflow-ask-revision.js";
export type { WorkflowImageRef } from "./workflow-image-ref.js";
import type { ArtifactContentOp, ArtifactOp, ArtifactPresetOp, WorldReadOp } from "../facade/registry.js";
import type { AskActivity, AskProgress, AskStats } from "./ask-observation-types.js";
import type { JournalStorePort } from "./journal-types.js";
import type { NodeAdmissionEvent, NodeQueuedEvent } from "./node-admission-types.js";
export interface InstanceRef { siteId: string; ordinal: number; attempt?: number; }
export interface ActorRef { siteId: string; ordinal: number; }
export type ActorId = string;
export function refToString(ref: InstanceRef | ActorRef): string {
  return `${ref.siteId}@${ref.ordinal}`;
}
export interface AskMessage { instructions: string; attachments?: WorkflowImageRef[]; typed: boolean; schema?: unknown; }
export type { Violation } from "../schema/types.js";
import type { Violation } from "../schema/types.js";
export type ValidateFn = (schema: unknown, value: unknown) => Violation[];
export interface AskSpec { typed: boolean; schema?: unknown; }
export type ImportCloseCause = "mutating-tool" | "world-run";
export interface Caps { maxConcurrency: number; }
import type { ProviderStopDetails, RunStallInfo } from "./run-terminal.js";
export type { ProviderStopDetails, RunStallInfo };
export type WorkflowErrorCode =
  | "ValidationFailed"
  | "ResultNotSubmitted"
  | "DriverError"
  | "WorldReadCapExceeded"
  | "Cancelled"
  | "ContextLimit"
  | "ReportCapExceeded"
  | "InputHashMismatch"
  | "UnknownActor"
  | "MissingAskSpec"
  | "DuplicateActorName"
  | "ScriptHashMismatch"
  | "Interrupted"
  | "ProviderStop"
  | "ArtifactSourceMissing"
  | "ArtifactPathOutsideWorkspace"
  | "ArtifactTooLarge"
  | "ArtifactStoreUnavailable"
  | "ArtifactVersionCapExceeded"
  | "ArtifactKindMismatch"
  | "ArtifactCapExceeded"
  | "ArtifactSpecInvalid"
  | "ArtifactRedeclared"
  | "ArtifactUndeclared"
  | "ArtifactPrimaryConflict";
export interface WorkflowErrorMismatch { expected: string; got: string; }
export interface WorkflowErrorJson {
  code: WorkflowErrorCode;
  message: string;
  violations?: Violation[];
  finalText?: string;
  mismatch?: WorkflowErrorMismatch;
  providerStop?: ProviderStopDetails;
}
export class WorkflowError extends Error {
  readonly code: WorkflowErrorCode;
  readonly violations?: Violation[];
  readonly finalText?: string;
  readonly mismatch?: WorkflowErrorMismatch;
  readonly providerStop?: ProviderStopDetails;
  constructor(
    code: WorkflowErrorCode,
    message: string,
    extra?: {
      violations?: Violation[];
      finalText?: string;
      mismatch?: WorkflowErrorMismatch;
      providerStop?: ProviderStopDetails;
      cause?: unknown;
    },
  ) {
    super(message);
    this.name = "WorkflowError";
    this.code = code;
    if (extra?.violations !== undefined) this.violations = extra.violations;
    if (extra?.finalText !== undefined) this.finalText = extra.finalText;
    if (extra?.mismatch !== undefined) this.mismatch = extra.mismatch;
    if (extra?.providerStop !== undefined) this.providerStop = extra.providerStop;
    if (extra?.cause !== undefined) (this as { cause?: unknown }).cause = extra.cause;
  }
  toJSON(): WorkflowErrorJson {
    const json: WorkflowErrorJson = { code: this.code, message: this.message };
    if (this.violations !== undefined) json.violations = this.violations;
    if (this.finalText !== undefined) json.finalText = this.finalText;
    if (this.mismatch !== undefined) json.mismatch = this.mismatch;
    if (this.providerStop !== undefined) json.providerStop = this.providerStop;
    return json;
  }
  static fromJSON(json: WorkflowErrorJson): WorkflowError {
    return new WorkflowError(json.code, json.message, { violations: json.violations, finalText: json.finalText, mismatch: json.mismatch, providerStop: json.providerStop, });
  }
}
export type { WorldReadOp };
export type { ArtifactContentOp, ArtifactOp, ArtifactPresetOp };
export interface ArtifactRef { id: string; version: number; }
export interface ArtifactVersionRecord {
  id: string;
  kind: ArtifactOp;
  version: number;
  title?: string;
  description?: string;
  contentType?: string;
  bytes?: number;
  uri?: string;
  sourcePath?: string;
  spec?: unknown;
  publishedAt?: number;
  primary?: true;
}
export interface ArtifactPublishRequest {
  runId: string;
  siteId: string;
  ordinal: number;
  op: ArtifactContentOp;
  id: string;
  version: number;
  path?: string;
  content?: string;
  opts?: unknown;
}
export interface WorkflowHostApi {
  createActor(siteId: string, name?: string, persona?: string | PersonaSpec): ActorId;
  ask(siteId: string, actor: ActorId, instructions: string): Promise<unknown>;
  worldRead(siteId: string, op: WorldReadOp, args: unknown[]): Promise<unknown>;
  report(siteId: string, item: unknown, artifactId?: string): void;
  enterPhase(name: string): void;
  publishArtifact(siteId: string, op: ArtifactContentOp, args: unknown[]): Promise<ArtifactRef>;
  declareArtifact(siteId: string, op: ArtifactPresetOp, args: unknown[]): void;
  log(message: string): void;
}
export interface SessionRef { readonly id: string; }
export type SubmitVerdict = | { kind: "accept" } | { kind: "reject"; violations: Violation[] } | { kind: "nudge" };
export interface WorkflowDriver {
  createActorSession(
    actor: ActorRef,
    persona: PersonaSpec,
    seed?: ActorSessionSeed,
  ): Promise<SessionRef>;
  startAsk(session: SessionRef, instance: InstanceRef, message: AskMessage): void;
  respondToSubmit(instance: InstanceRef, verdict: SubmitVerdict): void;
  cancelAsk(instance: InstanceRef): void;
  executeWorldRead(op: WorldReadOp, args: unknown[]): Promise<unknown>;
  executeArtifactPublish?(request: ArtifactPublishRequest): Promise<ArtifactVersionRecord>;
  journal: JournalStorePort;
  emit(event: RunEvent): void;
  dispose?(): void;
}
export interface AskWaitInfo { cause: "slot" | "backoff"; reason?: string; attempt?: number; delayMs?: number; retryAfterMs?: number; }
export type ConcurrencyChangeReason = | "rate_limited" | "provider_overloaded" | "offpeak_queued" | "recovered" | "idle_reset";
export interface ConcurrencyChange {
  key: string;
  previous: number;
  next: number;
  reason: ConcurrencyChangeReason;
  lastGood?: number;
  lastBad?: number;
  cooldownMs?: number;
}
export interface WorkflowReportSink {
  askSubmitAttempted(instance: InstanceRef, payload: unknown): void;
  askTurnEnded(instance: InstanceRef, finalText: string): void;
  askProgress(instance: InstanceRef, progress: AskProgress): void;
  askActivity(instance: InstanceRef, activity: AskActivity): void;
  askStats(instance: InstanceRef, stats: AskStats): void;
  askFailed(instance: InstanceRef, error: WorkflowError): void;
  stopRun(error: WorkflowError): void;
  runStalled(info: RunStallInfo): void;
  askWaiting(instance: InstanceRef, info: AskWaitInfo): void;
  askExecuting(instance: InstanceRef): void;
  askMutating(instance: InstanceRef): void;
  concurrencyChanged(change: ConcurrencyChange): void;
}
export type NodeKind = "ask" | "world-read" | "world-run" | "report" | "artifact";
export interface WorldReadInput { op: string; args: unknown[]; truncated?: true; }
export const WORLD_READ_INPUT_MAX_BYTES = 4096;
export type NodeOutcome = "ok" | "failed" | "cancelled";
export type RunStatus = "pending" | "running" | "completed" | "errored" | "stopped";
export type RunStopReason = "user" | "model" | "provider" | "interrupted" | "superseded";
export type RunEvent =
  | { type: "run-started"; runId: string; caps: Caps }
  | {
      type: "run-launched";
      inputId: string;
      toolCallId?: string;
      parentSessionId?: string;
      phaseNames?: string[];
      subagentModel?: string;
      subagentModelProvenance?: WorkflowRunModelProvenance;
      subagentSelection?: WorkflowModelSelection;
      sessionSelection?: WorkflowModelSelection;
      actorModelOverrides?: WorkflowActorModelOverride[];
      askRevisions?: WorkflowAskRevision[];
      invalidatedSites?: string[];
      scriptPath?: string;
      phaseAlongside?: number[][];
    }
  | { type: "actor-created"; actor: ActorRef; name?: string; persona?: PersonaSpec; phaseName?: string; }
  | NodeQueuedEvent
  | NodeAdmissionEvent
  | { type: "node-dispatched"; instance: InstanceRef }
  | { type: "node-paused"; instance: InstanceRef }
  | { type: "node-retried"; instance: InstanceRef; supplement?: string; attachments?: WorkflowImageRef[]; }
  | { type: "node-repairing"; instance: InstanceRef; attempt: number; violations: Violation[] }
  | { type: "node-nudged"; instance: InstanceRef }
  | ({ type: "node-waiting"; instance: InstanceRef } & AskWaitInfo)
  | { type: "node-executing"; instance: InstanceRef }
  | ({ type: "concurrency-changed" } & ConcurrencyChange)
  | {
      type: "node-settled";
      instance: InstanceRef;
      outcome: NodeOutcome;
      cached?: boolean;
      error?: WorkflowErrorJson;
      phaseName?: string;
    }
  | ({ type: "node-progress"; instance: InstanceRef } & AskProgress)
  | { type: "node-activity"; instance: InstanceRef; activity: AskActivity }
  | { type: "usage-updated"; spentTokens: number }
  | { type: "log"; message: string }
  | { type: "import-cache-closed"; instance: InstanceRef; cause: ImportCloseCause; actorName?: string; }
  | { type: "phase-entered"; name: string; ordinal: number }
  | { type: "report"; instance: InstanceRef; item: unknown; artifactId?: string }
  | { type: "artifact-published"; instance: InstanceRef; artifact: ArtifactVersionRecord }
  | { type: "artifact-failed"; instance: InstanceRef; id: string; op: ArtifactContentOp; error: WorkflowErrorJson; }
  | { type: "compaction"; actor: ActorRef }
  | {
      type: "escalation-raised";
      qid: string;
      actor: ActorRef;
      actorName?: string;
      question: string;
      context?: string;
      askedAt: number;
    }
  | { type: "escalation-resolved"; qid: string; answer: string }
  | ({ type: "run-stalled" } & RunStallInfo)
  | { type: "run-settled"; status: RunStatus; stopReason?: RunStopReason; supersededBy?: string; error?: WorkflowErrorJson; };
export interface RunRecord {
  runId: string;
  parentSessionId?: string;
  cwd?: string;
  name?: string;
  toolCallId?: string;
  scriptText?: string;
  scriptHash?: string;
  args?: Record<string, unknown>;
  resumedFrom?: string;
  caps: Caps;
  spentTokens: number;
  status: RunStatus;
  stopReason?: RunStopReason;
  supersededBy?: string;
  failure?: WorkflowErrorJson;
  result?: unknown;
}
export type NodeRecordStatus = "running" | "completed" | "failed";
export interface NodeRecord {
  runId: string;
  siteId: string;
  ordinal: number;
  kind: NodeKind;
  actorSiteId?: string;
  actorOrdinal?: number;
  actorSeq?: number;
  inputHash: string;
  status: NodeRecordStatus;
  result?: unknown;
  error?: WorkflowErrorJson;
  stats?: AskStats;
  artifactId?: string;
  input?: WorldReadInput;
  messageBoundary?: number;
}
export type { StoredEvent, ListEventsOptions, RunSettlementRecord, JournalStorePort } from "./journal-types.js";
export { INSTRUCTIONS_HEAD_MAX_CHARS, LAST_TOOL_NAME_MAX_CHARS, LAST_TOOL_TARGET_MAX_CHARS } from "./ask-observation-types.js";
export type { AskActivity, AskLastTool, AskProgress, AskStats } from "./ask-observation-types.js";
export type { ImportedActorCandidate, ImportedAskEntry, ImportedRunCache, ImportedWorldEntry } from "./imported-cache-types.js";
export const REPAIR_ATTEMPTS = 3;
export const NUDGE_ATTEMPTS = 1;
