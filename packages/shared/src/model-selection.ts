import { z } from "zod";
export const modelSelectionSchema = z
    .object({
    providerId: z.string().trim().min(1),
    modelId: z.string().trim().min(1),
    options: z
        .object({ reasoningLevel: z.string().trim().min(1).optional(), speed: z.string().trim().min(1).optional(), })
        .strict()
        .optional(),
})
    .strict();
export type ModelSelection = z.infer<typeof modelSelectionSchema>;
export interface EffectiveModelSelectionResult {
    readonly effectiveSelection: ModelSelection | null;
    readonly selectionIssue?: "selection-missing" | "account-connection-unavailable" | "provider-not-found" | "model-not-found" | "reasoning-level-missing" | "reasoning-level-not-supported" | "speed-missing" | "speed-not-supported";
}
export const LCODE_MODEL_REASONING_SEPARATOR = "$";
export function formatModelPickerValue(selection: ModelSelection | undefined): string {
    if (!selection)
        return "";
    const base = `${selection.providerId}/${selection.modelId}`;
    const reasoningLevel = selection.options?.reasoningLevel;
    return reasoningLevel ? `${base}${LCODE_MODEL_REASONING_SEPARATOR}${reasoningLevel}` : base;
}
export function parseModelPickerValue(value: string): ModelSelection {
    const normalized = value.trim();
    const providerSeparatorIndex = normalized.indexOf("/");
    if (providerSeparatorIndex <= 0) {
        throw new Error(`模型选择缺少 Provider: ${normalized}`);
    }
    const providerId = normalized.slice(0, providerSeparatorIndex);
    const rawModelId = normalized.slice(providerSeparatorIndex + 1);
    const reasoningSeparatorIndex = rawModelId.indexOf(LCODE_MODEL_REASONING_SEPARATOR);
    if (reasoningSeparatorIndex <= 0 || reasoningSeparatorIndex >= rawModelId.length - 1) {
        return modelSelectionSchema.parse({ providerId, modelId: rawModelId });
    }
    return modelSelectionSchema.parse({
        providerId,
        modelId: rawModelId.slice(0, reasoningSeparatorIndex),
        options: { reasoningLevel: rawModelId.slice(reasoningSeparatorIndex + 1) },
    });
}
