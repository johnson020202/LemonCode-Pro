import type { JsonSchema, ModelInputMessage, ModelId, ModelProviderId, ModelStreamEvent, ModelTextResult, ModelToolContract } from "./index.js";
import { modelSelectionSchema, type ModelSelection } from "@lcode/shared/model-selection";
import type { ModelPropertiesData, ModelOptionSpecsData } from "@lcode/shared/model-config";
export type { ModelSelection } from "@lcode/shared/model-selection";
export type { ModelInputFormatData as ModelInputFormat, ModelOutputFormatData as ModelOutputFormat, EnumOptionSpecData as EnumOptionSpec, LimitOptionSpecData as LimitOptionSpec } from "@lcode/shared/model-config";
export type ModelOptionSpecs = ModelOptionSpecsData;
export type ModelProperties = ModelPropertiesData;
export type ModelPropertiesInput = ModelProperties;
export interface ModelOptions { reasoningLevel?: string; maxOutputTokens?: number; speed?: string; }
export interface ResolvedModelOptions { reasoningLevel: string; maxOutputTokens: number; speed?: string; }
export interface ModelRequest {
  messages: ModelInputMessage[];
  tools?: ModelToolContract[];
  responseJsonSchema?: JsonSchema;
  options?: ModelOptions;
  abortSignal?: AbortSignal;
}
export type ModelResult = ModelTextResult;
export type ModelEvent = ModelStreamEvent;
export interface Model {
  readonly providerId: ModelProviderId;
  readonly modelId: ModelId;
  readonly displayName?: string;
  readonly properties: ModelProperties;
  readonly optionSpecs: ModelOptionSpecs;
  readonly options: ModelOptions;
  bind(options?: ModelOptions): Model;
  generateText(request: ModelRequest): Promise<ModelResult>;
  streamText(request: ModelRequest): AsyncIterable<ModelEvent>;
}
export function parseModelSelectionValue(value: unknown): ModelSelection | undefined {
  const parsed = modelSelectionSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}
