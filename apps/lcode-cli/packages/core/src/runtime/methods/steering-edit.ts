import { SessionEventType, createSessionEvent } from "../deps.js";
import type { TraceContext } from "../deps.js";
import { measureUtf8Bytes, previewInput } from "../helpers/index.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { persistSessionInputUpdates } from "./steering-input-persistence.js";
export async function editPendingInputById(this: AgentRuntimeInternal, options: { pendingInputId: string; newText: string; traceContext: TraceContext; }): Promise<boolean> {
    const activeTurn = this.activeTurn;
    const pendingInput = activeTurn?.pendingInputs.find((item) => item.id === options.pendingInputId);
    if (!activeTurn || !pendingInput) {
        const projection = await this.rebuildProjection();
        const held = projection.pendingSteerInputs.find((item) => item.pendingInputId === options.pendingInputId);
        if (!held)
            return false;
        await persistSessionInputUpdates(this, [{ id: held.pendingInputId, text: options.newText }]);
        const event = createSessionEvent(SessionEventType.TurnSteerQueued, this.sessionId, {
            pendingInputId: held.pendingInputId,
            input: options.newText,
            inputPreview: previewInput(options.newText),
            inputSize: measureUtf8Bytes(options.newText),
            ...(held.commandKind ? { commandKind: held.commandKind } : {}),
            ...(held.intent ? { intent: held.intent } : {}),
            ...(held.toolDisallowlist ? { toolDisallowlist: held.toolDisallowlist } : {}),
            queueLength: projection.pendingSteerInputs.length,
            targetTurnId: held.targetTurnId,
        }, { traceId: options.traceContext.traceId, turnId: held.targetTurnId, });
        await this.appendEvent(event, options.traceContext);
        return true;
    }
    await persistSessionInputUpdates(this, [{ id: pendingInput.id, text: options.newText }]);
    pendingInput.input = options.newText;
    const event = createSessionEvent(SessionEventType.TurnSteerQueued, this.sessionId, {
        pendingInputId: pendingInput.id,
        queryId: pendingInput.queryId,
        input: options.newText,
        inputPreview: previewInput(options.newText),
        inputSize: measureUtf8Bytes(options.newText),
        ...(pendingInput.commandKind ? { commandKind: pendingInput.commandKind } : {}),
        ...(pendingInput.delivery ? { delivery: pendingInput.delivery } : {}),
        ...(pendingInput.inputPresentation
            ? { inputPresentation: pendingInput.inputPresentation }
            : {}),
        ...(pendingInput.intent ? { intent: pendingInput.intent } : {}),
        ...(pendingInput.toolDisallowlist ? { toolDisallowlist: pendingInput.toolDisallowlist } : {}),
        queueLength: activeTurn.pendingInputs.length,
        targetTurnId: activeTurn.turnId,
    }, { traceId: activeTurn.traceContext.traceId, turnId: activeTurn.turnId, });
    await this.appendEvent(event, options.traceContext);
    return true;
}
export async function reorderPendingInput(this: AgentRuntimeInternal, options: { pendingInputId: string; beforePendingInputId: string | null; traceContext: TraceContext; }): Promise<boolean> {
    const activeTurn = this.activeTurn;
    const fromIndexActive = activeTurn?.pendingInputs.findIndex((item) => item.id === options.pendingInputId) ?? -1;
    if (!activeTurn || fromIndexActive < 0) {
        const projection = await this.rebuildProjection();
        const heldIds = projection.pendingSteerInputs.map((item) => item.pendingInputId);
        const fromIndex = heldIds.indexOf(options.pendingInputId);
        if (fromIndex < 0)
            return false;
        heldIds.splice(fromIndex, 1);
        if (options.beforePendingInputId === null) {
            heldIds.push(options.pendingInputId);
        }
        else {
            const beforeIndex = heldIds.indexOf(options.beforePendingInputId);
            if (beforeIndex < 0) {
                heldIds.push(options.pendingInputId);
            }
            else {
                heldIds.splice(beforeIndex, 0, options.pendingInputId);
            }
        }
        await persistSessionInputUpdates(this, heldIds.map((id, queuePosition) => ({ id, queuePosition })));
        const targetTurnId = projection.pendingSteerInputs.find((item) => item.pendingInputId === options.pendingInputId)
            ?.targetTurnId ?? projection.pendingSteerInputs[0]!.targetTurnId;
        const event = createSessionEvent(SessionEventType.TurnSteerReordered, this.sessionId, { orderedPendingInputIds: heldIds, targetTurnId, }, { traceId: options.traceContext.traceId, turnId: targetTurnId, });
        await this.appendEvent(event, options.traceContext);
        return true;
    }
    const items = [...activeTurn.pendingInputs];
    const fromIndex = items.findIndex((item) => item.id === options.pendingInputId);
    if (fromIndex < 0)
        return false;
    const [moved] = items.splice(fromIndex, 1);
    if (!moved)
        return false;
    if (options.beforePendingInputId === null) {
        items.push(moved);
    }
    else {
        const beforeIndex = items.findIndex((item) => item.id === options.beforePendingInputId);
        if (beforeIndex < 0) {
            items.push(moved);
        }
        else {
            items.splice(beforeIndex, 0, moved);
        }
    }
    const reorderedItems = items.map((item, index) => item.intent ? { ...item, intent: { ...item.intent, queuePosition: index } } : item);
    await persistSessionInputUpdates(this, reorderedItems.map((item, queuePosition) => ({ id: item.id, queuePosition })));
    activeTurn.pendingInputs.splice(0, activeTurn.pendingInputs.length, ...reorderedItems);
    const event = createSessionEvent(SessionEventType.TurnSteerReordered, this.sessionId, { orderedPendingInputIds: reorderedItems.map((item) => item.id), targetTurnId: activeTurn.turnId, }, { traceId: activeTurn.traceContext.traceId, turnId: activeTurn.turnId, });
    await this.appendEvent(event, options.traceContext);
    return true;
}
