import type { ProductProjectionState } from "./product-projection-state.js";
import { type SessionEvent, type ModelCompletePayload, type ModelUsage, getModelUsageContextTokens } from "@lcode/contracts";
import type { ConversationDelta } from "@lcode/shared/lcode-protocol-v4";
import { acceptsActiveModelEvent, setApiRetry } from "./product-projection-model-recovery.js";
import { turnIdOf, findRow } from "./product-projection-rows.js";
type ModelCompleteHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "outputContinuationTextRowId" | "turnHeaderRowIdByTurnId" | "productTurnIdByRuntimeTurnId" | "currentTurnId" | "contextWindowState">;
export function onModelComplete(host: ModelCompleteHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as ModelCompletePayload;
    const retryClearDeltas = acceptsActiveModelEvent(host, event) ? setApiRetry(host, null) : [];
    const isMainTurn = payload.querySource !== undefined
        ? payload.querySource === "main_turn"
        : payload.stopReason !== "tool_internal";
    if (isMainTurn)
        host.outputContinuationTextRowId = null;
    if (isMainTurn &&
        payload.stopReason?.trim().toLowerCase() === "length" &&
        payload.toolCallCount === 0) {
        const lastVisibleRow = host.snapshot.rows.window.at(-1);
        if (lastVisibleRow?.kind === "assistantText" &&
            lastVisibleRow.turnId === turnIdOf(host, event) &&
            lastVisibleRow.state === "complete") {
            host.outputContinuationTextRowId = lastVisibleRow.rowId;
        }
    }
    const supportsFileChangeSummary = isMainTurn || payload.querySource === "subagent";
    const deltas: ConversationDelta[] = [];
    if (supportsFileChangeSummary && payload.fileChanges && payload.fileChanges.files > 0) {
        const turnId = turnIdOf(host, event);
        const headerRowId = host.turnHeaderRowIdByTurnId.get(turnId);
        const headerRow = headerRowId !== undefined ? findRow(host, headerRowId) : undefined;
        if (headerRow?.kind === "turnHeader") {
            deltas.push({
                op: "row.upserted",
                row: {
                    ...headerRow,
                    fileChanges: {
                        additions: payload.fileChanges.additions,
                        deletions: payload.fileChanges.deletions,
                        files: payload.fileChanges.files,
                        state: "active",
                    },
                },
            });
        }
    }
    const isChildTurn = (payload.querySource === "subagent" || payload.querySource === "workflow_child") &&
        String(event.sessionId) === host.snapshot.sessionId;
    if (!isMainTurn && !isChildTurn)
        return [...deltas, ...retryClearDeltas];
    const usage = payload.usage as ModelUsage;
    const usedTokens = isMainTurn ? (getModelUsageContextTokens(usage) ?? 0) : 0;
    if (isMainTurn)
        host.contextWindowState.usedTokens = usedTokens;
    const maxTokens = payload.contextWindow ?? host.contextWindowState.maxTokens;
    const cumulative = host.snapshot.usage.cumulative;
    deltas.push({
        op: "state.updated",
        patch: {
            usage: {
                ...host.snapshot.usage,
                contextWindow: !isMainTurn
                    ? host.snapshot.usage.contextWindow
                    : maxTokens === null
                        ? null
                        : {
                            usedTokens,
                            maxTokens,
                            autoCompactThresholdTokens: host.snapshot.usage.contextWindow?.autoCompactThresholdTokens ?? null,
                            ...(payload.cacheHit ? { cache: payload.cacheHit } : {}),
                            ...(payload.contextUsageBreakdown && payload.contextUsageBreakdown.length > 0
                                ? { breakdown: payload.contextUsageBreakdown }
                                : {}),
                        },
                cumulative: {
                    inputTokens: cumulative.inputTokens + (usage.inputTokens ?? 0),
                    outputTokens: cumulative.outputTokens + (usage.outputTokens ?? 0),
                    cacheReadTokens: cumulative.cacheReadTokens + (usage.cacheReadTokens ?? 0),
                    cacheWriteTokens: cumulative.cacheWriteTokens + (usage.cacheWriteTokens ?? 0),
                },
            },
        },
    });
    deltas.push(...retryClearDeltas);
    return deltas;
}
