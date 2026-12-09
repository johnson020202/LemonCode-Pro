import { SessionEventType, createSessionEvent, traceContextToLogContext } from "../deps.js";
import type { PendingSteerInputInfo, TraceContext, TurnId } from "../deps.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { settleRemovedSessionInput } from "./steering-input-persistence.js";
export async function removePendingInputById(this: AgentRuntimeInternal, options: { pendingInputId: string; reason: "user_removed" | "promoted"; reservationId?: string; traceContext: TraceContext; }): Promise<boolean> {
    const reservationId = this.pendingInputReservations.get(options.pendingInputId);
    if (reservationId && reservationId !== options.reservationId)
        return false;
    const activeTurn = this.activeTurn;
    const index = activeTurn?.pendingInputs.findIndex((pendingInput) => pendingInput.id === options.pendingInputId) ?? -1;
    if (!activeTurn || index < 0) {
        return this.discardHeldPendingInputById(options.pendingInputId, options.traceContext, options.reservationId, options.reason);
    }
    await settleRemovedSessionInput(this, options.pendingInputId, options.reason);
    activeTurn.pendingInputs.splice(index, 1);
    const event = createSessionEvent(SessionEventType.TurnSteerDiscarded, this.sessionId, { pendingInputIds: [options.pendingInputId], reason: options.reason, targetTurnId: activeTurn.turnId, }, { traceId: activeTurn.traceContext.traceId, turnId: activeTurn.turnId, });
    await this.appendEvent(event, options.traceContext);
    this.pendingInputReservations.delete(options.pendingInputId);
    this.logger?.debug("Turn steer item removed", {
        ...traceContextToLogContext(options.traceContext),
        event: "turn.steer.removed",
        module: "core.runtime",
        pendingInputId: options.pendingInputId,
        status: "completed",
        targetTurnId: activeTurn.turnId,
    });
    return true;
}
export async function discardHeldPendingInputById(this: AgentRuntimeInternal, pendingInputId: string, traceContext: TraceContext, reservationId?: string, reason: "user_removed" | "promoted" = "user_removed"): Promise<boolean> {
    const currentReservation = this.pendingInputReservations.get(pendingInputId);
    if (currentReservation && currentReservation !== reservationId)
        return false;
    const projection = await this.rebuildProjection();
    const held = projection.pendingSteerInputs.find((item) => item.pendingInputId === pendingInputId);
    if (!held)
        return false;
    await settleRemovedSessionInput(this, pendingInputId, reason);
    const event = createSessionEvent(SessionEventType.TurnSteerDiscarded, this.sessionId, { pendingInputIds: [pendingInputId], reason, targetTurnId: held.targetTurnId, }, { traceId: traceContext.traceId, turnId: held.targetTurnId, });
    await this.appendEvent(event, traceContext);
    this.pendingInputReservations.delete(pendingInputId);
    this.logger?.debug("Turn steer item removed", {
        ...traceContextToLogContext(traceContext),
        event: "turn.steer.removed",
        module: "core.runtime",
        pendingInputId,
        status: "completed",
        targetTurnId: held.targetTurnId,
    });
    return true;
}
export async function clearAllPendingInputs(this: AgentRuntimeInternal, traceContext: TraceContext): Promise<number> {
    let cleared = 0;
    const activeTurn = this.activeTurn;
    if (activeTurn && activeTurn.pendingInputs.length > 0) {
        for (const item of activeTurn.pendingInputs) {
            await settleRemovedSessionInput(this, item.id, "user_removed");
        }
        const removed = activeTurn.pendingInputs.splice(0);
        cleared += removed.length;
        const event = createSessionEvent(SessionEventType.TurnSteerDiscarded, this.sessionId, { pendingInputIds: removed.map((item) => item.id), reason: "user_removed", targetTurnId: activeTurn.turnId, }, { traceId: activeTurn.traceContext.traceId, turnId: activeTurn.turnId, });
        await this.appendEvent(event, traceContext);
    }
    const projection = await this.rebuildProjection();
    const heldByTurn = new Map<TurnId, PendingSteerInputInfo[]>();
    for (const item of projection.pendingSteerInputs) {
        const group = heldByTurn.get(item.targetTurnId) ?? [];
        group.push(item);
        heldByTurn.set(item.targetTurnId, group);
    }
    for (const [targetTurnId, group] of heldByTurn) {
        for (const item of group) {
            await settleRemovedSessionInput(this, item.pendingInputId, "user_removed");
        }
        cleared += group.length;
        const event = createSessionEvent(SessionEventType.TurnSteerDiscarded, this.sessionId, { pendingInputIds: group.map((item) => item.pendingInputId), reason: "user_removed", targetTurnId, }, { traceId: traceContext.traceId, turnId: targetTurnId, });
        await this.appendEvent(event, traceContext);
    }
    return cleared;
}
