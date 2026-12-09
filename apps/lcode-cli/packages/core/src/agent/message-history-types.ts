import type { RuntimeInputPresentation, ModelCacheControl, ModelMessageContent, Model, ModelReasoningContentBlock, TokenUsageInfo } from "@lcode/contracts";
import type { SystemReminderSource } from "../system-reminder/source.js";
export interface ToolCallInput { id: string; name: string; input: unknown; }
export type ReasoningContentInput = ModelReasoningContentBlock;
export interface ModelInputMessage {
    role: "system" | "user" | "assistant" | "tool";
    content: ModelMessageContent;
    cacheControl?: ModelCacheControl;
    toolCalls?: ToolCallInput[];
    toolCallId?: string;
    toolName?: string;
    isError?: boolean;
    providerId?: Model["providerId"];
    modelId?: Model["modelId"];
}
export type RuntimeMessageSource = SystemReminderSource | "shared_context" | "real_user" | "legacy_synthetic";
export interface RuntimeMessageMetadata { source: RuntimeMessageSource; inputPresentation?: RuntimeInputPresentation; }
export interface RuntimeMessageMessageEntry {
    kind?: "message";
    message: ModelInputMessage;
    metadata?: RuntimeMessageMetadata;
    tokens?: TokenUsageInfo;
    queryScope?: "output_token_continuation";
}
export interface RuntimeAttachmentEntry {
    kind: "attachment";
    content: string;
    cacheControl?: ModelCacheControl;
    metadata: RuntimeMessageMetadata;
}
export type RuntimeMessageEntry = RuntimeMessageMessageEntry | RuntimeAttachmentEntry;
export interface CacheStats { totalMessages: number; cachedMessages: number; lastCacheHit: boolean; cacheReadTokens?: number; }
export interface PreparedMessageHistoryReplacement { commit(): void; entries: readonly RuntimeMessageEntry[]; }
export interface MessageHistory {
    init(systemPromptOrMessages?: string | Array<ModelInputMessage | RuntimeMessageEntry>): void;
    addUser(content: ModelMessageContent, metadata?: RuntimeMessageMetadata): void;
    addAttachment(source: SystemReminderSource, content: string): void;
    addEntries(entries: readonly RuntimeMessageEntry[]): void;
    addAssistant(content: string, toolCalls?: ToolCallInput[], reasoning?: ReasoningContentInput[], model?: Pick<Model, "providerId" | "modelId">, tokens?: TokenUsageInfo): void;
    addToolResult(toolCallId: string, toolName: string, content: ModelMessageContent, success: boolean, isError?: boolean): void;
    borrowReadOnlyRuntimeEntries(): readonly RuntimeMessageEntry[];
    toRuntimeEntries(): RuntimeMessageEntry[];
    replaceMessages(messages: readonly (ModelInputMessage | RuntimeMessageEntry)[]): void;
    prepareMessagesReplacement(messages: readonly (ModelInputMessage | RuntimeMessageEntry)[]): PreparedMessageHistoryReplacement;
    getMessageCount(): number;
    getCacheStats(): CacheStats;
    setCacheHit(tokens?: number): void;
    setCacheMiss(): void;
    reset(): void;
}
