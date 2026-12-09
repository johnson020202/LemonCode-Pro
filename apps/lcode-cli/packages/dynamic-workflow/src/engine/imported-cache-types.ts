import type { AskStats, NodeKind, PersonaSpec } from "./types.js";
import type { ActorModelBinding } from "./actor-model-provenance.js";
export interface ImportedAskEntry { inputHash: string; result: unknown; stats?: AskStats; messageBoundary: number; }
export interface ImportedActorCandidate extends ActorModelBinding {
  persona: PersonaSpec;
  entries: ImportedAskEntry[];
  transcriptSourceSessionId: string;
}
export interface ImportedWorldEntry { inputHash: string; kind: NodeKind; result: unknown; }
export interface ImportedRunCache {
  actors: ReadonlyMap<string, ImportedActorCandidate>;
  world: ReadonlyMap<string, (ImportedWorldEntry | null)[]>;
}
