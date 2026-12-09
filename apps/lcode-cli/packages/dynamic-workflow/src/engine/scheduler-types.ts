import type { ImportedActorState } from "./imported-cache.js";
import type { ActorId, ActorRef, AskSpec, AskStats, Caps, InstanceRef, PersonaSpec, RunEvent, SessionRef, ValidateFn, WorkflowDriver, WorkflowError, WorkflowImageRef } from "./types.js";
export interface Deferred<T> { promise: Promise<T>; resolve: (value: T) => void; reject: (reason: unknown) => void; }
export function defer<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
export interface SchedulerHost {
  readonly runId: string;
  readonly caps: Caps;
  readonly driver: WorkflowDriver;
  readonly validate: ValidateFn;
  nextOrdinal(siteId: string): number;
  record(event: RunEvent): void;
  isRunSettled(): boolean;
  runError(): WorkflowError;
  failRun(error: WorkflowError): void;
  importCacheClosed(): boolean;
  wasLiveBeforeResume(instance: InstanceRef): boolean;
  resumeAskControlState(instance: InstanceRef):
    | { attempt: number; paused: boolean; supplement?: string; attachments?: WorkflowImageRef[] }
    | undefined;
  instructionsForAdmission(instance: InstanceRef, instructions: string): string;
  attachmentsForAdmission(instance: InstanceRef): WorkflowImageRef[] | undefined;
  invalidatesImportedAsk(instance: InstanceRef): boolean;
}
export interface AskNode {
  instance: InstanceRef;
  actor: Actor;
  actorSeq: number;
  originalInstructions: string;
  instructions: string;
  supplement?: string;
  attachments?: WorkflowImageRef[];
  hash: string;
  spec: AskSpec;
  deferred: Deferred<unknown>;
  repairsRemaining: number;
  nudgesRemaining: number;
  settled: boolean;
  dispatched: boolean;
  paused?: boolean;
  lastAdmission?: Extract<RunEvent, { type: "node-admission"; cause: "actor-fifo" | "run-capacity" }>;
  lastStats?: AskStats;
}
export interface Actor {
  ref: ActorRef;
  id: ActorId;
  persona: PersonaSpec;
  name?: string;
  recordedCount: number;
  nextAdmitSeq: number;
  pendingRecorded: Map<number, () => void>;
  pendingLive: Array<() => void>;
  liveQueue: AskNode[];
  current?: AskNode;
  paused?: AskNode;
  sessionPromise?: Promise<SessionRef>;
  session?: SessionRef;
  imported?: ImportedActorState;
}
