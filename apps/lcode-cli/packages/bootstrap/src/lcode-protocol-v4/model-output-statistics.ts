import type { ModelNetworkStatusPayload } from "@lcode/contracts";
import type { ConversationDelta, SessionUsageState } from "@lcode/shared/lcode-protocol-v4";
type ModelOutput = SessionUsageState["modelOutput"];
const SESSION_MODEL_QUERY_SOURCES = new Set(["main_turn", "subagent", "workflow_child"]);
function patchOutput(usage: SessionUsageState, modelOutput: ModelOutput): ConversationDelta[] {
    return [{ op: "state.updated", patch: { usage: { ...usage, modelOutput } } }];
}
export function projectModelOutputStatus(usage: SessionUsageState, payload: ModelNetworkStatusPayload, turnId: string, at: number): ConversationDelta[] {
    if (payload.querySource && !SESSION_MODEL_QUERY_SOURCES.has(payload.querySource))
        return [];
    if (!payload.requestId || !turnId || !Number.isFinite(at) || at < 0)
        return [];
    const previous = usage.modelOutput?.turnId === turnId ? usage.modelOutput : null;
    if (payload.type === "model_request_started") {
        if (previous?.activeRequestId === payload.requestId)
            return [];
        return patchOutput(usage, { turnId, activeRequestId: payload.requestId, lastRequest: previous?.lastRequest ?? null, });
    }
    if (payload.type !== "model_request_completed" && payload.type !== "model_request_failed") {
        return [];
    }
    if (previous && previous.activeRequestId !== payload.requestId)
        return [];
    if (payload.type === "model_request_failed") {
        return previous ? patchOutput(usage, { ...previous, activeRequestId: null }) : [];
    }
    const outputTokens = payload.usage?.outputTokens;
    const durationMs = payload.durationMs;
    const valid = typeof outputTokens === "number" &&
        Number.isFinite(outputTokens) &&
        outputTokens > 0 &&
        Number.isFinite(durationMs) &&
        durationMs > 0;
    return patchOutput(usage, {
        turnId,
        activeRequestId: null,
        lastRequest: valid
            ? { requestId: payload.requestId, outputTokens, durationMs, completedAt: at }
            : null,
    });
}
export function resetModelOutput(usage: SessionUsageState): ConversationDelta[] {
    return usage.modelOutput ? patchOutput(usage, null) : [];
}
export function clearActiveModelOutput(usage: SessionUsageState, turnId: string): ConversationDelta[] {
    const previous = usage.modelOutput;
    return previous?.turnId === turnId && previous.activeRequestId !== null
        ? patchOutput(usage, { ...previous, activeRequestId: null })
        : [];
}
