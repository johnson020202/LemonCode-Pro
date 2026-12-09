import { actorModelBindingOf, type ActorModelBinding, type PersonaSpec } from "./actor-model-provenance.js";
import type { JournalStorePort } from "./journal-types.js";
export interface ActorRecord extends ActorModelBinding {
    runId: string;
    siteId: string;
    ordinal: number;
    name?: string;
    persona?: PersonaSpec;
    sessionId?: string;
}
export interface ActorSessionSeed extends ActorModelBinding { sourceSessionId: string; messageCount: number; }
export function putActorDefinition(journal: Pick<JournalStorePort, "getActor" | "putActor">, runId: string, ref: { siteId: string; ordinal: number; }, name: string | undefined, persona: PersonaSpec): void {
    const existing = journal.getActor(runId, ref.siteId, ref.ordinal);
    journal.putActor({
        runId,
        siteId: ref.siteId,
        ordinal: ref.ordinal,
        name,
        persona,
        sessionId: existing?.sessionId,
        ...actorModelBindingOf(existing),
    });
}
