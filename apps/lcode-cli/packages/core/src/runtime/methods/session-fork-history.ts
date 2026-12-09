import { selectActiveConversationBranch } from "../deps.js";
import type { MessageId, MessageWithParts, SessionInfo, TurnId } from "../deps.js";
import type { StableConversationForkTarget } from "../types.js";
import { stableForkError } from "./session-fork-common.js";
export function selectionSideChatHistoryMessages(activeMessages: readonly MessageWithParts[], activeTurnId?: TurnId): MessageWithParts[] {
    if (!activeTurnId)
        return [...activeMessages];
    const activeUserIndex = activeMessages.findIndex((message) => message.info.role === "user" &&
        message.info.anchor?.turnId === activeTurnId &&
        message.info.anchor.origin === "realUser");
    if (activeUserIndex >= 0)
        return activeMessages.slice(0, activeUserIndex + 1);
    const activeTurnStart = activeMessages.findIndex((message) => message.info.anchor?.turnId === activeTurnId);
    return activeTurnStart >= 0 ? activeMessages.slice(0, activeTurnStart) : [...activeMessages];
}
export function conversationHistoryBeforeInput(activeMessages: readonly MessageWithParts[], targetMessageId: MessageId): MessageWithParts[] {
    const targetIndex = activeMessages.findIndex((message) => message.info.id === targetMessageId);
    if (targetIndex < 0) {
        throw stableForkError(`Fork target input not found: ${targetMessageId}`, { targetMessageId, });
    }
    const target = activeMessages[targetIndex];
    if (target?.info.role !== "user") {
        throw stableForkError("Fork-before-input target is not a user message", { targetMessageId, });
    }
    return activeMessages.slice(0, targetIndex);
}
export function stableForkHistoryMessages(activeMessages: readonly MessageWithParts[], target: StableConversationForkTarget): MessageWithParts[] {
    if (target.orderedMessageIds.length === 0 ||
        target.orderedMessageIds.at(-1) !== target.boundaryMessageId) {
        throw stableForkError("Stable fork target has an invalid boundary", { boundaryMessageId: target.boundaryMessageId, });
    }
    if (new Set(target.orderedMessageIds).size !== target.orderedMessageIds.length) {
        throw stableForkError("Stable fork target contains duplicate message ids");
    }
    const indexById = new Map(activeMessages.map((message, index) => [String(message.info.id), index]));
    const segmentStartIndex = indexById.get(target.orderedMessageIds[0]!);
    if (segmentStartIndex === undefined) {
        throw stableForkError("Stable fork target is not an active transcript segment", { messageId: target.orderedMessageIds[0], });
    }
    for (const [offset, messageId] of target.orderedMessageIds.entries()) {
        const actual = activeMessages[segmentStartIndex + offset];
        if (String(actual?.info.id) !== messageId) {
            throw stableForkError("Stable fork target is not a contiguous active transcript segment", { messageId, });
        }
    }
    const selectedSegment = activeMessages.slice(segmentStartIndex, segmentStartIndex + target.orderedMessageIds.length);
    const boundary = selectedSegment.at(-1);
    if (boundary?.info.role !== "assistant" || boundary.info.error) {
        throw stableForkError("Stable fork boundary is not a completed assistant message", { boundaryMessageId: target.boundaryMessageId, });
    }
    return [...activeMessages.slice(0, segmentStartIndex), ...selectedSegment];
}
export function forkSourceMessagesForSession(parentMessages: MessageWithParts[], parentSession: SessionInfo): MessageWithParts[] {
    return activeForkTranscriptMessages(parentMessages, {
        branchCutAfterMessageId: parentSession.revert?.branchCutAfterMessageID,
        rewindCreatedMessageId: parentSession.revert?.createdMessageID,
        rewindKeptMessageIds: parentSession.revert?.keptMessageIDs,
        rewindTargetMessageId: parentSession.revert?.targetMessageID,
    });
}
function activeForkTranscriptMessages(messages: MessageWithParts[], options: {
    branchCutAfterMessageId?: MessageId;
    rewindCreatedMessageId?: MessageId;
    rewindKeptMessageIds?: readonly MessageId[];
    rewindTargetMessageId?: MessageId;
} = {}): MessageWithParts[] {
    return selectActiveConversationBranch(messages, options);
}
export function resolveForkHistoryEndIndex(messages: MessageWithParts[], targetIndex: number, expandAssistantTurn: boolean): number {
    const target = messages[targetIndex];
    if (!expandAssistantTurn || target?.info.role !== "assistant") {
        return targetIndex + 1;
    }
    const parentId = target.info.parentID;
    let endIndex = targetIndex + 1;
    for (let index = targetIndex + 1; index < messages.length; index++) {
        const message = messages[index]!;
        if (message.info.role !== "assistant" || message.info.parentID !== parentId) {
            break;
        }
        endIndex = index + 1;
    }
    return endIndex;
}
function isActiveCompactionBoundaryMessage(message: MessageWithParts): boolean {
    return message.parts.some((part) => part.type === "compaction" && (Boolean(part.compactBoundary) || !part.timelineStatus));
}
function isRealVisibleUserMessage(message: MessageWithParts): boolean {
    return (message.info.role === "user" &&
        message.info.synthetic !== true &&
        message.info.visibility !== "model-only" &&
        !message.info.source &&
        !message.info.summary &&
        !isActiveCompactionBoundaryMessage(message));
}
function findCompactedForkParentUserMessage(parentMessages: MessageWithParts[], forkHistoryMessages: MessageWithParts[], target: MessageWithParts | undefined): MessageWithParts | undefined {
    if (target?.info.role !== "assistant") {
        return undefined;
    }
    const parentMessageId = target.info.parentID;
    if (!parentMessageId ||
        forkHistoryMessages.some((message) => message.info.id === parentMessageId)) {
        return undefined;
    }
    if (!forkHistoryMessages.some(isActiveCompactionBoundaryMessage)) {
        return undefined;
    }
    const parentUserMessage = parentMessages.find((message) => message.info.id === parentMessageId);
    return parentUserMessage && isRealVisibleUserMessage(parentUserMessage)
        ? parentUserMessage
        : undefined;
}
export function buildForkHistoryMessages(parentMessages: MessageWithParts[], forkSourceMessages: MessageWithParts[], targetIndex: number, forkHistoryEndIndex: number): MessageWithParts[] {
    const forkHistoryMessages = forkSourceMessages.slice(0, forkHistoryEndIndex);
    const compactedParentUserMessage = findCompactedForkParentUserMessage(parentMessages, forkHistoryMessages, forkSourceMessages[targetIndex]);
    if (!compactedParentUserMessage) {
        return forkHistoryMessages;
    }
    return [compactedParentUserMessage, ...forkHistoryMessages];
}
