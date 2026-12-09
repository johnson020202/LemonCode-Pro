import type { LCodeConfigOption, LCodeMessageWithParts, ModelSelection, LCodeSessionMode, LCodeSessionSettingsState, LCodeSessionStateSnapshot, LCodeTaskModeInfo } from "@lcode/shared";
import { formatModelPickerValue as formatSharedModelSelection, getLCodeAgentAvailableModes as getSharedLCodeAgentAvailableModes, normalizeAvailableLCodeMode as normalizeSharedAvailableLCodeMode, lcodeSessionSettingsToLCodeConfigOptions } from "@lcode/shared";
export const MODEL_CONFIG_ID = "model";
export const MODE_CONFIG_ID = "mode";
export const THOUGHT_LEVEL_CONFIG_ID = "thought_level";
export function formatModelPickerValue(ref: ModelSelection | undefined): string {
    return formatSharedModelSelection(ref);
}
function resolveLatestMessageModelSelection(messages: readonly LCodeMessageWithParts[]): ModelSelection | undefined {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
        const model = messages[index]?.info.model;
        if (model) {
            return model;
        }
    }
    return undefined;
}
function resolveTaskMetaModelSelectionFromSnapshot(snapshot: Pick<LCodeSessionStateSnapshot, "messages" | "settings">): ModelSelection | undefined {
    return resolveLatestMessageModelSelection(snapshot.messages) ?? snapshot.settings.model.current;
}
export function formatTaskMetaModelSelectionFromSnapshot(snapshot: Pick<LCodeSessionStateSnapshot, "messages" | "settings">): string {
    return formatModelPickerValue(resolveTaskMetaModelSelectionFromSnapshot(snapshot));
}
export function normalizeAvailableLCodeMode(mode: LCodeSessionMode): string {
    return normalizeSharedAvailableLCodeMode(mode);
}
export function getLCodeAgentAvailableModes(): LCodeTaskModeInfo[] {
    return getSharedLCodeAgentAvailableModes();
}
export function settingsToConfigOptions(settings: LCodeSessionSettingsState): LCodeConfigOption[] {
    return lcodeSessionSettingsToLCodeConfigOptions(settings);
}
