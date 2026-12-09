import type { LCodeAssistantMessagePart, LCodeAssistantMessageFeedback, LCodePromptAttachment, LCodeTimelineMeta, LCodeTaskSnapshotBodyRef, LCodeTaskSnapshotToolFieldRef, LCodeTaskSnapshotToolSlice } from "@lcode/shared";
export interface TaskChatToolCall {
  toolId: string;
  parentToolUseId?: string | null;
  toolName?: string;
  kind: string;
  title?: string;
  input: unknown;
  status: string;
  content?: string;
  thought?: string;
  output?: unknown;
  error?: string;
  raw?: unknown;
  snapshotRefs?: LCodeTaskSnapshotToolFieldRef[];
  startedAt?: number;
}
export type TaskChatMessagePart = LCodeAssistantMessagePart;
export interface TaskModelChangeUiTimeline { type: "model_change"; fromModelLabel: string; toModelLabel: string; }
export type TaskUiTimelineMeta = TaskModelChangeUiTimeline;
export interface TaskChatMessage {
  id: string;
  protocolMessageId?: string;
  mergedMessageIds?: string[];
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  goalIteration?: number;
  streamGroupId?: string;
  mailboxMessage?: { content: string; createdAt?: string; fromSessionId: string; messageId: string; };
  durationMs?: number;
  interrupted?: boolean;
  feedback?: LCodeAssistantMessageFeedback;
  attachments?: LCodePromptAttachment[];
  toolCalls?: TaskChatToolCall[];
  thought?: string;
  parts?: TaskChatMessagePart[];
  turnIndex?: number;
  bodyRefs?: LCodeTaskSnapshotBodyRef[];
  toolSlice?: LCodeTaskSnapshotToolSlice;
  streaming?: boolean;
  syntheticTimeline?: LCodeTimelineMeta;
  uiTimeline?: TaskUiTimelineMeta;
  turnSteer?: { status: "guided"; };
}
