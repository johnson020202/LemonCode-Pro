import type { ModelStreamEvent } from "@lcode/contracts";
const RETRY_SAFE_PRELUDE_STREAM_EVENT_TYPES = new Set<ModelStreamEvent["type"]>([ "start", "text_start", "text_end", "reasoning_start", "reasoning_end", "tool_input_start", "tool_input_delta", "tool_input_end", ]);
export function isRetrySafePreludeStreamEvent(event: ModelStreamEvent): boolean {
  if (event.type === "reasoning_delta" || event.type === "text_delta") {
    return event.text.length === 0;
  }
  return RETRY_SAFE_PRELUDE_STREAM_EVENT_TYPES.has(event.type);
}
