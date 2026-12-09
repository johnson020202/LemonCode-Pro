import type { WorktreeIntegration } from "@lcode/services";
export function commitMergeState(operation: Pick<WorktreeIntegration, "id" | "status"> | undefined, view: { operationId: string; source: boolean; } | null | undefined) {
    const sourceLocked = Boolean(operation &&
        !["cancelled", "failed", "source-commit-failed", "published"].includes(operation.status));
    const chosen = operation && view?.operationId === operation.id;
    return { showMerge: Boolean(operation && (chosen ? !view!.source : sourceLocked)), sourceLocked };
}
