import type { ProductProjectionState } from "./product-projection-state.js";
import { type SessionEvent, SessionEventType, type ModelStreamingPayload, type AssistantFeedbackUpdatedPayload } from "@lcode/contracts";
import { isRunning } from "./product-projection-session.js";
import { ms, findRow, turnIdOf, rowBase } from "./product-projection-rows.js";
import { LCODE_FILE_STREAMING_TOOL_INPUT_PREVIEW_MIN_INTERVAL_MS } from "@lcode/shared";
import type { CanonicalAssistantSegmentFact } from "./event-normalizer.js";
import type { ConversationDelta, AssistantTextRow, ReasoningRow } from "@lcode/shared/lcode-protocol-v4";
import { openToolRow, appendStreamingToolInput, flushStreamingToolInput, finalizeStreamingToolInput } from "./product-projection-tool-stream.js";
type EstablishedStreamingAppendHost = Pick<ProductProjectionState, "snapshot" | "streamingTextRowId" | "streamingReasoningRowId" | "toolRowIdByCallId" | "fileToolInputPreviewByCallId">;
type ModelStreamingHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "nextRowId" | "streamingTextRowId" | "streamingReasoningRowId" | "outputContinuationTextRowId" | "toolRowIdByCallId" | "fileToolInputPreviewByCallId" | "messageIdByRowId" | "outputContinuationRowIdByMessageId" | "entityIdByRowId" | "productTurnIdByRuntimeTurnId" | "currentTurnId" | "droppedContentStreamEventCount">;
type OpenTextRowHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "nextRowId" | "streamingTextRowId" | "outputContinuationTextRowId" | "messageIdByRowId" | "outputContinuationRowIdByMessageId" | "entityIdByRowId" | "productTurnIdByRuntimeTurnId" | "currentTurnId">;
type CloseTextRowHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "streamingTextRowId">;
type AssistantFeedbackUpdatedHost = Pick<ProductProjectionState, "snapshot">;
type OpenReasoningRowHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "nextRowId" | "streamingReasoningRowId" | "entityIdByRowId" | "productTurnIdByRuntimeTurnId" | "currentTurnId">;
type CloseReasoningRowHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "streamingReasoningRowId">;
type CloseStreamingRowsHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "streamingTextRowId" | "streamingReasoningRowId">;
export function establishedStreamingAppend(host: EstablishedStreamingAppendHost, event: SessionEvent): string | null {
    if (event.type !== SessionEventType.ModelStreaming || !isRunning(host))
        return null;
    const payload = event.payload as ModelStreamingPayload;
    if (payload.kind === "text_delta" && host.streamingTextRowId !== null)
        return payload.delta;
    if (payload.kind === "reasoning_delta" && host.streamingReasoningRowId !== null) {
        return payload.delta;
    }
    if (payload.kind === "tool_input_delta" &&
        host.toolRowIdByCallId.has(String(payload.toolCallId))) {
        const state = host.fileToolInputPreviewByCallId.get(String(payload.toolCallId));
        if (state) {
            if (state.lastPublishedAt !== null &&
                ms(event) - state.lastPublishedAt < LCODE_FILE_STREAMING_TOOL_INPUT_PREVIEW_MIN_INTERVAL_MS) {
                return "";
            }
            return `${state.pendingAppend}${payload.delta}`;
        }
        return payload.delta;
    }
    return null;
}
export function onModelStreaming(host: ModelStreamingHost, fact: CanonicalAssistantSegmentFact): ConversationDelta[] {
    const event = fact.event;
    if (!isRunning(host)) {
        const dropped = fact.stream;
        if (dropped.kind === "text_start" ||
            dropped.kind === "text_delta" ||
            dropped.kind === "reasoning_start" ||
            dropped.kind === "reasoning_delta") {
            host.droppedContentStreamEventCount += 1;
        }
        return [];
    }
    const payload = fact.stream;
    switch (payload.kind) {
        case "text_start":
            return openTextRow(host, event, fact);
        case "text_delta": {
            const open = host.streamingTextRowId === null ? openTextRow(host, event, fact) : [];
            return [
                ...open,
                {
                    op: "row.delta",
                    rowId: host.streamingTextRowId as number,
                    path: "text",
                    append: payload.delta,
                },
            ];
        }
        case "text_end":
            return closeTextRow(host, "complete");
        case "reasoning_start":
            return openReasoningRow(host, event, fact);
        case "reasoning_delta": {
            const open = host.streamingReasoningRowId === null ? openReasoningRow(host, event, fact) : [];
            return [
                ...open,
                {
                    op: "row.delta",
                    rowId: host.streamingReasoningRowId as number,
                    path: "text",
                    append: payload.delta,
                },
            ];
        }
        case "reasoning_end":
            return closeReasoningRow(host);
        case "tool_input_start":
            return openToolRow(host, event, payload, fact.entityId);
        case "tool_input_delta": {
            return appendStreamingToolInput(host, event, payload);
        }
        case "tool_input_end":
            return flushStreamingToolInput(host, String(payload.toolCallId ?? ""));
        case "tool_call":
            return finalizeStreamingToolInput(host, event, payload);
        default:
            return [];
    }
}
function openTextRow(host: OpenTextRowHost, event: SessionEvent, fact: CanonicalAssistantSegmentFact): ConversationDelta[] {
    const close = closeTextRow(host, "complete");
    const continuationRowId = host.outputContinuationTextRowId;
    host.outputContinuationTextRowId = null;
    const continuationRow = continuationRowId === null ? undefined : findRow(host, continuationRowId);
    const currentTurnId = turnIdOf(host, event);
    const lastVisibleRow = host.snapshot.rows.window.at(-1);
    if (continuationRow?.kind === "assistantText" &&
        continuationRow.turnId === currentTurnId &&
        lastVisibleRow?.rowId === continuationRow.rowId) {
        const { actions: _actions, assistantResponseId: _assistantResponseId, feedback: _feedback, ...continuedBase } = continuationRow;
        const row: AssistantTextRow = {
            ...continuedBase,
            entityId: fact.entityId,
            ...(fact.stream.assistantResponseId
                ? { assistantResponseId: fact.stream.assistantResponseId }
                : {}),
            state: "streaming",
        };
        host.streamingTextRowId = row.rowId;
        host.entityIdByRowId.set(row.rowId, fact.entityId);
        const previousMessageId = host.messageIdByRowId.get(row.rowId);
        if (previousMessageId) {
            host.outputContinuationRowIdByMessageId.set(previousMessageId, row.rowId);
        }
        if (fact.transcriptMessageId) {
            host.messageIdByRowId.set(row.rowId, fact.transcriptMessageId);
        }
        return [...close, { op: "row.upserted", row }];
    }
    const row: AssistantTextRow = {
        ...rowBase(host, event, turnIdOf(host, event), fact.entityId),
        kind: "assistantText",
        ...(fact.stream.assistantResponseId
            ? { assistantResponseId: fact.stream.assistantResponseId }
            : {}),
        text: "",
        state: "streaming",
    };
    host.streamingTextRowId = row.rowId;
    host.entityIdByRowId.set(row.rowId, fact.entityId);
    if (fact.transcriptMessageId) {
        host.messageIdByRowId.set(row.rowId, fact.transcriptMessageId);
    }
    return [...close, { op: "row.appended", row }];
}
function closeTextRow(host: CloseTextRowHost, state: "complete" | "interrupted"): ConversationDelta[] {
    if (host.streamingTextRowId === null)
        return [];
    const row = findRow(host, host.streamingTextRowId);
    host.streamingTextRowId = null;
    if (row?.kind !== "assistantText")
        return [];
    return [{ op: "row.upserted", row: { ...row, state } }];
}
export function onAssistantFeedbackUpdated(host: AssistantFeedbackUpdatedHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as AssistantFeedbackUpdatedPayload;
    const row = host.snapshot.rows.window.find((candidate): candidate is AssistantTextRow => candidate.kind === "assistantText" && candidate.entityId === payload.entityId);
    if (!row)
        return [];
    if (payload.feedback === null) {
        if (row.feedback === undefined)
            return [];
        const { feedback: _removedFeedback, ...withoutFeedback } = row;
        return [{ op: "row.upserted", row: withoutFeedback }];
    }
    if (row.feedback === payload.feedback)
        return [];
    return [{ op: "row.upserted", row: { ...row, feedback: payload.feedback } }];
}
function openReasoningRow(host: OpenReasoningRowHost, event: SessionEvent, fact: CanonicalAssistantSegmentFact): ConversationDelta[] {
    const close = closeReasoningRow(host);
    const row: ReasoningRow = {
        ...rowBase(host, event, turnIdOf(host, event), fact.entityId),
        kind: "reasoning",
        ...(fact.stream.assistantResponseId
            ? { assistantResponseId: fact.stream.assistantResponseId }
            : {}),
        text: "",
        state: "streaming",
    };
    host.streamingReasoningRowId = row.rowId;
    host.entityIdByRowId.set(row.rowId, fact.entityId);
    return [...close, { op: "row.appended", row }];
}
function closeReasoningRow(host: CloseReasoningRowHost, state: "complete" | "interrupted" = "complete"): ConversationDelta[] {
    if (host.streamingReasoningRowId === null)
        return [];
    const row = findRow(host, host.streamingReasoningRowId);
    host.streamingReasoningRowId = null;
    if (row?.kind !== "reasoning")
        return [];
    return [{ op: "row.upserted", row: { ...row, state } }];
}
export function closeStreamingRows(host: CloseStreamingRowsHost, state: "complete" | "interrupted"): ConversationDelta[] {
    return [...closeTextRow(host, state), ...closeReasoningRow(host, state)];
}
