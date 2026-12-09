import { isApiKeyAccess } from "@lcode/provider";
import type { ConfigValidationIssue, AccountProviderState, ModelConfigObject, ProviderApiKey, ProviderConfigObject, ProviderSettingsProviderView } from "@lcode/provider";
export interface ProviderSettingsFormProvider extends Pick<ProviderSettingsProviderView, "providerName" | "templateId"> {
    providerId: string;
    providerNameUpdate?: string | null;
    enabledUpdate?: boolean;
    enabled: boolean;
    executable: boolean;
    accountState?: AccountProviderState;
    apiKeySummary?: ProviderSettingsProviderView["apiKeySummary"];
    apiKeysOmitted?: true;
    issues?: readonly ConfigValidationIssue[];
    hasPersonalConfig: boolean;
    personalConfig: ProviderConfigObject;
    config: ProviderConfigObject;
    models: ProviderSettingsFormModel[];
}
export interface ProviderSettingsFormModel {
    kind: "candidate";
    modelId: string;
    builtin: boolean;
    inheritedConfig?: ModelConfigObject;
    personalConfig: ModelConfigObject;
    useRecommendedConfig?: boolean;
    config: ModelConfigObject;
    hasPersonalConfig: boolean;
    executable: boolean;
    selectable: boolean;
    issues?: readonly ConfigValidationIssue[];
}
export function getProviderFormLabel(provider: Pick<ProviderSettingsFormProvider, "providerId" | "providerName">): string {
    return provider.providerName?.trim() || provider.providerId;
}
export function getProviderFormApiKey(provider: Pick<ProviderSettingsFormProvider, "config">): string {
    return isApiKeyAccess(provider.config.access) ? (provider.config.access.apiKey ?? "") : "";
}
export function getProviderFormApiKeys(provider: Pick<ProviderSettingsFormProvider, "config">): readonly ProviderApiKey[] {
    if (!isApiKeyAccess(provider.config.access))
        return [];
    const configured = provider.config.access.apiKeys ?? [];
    if (configured.length > 0)
        return configured;
    const apiKey = provider.config.access.apiKey?.trim();
    return apiKey ? [{ id: "legacy", label: "API Key 1", apiKey, enabled: true }] : [];
}
export function getProviderFormApiKeyManagementUrl(provider: Pick<ProviderSettingsFormProvider, "config">): string | undefined {
    return isApiKeyAccess(provider.config.access)
        ? (provider.config.access.apiKeyManagementUrl ?? undefined)
        : undefined;
}
