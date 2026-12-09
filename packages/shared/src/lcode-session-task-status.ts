import type { LCodeSessionStateSnapshot } from "./lcode-protocol/index.js";
import { getLCodeUserVisibleMessages } from "./lcode-session-visible-content.js";
import type { LCodeTaskMeta } from "./lcode-task-types-core.js";
type LCodeTaskStatus = LCodeTaskMeta["status"];
function statusFromLCodeSession(status: LCodeSessionStateSnapshot["session"]["status"]): LCodeTaskStatus {
    if (status === "running" || status === "waiting" || status === "paused") {
        return "running";
    }
    if (status === "error")
        return "error";
    if (status === "completed")
        return "completed";
    return undefined;
}
function hasBlockingActiveSnapshotRuntime(snapshot: LCodeSessionStateSnapshot): boolean {
    if (snapshot.runtime.activeTurnId || snapshot.runtime.activeTurnKind) {
        return true;
    }
    if ((snapshot.projection.pendingPermissions ?? []).length > 0) {
        return true;
    }
    return (snapshot.projection.activeToolCalls ?? []).some((toolCall) => toolCall.status === "pending" || toolCall.status === "running");
}
function hasActiveSnapshotRuntime(snapshot: LCodeSessionStateSnapshot): boolean {
    return hasBlockingActiveSnapshotRuntime(snapshot);
}
function isToolCallContinuationFinish(finish: string | undefined): boolean {
    const normalized = finish?.trim().toLowerCase().replace(/_/g, "-");
    return normalized === "tool-calls";
}
function hasCompletedVisibleAssistantTurn(snapshot: LCodeSessionStateSnapshot): boolean {
    const visibleMessages = getLCodeUserVisibleMessages(snapshot.messages, { target: snapshot.projection.target, });
    const latestVisibleMessage = visibleMessages.at(-1);
    if (latestVisibleMessage?.info.role !== "assistant") {
        return false;
    }
    if (isToolCallContinuationFinish(latestVisibleMessage.info.finish)) {
        return false;
    }
    return typeof latestVisibleMessage.info.time.completed === "number";
}
export function deriveLCodeTaskStatusFromSessionSnapshot(snapshot: LCodeSessionStateSnapshot): LCodeTaskStatus {
    if (snapshot.projection.lastError) {
        return "error";
    }
    const status = statusFromLCodeSession(snapshot.session.status);
    if (status === "error" || status === "completed") {
        return status;
    }
    if (hasCompletedVisibleAssistantTurn(snapshot) && !hasBlockingActiveSnapshotRuntime(snapshot)) {
        return "completed";
    }
    if (hasActiveSnapshotRuntime(snapshot)) {
        return status ?? "running";
    }
    return status;
}
