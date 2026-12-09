import { type ModelMessage as AiSdkModelMessage, type ToolResultPart } from "ai";
import { ModelErrorCode, modelMessageContentToText, type ModelCacheControl, type ModelInputMessage, type ModelInputFormat, type ModelMessageContent, type ModelMessageContentBlock } from "@lcode/contracts";
import { AiSdkModelAdapterError } from "./errors.js";
import { providerOptionsForReasoningBlock } from "./anthropic-reasoning-metadata.js";
import { shouldTextifyStructuredToolResults, toStructuredToolResultText, undeliverableFrameReferenceText, toToolResultMediaUserParts, toolResultHasVideoMedia } from "./tool-result-media-projection.js";
import { dataUrlToDataContent, unsupportedInputMediaText } from "./media-transform-policy.js";
import { normalizeOpenAiCompatibleSystemMessages } from "./system-message-compat.js";
import { toAiSdkUserContent } from "./transform-user-content.js";
export interface AiSdkMessageTransformOptions {
    apiFormat?: string;
    providerOptions?: Record<string, unknown>;
    providerKind?: "openai" | "anthropic" | "openai-compatible" | "gateway" | "custom";
    stripMedia?: boolean;
    inputFormat?: ModelInputFormat;
}
type AiSdkAssistantMessage = Extract<AiSdkModelMessage, { role: "assistant"; }>;
type AiSdkAssistantContent = AiSdkAssistantMessage["content"];
type AiSdkAssistantContentPart = Extract<AiSdkAssistantContent, unknown[]>[number];
type AiSdkToolResultOutput = ToolResultPart["output"];
type AiSdkProviderOptions = NonNullable<Extract<AiSdkModelMessage, { role: "system"; }>["providerOptions"]>;
type AiSdkAssistantTransformOptions = AiSdkMessageTransformOptions & { stripOpenAiResponsesStoredReasoning?: boolean; };
export function toAiSdkMessages(messages: ModelInputMessage[], options: AiSdkMessageTransformOptions = {}): AiSdkModelMessage[] {
    const normalizedMessages = options.providerKind === "openai-compatible"
        ? normalizeOpenAiCompatibleSystemMessages(messages)
        : messages;
    const shouldStripOpenAiResponsesStoredReasoning = shouldStripStoredReasoningForOpenAiResponsesStatelessReplay(options);
    const transformedMessages: AiSdkModelMessage[] = [];
    let pendingToolMediaParts: Extract<AiSdkUserContent, unknown[]> = [];
    const textifyStructuredToolResults = shouldTextifyStructuredToolResults(options);
    const flushPendingToolMedia = () => {
        if (pendingToolMediaParts.length === 0)
            return;
        transformedMessages.push({ role: "user", content: pendingToolMediaParts });
        pendingToolMediaParts = [];
    };
    for (const message of normalizedMessages) {
        if (message.role !== "tool") {
            flushPendingToolMedia();
        }
        switch (message.role) {
            case "system":
                transformedMessages.push({
                    role: "system",
                    content: modelMessageContentToText(message.content),
                    ...providerOptionsForCacheControl(message.cacheControl),
                });
                break;
            case "user":
                transformedMessages.push({
                    role: "user",
                    content: toAiSdkUserContent(message.content, options),
                    ...providerOptionsForCacheControl(message.cacheControl),
                });
                break;
            case "assistant": {
                transformedMessages.push({
                    role: "assistant",
                    content: toAiSdkAssistantContent(message.content, message.toolCalls, {
                        ...options,
                        stripOpenAiResponsesStoredReasoning: shouldStripOpenAiResponsesStoredReasoning,
                    }),
                    ...providerOptionsForCacheControl(message.cacheControl),
                });
                break;
            }
            case "tool": {
                if (!message.toolCallId || message.toolName === undefined) {
                    throw new AiSdkModelAdapterError(ModelErrorCode.InvalidModelRequest, "Tool model messages require toolCallId and toolName", { context: { role: message.role } });
                }
                const toolName = projectToolNameForProvider(message.toolName, options);
                const messageTextifyToolResult = textifyStructuredToolResults || toolResultHasVideoMedia(message.content);
                const frameReferenceFailure = undeliverableFrameReferenceText(message.content, options);
                const toolMediaParts = frameReferenceFailure === undefined &&
                    messageTextifyToolResult &&
                    message.isError !== true
                    ? toToolResultMediaUserParts(message.content, { ...options, toolName, })
                    : [];
                transformedMessages.push({
                    role: "tool",
                    content: [
                        {
                            type: "tool-result",
                            toolCallId: message.toolCallId,
                            toolName,
                            output: frameReferenceFailure
                                ? { type: "error-text", value: frameReferenceFailure }
                                : toAiSdkToolResultOutput(message.content, options, message.isError === true, messageTextifyToolResult),
                        },
                    ],
                    ...providerOptionsForCacheControl(message.cacheControl),
                });
                pendingToolMediaParts.push(...toolMediaParts);
                break;
            }
        }
    }
    flushPendingToolMedia();
    return transformedMessages;
}
type AiSdkUserContent = Extract<AiSdkModelMessage, { role: "user"; }>["content"];
function toAiSdkToolResultOutput(content: ModelMessageContent, options: AiSdkMessageTransformOptions, isError = false, textifyStructuredContent = false): AiSdkToolResultOutput {
    if (isError) {
        return { type: "error-text", value: modelMessageContentToText(content) };
    }
    if (typeof content === "string")
        return { type: "text", value: content };
    if (textifyStructuredContent) {
        return { type: "text", value: toStructuredToolResultText(content, options) };
    }
    if (options.stripMedia) {
        return { type: "text", value: modelMessageContentToText(content) };
    }
    const value = content.flatMap((block) => contentBlockToAiSdkToolResultParts(block, options));
    return value.length > 0
        ? { type: "content", value }
        : { type: "text", value: modelMessageContentToText(content) };
}
function contentBlockToAiSdkToolResultParts(block: ModelMessageContentBlock, options: AiSdkMessageTransformOptions): Extract<AiSdkToolResultOutput, { type: "content"; }>["value"] {
    switch (block.type) {
        case "text":
            return block.text.length > 0 ? [{ type: "text", text: block.text }] : [];
        case "reasoning":
            return [];
        case "image": {
            const unsupportedText = unsupportedInputMediaText(block, options.inputFormat);
            if (unsupportedText) {
                return [ { type: "text", text: unsupportedText, }, ];
            }
            const data = dataUrlToDataContent(block.dataUrl);
            if (!data) {
                return [ { type: "text", text: "ERROR: Image file is empty or corrupted. Inform the user." }, ];
            }
            return [{ type: "image-data", data: data.data, mediaType: block.mediaType }];
        }
        case "video": {
            const unsupportedText = unsupportedInputMediaText(block, options.inputFormat);
            if (unsupportedText) {
                return [ { type: "text", text: unsupportedText, }, ];
            }
            return [];
        }
        case "file": {
            if (block.text !== undefined && block.text.length > 0) {
                return [{ type: "text", text: block.text }];
            }
            const unsupportedText = unsupportedInputMediaText(block, options.inputFormat);
            if (unsupportedText) {
                return [ { type: "text", text: unsupportedText, }, ];
            }
            const data = block.dataUrl ? dataUrlToDataContent(block.dataUrl) : undefined;
            if (data) {
                return [
                    {
                        type: "file-data",
                        data: data.data,
                        mediaType: block.mediaType,
                        ...(block.name ? { filename: block.name } : {}),
                    },
                ];
            }
            return [{ type: "text", text: modelMessageContentToText([block]) }];
        }
        case "resource_link":
            return [{ type: "text", text: modelMessageContentToText([block]) }];
    }
}
function toAiSdkAssistantContent(content: ModelMessageContent, toolCalls: ModelInputMessage["toolCalls"], options: AiSdkAssistantTransformOptions): AiSdkAssistantContent {
    const toolCallParts = toolCalls?.map((toolCall): AiSdkAssistantContentPart => ({
        type: "tool-call",
        toolCallId: toolCall.id,
        toolName: projectToolNameForProvider(toolCall.name, options),
        input: toolCall.input,
    })) ?? [];
    if (typeof content === "string" && toolCallParts.length === 0) {
        return content;
    }
    const contentParts = typeof content === "string"
        ? content.length > 0
            ? [{ type: "text" as const, text: content }]
            : []
        : content.flatMap((block) => contentBlockToAiSdkAssistantParts(block, options));
    return [...contentParts, ...toolCallParts];
}
function contentBlockToAiSdkAssistantParts(block: ModelMessageContentBlock, options: AiSdkAssistantTransformOptions): AiSdkAssistantContentPart[] {
    switch (block.type) {
        case "text":
            return block.text.length > 0 ? [{ type: "text", text: block.text }] : [];
        case "reasoning": {
            if (options.stripOpenAiResponsesStoredReasoning === true &&
                hasOpenAiStoredReasoningItemId(block.providerOptions)) {
                return [];
            }
            if (block.text.length === 0 && Object.keys(block.providerOptions ?? {}).length === 0) {
                return [];
            }
            const providerOptions = providerOptionsForReasoningBlock(block, options);
            return [
                { type: "reasoning", text: block.text, ...providerOptions, } as AiSdkAssistantContentPart,
            ];
        }
        case "image":
        case "video":
        case "file":
        case "resource_link": {
            const text = modelMessageContentToText([block]);
            return text.length > 0 ? [{ type: "text", text }] : [];
        }
    }
}
function shouldStripStoredReasoningForOpenAiResponsesStatelessReplay(options: AiSdkMessageTransformOptions): boolean {
    if (options.providerKind !== "openai")
        return false;
    if (resolveApiFormat(options) !== "openai-responses")
        return false;
    const openaiOptions = objectRecord(options.providerOptions?.openai);
    if (typeof openaiOptions.previousResponseId === "string")
        return false;
    if (typeof openaiOptions.conversation === "string")
        return false;
    if (openaiOptions.store === false)
        return false;
    return true;
}
function resolveApiFormat(options: AiSdkMessageTransformOptions): string | undefined {
    if (typeof options.apiFormat === "string")
        return options.apiFormat;
    const apiFormat = options.providerOptions?.apiFormat;
    return typeof apiFormat === "string" ? apiFormat : undefined;
}
function projectToolNameForProvider(toolName: unknown, options: AiSdkMessageTransformOptions): string {
    if (typeof toolName !== "string") {
        throw new AiSdkModelAdapterError(ModelErrorCode.InvalidModelRequest, "Tool model messages require toolCallId and toolName");
    }
    if (toolName.trim().length > 0)
        return toolName;
    const apiFormat = resolveApiFormat(options);
    if (apiFormat !== undefined) {
        return apiFormat === "anthropic-messages" ? toolName : "empty_tool_name";
    }
    return options.providerKind === "anthropic" ? toolName : "empty_tool_name";
}
function hasOpenAiStoredReasoningItemId(providerOptions: unknown): boolean {
    const openaiOptions = objectRecord(objectRecord(providerOptions).openai);
    return typeof openaiOptions.itemId === "string" && openaiOptions.itemId.length > 0;
}
function objectRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
}
function providerOptionsForCacheControl(cacheControl: ModelCacheControl | undefined): { providerOptions: AiSdkProviderOptions; } | Record<string, never> {
    if (!cacheControl) {
        return {};
    }
    return { providerOptions: { anthropic: { cacheControl: { ...cacheControl }, }, }, };
}
