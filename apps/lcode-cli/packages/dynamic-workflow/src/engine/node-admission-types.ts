import type { ActorRef, InstanceRef, NodeKind } from "./types.js";
export interface NodeQueuedEvent {
  type: "node-queued";
  instance: InstanceRef;
  kind: NodeKind;
  actor?: ActorRef;
  actorSeq?: number;
  phaseName?: string;
  instructionsHead?: string;
}
export type NodeAdmissionEvent =
  | { type: "node-admission"; instance: InstanceRef; cause: "actor-fifo" | "run-capacity"; blockedBy?: InstanceRef; }
  | { type: "node-admission"; instance: InstanceRef; cause: null; blockedBy?: never };
