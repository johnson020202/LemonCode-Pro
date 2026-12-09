import { actorModelBindingOf } from "./actor-model-provenance.js";
import { describeCause } from "./scheduler-helpers.js";
import type { Actor, AskNode, SchedulerHost } from "./scheduler-types.js";
import { WorkflowError, type AskMessage, type SessionRef } from "./types.js";
export interface SchedulerDispatchSeam { readonly host: SchedulerHost; settleFailed(node: AskNode, error: WorkflowError): void; }
export async function dispatchAsk(seam: SchedulerDispatchSeam, node: AskNode): Promise<void> {
    const { host } = seam;
    const attempt = node.instance.attempt ?? 1;
    let session: SessionRef;
    try {
        session = await ensureActorSession(host, node.actor);
    }
    catch (cause) {
        if (host.isRunSettled() ||
            node.settled ||
            node.paused ||
            (node.instance.attempt ?? 1) !== attempt)
            return;
        seam.settleFailed(node, new WorkflowError("DriverError", `Failed to create the subagent session: ${describeCause(cause)}`, { cause }));
        return;
    }
    if (host.isRunSettled() ||
        node.settled ||
        node.paused ||
        (node.instance.attempt ?? 1) !== attempt ||
        node.actor.current !== node)
        return;
    host.record({ type: "node-dispatched", instance: node.instance });
    node.dispatched = true;
    const message: AskMessage = {
        instructions: node.instructions,
        ...(node.attachments === undefined ? {} : { attachments: node.attachments }),
        typed: node.spec.typed,
        schema: node.spec.schema,
    };
    host.driver.startAsk(session, node.instance, message);
}
function ensureActorSession(host: SchedulerHost, actor: Actor): Promise<SessionRef> {
    if (actor.sessionPromise !== undefined)
        return actor.sessionPromise;
    const seed = actor.imported?.seed();
    const promise = host.driver.createActorSession(actor.ref, actor.persona, seed).then((session) => {
        actor.session = session;
        const binding = host.driver.journal.getActor(host.runId, actor.ref.siteId, actor.ref.ordinal);
        host.driver.journal.putActor({
            runId: host.runId,
            siteId: actor.ref.siteId,
            ordinal: actor.ref.ordinal,
            name: actor.name,
            persona: actor.persona,
            sessionId: session.id,
            ...actorModelBindingOf(binding),
        });
        return session;
    });
    actor.sessionPromise = promise;
    return promise;
}
