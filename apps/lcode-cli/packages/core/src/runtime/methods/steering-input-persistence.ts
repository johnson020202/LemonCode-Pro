import type { AgentRuntimeInternal } from "../internal.js";
export async function settleRemovedSessionInput(runtime: AgentRuntimeInternal, pendingInputId: string, reason: "user_removed" | "promoted"): Promise<void> {
    if (reason !== "user_removed")
        return;
    await runtime.sessionStore?.settleSessionInput?.({ id: pendingInputId, sessionID: runtime.sessionId, status: "cancelled", reason: "user_removed", });
}
export async function persistSessionInputUpdates(runtime: AgentRuntimeInternal, updates: Array<{ id: string; text?: string; queuePosition?: number; }>): Promise<void> {
    await runtime.sessionStore?.updateSessionInputs?.({ sessionID: runtime.sessionId, updates, });
}
