import type { Model, ResolvedModelOptions } from "@lcode/contracts";
const AUXILIARY_MAX_OUTPUT_TOKENS = 5_000;
export function auxiliaryModelOptions(model: Model): ResolvedModelOptions {
  return {
    reasoningLevel: model.optionSpecs.reasoningLevel.values[0]!,
    maxOutputTokens: Math.min(AUXILIARY_MAX_OUTPUT_TOKENS, model.optionSpecs.maxOutputTokens.max),
    ...(model.optionSpecs.speed?.values[0] ? { speed: model.optionSpecs.speed.values[0] } : {}),
  };
}
