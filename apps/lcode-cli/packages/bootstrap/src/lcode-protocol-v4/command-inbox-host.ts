import type { CommandAck, CommandEnvelope, CommandKey } from "@lcode/shared/lcode-protocol-v4";
export type GuardDecision =
  | { verdict: "allow" }
  | { verdict: "stale"; reasonCode: string; message?: string }
  | { verdict: "reject"; reasonCode: string; message?: string }
  | { verdict: "noop"; reasonCode: string; result?: CommandAck["result"] };
export type PersistentLookup = (key: CommandKey) => Promise<CommandAck | null> | CommandAck | null;
export interface CommandInboxHost {
  getRevision(sessionId: string): number | null;
  getLogEpoch(sessionId: string): string | null;
  validateRowTarget?(envelope: CommandEnvelope): GuardDecision;
  guard?(envelope: CommandEnvelope): GuardDecision;
  lookupTranscriptCommand?: PersistentLookup;
  lookupTimelineCommand?: PersistentLookup;
  lookupChildCommand?: PersistentLookup;
  lookupDiscardedCommand?: PersistentLookup;
  now?(): number;
}
