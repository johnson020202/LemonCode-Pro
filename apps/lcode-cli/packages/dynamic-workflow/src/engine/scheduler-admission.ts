import type { Actor, AskNode, SchedulerHost } from "./scheduler-types.js";
import type { InstanceRef } from "./types.js";
type AdmissionEvent = NonNullable<AskNode["lastAdmission"]>;
function sameAttempt(left: InstanceRef | undefined, right: InstanceRef | undefined): boolean {
    if (left === undefined || right === undefined)
        return left === right;
    return (left.siteId === right.siteId &&
        left.ordinal === right.ordinal &&
        (left.attempt ?? 1) === (right.attempt ?? 1));
}
export function clearActorAdmission(host: SchedulerHost, node: AskNode): void {
    const previous = node.lastAdmission;
    node.lastAdmission = undefined;
    if (host.isRunSettled() ||
        node.settled ||
        node.paused ||
        node.dispatched ||
        previous === undefined ||
        !sameAttempt(previous.instance, node.instance))
        return;
    host.record({ type: "node-admission", instance: { ...node.instance }, cause: null });
}
export function observeActorAdmission(host: SchedulerHost, actor: Actor, activeAsks: number): void {
    if (host.isRunSettled())
        return;
    let predecessor = actor.paused ?? actor.current;
    for (const node of actor.liveQueue) {
        if (node.settled || node.paused || node.dispatched)
            continue;
        const blockedBy = predecessor?.instance;
        const cause = blockedBy !== undefined
            ? "actor-fifo"
            : activeAsks >= host.caps.maxConcurrency
                ? "run-capacity"
                : undefined;
        predecessor = node;
        if (cause === undefined)
            continue;
        const previous = node.lastAdmission;
        if (previous?.cause === cause &&
            sameAttempt(previous.instance, node.instance) &&
            sameAttempt(previous.blockedBy, blockedBy))
            continue;
        const event: AdmissionEvent = {
            type: "node-admission",
            instance: { ...node.instance },
            cause,
            ...(blockedBy === undefined ? {} : { blockedBy: { ...blockedBy } }),
        };
        node.lastAdmission = event;
        host.record(event);
    }
}
