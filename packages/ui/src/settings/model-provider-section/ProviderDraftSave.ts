import { isApiKeyAccess, type ProviderApiKey, type ProviderApiType } from "@lcode/provider";
import { getProviderFormLabel, type ProviderSettingsFormProvider } from "@/lib/providerSettingsFormTypes.js";
export interface ProviderDraftValues { nameValue: string; apiFormat: ProviderApiType; baseUrlValue: string; apiKeyValue: string; }
export function applyProviderApiKeysToDraft(provider: ProviderSettingsFormProvider, apiKeys: readonly ProviderApiKey[]): ProviderSettingsFormProvider {
    const effectiveAccess = provider.config.access;
    if (!isApiKeyAccess(effectiveAccess))
        throw new Error("\u5F53\u524D\u4F9B\u5E94\u5546\u4E0D\u4F7F\u7528 API Key");
    const personalAccess = isApiKeyAccess(provider.personalConfig.access)
        ? provider.personalConfig.access
        : { type: effectiveAccess.type };
    const primaryApiKey = apiKeys.find((key) => key.enabled !== false)?.apiKey ?? null;
    const nextApiKeys = [...apiKeys];
    return {
        ...provider,
        config: { ...provider.config, access: { ...effectiveAccess, apiKey: primaryApiKey, apiKeys: nextApiKeys }, },
        personalConfig: {
            ...provider.personalConfig,
            access: {
                ...personalAccess,
                type: effectiveAccess.type,
                apiKey: primaryApiKey,
                apiKeys: nextApiKeys,
            },
        },
    };
}
function normalizeConfiguredBaseUrl(value: string): string {
    const normalized = value.trim().replace(/\/+$/, "");
    if (!normalized)
        return "";
    try {
        const parsed = new URL(normalized);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
            return normalized;
        const marker = `${parsed.protocol}//${parsed.host}`;
        const duplicateIndex = normalized.indexOf(marker, marker.length);
        if (duplicateIndex < 0)
            return normalized;
        const firstUrl = normalized.slice(0, duplicateIndex).replace(/\/+$/, "");
        const secondUrl = normalized.slice(duplicateIndex).replace(/\/+$/, "");
        return firstUrl === secondUrl ? firstUrl : normalized;
    }
    catch {
        return normalized;
    }
}
export function resolvePendingProviderDraftSave({ provider, draft, readOnlyEndpoints, nameConfirmed = false, }: {
    provider: ProviderSettingsFormProvider;
    draft: ProviderDraftValues;
    readOnlyEndpoints?: boolean;
    nameConfirmed?: boolean;
    now: () => number;
}): ProviderSettingsFormProvider | null {
    const label = draft.nameValue.trim();
    const baseURL = normalizeConfiguredBaseUrl(draft.baseUrlValue);
    const labelChanged = nameConfirmed && label !== getProviderFormLabel(provider);
    const typeChanged = !readOnlyEndpoints && draft.apiFormat !== (provider.config.api?.type ?? "openai-chat-completions");
    const urlChanged = !readOnlyEndpoints && baseURL !== (provider.config.api?.baseUrl ?? "");
    const keyChanged = isApiKeyAccess(provider.config.access) &&
        draft.apiKeyValue !== (provider.config.access.apiKey ?? "");
    if (!labelChanged && !typeChanged && !urlChanged && !keyChanged)
        return null;
    const apiChanges = {
        ...(typeChanged || (urlChanged && !provider.config.api?.type) ? { type: draft.apiFormat } : {}),
        ...(urlChanged ? { baseUrl: baseURL || undefined } : {}),
    };
    const api = typeChanged || urlChanged ? { ...provider.config.api, ...apiChanges } : provider.config.api;
    const access = keyChanged && isApiKeyAccess(provider.config.access)
        ? { ...provider.config.access, apiKey: draft.apiKeyValue }
        : provider.config.access;
    const config = { ...provider.config, access, api, };
    const personalConfig = {
        ...provider.personalConfig,
        ...(keyChanged && isApiKeyAccess(provider.config.access)
            ? {
                access: {
                    ...(isApiKeyAccess(provider.personalConfig.access)
                        ? provider.personalConfig.access
                        : {}),
                    type: provider.config.access.type,
                    apiKey: draft.apiKeyValue,
                    ...(provider.config.access.apiKeys == null
                        ? {}
                        : { apiKeys: [...provider.config.access.apiKeys] }),
                },
            }
            : {}),
        ...(typeChanged || urlChanged
            ? { api: { ...provider.personalConfig.api, ...apiChanges } }
            : {}),
    };
    return {
        ...provider,
        ...(labelChanged ? { providerName: label || null, providerNameUpdate: label || null } : {}),
        config,
        personalConfig,
    };
}
