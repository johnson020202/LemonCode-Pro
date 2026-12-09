import type { AgentRuntimeInternal } from "../internal.js";
import type { RegularTurnLoopState } from "./turn-loop-state.js";
import { applySubmissionExecutionState, sameModelSelection } from "./turn-model.js";
import { rebuildContextPrefix } from "./context-refresh.js";
import { appendTurnRequestEntries } from "./turn-output-token-continuation.js";
import { applyRuntimeExecutionState } from "../execution-state.js";
export async function drainInlineGuideForNextRequest(runtime: AgentRuntimeInternal, state: RegularTurnLoopState): Promise<boolean> {
    const activeTurn = state.activeTurn;
    if (!activeTurn || !runtime.hasInlineGuidePendingInput(activeTurn))
        return false;
    const drained = await runtime.drainPendingInput({ activeTurn, events: state.events, traceContext: state.turnTraceContext, });
    if (!drained || drained.pendingInputIds.length === 0)
        return false;
    state.drainedSteerForNextRequest = drained;
    appendTurnRequestEntries(state.turnRequestState, drained.runtimeEntries ?? []);
    if (state.modelSelectionScope === "execution" && drained.intent) {
        await applyRuntimeExecutionState(runtime, drained.intent, { source: "command", traceContext: state.turnTraceContext, });
    }
    const guideModel = state.modelSelectionScope === "execution"
        ? undefined
        : await applySubmissionExecutionState(runtime, drained?.intent, state.turnTraceContext);
    if (guideModel) {
        const selectionChanged = !sameModelSelection(state.model, guideModel);
        state.model = guideModel;
        if (selectionChanged) {
            state.turnRequestState.entries = rebuildContextPrefix(runtime, { model: guideModel, turnRequestEntries: state.turnRequestState.entries, });
        }
    }
    state.currentUserMessageId = drained?.latestMessageId ?? state.currentUserMessageId;
    const nextQueryId = drained?.queryIds?.[0];
    if (nextQueryId) {
        state.turnTraceContext = { ...state.turnTraceContext, queryId: nextQueryId };
    }
    if ((drained.toolDisallowlist?.length ?? 0) > 0) {
        state.toolDisallowlist = [ ...new Set([...(state.toolDisallowlist ?? []), ...(drained.toolDisallowlist ?? [])]), ];
    }
    state.repeatedToolCallSignature = undefined;
    state.repeatedToolCallStreakCount = 0;
    return true;
}
