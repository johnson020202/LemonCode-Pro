import type { LCodeConfigOption } from "@lcode/shared";
import type { ModelSelectionView } from "@lcode/services";
export function resolveModelThoughtOption(params: {
    modelSelectionView: ModelSelectionView;
    providerId: string;
    modelId: string;
    currentValue?: string;
    formatLevelName?: (level: string) => string;
}): LCodeConfigOption | null {
    const provider = params.modelSelectionView.providers.find((candidate) => candidate.providerId === params.providerId);
    const model = provider?.models.find((candidate) => candidate.modelId === params.modelId);
    const reasoning = model?.config.optionSpecs.reasoningLevel;
    if (!reasoning || reasoning.values.length === 0)
        return null;
    return {
        id: "thought_level",
        name: "Thought Level",
        category: "thought_level",
        type: "select",
        currentValue: params.currentValue && reasoning.values.includes(params.currentValue)
            ? params.currentValue
            : "",
        options: reasoning.values.map((level) => ({ value: level, name: params.formatLevelName?.(level) ?? level, })),
    };
}
