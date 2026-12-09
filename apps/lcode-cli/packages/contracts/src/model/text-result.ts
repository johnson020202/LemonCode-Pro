import type { ModelUsage } from "./usage.js";
import type { ModelReasoningContentBlock, ModelToolCall } from "./message-content.js";
export interface ModelSource {
    type: "source";
    sourceType: "url" | "document";
    id?: string;
    url?: string;
    title?: string;
    mediaType?: string;
    filename?: string;
    providerMetadata?: Record<string, unknown>;
}
export interface ModelToolResult {
    id: string;
    name: string;
    input: unknown;
    output: unknown;
    providerExecuted?: boolean;
    providerMetadata?: Record<string, unknown>;
}
export interface ModelTextResult {
    text: string;
    finishReason: string;
    usage: ModelUsage;
    reasoning?: ModelReasoningContentBlock[];
    toolCalls?: ModelToolCall[];
    toolResults?: ModelToolResult[];
    sources?: ModelSource[];
    providerMetadata?: Record<string, unknown>;
}
export type ModelStreamEvent = { type: "start"; } | { type: "compact_stream_boundary"; boundary: "provider_response_start" | "inferred_content_block_stop"; } | { type: "compact_stream_boundary"; boundary: "provider_content_block_start"; blockType: string | null; index: number | null; } | { type: "compact_stream_boundary"; boundary: "provider_content_block_delta"; deltaType: string | null; index: number | null; } | { type: "compact_stream_boundary"; boundary: "provider_content_block_stop"; index: number | null; } | { type: "compact_stream_boundary"; boundary: "provider_stop_reason"; present: boolean; } | { type: "text_start"; id: string; } | { type: "text_delta"; id?: string; text: string; } | { type: "text_end"; id: string; } | { type: "reasoning_start"; id: string; providerMetadata?: Record<string, unknown>; } | { type: "reasoning_delta"; id?: string; text: string; providerMetadata?: Record<string, unknown>; } | { type: "reasoning_end"; id: string; providerMetadata?: Record<string, unknown>; } | { type: "tool_input_start"; id: string; toolName: string; providerExecuted?: boolean; } | { type: "tool_input_delta"; id: string; delta: string; } | { type: "tool_input_end"; id: string; } | { type: "tool_call"; toolCall: ModelToolCall; } | { type: "finish"; finishReason: string; providerMetadata?: Record<string, unknown>; usage: ModelUsage; } | { type: "error"; error: unknown; };
