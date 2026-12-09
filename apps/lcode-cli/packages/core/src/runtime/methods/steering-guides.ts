import { parseRuntimeInputPresentation } from "@lcode/contracts";
import { unpublishedPermissionGrants, recoverPendingPermissionGrant } from "../permission-grant-recovery.js";
import { runtimeInputMetadata } from "../../agent/runtime-input-presentation.js";
import { SessionEventType, createMessageId, traceContextToLogContext } from "../deps.js";
import type { MessageId, PendingTurnInput, SessionEvent, TraceContext } from "../deps.js";
import { buildUserContentFromTurn, measureUtf8Bytes, previewInput, resolveTurnAttachments } from "../helpers/index.js";
import type { ActiveTurnSteeringState, DrainedPendingInputDiagnostics } from "../types.js";
import { createRuntimeUserEntry, realUserRuntimeMetadata, type RuntimeMessageEntry } from "../../agent/message-history.js";
import type { AgentRuntimeInternal } from "../internal.js";
function pendingInputDelivery(pendingInput: PendingTurnInput | undefined): "guide" | "queue" {
    const delivery = pendingInput?.delivery ?? pendingInput?.intent?.admittedDelivery;
    return delivery === "guide" ? "guide" : "queue";
}
function firstInlineGuideIndex(activeTurn: ActiveTurnSteeringState): number {
    return activeTurn.pendingInputs.findIndex((pendingInput) => pendingInput.commandKind !== "sendGoalCommand" &&
        pendingInput.commandKind !== "compact" &&
        pendingInputDelivery(pendingInput) === "guide");
}
export function hasInlineGuidePendingInput(this: AgentRuntimeInternal, activeTurn: ActiveTurnSteeringState): boolean {
    const guideIndex = firstInlineGuideIndex(activeTurn);
    const pendingInput = guideIndex >= 0 ? activeTurn.pendingInputs[guideIndex] : undefined;
    return (this.activeTurn === activeTurn &&
        !this.permissionFullAccessPending &&
        !this.queueExternalDrainActive &&
        !this.pendingInputReservations.has(pendingInput?.id ?? "") &&
        pendingInput?.commandKind !== "sendGoalCommand" &&
        pendingInput?.commandKind !== "compact" &&
        pendingInputDelivery(pendingInput) === "guide");
}
export async function fallbackPendingGuidesToQueue(this: AgentRuntimeInternal, options: {
    activeTurn: ActiveTurnSteeringState;
    events?: SessionEvent[];
    reasonCode: "guide.noToolBoundary" | "guide.turnInterrupted";
    traceContext: TraceContext;
}): Promise<number> {
    if (this.activeTurn !== options.activeTurn)
        return 0;
    let changed = 0;
    for (const pendingInput of options.activeTurn.pendingInputs) {
        if (pendingInputDelivery(pendingInput) !== "guide")
            continue;
        const intent = pendingInput.intent
            ? {
                ...pendingInput.intent,
                admittedDelivery: "queue" as const,
                fallbackReasonCode: options.reasonCode,
            }
            : undefined;
        const event = this.createEvent(SessionEventType.TurnSteerDeliveryChanged, {
            admittedDelivery: "queue",
            fallbackReasonCode: options.reasonCode,
            ...(intent ? { intent } : {}),
            pendingInputId: pendingInput.id,
            requestedDelivery: "guide",
            targetTurnId: options.activeTurn.turnId,
        }, options.traceContext);
        await this.appendEvent(event, options.traceContext);
        options.events?.push(event);
        pendingInput.delivery = "queue";
        if (intent)
            pendingInput.intent = intent;
        changed += 1;
        this.logger?.debug("Guide input fell back to ordinary queue", {
            ...traceContextToLogContext(options.traceContext),
            event: "turn.guide.fell_back",
            fallbackReasonCode: options.reasonCode,
            module: "core.runtime",
            pendingInputId: pendingInput.id,
            status: "completed",
            targetTurnId: options.activeTurn.turnId,
        });
    }
    return changed;
}
export async function drainPendingInput(this: AgentRuntimeInternal, options: { activeTurn: ActiveTurnSteeringState; events: SessionEvent[]; traceContext: TraceContext; }): Promise<DrainedPendingInputDiagnostics | undefined> {
    if (this.permissionFullAccessPending || this.activeTurn !== options.activeTurn)
        return undefined;
    if (unpublishedPermissionGrants.has(this))
        await recoverPendingPermissionGrant(this);
    if (this.permissionFullAccessPending || this.activeTurn !== options.activeTurn)
        return undefined;
    this.pendingInputDrains = (this.pendingInputDrains ?? 0) + 1;
    try {
        return await drainPendingInputUnlocked.call(this, options);
    }
    finally {
        this.pendingInputDrains -= 1;
    }
}
async function drainPendingInputUnlocked(this: AgentRuntimeInternal, options: Parameters<typeof drainPendingInput>[0]): Promise<DrainedPendingInputDiagnostics | undefined> {
    const guideIndex = firstInlineGuideIndex(options.activeTurn);
    const pendingInput = guideIndex >= 0 ? options.activeTurn.pendingInputs[guideIndex] : undefined;
    if (!pendingInput)
        return undefined;
    if (this.pendingInputReservations.has(pendingInput.id))
        return undefined;
    options.activeTurn.pendingInputs.splice(guideIndex, 1);
    const pendingInputs = [pendingInput];
    const queryIds = pendingInput.queryId ? [pendingInput.queryId] : undefined;
    const drainTraceContext = pendingInput.queryId
        ? { ...options.traceContext, queryId: pendingInput.queryId }
        : options.traceContext;
    const drainedAt = Date.now();
    const inputPreviews = pendingInputs.map((pendingInput) => previewInput(pendingInput.input));
    const inputSizes = pendingInputs.map((pendingInput) => measureUtf8Bytes(pendingInput.input));
    const queuedDurationsMs = pendingInputs.map((pendingInput) => drainedAt - pendingInput.queuedAt.getTime());
    const messageIds: MessageId[] = [];
    const runtimeEntries: RuntimeMessageEntry[] = [];
    const drainedInputs: Array<{
        pendingInputId: string;
        messageId: MessageId;
        text: string;
        delivery?: "guide" | "queue";
        intent?: NonNullable<PendingTurnInput["intent"]>;
        toolDisallowlist?: readonly string[];
    }> = [];
    for (const pendingInput of pendingInputs) {
        const messageId = createMessageId();
        const delivery = pendingInput.delivery ?? "queue";
        const resolvedAttachments = await resolveTurnAttachments(pendingInput.attachments, {
            artifactStore: this.artifactStore,
            fileSystemPort: this.fileSystemPort,
            imageProcessorPort: this.imageProcessorPort,
            sessionId: this.sessionId,
            traceContext: drainTraceContext,
            turnId: options.activeTurn.turnId,
            workingDirectory: this.workingDirectory,
        });
        const inputPresentation = delivery === "guide" && !pendingInput.source && !pendingInput.attachments?.length
            ? parseRuntimeInputPresentation(pendingInput.inputPresentation)
            : undefined;
        const runtimeEntry = createRuntimeUserEntry(buildUserContentFromTurn(pendingInput.input, resolvedAttachments), runtimeInputMetadata(inputPresentation) ?? realUserRuntimeMetadata());
        this.messageHistory.addEntries([runtimeEntry]);
        runtimeEntries.push(runtimeEntry);
        await this.persistUserPrompt(messageId, pendingInput.input, resolvedAttachments, drainTraceContext, {
            steerDelivery: delivery,
            inputPresentation,
            sessionInputId: pendingInput.id,
            sourceCommandId: pendingInput.intent?.sourceCommandId ?? String(pendingInput.queryId ?? pendingInput.id),
            clientId: pendingInput.intent?.clientId,
            intent: pendingInput.intent,
        });
        messageIds.push(messageId);
        drainedInputs.push({
            pendingInputId: pendingInput.id,
            messageId,
            text: pendingInput.input,
            delivery,
            ...(pendingInput.intent ? { intent: pendingInput.intent } : {}),
            ...(pendingInput.toolDisallowlist ? { toolDisallowlist: pendingInput.toolDisallowlist } : {}),
        });
    }
    const pendingInputIds = pendingInputs.map((pendingInput) => pendingInput.id);
    const toolDisallowlist = [ ...new Set(pendingInputs.flatMap((pendingInput) => pendingInput.toolDisallowlist ?? [])), ];
    const event = this.createEvent(SessionEventType.TurnSteerDrained, {
        injectedMessageIds: messageIds,
        pendingInputIds,
        drainedInputs,
        ...(queryIds ? { queryIds } : {}),
        targetTurnId: options.activeTurn.turnId,
    }, drainTraceContext);
    await this.appendEvent(event, drainTraceContext);
    options.events.push(event);
    this.logger?.debug("Turn steer drained", {
        ...traceContextToLogContext(drainTraceContext),
        drainedCount: pendingInputs.length,
        event: "turn.steer.drained",
        injectedMessageIds: messageIds,
        inputPreviews,
        inputSizes,
        module: "core.runtime",
        pendingInputIds,
        queryIds,
        queuedDurationsMs,
        status: "completed",
        targetTurnId: options.activeTurn.turnId,
    });
    return {
        injectedMessageIds: messageIds,
        ...(pendingInput.intent ? { intent: pendingInput.intent } : {}),
        latestMessageId: messageIds.at(-1),
        pendingInputIds,
        queryIds,
        runtimeEntries,
        ...(toolDisallowlist.length > 0 ? { toolDisallowlist } : {}),
    };
}
