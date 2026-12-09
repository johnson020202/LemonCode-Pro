import type { ActiveWorkSummary, ConversationRow, PendingInteraction } from "@lcode/shared/lcode-protocol-v4";
export function hasChatLoadingBlockingInteraction(interactions: readonly PendingInteraction[]): boolean {
    return interactions.some((interaction) => interaction.payload.kind === "permission" ||
        (interaction.payload.kind === "userInput" &&
            interaction.payload.toolName === "AskUserQuestion"));
}
export function hasChatLoadingBlockingActiveWork(activeWorks: readonly ActiveWorkSummary[]): boolean {
    return activeWorks.some((work) => work.kind === "compact" || work.kind === "goalVerifier");
}
function hasChatLoadingBlockingMaintenanceRow(rows: readonly ConversationRow[]): boolean {
    return rows.some((row) => row.kind === "timelineMarker" &&
        ((row.marker.type === "compact" && row.marker.status === "running") ||
            (row.marker.type === "goalVerify" && row.marker.outcome === "running")));
}
export function shouldShowTurnChatLoading({ blockedByActiveWork, blockedByInteraction, isLastTurn, isRunning, rows, }: { blockedByActiveWork: boolean; blockedByInteraction: boolean; isLastTurn: boolean; isRunning: boolean; rows: readonly ConversationRow[]; }): boolean {
    if (!isLastTurn || !isRunning || blockedByActiveWork || blockedByInteraction) {
        return false;
    }
    return (!rows.some((row) => row.kind === "toolCall" && row.status === "pendingApproval") &&
        !hasChatLoadingBlockingMaintenanceRow(rows));
}
