import type { MessageId, SessionId } from "../shared.js";
import type { ModelId, ModelProviderId } from "../../model/protocol-identity.js";
import type { ModelSelection } from "../../model/model.js";
import type { EnvInfo } from "../context-source.port.js";
import type { FileDiff } from "./session-records.js";
import type { SyntheticUserMessageSource, MessageVisibility, MessageSemantics, MessageProjectionAnchor } from "./message-semantics.js";
export type OutputFormat = | { type: "text" } | { type: "json_schema"; schema: Record<string, unknown>; retryCount?: number };
export interface MessageSummary { title?: string; body?: string; diffs: FileDiff[]; }
export interface MessageContextSnapshot { envInfo?: EnvInfo; }
export interface UserMessageInfo {
  id: MessageId;
  sessionID: SessionId;
  role: "user";
  time: { created: number; };
  format?: OutputFormat;
  summary?: MessageSummary;
  agent: string;
  modelSelection?: ModelSelection;
  system?: string;
  tools?: Record<string, boolean>;
  contextSnapshot?: MessageContextSnapshot;
  synthetic?: boolean;
  source?: SyntheticUserMessageSource;
  visibility?: MessageVisibility;
  semantics?: MessageSemantics;
  anchor?: MessageProjectionAnchor;
  metadata?: Record<string, unknown>;
}
export interface AssistantErrorInfo { name: string; data?: Record<string, unknown>; }
export interface TokenUsageInfo {
  total?: number;
  input: number;
  output: number;
  reasoning: number;
  cache: { read: number; write: number; };
}
export interface AssistantMessageInfo {
  id: MessageId;
  sessionID: SessionId;
  role: "assistant";
  time: { created: number; completed?: number; };
  error?: AssistantErrorInfo;
  parentID: MessageId;
  modelId?: ModelId;
  providerId?: ModelProviderId;
  mode: string;
  planEnabled?: boolean;
  agent: string;
  path: { cwd: string; root: string; };
  summary?: boolean;
  cost: number;
  tokens: TokenUsageInfo;
  structured?: unknown;
  reasoningLevel?: string;
  finish?: string;
  semantics?: MessageSemantics;
  anchor?: MessageProjectionAnchor;
  metadata?: Record<string, unknown>;
}
export type MessageInfo = UserMessageInfo | AssistantMessageInfo;
