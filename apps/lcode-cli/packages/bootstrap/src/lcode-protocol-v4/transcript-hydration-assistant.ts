import type { MessagePart, MessageWithParts } from "@lcode/contracts";
import { parseCompletedToolPartMetadata, SessionEventType } from "@lcode/contracts";
import { shouldHideInvalidToolCallFromProduct } from "../tool-call-product-visibility.js";
import { type PushEvent, type AssistantSynthesisState, type TurnResultForHydration } from "./transcript-hydration-types.js";
import { subagentInfoFromToolPart, synthesizeSubagentLifecycle, subagentStatusFromToolPart, synthesizeSubtaskPart } from "./transcript-hydration-subagents.js";
import { isPersistedAssistantCancellation, isPersistedStreamRecoveryDiscard } from "./transcript-hydration-errors.js";
import { messageCreatedAtMs, normalizeTurnResult } from "./transcript-hydration-values.js";
import { synthesizeGoalVerificationPart } from "./transcript-hydration-goal.js";
import { synthesizeCompactPart } from "./transcript-hydration-compact.js";
function stableToolSchedule(toolCallId: string) {
    return { executionOrder: [toolCallId], parallelGroups: [[toolCallId]], };
}
function synthesizeTextPart(part: Extract<MessagePart, { type: "text"; }>, assistantMessageId: string, assistantMessageCreatedAtMs: number | undefined, push: PushEvent, turnId: string): void {
    if (part.ignored === true || part.text.length === 0)
        return;
    push(SessionEventType.ModelStreaming, { kind: "text_start", delta: "", done: false, assistantMessageId, partId: part.id, }, turnId, assistantMessageCreatedAtMs);
    push(SessionEventType.ModelStreaming, { kind: "text_delta", delta: part.text, done: false, assistantMessageId, partId: part.id, }, turnId);
    push(SessionEventType.ModelStreaming, { kind: "text_end", delta: "", done: false, partId: part.id }, turnId);
}
function synthesizeReasoningPart(part: Extract<MessagePart, { type: "reasoning"; }>, assistantMessageId: string, push: PushEvent, turnId: string): void {
    if (part.text.length === 0)
        return;
    push(SessionEventType.ModelStreaming, { kind: "reasoning_start", delta: "", done: false, assistantMessageId, partId: part.id, }, turnId);
    push(SessionEventType.ModelStreaming, { kind: "reasoning_delta", delta: part.text, done: false, partId: part.id, }, turnId);
    push(SessionEventType.ModelStreaming, { kind: "reasoning_end", delta: "", done: false, partId: part.id }, turnId);
}
function synthesizeToolPart(part: Extract<MessagePart, { type: "tool"; }>, assistantMessageId: string, push: PushEvent, turnId: string): AssistantSynthesisState {
    if (shouldHideInvalidToolCallFromProduct(part.tool, part.metadata)) {
        return { resultType: "success", toolCallCount: 0 };
    }
    const toolCallId = part.callID;
    const persistedMetadata = parseCompletedToolPartMetadata("metadata" in part.state ? part.state.metadata : part.metadata);
    push(SessionEventType.ToolCallScheduled, {
        toolCallId,
        assistantMessageId,
        toolName: part.tool,
        input: part.state.input,
        ...(persistedMetadata?.display ? { display: persistedMetadata.display } : {}),
        schedule: stableToolSchedule(toolCallId),
    }, turnId);
    const started = part.state.status === "running" ||
        part.state.status === "completed" ||
        part.state.status === "error";
    if (started) {
        push(SessionEventType.ToolCallStarted, {
            toolCallId,
            toolName: part.tool,
            ...(persistedMetadata?.display ? { display: persistedMetadata.display } : {}),
            startedAt: new Date("time" in part.state && typeof part.state.time.start === "number"
                ? part.state.time.start
                : 0),
        }, turnId);
    }
    const subagentInfo = subagentInfoFromToolPart(part);
    if (subagentInfo && started) {
        synthesizeSubagentLifecycle(subagentInfo, subagentStatusFromToolPart(part), push, turnId);
    }
    if (part.state.status === "completed") {
        push(SessionEventType.ToolCallResult, {
            toolCallId,
            duration: Math.max(0, part.state.time.end - part.state.time.start),
            result: {
                success: true,
                content: part.state.output,
                ...(persistedMetadata?.display ? { display: persistedMetadata.display } : {}),
            },
        }, turnId);
        return { resultType: "success", toolCallCount: 1 };
    }
    if (part.state.status === "error") {
        push(SessionEventType.ToolCallResult, {
            toolCallId,
            duration: Math.max(0, part.state.time.end - part.state.time.start),
            result: {
                success: false,
                content: part.state.error,
                error: { type: "fault.runtime.toolFailed", message: part.state.error, },
            },
        }, turnId);
        return { resultType: "success", toolCallCount: 1 };
    }
    return { resultType: "cancelled", toolCallCount: 1 };
}
export function assistantMessageHasSynthesizableContent(message: MessageWithParts): boolean {
    return message.parts.some((part) => {
        switch (part.type) {
            case "text":
                return part.ignored !== true && part.text.length > 0;
            case "reasoning":
                return part.text.length > 0;
            case "tool":
                return !shouldHideInvalidToolCallFromProduct(part.tool, part.metadata);
            case "subtask":
            case "compaction":
                return true;
            case "timeline":
                return (part.timelineType === "context_compaction" || part.timelineType === "goal_verification");
            default:
                return false;
        }
    });
}
export function synthesizeAssistantParts(message: MessageWithParts, emittedCompactOperations: Set<string>, durableCompactPartsByOperation: ReadonlyMap<string, Extract<MessagePart, { type: "compaction"; }>>, emittedGoalVerifications: Set<string>, push: PushEvent, turnId: string): AssistantSynthesisState {
    let resultType: TurnResultForHydration = message.info.role === "assistant" && message.info.error
        ? isPersistedAssistantCancellation(message.info.error)
            ? "cancelled"
            : isPersistedStreamRecoveryDiscard(message.info.error)
                ? "success"
                : "error_during_execution"
        : message.info.role === "assistant" && message.info.time.completed === undefined
            ?
                "cancelled"
            : "success";
    let toolCallCount = 0;
    for (const part of message.parts) {
        switch (part.type) {
            case "text":
                synthesizeTextPart(part, String(message.info.id), messageCreatedAtMs(message), push, turnId);
                break;
            case "reasoning":
                synthesizeReasoningPart(part, String(message.info.id), push, turnId);
                break;
            case "tool": {
                const state = synthesizeToolPart(part, String(message.info.id), push, turnId);
                toolCallCount += state.toolCallCount;
                resultType = normalizeTurnResult(resultType, state.resultType);
                break;
            }
            case "timeline":
                if (synthesizeGoalVerificationPart(part, emittedGoalVerifications, push, turnId)) {
                    break;
                }
                synthesizeCompactPart(part, emittedCompactOperations, durableCompactPartsByOperation, push, turnId);
                break;
            case "compaction":
                synthesizeCompactPart(part, emittedCompactOperations, durableCompactPartsByOperation, push, turnId);
                break;
            case "subtask":
                synthesizeSubtaskPart(part, push, turnId);
                break;
            default:
                break;
        }
    }
    const assistantFeedback = message.info.metadata?.assistantFeedback;
    if (assistantFeedback === "like" || assistantFeedback === "dislike") {
        push(SessionEventType.AssistantFeedbackUpdated, { entityId: String(message.info.id), feedback: assistantFeedback }, turnId);
    }
    return { resultType, toolCallCount };
}
