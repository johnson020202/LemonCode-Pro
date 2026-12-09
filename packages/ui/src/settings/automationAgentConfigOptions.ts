import type { LCodeConfigOption, LCodeProvider } from "@lcode/shared";
import type { ModelSelectionView } from "@lcode/services";
import type { ModelSelectGroup, ModelSelectGroupItem } from "@/ModelConfigSelect.js";
import { buildRegistryModelSelectGroups, type ModelProviderGroupLabelOptions } from "@/lib/modelSelectionGroups.js";
import { decodeCustomModelValue, encodeCustomModelValue } from "@/lib/lcodeCustomModelValue.js";
import { resolveV4ModelTriggerLabel } from "@/v4/composer/modelTriggerDisplay.js";
export const AUTOMATION_DEFAULT_MODE = "build";
export function resolveAutomationPreferredModelValue(view: Pick<ModelSelectionView, "preferredSelection">): string | null {
    const preferred = view.preferredSelection;
    return preferred ? encodeCustomModelValue(preferred.providerId, preferred.modelId) : null;
}
const AUTOMATION_MODE_VALUES = ["build", "edit", "plan", "yolo"] as const;
export function buildAutomationModelSelectGroups(params: { selectedProvider: LCodeProvider; labels: ModelProviderGroupLabelOptions; registrySelectionView: ModelSelectionView; }): ModelSelectGroup[] {
    return buildRegistryModelSelectGroups(params.selectedProvider, params.registrySelectionView, params.labels);
}
export function buildAutomationModeOption(currentValue: string): LCodeConfigOption {
    return {
        id: "mode",
        name: "Mode",
        category: "mode",
        type: "select",
        currentValue,
        options: AUTOMATION_MODE_VALUES.map((value) => ({ value, name: value })),
    };
}
function findDirectModelItem(modelGroups: readonly ModelSelectGroup[], modelValue: string): ModelSelectGroupItem | null {
    for (const group of modelGroups) {
        const item = group.items.find((candidate) => candidate.value === modelValue);
        if (item)
            return item;
    }
    return null;
}
export function resolveAutomationModelItem(modelGroups: readonly ModelSelectGroup[], modelValue: string): ModelSelectGroupItem | null {
    const direct = findDirectModelItem(modelGroups, modelValue);
    if (direct)
        return direct;
    const separator = modelValue.indexOf("/");
    const qualifiedProviderId = separator > 0 ? modelValue.slice(0, separator) : null;
    const qualifiedModelId = separator > 0 ? modelValue.slice(separator + 1) : modelValue;
    const modelMatches = modelGroups.flatMap((group) => group.items.filter((item) => {
        const decoded = decodeCustomModelValue(item.value);
        return decoded?.modelName === qualifiedModelId;
    }));
    if (qualifiedProviderId) {
        const providerMatches = modelMatches.filter((item) => decodeCustomModelValue(item.value)?.providerId === qualifiedProviderId);
        if (providerMatches.length === 1)
            return providerMatches[0] ?? null;
    }
    return modelMatches.length === 1 ? (modelMatches[0] ?? null) : null;
}
export function resolveAutomationModelTriggerLabel(params: { modelGroups: readonly ModelSelectGroup[]; modelSelectionView?: ModelSelectionView | null; modelValue: string; fallbackLabel: string; }): string {
    const selectedItem = resolveAutomationModelItem(params.modelGroups, params.modelValue);
    if (!selectedItem) {
        const decodedModel = decodeCustomModelValue(params.modelValue);
        if (decodedModel?.modelName) {
            return decodedModel.modelName;
        }
        const separator = params.modelValue.indexOf("/");
        return separator > 0
            ? params.modelValue.slice(separator + 1)
            : params.modelValue.trim() || params.fallbackLabel;
    }
    const selectedModel = decodeCustomModelValue(selectedItem.value);
    const providerId = selectedModel?.providerId;
    const providerName = params.modelSelectionView?.providers.find((provider) => provider.providerId === providerId)
        ?.providerName ?? undefined;
    return resolveV4ModelTriggerLabel({
        modelGroups: params.modelGroups,
        normalizedValue: selectedItem.value,
        fallbackLabel: params.fallbackLabel,
        providerId,
        providerName,
    });
}
export function buildAutomationThoughtLevelOption(runtimeOption: LCodeConfigOption | undefined, currentValue: string): LCodeConfigOption | null {
    const options = runtimeOption?.options ?? [];
    if (options.length === 0)
        return null;
    const validCurrentValue = options.some((option) => option.value === currentValue);
    const resolvedValue = validCurrentValue ? currentValue : "";
    return {
        id: "thought_level",
        name: runtimeOption?.name ?? "Effort",
        category: "thought_level",
        type: "select",
        currentValue: resolvedValue,
        options: options.map((option) => ({ ...option })),
    };
}
