import { canonicalJson } from "./hash.js";
import type { ActorRef, ActorSessionSeed, ImportedActorCandidate, ImportedAskEntry, ImportedRunCache, ImportedWorldEntry, InstanceRef, NodeRecord, PersonaSpec } from "./types.js";
export class ImportedActorState {
  private consumed = 0;
  private diverged = false;
  constructor(private readonly candidate: ImportedActorCandidate) {}
  invalidate(): void {
    this.diverged = true;
  }
  take(seq: number, hash: string): ImportedAskEntry | undefined {
    if (this.diverged) return undefined;
    const entry = this.candidate.entries[seq];
    if (entry === undefined || entry.inputHash !== hash) {
      this.diverged = true;
      return undefined;
    }
    this.consumed = seq + 1;
    return entry;
  }
  takeIfPure(seq: number, hash: string): ImportedAskEntry | undefined {
    if (this.diverged) return undefined;
    const entry = this.candidate.entries[seq];
    if (entry === undefined || entry.inputHash !== hash || entry.stats?.worldToolCalls !== 0) {
      this.diverged = true;
      return undefined;
    }
    this.consumed = seq + 1;
    return entry;
  }
  reconcileRecorded(seq: number, recordedHash: string, wasLive: boolean): void {
    if (this.diverged) return;
    if (wasLive) {
      this.diverged = true;
      return;
    }
    const entry = this.candidate.entries[seq];
    if (entry === undefined || entry.inputHash !== recordedHash) {
      this.diverged = true;
      return;
    }
    this.consumed = Math.max(this.consumed, seq + 1);
  }
  seed(): ActorSessionSeed | undefined {
    if (this.consumed === 0) return undefined;
    const last = this.candidate.entries[this.consumed - 1];
    if (last === undefined) return undefined;
    const seed: ActorSessionSeed = { sourceSessionId: this.candidate.transcriptSourceSessionId, messageCount: last.messageBoundary, };
    if (this.candidate.resolvedModel !== undefined)
      seed.resolvedModel = this.candidate.resolvedModel;
    if (this.candidate.modelProvenance !== undefined)
      seed.modelProvenance = this.candidate.modelProvenance;
    return seed;
  }
}
export class ImportedWorldQueue {
  private readonly cursors = new Map<string, number>();
  constructor(private readonly world: ReadonlyMap<string, (ImportedWorldEntry | null)[]>) {}
  take(hash: string): ImportedWorldEntry | undefined {
    const queue = this.world.get(hash);
    if (queue === undefined) return undefined;
    const cursor = this.cursors.get(hash) ?? 0;
    const entry = queue[cursor];
    if (entry === undefined) return undefined;
    this.cursors.set(hash, cursor + 1);
    return entry ?? undefined;
  }
}
export function matchImportedActor(
  cache: ImportedRunCache | undefined,
  spec: PersonaSpec,
): ImportedActorState | undefined {
  if (cache === undefined) return undefined;
  const name = spec.name;
  if (name === undefined || name === "") return undefined;
  const candidate = cache.actors.get(name);
  if (candidate === undefined) return undefined;
  if (canonicalJson(spec) !== canonicalJson(candidate.persona)) return undefined;
  return new ImportedActorState(candidate);
}
export function importedAskRecord(
  runId: string,
  instance: InstanceRef,
  actor: ActorRef,
  seq: number,
  hash: string,
  entry: ImportedAskEntry,
): NodeRecord {
  const record: NodeRecord = {
    runId,
    siteId: instance.siteId,
    ordinal: instance.ordinal,
    kind: "ask",
    actorSiteId: actor.siteId,
    actorOrdinal: actor.ordinal,
    actorSeq: seq,
    inputHash: hash,
    status: "completed",
    result: entry.result,
    messageBoundary: entry.messageBoundary,
  };
  if (entry.stats !== undefined) record.stats = entry.stats;
  return record;
}
