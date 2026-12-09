import type { Logger, SessionId } from "@lcode/contracts";
import type { ActorRecord, ImportedActorCandidate, ImportedAskEntry, ImportedRunCache, ImportedWorldEntry, NodeRecord, RunRecord } from "@lcode/dynamic-workflow";
import { TERMINAL_RUN_STATUSES } from "./dynamic-workflow-run-observation.js";
import type { ActorTranscriptStore } from "./workflow-actor-transcript.js";
interface ImportedCacheJournalReader {
  getRun(runId: string): RunRecord | undefined;
  listActors(runId: string): ActorRecord[];
  listNodes(runId: string): NodeRecord[];
}
type ImportedCacheRefusalReason = | "run_not_found" | "not_amendable" | "missing_boundaries";
type BuildImportedCacheResult = | { ok: true; cache: ImportedRunCache; resumedFrom: string } | { ok: false; reason: ImportedCacheRefusalReason };
type AmendPreflightRefusalReason = Exclude<ImportedCacheRefusalReason, "not_amendable">;
type AmendPreflightResult = | { ok: true; run: RunRecord } | { ok: false; reason: AmendPreflightRefusalReason };
export function preflightAmendImport(
  journal: Pick<ImportedCacheJournalReader, "getRun" | "listNodes">,
  predecessorRunId: string,
): AmendPreflightResult {
  const run = journal.getRun(predecessorRunId);
  if (run === undefined) return { ok: false, reason: "run_not_found" };
  if (!completedAsksHaveBoundaries(journal.listNodes(predecessorRunId))) {
    return { ok: false, reason: "missing_boundaries" };
  }
  return { ok: true, run };
}
function completedAsksHaveBoundaries(nodes: readonly NodeRecord[]): boolean {
  for (const node of nodes) {
    if (node.kind !== "ask" || node.status !== "completed") continue;
    if (node.messageBoundary === undefined) return false;
  }
  return true;
}
interface AmendImportDeps { journal: ImportedCacheJournalReader; actorTranscriptStore?: ActorTranscriptStore; logger?: Logger; }
export async function buildImportedCache(
  deps: AmendImportDeps,
  predecessorRunId: string,
): Promise<BuildImportedCacheResult> {
  const { actorTranscriptStore: transcripts, journal, logger } = deps;
  const run = journal.getRun(predecessorRunId);
  if (run === undefined) return { ok: false, reason: "run_not_found" };
  if (!TERMINAL_RUN_STATUSES.has(run.status)) return { ok: false, reason: "not_amendable" };
  const nodes = journal.listNodes(predecessorRunId);
  if (!completedAsksHaveBoundaries(nodes)) return { ok: false, reason: "missing_boundaries" };
  const actors = new Map<string, ImportedActorCandidate>();
  for (const record of namedUniqueActors(journal.listActors(predecessorRunId), logger)) {
    const name = record.name!;
    const candidate = await buildActorCandidate({
      actor: record,
      journal,
      ...(logger === undefined ? {} : { logger }),
      nodes,
      predecessorRunId,
      ...(transcripts === undefined ? {} : { transcripts }),
    });
    if (candidate !== undefined) actors.set(name, candidate);
  }
  return { ok: true, cache: { actors, world: buildWorldQueues(nodes) }, resumedFrom: predecessorRunId, };
}
function namedUniqueActors(records: ActorRecord[], logger?: Logger): ActorRecord[] {
  const byName = new Map<string, ActorRecord[]>();
  for (const record of records) {
    const name = record.name;
    if (name === undefined || name === "") continue;
    const bucket = byName.get(name);
    if (bucket === undefined) byName.set(name, [record]);
    else bucket.push(record);
  }
  const unique: ActorRecord[] = [];
  for (const [name, bucket] of byName) {
    if (bucket.length === 1) {
      unique.push(bucket[0]!);
      continue;
    }
    logger?.warn?.("Dynamic workflow amend: duplicate actor name in predecessor, skipped", { actorName: name, count: bucket.length, event: "dynamic_workflow.amend.duplicate_actor_name", module: "bootstrap.app", });
  }
  return unique;
}
async function buildActorCandidate(input: {
  actor: ActorRecord;
  journal: ImportedCacheJournalReader;
  logger?: Logger;
  nodes: NodeRecord[];
  predecessorRunId: string;
  transcripts?: ActorTranscriptStore;
}): Promise<ImportedActorCandidate | undefined> {
  const { actor, journal, logger, nodes, predecessorRunId, transcripts } = input;
  const name = actor.name!;
  if (actor.persona === undefined) return undefined;
  const entries = completedAskPrefix(nodes, actor);
  if (entries.length === 0) return undefined;
  const source = resolveTranscriptSource({ actorName: name, journal, startRunId: predecessorRunId, });
  if (source === undefined) {
    logger?.info?.("Dynamic workflow amend: no transcript source for actor, import dropped", { actorName: name, event: "dynamic_workflow.amend.transcript_source_missing", module: "bootstrap.app", runId: predecessorRunId, });
    return undefined;
  }
  const boundary = entries[entries.length - 1]!.messageBoundary;
  if (
    transcripts !== undefined &&
    !(await honorsBoundary(transcripts, source.sessionId, boundary))
  ) {
    logger?.warn?.(
      "Dynamic workflow amend: transcript source shorter than boundary, import dropped",
      {
        actorName: name,
        event: "dynamic_workflow.amend.transcript_source_short",
        messageBoundary: boundary,
        module: "bootstrap.app",
        sessionId: source.sessionId,
      },
    );
    return undefined;
  }
  return {
    persona: actor.persona,
    entries,
    transcriptSourceSessionId: source.sessionId,
    ...(source.resolvedModel === undefined ? {} : { resolvedModel: source.resolvedModel }),
    ...(source.modelProvenance === undefined ? {} : { modelProvenance: source.modelProvenance }),
  };
}
function completedAskPrefix(nodes: NodeRecord[], actor: ActorRecord): ImportedAskEntry[] {
  const bySeq = new Map<number, NodeRecord>();
  for (const node of nodes) {
    if (node.kind !== "ask") continue;
    if (node.actorSiteId !== actor.siteId || node.actorOrdinal !== actor.ordinal) continue;
    if (node.actorSeq === undefined) continue;
    bySeq.set(node.actorSeq, node);
  }
  const entries: ImportedAskEntry[] = [];
  for (let seq = 0; ; seq++) {
    const node = bySeq.get(seq);
    if (node === undefined || node.status !== "completed") break;
    const entry: ImportedAskEntry = { inputHash: node.inputHash, result: node.result, messageBoundary: node.messageBoundary!, };
    if (node.stats !== undefined) entry.stats = node.stats;
    entries.push(entry);
  }
  return entries;
}
function resolveTranscriptSource(input: { actorName: string; journal: ImportedCacheJournalReader; startRunId: string; }): ({ sessionId: string } & Pick<ActorRecord, "resolvedModel" | "modelProvenance">) | undefined {
  const { actorName, journal, startRunId } = input;
  const seen = new Set<string>();
  let runId: string | undefined = startRunId;
  while (runId !== undefined && !seen.has(runId)) {
    seen.add(runId);
    const matches = journal.listActors(runId).filter((actor) => actor.name === actorName);
    if (matches.length !== 1) return undefined;
    const actor = matches[0]!;
    if (actor.sessionId !== undefined) {
      return {
        sessionId: actor.sessionId,
        ...(actor.resolvedModel === undefined ? {} : { resolvedModel: actor.resolvedModel }),
        ...(actor.modelProvenance === undefined ? {} : { modelProvenance: actor.modelProvenance }),
      };
    }
    runId = journal.getRun(runId)?.resumedFrom;
  }
  return undefined;
}
async function honorsBoundary(
  transcripts: ActorTranscriptStore,
  sessionId: string,
  boundary: number,
): Promise<boolean> {
  try {
    const messages = await transcripts.messages({ sessionID: sessionId as SessionId });
    return messages.length >= boundary;
  } catch {
    return false;
  }
}
function buildWorldQueues(nodes: NodeRecord[]): ReadonlyMap<string, (ImportedWorldEntry | null)[]> {
  const world = new Map<string, (ImportedWorldEntry | null)[]>();
  for (const node of nodes) {
    if (node.kind !== "world-read" && node.kind !== "world-run") continue;
    const queue = world.get(node.inputHash);
    const entry: ImportedWorldEntry | null =
      node.status === "completed"
        ? { inputHash: node.inputHash, kind: node.kind, result: node.result }
        : null;
    if (queue === undefined) world.set(node.inputHash, [entry]);
    else queue.push(entry);
  }
  return world;
}
export async function rebuildImportedCacheForResume(
  deps: AmendImportDeps,
  run: { runId: string; predecessorRunId: string },
): Promise<ImportedRunCache | undefined> {
  const { predecessorRunId, runId } = run;
  const built = await buildImportedCache(deps, predecessorRunId);
  if (built.ok) return built.cache;
  deps.logger?.info?.("Dynamic workflow amend cache rebuild skipped; resuming without it", { event: "dynamic_workflow.amend.rebuild_skipped", module: "bootstrap.app", reason: built.reason, resumedFrom: predecessorRunId, runId, });
  return undefined;
}
