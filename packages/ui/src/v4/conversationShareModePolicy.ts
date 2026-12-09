export function resolveConversationSelectionTooltipEnabled({ selectionActionsEnabled, partialShareActive, }: { selectionActionsEnabled: boolean; partialShareActive: boolean; }): boolean {
    return selectionActionsEnabled && !partialShareActive;
}
export function resolveConversationShareBackgroundScrollLocked({ partialShareActive, stage = "selection", view, }: { partialShareActive: boolean; stage?: "selection" | "configuration"; view: "selection" | "timeline" | undefined; }): boolean {
    return resolveConversationShareSelectionPanelVisible({ partialShareActive, stage, view });
}
export function resolveConversationShareSelectionPanelVisible({ partialShareActive, stage = "selection", view, }: { partialShareActive: boolean; stage?: "selection" | "configuration"; view: "selection" | "timeline" | undefined; }): boolean {
    return partialShareActive && stage === "selection" && view === "selection";
}
