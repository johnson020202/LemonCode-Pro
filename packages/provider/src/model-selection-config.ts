import { validateModelSelectionOptions, type ModelSelection, type ProviderRegistryView } from "./registry.js";
export type InitialModelSelectionResolution =
  | { readonly source: "configured-default" | "registry-fallback"; readonly selection: ModelSelection; }
  | { readonly source: "none" };
interface ModelSelectionCompletionView {
  readonly providers: readonly {
    readonly providerId: string;
    readonly models: readonly {
      readonly modelId: string;
      readonly config: {
        readonly optionSpecs: { readonly reasoningLevel: { readonly values: readonly string[] }; readonly speed?: { readonly values: readonly string[] }; };
      };
    }[];
  }[];
}
export function resolveInitialModelSelection(input: { readonly configuredDefault?: ModelSelection; readonly registry: ProviderRegistryView; }): InitialModelSelectionResolution {
  if (input.configuredDefault) {
    if (isSelectable(input.registry, input.configuredDefault)) {
      return { source: "configured-default", selection: freezeSelection(input.configuredDefault), };
    }
  }
  for (const provider of input.registry.providers) {
    if (provider.config.visibility === "hidden") continue;
    for (const model of provider.models) {
      const selection = completeNewModelSelection(input.registry, { providerId: provider.providerId, modelId: model.modelId, });
      if (selection) return { source: "registry-fallback", selection: freezeSelection(selection) };
    }
  }
  return { source: "none" };
}
export function completeNewModelSelection(
  registry: ModelSelectionCompletionView,
  selection: ModelSelection,
  defaults: { readonly speed?: "highest" } = {},
): ModelSelection | undefined {
  const model = registry.providers
    .find((provider) => provider.providerId === selection.providerId)
    ?.models.find((candidate) => candidate.modelId === selection.modelId);
  const reasoningLevel = model?.config.optionSpecs.reasoningLevel.values.at(-1);
  if (!model || !reasoningLevel) return undefined;
  const speed =
    defaults.speed === "highest"
      ? model.config.optionSpecs.speed?.values.at(-1)
      : model.config.optionSpecs.speed?.values[0];
  return { providerId: selection.providerId, modelId: selection.modelId, options: { reasoningLevel, ...(speed ? { speed } : {}) }, };
}
export function normalizeModelSelection(
  registry: ModelSelectionCompletionView,
  selection: ModelSelection,
): ModelSelection | undefined {
  const model = registry.providers
    .find((provider) => provider.providerId === selection.providerId)
    ?.models.find((candidate) => candidate.modelId === selection.modelId);
  if (!model) return undefined;
  const values = model.config.optionSpecs.reasoningLevel.values;
  const reasoningLevel = selection.options?.reasoningLevel;
  const speedValues = model.config.optionSpecs.speed?.values;
  const speed = selection.options?.speed;
  const reasoningValid = reasoningLevel !== undefined && values.includes(reasoningLevel);
  const speedValid = speedValues
    ? speed !== undefined && speedValues.includes(speed)
    : speed === undefined;
  if (reasoningValid && speedValid) return selection;
  return { providerId: selection.providerId, modelId: selection.modelId, };
}
function isSelectable(registry: ProviderRegistryView, selection: ModelSelection): boolean {
  const provider = registry.providers.find(
    (candidate) => candidate.providerId === selection.providerId,
  );
  if (provider?.config.visibility === "hidden") return false;
  const model = provider?.models.find((candidate) => candidate.modelId === selection.modelId);
  if (!model) return false;
  return validateModelSelectionOptions(model, selection).ok;
}
function freezeSelection(selection: ModelSelection): ModelSelection {
  return Object.freeze({
    providerId: selection.providerId,
    modelId: selection.modelId,
    ...(selection.options ? { options: Object.freeze({ ...selection.options }) } : {}),
  });
}
