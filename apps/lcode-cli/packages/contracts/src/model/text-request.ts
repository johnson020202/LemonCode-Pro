import type { TraceContext } from "../tracing/tracer.js";
import type { ModelApiCallObservation } from "../telemetry/index.js";
import type { ModelInputMessage } from "./message-content.js";
import type { ModelToolContract, ModelToolChoice } from "./tool-contracts.js";
import type { JsonSchema } from "./protocol-identity.js";
import type { ModelStatusSink, ModelStreamRecoveryStatus } from "./network-status.js";
import type { ModelRequestSessionType, ModelRetryBudget, ModelRequestAdmission, ModelRetryYieldGate } from "./request-control.js";
export interface ModelRequestSettings {
  temperature?: number;
  maxOutputTokens?: number;
  topP?: number;
  topK?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
  stopSequences?: string[];
  seed?: number;
}
export interface ModelTextRequest extends ModelRequestSettings {
  messages: ModelInputMessage[];
  tools?: ModelToolContract[];
  toolChoice?: ModelToolChoice;
  responseJsonSchema?: JsonSchema;
  providerOptions?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  abortSignal?: AbortSignal;
  statusSink?: ModelStatusSink;
  traceContext?: TraceContext;
  modelCall?: ModelApiCallObservation;
  modelRequestSessionType?: ModelRequestSessionType;
  modelRetryBudget?: ModelRetryBudget;
  modelRequestAdmission?: ModelRequestAdmission;
  shouldYieldRetryToFailover?: ModelRetryYieldGate;
  retryAttemptOffset?: number;
  streamIdleTimeoutRetryNumber?: number;
  streamRecovery?: ModelStreamRecoveryStatus;
  preserveProviderStreamBoundaries?: boolean;
}
