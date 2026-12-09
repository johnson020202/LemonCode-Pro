import { selectActiveConversationBranch, type MessagePart, type MessageWithParts, type ModelReasoningContentBlock, type MessageId, type ToolArtifactStorePort, type ToolPart } from "@lcode/contracts";
import { runtimeInputMetadata } from "./runtime-input-presentation.js";
import { persistedTokenUsageBaseline } from "./message-history-usage.js";
import type { MessageHistory, ToolCallInput } from "./message-history.js";
import { compactActiveSessionMessages, isActiveCompactionBoundaryPart } from "./compact-session.js";
import { filePartToContentBlock, projectPersistedToolMediaContent } from "./file-part-hydration.js";
import { selectToolPartsForHistory } from "./tool-part-order.js";
import { syntheticSystemReminderAttachmentFromParts, userEntriesFromParts } from "./session-history-user-entries.js";
const INTERRUPTED_TOOL_RESULT = "[Tool execution was interrupted before resume]";
export interface SessionHistoryHydrationResult {
    appliedMessageCount: number;
    interruptedToolCount: number;
    messageCount: number;
    partCount: number;
}
export async function hydrateMessageHistoryFromSession(input: {
    artifactStore?: ToolArtifactStorePort;
    branchCutAfterMessageId?: MessageId;
    history: MessageHistory;
    messages: MessageWithParts[];
    rewindCreatedMessageId?: MessageId;
    rewindKeptMessageIds?: readonly MessageId[];
    rewindTargetMessageId?: MessageId;
}): Promise<SessionHistoryHydrationResult> {
    const activeMessages = activeSessionMessages(input.messages, {
        branchCutAfterMessageId: input.branchCutAfterMessageId,
        rewindCreatedMessageId: input.rewindCreatedMessageId,
        rewindKeptMessageIds: input.rewindKeptMessageIds,
        rewindTargetMessageId: input.rewindTargetMessageId,
    });
    let appliedMessageCount = 0, interruptedToolCount = 0, partCount = 0;
    for (const message of activeMessages) {
        const parts = dedupeParts(message.parts);
        partCount += parts.length;
        if (message.info.role === "user") {
            const sharedContextStatus = message.info.source === "shared_context" &&
                message.info.metadata &&
                typeof message.info.metadata === "object"
                ? (message.info.metadata as Record<string, unknown>).sharedContextStatus
                : undefined;
            if (message.info.source === "shared_context" &&
                sharedContextStatus !== undefined &&
                sharedContextStatus !== "attached") {
                continue;
            }
            const syntheticAttachment = syntheticSystemReminderAttachmentFromParts(parts);
            if (syntheticAttachment) {
                input.history.addAttachment(syntheticAttachment.source, syntheticAttachment.content);
                appliedMessageCount++;
                continue;
            }
            const entries = await userEntriesFromParts(parts, input.artifactStore);
            if (entries.length === 0)
                continue;
            const presentation = runtimeInputMetadata((message.info.metadata as Record<string, unknown> | undefined)?.inputPresentation);
            input.history.addEntries(presentation
                ? entries.map((entry) => entry.kind === "attachment" ? entry : { ...entry, metadata: presentation })
                : entries);
            appliedMessageCount++;
            continue;
        }
        const text = assistantTextFromParts(parts);
        const reasoning = assistantReasoningFromParts(parts);
        const toolParts = selectToolPartsForHistory(parts.filter(isToolPart));
        if (text.trim().length === 0 &&
            reasoning.length === 0 &&
            toolParts.length === 0 &&
            !persistedTokenUsageBaseline(message.info.tokens)) {
            continue;
        }
        input.history.addAssistant(text, toolParts.map((part): ToolCallInput => ({ id: part.callID, input: part.state.input, name: providerToolNameFromPart(part), })), reasoning, message.info.modelId && message.info.providerId
            ? { modelId: message.info.modelId, providerId: message.info.providerId }
            : undefined, message.info.tokens);
        appliedMessageCount++;
        for (const part of toolParts) {
            const providerToolName = providerToolNameFromPart(part);
            if (part.state.status === "completed") {
                const attachmentBlocks = part.state.attachments
                    ? await Promise.all(part.state.attachments.map((attachment) => filePartToContentBlock(attachment, input.artifactStore)))
                    : [];
                const projectedMediaContent = attachmentBlocks.length > 0
                    ? projectPersistedToolMediaContent(part.state.metadata?.modelContentLayout, attachmentBlocks)
                    : undefined;
                const content = projectedMediaContent ?? part.state.output;
                input.history.addToolResult(part.callID, providerToolName, content, true);
                continue;
            }
            if (part.state.status === "error") {
                const persistedModelContent = part.state.metadata?.modelContent;
                input.history.addToolResult(part.callID, providerToolName, typeof persistedModelContent === "string" ? persistedModelContent : part.state.error, false);
                continue;
            }
            interruptedToolCount++;
            input.history.addToolResult(part.callID, providerToolName, INTERRUPTED_TOOL_RESULT, false);
        }
    }
    return { appliedMessageCount, interruptedToolCount, messageCount: activeMessages.length, partCount, };
}
export function activeSessionMessages(messages: MessageWithParts[], options: {
    branchCutAfterMessageId?: MessageId;
    includeCompactPreservedSegment?: boolean;
    rewindCreatedMessageId?: MessageId;
    rewindKeptMessageIds?: readonly MessageId[];
    rewindTargetMessageId?: MessageId;
} = {}): MessageWithParts[] {
    if (!options.branchCutAfterMessageId) {
        let legacyCompactIndex = -1;
        for (let index = messages.length - 1; index >= 0; index--) {
            if (messages[index]!.parts.some(isActiveCompactionBoundaryPart)) {
                legacyCompactIndex = index;
                break;
            }
        }
        const compactActiveMessages = legacyCompactIndex >= 0
            ? compactActiveSessionMessages(messages, legacyCompactIndex, options.includeCompactPreservedSegment !== false)
            : messages;
        if (options.rewindKeptMessageIds && legacyCompactIndex >= 0) {
            const postCompactIds = new Set(messages.slice(legacyCompactIndex).map((message) => message.info.id));
            if (!options.rewindKeptMessageIds.some((messageId) => postCompactIds.has(messageId))) {
                return compactActiveMessages;
            }
        }
        return selectActiveConversationBranch(compactActiveMessages, options);
    }
    const branchActiveMessages = selectActiveConversationBranch(messages, options);
    let lastCompactionIndex = -1;
    for (let index = branchActiveMessages.length - 1; index >= 0; index--) {
        if (branchActiveMessages[index]!.parts.some(isActiveCompactionBoundaryPart)) {
            lastCompactionIndex = index;
            break;
        }
    }
    return lastCompactionIndex >= 0
        ? compactActiveSessionMessages(branchActiveMessages, lastCompactionIndex, options.includeCompactPreservedSegment !== false)
        : branchActiveMessages;
}
function dedupeParts(parts: MessagePart[]): MessagePart[] {
    const byId = new Map<string, MessagePart>();
    for (const part of parts) {
        byId.set(part.id, part);
    }
    return [...byId.values()];
}
function assistantTextFromParts(parts: MessagePart[]): string {
    const chunks: string[] = [];
    for (const part of parts) {
        if (part.type === "text" && !part.ignored) {
            chunks.push(part.text);
        }
    }
    return chunks.join("\n\n");
}
function assistantReasoningFromParts(parts: MessagePart[]): ModelReasoningContentBlock[] {
    const blocks: ModelReasoningContentBlock[] = [];
    for (const part of parts) {
        if (part.type === "reasoning") {
            blocks.push({
                type: "reasoning",
                text: part.text,
                providerOptions: part.metadata ? { ...part.metadata } : undefined,
            });
        }
    }
    return blocks;
}
function isToolPart(part: MessagePart): part is ToolPart {
    return part.type === "tool";
}
function providerToolNameFromPart(part: ToolPart): string {
    const providerToolName = part.metadata?.providerToolName;
    return providerToolName !== undefined && typeof providerToolName === "string"
        ? providerToolName
        : part.tool;
}
