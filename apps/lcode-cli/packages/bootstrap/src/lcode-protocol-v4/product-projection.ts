import type { ProductProjectionState, SessionConfigSeed, SessionUsageSeed, SessionSubagentsSeed, ConversationEditTarget, ConversationRowTargetAction, ConversationRowTargetResolution, StableForkCandidateResolution } from "./product-projection-state.js";
import { createInitialConversationSnapshot } from "./projection-state.js";
import type { ConversationSnapshot, ConversationRowTarget, ConversationDelta } from "@lcode/shared/lcode-protocol-v4";
import type { ConversationNormalizationDiagnostic } from "./event-normalizer.js";
import { establishedStreamingAppend } from "./product-projection-model-stream.js";
import type { SessionEvent } from "@lcode/contracts";
import { seedConfig, seedUsage } from "./product-projection-model-config.js";
import { seedSharedContextImport } from "./product-projection-session.js";
import { seedSubagents } from "./product-projection-subagent-manifest.js";
import { resolveEditTarget, resolveEditTargetByEntityId, resolveRowActionTarget, getMessageIdsForTurnRow, isLatestAssistantSegmentRow, resolveStableForkCandidate, isLatestRetryAssistantRow, isLatestEditableUserRow, getTurnIdForRow, getTurnRewindAnchor } from "./product-projection-targets.js";
import { applyEventInternal, beginHydrationReplay, applyHydrationEvent, completeHydrationReplay, cloneProjectionState, adoptProjectionState } from "./product-projection-transaction.js";
export type { SessionConfigSeed, SessionUsageSeed, SessionSubagentsSeed, StableForkCandidate, StableForkCandidateResolution, ConversationEditTarget, ConversationRowTargetAction, ConversationRowTargetResolution } from "./product-projection-state.js";
export class ProductProjection {
    private snapshot: ProductProjectionState["snapshot"];
    private rowIndexById: ProductProjectionState["rowIndexById"] = new Map();
    private hydrationAccumulator: ProductProjectionState["hydrationAccumulator"] = null;
    private nextRowId: ProductProjectionState["nextRowId"] = 1;
    private streamingTextRowId: ProductProjectionState["streamingTextRowId"] = null;
    private streamingReasoningRowId: ProductProjectionState["streamingReasoningRowId"] = null;
    private outputContinuationTextRowId: ProductProjectionState["outputContinuationTextRowId"] = null;
    private toolRowIdByCallId: ProductProjectionState["toolRowIdByCallId"] = new Map();
    private latestListAppsSnapshot: ProductProjectionState["latestListAppsSnapshot"] = new Map();
    private openForegroundToolCallIds: ProductProjectionState["openForegroundToolCallIds"] = new Set();
    private fileToolInputPreviewByCallId: ProductProjectionState["fileToolInputPreviewByCallId"] = new Map();
    private subagentRowIdByAgentId: ProductProjectionState["subagentRowIdByAgentId"] = new Map();
    private backgroundLifecycleByWorkId: ProductProjectionState["backgroundLifecycleByWorkId"] = new Map();
    private consumedBackgroundLifecycles: ProductProjectionState["consumedBackgroundLifecycles"] = new Set();
    private hookRowIdByInvocationId: ProductProjectionState["hookRowIdByInvocationId"] = new Map();
    private pendingSessionHookInvocations: ProductProjectionState["pendingSessionHookInvocations"] = new Map();
    private rewoundHookInvocationIds: ProductProjectionState["rewoundHookInvocationIds"] = new Set();
    private invalidSubagentChildSessionIds: ProductProjectionState["invalidSubagentChildSessionIds"] = new Set();
    private messageIdByRowId: ProductProjectionState["messageIdByRowId"] = new Map();
    private outputContinuationRowIdByMessageId: ProductProjectionState["outputContinuationRowIdByMessageId"] = new Map();
    private entityIdByRowId: ProductProjectionState["entityIdByRowId"] = new Map();
    private editTargetByEntityId: ProductProjectionState["editTargetByEntityId"] = new Map();
    private currentEditableEntityId: ProductProjectionState["currentEditableEntityId"] = null;
    private stableCompactCoverageBoundaryRowId: ProductProjectionState["stableCompactCoverageBoundaryRowId"] = null;
    private turnHeaderRowIdByTurnId: ProductProjectionState["turnHeaderRowIdByTurnId"] = new Map();
    private compactMarkerRowIdByOperationId: ProductProjectionState["compactMarkerRowIdByOperationId"] = new Map();
    private goalVerifyMarkerRowIdByLifecycleKey: ProductProjectionState["goalVerifyMarkerRowIdByLifecycleKey"] = new Map();
    private productTurnIdByRuntimeTurnId: ProductProjectionState["productTurnIdByRuntimeTurnId"] = new Map();
    private runtimeTurnIdByProductTurnId: ProductProjectionState["runtimeTurnIdByProductTurnId"] = new Map();
    private productTurnSplitOrdinalByRuntimeTurnId: ProductProjectionState["productTurnSplitOrdinalByRuntimeTurnId"] = new Map();
    private currentProductTurnStartedAtMs: ProductProjectionState["currentProductTurnStartedAtMs"] = null;
    private deliveryByPendingInputId: ProductProjectionState["deliveryByPendingInputId"] = new Map();
    private currentTurnId: ProductProjectionState["currentTurnId"] = null;
    private currentTurnStartedModelOnly: ProductProjectionState["currentTurnStartedModelOnly"] = false;
    private contextWindowState: ProductProjectionState["contextWindowState"] = { maxTokens: null, touchedByEvent: false, usedTokens: 0, };
    private lastTurnModel: ProductProjectionState["lastTurnModel"] = { kind: "silentInitial" };
    private configModelTouchedByEvent: ProductProjectionState["configModelTouchedByEvent"] = false;
    private configThoughtLevelsTouchedByEvent: ProductProjectionState["configThoughtLevelsTouchedByEvent"] = false;
    private configModeTouchedByEvent: ProductProjectionState["configModeTouchedByEvent"] = false;
    private executionFailoverRevision: ProductProjectionState["executionFailoverRevision"] = 0;
    private executionFailoverEpochStartSequence: ProductProjectionState["executionFailoverEpochStartSequence"] = -1;
    private droppedContentStreamEventCount: ProductProjectionState["droppedContentStreamEventCount"] = 0;
    private normalizationDiagnostics: ProductProjectionState["normalizationDiagnostics"] = [];
    constructor(sessionId: string, logEpoch: string) {
        this.snapshot = createInitialConversationSnapshot(sessionId, logEpoch);
    }
    private get projectionState(): ProductProjectionState {
        return this as unknown as ProductProjectionState;
    }
    getSnapshot(): ConversationSnapshot {
        return this.snapshot;
    }
    getDroppedContentStreamEventCount(): number {
        return this.droppedContentStreamEventCount;
    }
    getNormalizationDiagnostics(): readonly ConversationNormalizationDiagnostic[] {
        return this.normalizationDiagnostics;
    }
    establishedStreamingAppend(event: SessionEvent): string | null {
        return establishedStreamingAppend(this.projectionState, event);
    }
    seedConfig(seed: SessionConfigSeed): void {
        seedConfig(this.projectionState, seed);
    }
    seedSharedContextImport(source: ConversationSnapshot["sharedContextImport"] | null | undefined): void {
        seedSharedContextImport(this.projectionState, source);
    }
    seedUsage(seed: SessionUsageSeed): void {
        seedUsage(this.projectionState, seed);
    }
    seedSubagents(seed: SessionSubagentsSeed): void {
        seedSubagents(this.projectionState, seed);
    }
    getMessageIdForRow(rowId: number): string | null {
        return this.messageIdByRowId.get(rowId) ?? null;
    }
    getEntityIdForRow(rowId: number): string | null {
        return this.entityIdByRowId.get(rowId) ?? null;
    }
    resolveEditTarget(rowId: number): ConversationEditTarget | null {
        return resolveEditTarget(this.projectionState, rowId);
    }
    resolveEditTargetByEntityId(entityId: string): ConversationEditTarget | null {
        return resolveEditTargetByEntityId(this.projectionState, entityId);
    }
    resolveRowActionTarget(target: ConversationRowTarget, action: ConversationRowTargetAction): ConversationRowTargetResolution {
        return resolveRowActionTarget(this.projectionState, target, action);
    }
    getMessageIdsForTurnRow(rowId: number): string[] {
        return getMessageIdsForTurnRow(this.projectionState, rowId);
    }
    isLatestAssistantSegmentRow(rowId: number): boolean {
        return isLatestAssistantSegmentRow(this.projectionState, rowId);
    }
    resolveStableForkCandidate(rowId: number): StableForkCandidateResolution {
        return resolveStableForkCandidate(this.projectionState, rowId);
    }
    isLatestRetryAssistantRow(rowId: number): boolean {
        return isLatestRetryAssistantRow(this.projectionState, rowId);
    }
    isLatestEditableUserRow(rowId: number): boolean {
        return isLatestEditableUserRow(this.projectionState, rowId);
    }
    getTurnIdForRow(rowId: number): string | null {
        return getTurnIdForRow(this.projectionState, rowId);
    }
    applyEvent(event: SessionEvent): ConversationDelta[] {
        return applyEventInternal(this.projectionState, event, true);
    }
    beginHydrationReplay(): void {
        beginHydrationReplay(this.projectionState);
    }
    applyHydrationEvent(event: SessionEvent): ConversationDelta[] {
        return applyHydrationEvent(this.projectionState, event);
    }
    completeHydrationReplay(): ConversationDelta[] {
        return completeHydrationReplay(this.projectionState);
    }
    applyEventAtomically(event: SessionEvent, accept: (snapshot: ConversationSnapshot) => boolean): ConversationDelta[] | null {
        const candidate = this.cloneProjection();
        const deltas = candidate.applyEvent(event);
        if (!accept(candidate.snapshot))
            return null;
        this.adoptProjection(candidate);
        return deltas;
    }
    private cloneProjection(): ProductProjection {
        const clone = Object.create(ProductProjection.prototype) as ProductProjection;
        cloneProjectionState(this.projectionState, clone.projectionState);
        return clone;
    }
    private adoptProjection(candidate: ProductProjection): void {
        adoptProjectionState(this.projectionState, candidate.projectionState);
    }
    getTurnRewindAnchor(rowId: number): string | null {
        return getTurnRewindAnchor(this.projectionState, rowId);
    }
}
