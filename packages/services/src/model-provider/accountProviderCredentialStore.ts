import type { ICredentialService } from "#src/credential/credential.js";
export interface AccountProviderCredentialStore {
    loadApiKey(credentialKey: string): Promise<string | null>;
    saveApiKey(credentialKey: string, apiKey: string): Promise<void>;
    deleteApiKey(credentialKey: string): Promise<void>;
}
export interface AccountProviderCredentialStoreOptions { readonly credentialService: Pick<ICredentialService, "load" | "save" | "delete">; }
export function createAccountProviderCredentialStore(options: AccountProviderCredentialStoreOptions): AccountProviderCredentialStore {
    return {
        async loadApiKey(credentialKey) {
            const key = requireCredentialKey(credentialKey);
            return normalizeApiKey(await options.credentialService.load(key));
        },
        async saveApiKey(credentialKey, apiKey) {
            const key = requireCredentialKey(credentialKey);
            const normalized = normalizeApiKey(apiKey);
            if (!normalized) {
                await options.credentialService.delete(key);
                return;
            }
            await options.credentialService.save(key, normalized);
            const legacyAlias = LEGACY_BRAND_CREDENTIAL_KEY_ALIASES[key];
            if (legacyAlias) {
                await options.credentialService.save(legacyAlias, normalized).catch(() => undefined);
            }
        },
        async deleteApiKey(credentialKey) {
            const legacyAlias = LEGACY_BRAND_CREDENTIAL_KEY_ALIASES[requireCredentialKey(credentialKey)];
            if (legacyAlias) {
                await options.credentialService.delete(legacyAlias).catch(() => undefined);
            }
            await options.credentialService.delete(requireCredentialKey(credentialKey));
        },
    };
}
const LEGACY_BRAND_CREDENTIAL_KEY_ALIASES: Record<string, string> = { lcodejwttoken: "zcodejwttoken", };
function requireCredentialKey(value: string): string {
    const normalized = value.trim();
    if (!normalized)
        throw new Error("Account Provider Credential Key \u4E0D\u80FD\u4E3A\u7A7A");
    return normalized;
}
function normalizeApiKey(value: string | null | undefined): string | null {
    const apiKey = value?.trim() ?? "";
    return apiKey || null;
}
