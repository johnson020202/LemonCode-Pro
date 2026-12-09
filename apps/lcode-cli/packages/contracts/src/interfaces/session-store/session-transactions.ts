import type { SessionId } from "../shared.js";
import type { SessionGoal, GoalStatus } from "../../tools/target.js";
import type { CreateSessionInput } from "./session-records.js";
import type { MessageWithParts } from "./transcript.js";
import type { SessionEntryInfo, SessionInputDelivery } from "./session-ledger.js";
export interface StableForkTargetMetadata {
  productTurnId: string;
  transcriptTurnId: string;
  orderedMessageIds: string[];
  boundaryMessageId: string;
}
export interface ForkChildSessionMetadata { parentSessionId: string; sourceCommandId: string; forkTarget: StableForkTargetMetadata; }
export type ForkCommandResult =
  | { type: "forkAssistant"; sessionId: string }
  | { type: "forkSession"; sessionId: string; workspacePath: string; workspaceIdentity?: string }
  | { type: "createSelectionSideSession"; sessionId: string }
  | { type: "editUserQuery"; disposition: "fork"; sessionId: string };
export interface ForkCommitBundle {
  child: CreateSessionInput;
  messages: MessageWithParts[];
  entries: SessionEntryInfo[];
  copySources?: { messages: Record<string, string>; parts: Record<string, string> };
  goal?: { source: SessionGoal; status: GoalStatus };
  initialInput?: { id: string; sessionID: SessionId; kind: string; delivery: SessionInputDelivery; payload: { text: string; [key: string]: unknown }; };
  commandFact: {
    parentSessionId: string;
    sourceCommandId: string;
    ack: { commandId: string; status: "accepted"; revisionAtDecision: number; result: ForkCommandResult; };
    metadata: Record<string, unknown>;
  };
}
export interface DeviceSyncCommitBundle { session: CreateSessionInput; messages: MessageWithParts[]; }
export interface SharedContextImportCommitBundle { session: CreateSessionInput; contextMessage: MessageWithParts; provenance: SessionEntryInfo; }
export type SharedContextImportStatus = "pending" | "reserved" | "attached" | "discarded";
export interface SharedContextImportTransition {
  sessionID: SessionId;
  contextId: string;
  expectedStatus: SharedContextImportStatus | readonly SharedContextImportStatus[];
  status: SharedContextImportStatus;
  sourceId?: string;
}
