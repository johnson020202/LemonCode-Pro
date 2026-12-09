import type { ProductProjectionState } from "./product-projection-state.js";
import type { CanonicalUserIntentFact } from "./event-normalizer.js";
import type { ConversationDelta, TurnHeaderRow, UserInputRow } from "@lcode/shared/lcode-protocol-v4";
import { ms, rowBase, registerCanonicalUserRowTarget } from "./product-projection-rows.js";
import { applyBackgroundTaskNotification, removeConsumedBackgroundWorks } from "./product-projection-background.js";
import { controlPatch } from "./product-projection-session.js";
type TurnStartedHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "nextRowId" | "streamingTextRowId" | "streamingReasoningRowId" | "outputContinuationTextRowId" | "toolRowIdByCallId" | "backgroundLifecycleByWorkId" | "consumedBackgroundLifecycles" | "messageIdByRowId" | "entityIdByRowId" | "editTargetByEntityId" | "turnHeaderRowIdByTurnId" | "productTurnIdByRuntimeTurnId" | "runtimeTurnIdByProductTurnId" | "productTurnSplitOrdinalByRuntimeTurnId" | "currentProductTurnStartedAtMs" | "currentTurnId" | "currentTurnStartedModelOnly" | "lastTurnModel">;
export function onTurnStarted(host: TurnStartedHost, fact: CanonicalUserIntentFact): ConversationDelta[] {
    const event = fact.event;
    const runtimeTurnId = fact.runtimeTurnId;
    const turnId = fact.productTurnId;
    host.currentTurnId = runtimeTurnId;
    host.currentTurnStartedModelOnly = fact.visibility === "modelOnly";
    host.productTurnIdByRuntimeTurnId.delete(runtimeTurnId);
    if (turnId !== runtimeTurnId)
        host.productTurnIdByRuntimeTurnId.set(runtimeTurnId, turnId);
    host.runtimeTurnIdByProductTurnId.set(turnId, runtimeTurnId);
    host.productTurnSplitOrdinalByRuntimeTurnId.delete(runtimeTurnId);
    host.currentProductTurnStartedAtMs = ms(event);
    host.streamingTextRowId = null;
    host.streamingReasoningRowId = null;
    host.outputContinuationTextRowId = null;
    const deltas: ConversationDelta[] = [ ...applyBackgroundTaskNotification(host, fact), ...removeConsumedBackgroundWorks(host), ];
    const sharedContextRef = fact.sharedContextRefs?.[0];
    if (sharedContextRef &&
        host.snapshot.sharedContextImport &&
        "contextId" in host.snapshot.sharedContextImport &&
        host.snapshot.sharedContextImport.contextId === sharedContextRef.context_id &&
        (host.snapshot.sharedContextImport.status === "pending" ||
            host.snapshot.sharedContextImport.status === "reserved")) {
        const sharedContextImport = { ...host.snapshot.sharedContextImport, status: "attached" as const, };
        host.snapshot = { ...host.snapshot, sharedContextImport };
        deltas.push({ op: "state.updated", patch: { sharedContextImport } });
    }
    const config = host.snapshot.config;
    const hasModel = config.provider !== "" && config.model !== "";
    if (hasModel && host.lastTurnModel.kind === "sourceLess") {
        deltas.push({
            op: "row.appended",
            row: {
                ...rowBase(host, event, turnId, `model-initial:${turnId}:${config.provider}/${config.model}`),
                kind: "timelineMarker",
                lane: "lightBoundary",
                marker: {
                    type: "modelChange",
                    toProvider: config.provider,
                    toModel: config.model,
                    toThought: config.thought,
                },
            },
        });
    }
    else if (hasModel &&
        host.lastTurnModel.kind === "known" &&
        (host.lastTurnModel.provider !== config.provider || host.lastTurnModel.model !== config.model)) {
        deltas.push({
            op: "row.appended",
            row: {
                ...rowBase(host, event, turnId, `model-change:${turnId}:${host.lastTurnModel.provider}/${host.lastTurnModel.model}->${config.provider}/${config.model}`),
                kind: "timelineMarker",
                lane: "lightBoundary",
                marker: {
                    type: "modelChange",
                    fromProvider: host.lastTurnModel.provider,
                    fromModel: host.lastTurnModel.model,
                    toProvider: config.provider,
                    toModel: config.model,
                    toThought: config.thought,
                },
            },
        });
    }
    if (hasModel) {
        host.lastTurnModel = { kind: "known", provider: config.provider, model: config.model, thought: config.thought, };
    }
    const headerBase = rowBase(host, event, turnId, turnId);
    const header: TurnHeaderRow = {
        ...headerBase,
        kind: "turnHeader",
        origin: fact.turnHeaderOrigin,
        executionKind: fact.executionKind,
        ...(fact.sourceCommandId ? { sourceCommandId: fact.sourceCommandId } : {}),
        ...(fact.originMeta ? { originMeta: fact.originMeta } : {}),
        ...(fact.workflowLaunch ? { workflowLaunch: fact.workflowLaunch } : {}),
        state: "running",
        startedAt: headerBase.createdAt,
    };
    host.turnHeaderRowIdByTurnId.set(turnId, header.rowId);
    deltas.push({ op: "row.appended", row: header });
    if (fact.visibility === "visible") {
        const base = rowBase(host, event, turnId, fact.entityId);
        const rootSourceCommandId = fact.provenance?.sourceCommandId ?? fact.sourceCommandId;
        const attachments = fact.attachments?.map((attachment, index) => ({ ...attachment, ref: attachment.ref ?? `turn-attachment/${base.rowId}/${index}`, }));
        const row: UserInputRow = {
            ...base,
            kind: "userInput",
            text: fact.input,
            origin: fact.origin,
            ...(fact.sourceCommandId ? { sourceCommandId: fact.sourceCommandId } : {}),
            ...(rootSourceCommandId ? { rootSourceCommandId } : {}),
            ...(fact.clientId ? { clientId: fact.clientId } : {}),
            ...(fact.workflowLaunch ? { workflowLaunch: fact.workflowLaunch } : {}),
            ...(fact.epilogueStart === undefined ? {} : { epilogueStart: fact.epilogueStart }),
            ...(attachments && attachments.length > 0 ? { attachments } : {}),
        };
        registerCanonicalUserRowTarget(host, row.rowId, fact.entityId, fact.transcriptMessageId
            ? {
                entityId: fact.entityId,
                productTurnId: fact.productTurnId,
                transcriptMessageId: fact.transcriptMessageId,
                coveredByStableCompact: false,
                intent: {
                    kind: fact.intentKind,
                    text: fact.intentText,
                    ...(fact.sourceCommandId ? { sourceCommandId: fact.sourceCommandId } : {}),
                    ...(fact.clientId ? { clientId: fact.clientId } : {}),
                    ...(fact.attachments ? { attachments: fact.attachments } : {}),
                    ...(fact.queueItemId ? { queueItemId: fact.queueItemId } : {}),
                    ...(fact.admissionSeq !== undefined ? { admissionSeq: fact.admissionSeq } : {}),
                    ...(fact.admittedAt !== undefined ? { admittedAt: fact.admittedAt } : {}),
                    ...(fact.requestedDelivery ? { requestedDelivery: fact.requestedDelivery } : {}),
                    ...(fact.admittedDelivery ? { admittedDelivery: fact.admittedDelivery } : {}),
                    ...(fact.fallbackReasonCode ? { fallbackReasonCode: fact.fallbackReasonCode } : {}),
                    ...(fact.modelSelection ? { modelSelection: fact.modelSelection } : {}),
                    ...(fact.mode ? { mode: fact.mode } : {}),
                    ...(fact.planEnabled !== undefined ? { planEnabled: fact.planEnabled } : {}),
                    ...(fact.provenance ? { provenance: fact.provenance } : {}),
                },
            }
            : undefined);
        deltas.push({ op: "row.appended", row, });
    }
    if (fact.executionKind === "agent") {
        deltas.push({
            op: "state.updated",
            patch: controlPatch(host, {
                phase: "running",
                sessionEnded: false,
                canStop: true,
                stopState: "stoppable",
                stopTargetKind: "assistant",
                activeWorks: [
                    {
                        kind: fact.origin === "goalContinuation" ? "goalContinuation" : "primaryTurn",
                        ...(fact.foregroundExecutionId
                            ? { foregroundExecutionId: fact.foregroundExecutionId }
                            : {}),
                        startedAt: ms(event),
                    },
                ],
                lastError: null,
                apiRetry: null,
            }),
        });
    }
    return deltas;
}
