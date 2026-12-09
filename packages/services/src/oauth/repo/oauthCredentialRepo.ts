import { Buffer } from "node:buffer";
import type { OAuthLoginAttribution, OAuthProviderId, OAuthTokenSet, OAuthUserProfile } from "@lcode/shared";
import { BIGMODEL_PROVIDER_ID, isCredentialDecryptError, ZAI_PROVIDER_ID } from "@lcode/shared";
import type { ICredentialService } from "../../credential/credential.js";
import { createServiceLogger } from "../../logger/serviceLogger.js";
const ACTIVE_PROVIDER_KEY = "oauth:active_provider";
const LOGIN_ATTRIBUTION_KEY = "oauth:login_attribution";
const LCODE_JWT_TOKEN_KEY = "lcodejwttoken";
const KNOWN_OAUTH_PROVIDER_IDS = [BIGMODEL_PROVIDER_ID, ZAI_PROVIDER_ID] as const;
const log = createServiceLogger("oauthCredentialRepo");
interface OAuthCredentialRepoOptions {
    providerIds?: readonly OAuthProviderId[];
    onCorruptOAuthSessionCleared?: (providerIds: readonly OAuthProviderId[]) => Promise<void>;
}
function accessTokenKey(provider: OAuthProviderId): string {
    return `oauth:${provider}:access_token`;
}
function refreshTokenKey(provider: OAuthProviderId): string {
    return `oauth:${provider}:refresh_token`;
}
function userInfoKey(provider: OAuthProviderId): string {
    return `oauth:${provider}:user_info`;
}
function collectKnownOAuthProviderIds(providerIds: readonly OAuthProviderId[] = []): OAuthProviderId[] {
    const uniqueProviderIds = new Set<OAuthProviderId>(KNOWN_OAUTH_PROVIDER_IDS);
    for (const providerId of providerIds) {
        uniqueProviderIds.add(providerId);
    }
    return [...uniqueProviderIds];
}
function inferBase64ImageMimeType(decoded: Buffer): string {
    if (decoded.length >= 8 &&
        decoded[0] === 137 &&
        decoded[1] === 80 &&
        decoded[2] === 78 &&
        decoded[3] === 71) {
        return "image/png";
    }
    if (decoded.length >= 3 && decoded[0] === 255 && decoded[1] === 216 && decoded[2] === 255) {
        return "image/jpeg";
    }
    if (decoded.length >= 6 && decoded.toString("ascii", 0, 3) === "GIF") {
        return "image/gif";
    }
    if (decoded.length >= 12 &&
        decoded.toString("ascii", 0, 4) === "RIFF" &&
        decoded.toString("ascii", 8, 12) === "WEBP") {
        return "image/webp";
    }
    return "image/png";
}
function toBase64ImageDataUrl(raw: string): string | null {
    const normalized = raw.replace(/\s/g, "");
    if (normalized.length < 16 || !/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) {
        return null;
    }
    const decoded = Buffer.from(normalized, "base64");
    if (decoded.length === 0) {
        return null;
    }
    const encoded = decoded.toString("base64").replace(/=+$/, "");
    if (encoded !== normalized.replace(/=+$/, "")) {
        return null;
    }
    return `data:${inferBase64ImageMimeType(decoded)};base64,${normalized}`;
}
function normalizeStoredZaiAvatarUrl(avatar: string | undefined): string | undefined {
    const trimmed = avatar?.trim();
    if (!trimmed) {
        return undefined;
    }
    if (/^data:image\/[^;]+;base64,/i.test(trimmed) || /^https?:\/\//i.test(trimmed)) {
        return trimmed;
    }
    const dataUrl = toBase64ImageDataUrl(trimmed);
    if (dataUrl) {
        return dataUrl;
    }
    return trimmed;
}
function toOAuthUserProfileFromRawZaiUser(raw: Record<string, unknown>): OAuthUserProfile | null {
    const id = typeof raw.user_id === "string" ? raw.user_id : "unknown";
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    const email = typeof raw.email === "string" ? raw.email : "";
    const username = name || email || id;
    const avatarUrl = normalizeStoredZaiAvatarUrl(typeof raw.avatar === "string" ? raw.avatar : undefined);
    if (!name && !email && id === "unknown") {
        return null;
    }
    return { id, username, displayName: username, ...(avatarUrl ? { avatarUrl } : {}), rawProfile: raw, };
}
export class OAuthCredentialRepo {
    private readonly knownProviderIds: OAuthProviderId[];
    constructor(private credentialService: ICredentialService, options: OAuthCredentialRepoOptions = {}) {
        this.knownProviderIds = collectKnownOAuthProviderIds(options.providerIds);
        this.onCorruptOAuthSessionCleared = options.onCorruptOAuthSessionCleared;
    }
    private readonly onCorruptOAuthSessionCleared?: (providerIds: readonly OAuthProviderId[]) => Promise<void>;
    async getActiveProvider(): Promise<OAuthProviderId | null> {
        return this.loadActiveProvider();
    }
    async setActiveProvider(provider: OAuthProviderId | null): Promise<void> {
        await this.saveActiveProvider(provider);
    }
    async loadActiveProvider(): Promise<OAuthProviderId | null> {
        try {
            return await this.credentialService.load(ACTIVE_PROVIDER_KEY);
        }
        catch (error) {
            if (!isCredentialDecryptError(error)) {
                throw error;
            }
            await this.clearCorruptOAuthSession();
            return null;
        }
    }
    async saveActiveProvider(provider: OAuthProviderId | null): Promise<void> {
        if (!provider) {
            await this.credentialService.delete(ACTIVE_PROVIDER_KEY);
            return;
        }
        await this.credentialService.save(ACTIVE_PROVIDER_KEY, provider);
    }
    async loadActiveTokenSet(): Promise<OAuthTokenSet | null> {
        const provider = await this.loadActiveProvider();
        if (!provider) {
            return null;
        }
        const tokenSet = await this.loadTokenSet(provider);
        if (tokenSet) {
            return tokenSet;
        }
        return null;
    }
    async saveActiveTokenSet(tokenSet: OAuthTokenSet): Promise<void> {
        const provider = await this.loadActiveProvider();
        if (!provider) {
            throw new Error("\u4FDD\u5B58\u5F53\u524D\u767B\u5F55 token \u524D\u7F3A\u5C11 active provider");
        }
        await this.saveTokenSet(provider, tokenSet);
    }
    async loadActiveUserProfile(): Promise<OAuthUserProfile | null> {
        const provider = await this.loadActiveProvider();
        if (!provider) {
            return null;
        }
        const profile = await this.loadUserProfile(provider);
        if (profile) {
            return profile;
        }
        return null;
    }
    async saveActiveUserProfile(profile: OAuthUserProfile): Promise<void> {
        const provider = await this.loadActiveProvider();
        if (!provider) {
            throw new Error("\u4FDD\u5B58\u5F53\u524D\u767B\u5F55 user \u524D\u7F3A\u5C11 active provider");
        }
        await this.saveUserProfile(provider, profile);
    }
    async saveLoginAttribution(attribution: OAuthLoginAttribution): Promise<void> {
        const persistAttribution = Object.fromEntries(Object.entries(attribution).flatMap(([key, value]) => {
            const trimmed = typeof value === "string" ? value.trim() : "";
            return trimmed ? [[key, trimmed]] : [];
        }));
        if (Object.keys(persistAttribution).length === 0) {
            return;
        }
        await this.credentialService.save(LOGIN_ATTRIBUTION_KEY, JSON.stringify(persistAttribution));
    }
    async loadLoginAttribution(): Promise<OAuthLoginAttribution | null> {
        let raw: string | null;
        try {
            raw = await this.credentialService.load(LOGIN_ATTRIBUTION_KEY);
        }
        catch (error) {
            if (!isCredentialDecryptError(error)) {
                throw error;
            }
            return null;
        }
        if (!raw) {
            return null;
        }
        try {
            const parsed = JSON.parse(raw) as Record<string, unknown>;
            const storedParams = parsed.params && typeof parsed.params === "object"
                ? (parsed.params as Record<string, unknown>)
                : parsed;
            const params = Object.fromEntries(Object.entries(storedParams).flatMap(([key, value]) => (key === "channel_id" || key === "utm_source" || key === "utm_campaign") &&
                typeof value === "string" &&
                value.trim()
                ? [[key, value.trim()]]
                : [])) as OAuthLoginAttribution;
            if (Object.keys(params).length === 0) {
                await this.credentialService.delete(LOGIN_ATTRIBUTION_KEY);
                return null;
            }
            return params;
        }
        catch {
            await this.credentialService.delete(LOGIN_ATTRIBUTION_KEY);
            return null;
        }
    }
    async clearActiveSession(): Promise<void> {
        const activeProvider = await this.loadActiveProvider();
        if (activeProvider) {
            await this.clearProvider(activeProvider);
        }
        await this.credentialService.delete(ACTIVE_PROVIDER_KEY);
    }
    async loadTokenSet(provider: OAuthProviderId): Promise<OAuthTokenSet | null> {
        try {
            const accessToken = await this.credentialService.load(accessTokenKey(provider));
            if (!accessToken) {
                return null;
            }
            const refreshToken = await this.credentialService.load(refreshTokenKey(provider));
            const lcodeJwtToken = provider === ZAI_PROVIDER_ID || provider === BIGMODEL_PROVIDER_ID
                ? await this.credentialService.load(LCODE_JWT_TOKEN_KEY)
                : null;
            return {
                accessToken,
                ...(refreshToken ? { refreshToken } : {}),
                ...(lcodeJwtToken ? { lcodeJwtToken } : {}),
            };
        }
        catch (error) {
            if (!isCredentialDecryptError(error)) {
                throw error;
            }
            await this.clearCorruptOAuthSession();
            return null;
        }
    }
    async saveTokenSet(provider: OAuthProviderId, tokenSet: OAuthTokenSet): Promise<void> {
        await this.credentialService.save(accessTokenKey(provider), tokenSet.accessToken);
        if (tokenSet.refreshToken) {
            await this.credentialService.save(refreshTokenKey(provider), tokenSet.refreshToken);
        }
        else {
            await this.credentialService.delete(refreshTokenKey(provider));
        }
        if (provider === ZAI_PROVIDER_ID || provider === BIGMODEL_PROVIDER_ID) {
            if (tokenSet.lcodeJwtToken) {
                await this.credentialService.save(LCODE_JWT_TOKEN_KEY, tokenSet.lcodeJwtToken);
            }
            else {
                await this.credentialService.delete(LCODE_JWT_TOKEN_KEY);
            }
        }
    }
    async loadUserProfile(provider: OAuthProviderId): Promise<OAuthUserProfile | null> {
        return this.loadUserProfileFromKey(userInfoKey(provider), provider);
    }
    private async loadUserProfileFromKey(key: string, provider?: OAuthProviderId): Promise<OAuthUserProfile | null> {
        let raw: string | null;
        try {
            raw = await this.credentialService.load(key);
        }
        catch (error) {
            if (!isCredentialDecryptError(error)) {
                throw error;
            }
            await this.clearCorruptOAuthSession();
            return null;
        }
        if (!raw) {
            return null;
        }
        try {
            const parsed = JSON.parse(raw) as Partial<OAuthUserProfile>;
            if (typeof parsed.id === "string" &&
                typeof parsed.username === "string" &&
                typeof parsed.displayName === "string") {
                const avatarUrl = typeof parsed.avatarUrl === "string" ? parsed.avatarUrl : undefined;
                const rawProfile = typeof parsed.rawProfile === "object" && parsed.rawProfile !== null
                    ? parsed.rawProfile
                    : undefined;
                return {
                    id: parsed.id,
                    username: parsed.username,
                    displayName: parsed.displayName,
                    ...(avatarUrl ? { avatarUrl } : {}),
                    ...(rawProfile ? { rawProfile } : {}),
                };
            }
            if (provider === ZAI_PROVIDER_ID && typeof parsed === "object" && parsed !== null) {
                const zaiProfile = toOAuthUserProfileFromRawZaiUser(parsed as Record<string, unknown>);
                if (zaiProfile) {
                    return zaiProfile;
                }
            }
        }
        catch {
        }
        return null;
    }
    async saveUserProfile(provider: OAuthProviderId, profile: OAuthUserProfile): Promise<void> {
        const persistProfile = provider === ZAI_PROVIDER_ID && profile.rawProfile ? profile.rawProfile : profile;
        await this.credentialService.save(userInfoKey(provider), JSON.stringify(persistProfile));
    }
    async clearUserProfile(provider: OAuthProviderId): Promise<void> {
        await this.credentialService.delete(userInfoKey(provider));
    }
    async clearProvider(provider: OAuthProviderId): Promise<void> {
        await this.credentialService.delete(accessTokenKey(provider));
        await this.credentialService.delete(refreshTokenKey(provider));
        await this.credentialService.delete(userInfoKey(provider));
        if (shouldClearLcodeJwtOnLogout(provider)) {
            await this.credentialService.delete(LCODE_JWT_TOKEN_KEY);
        }
    }
    async clearAll(providers: OAuthProviderId[]): Promise<void> {
        for (const provider of providers) {
            await this.clearProvider(provider);
        }
        await this.saveActiveProvider(null);
    }
    private async clearCorruptOAuthSession(): Promise<void> {
        for (const provider of this.knownProviderIds) {
            await this.clearProvider(provider);
        }
        await this.credentialService.delete(ACTIVE_PROVIDER_KEY);
        try {
            await this.onCorruptOAuthSessionCleared?.(this.knownProviderIds);
        }
        catch (error) {
            log.warn(undefined, "clear derived provider keys after corrupt OAuth session failed", error);
        }
    }
}
function shouldClearLcodeJwtOnLogout(provider: OAuthProviderId): boolean {
    return provider === ZAI_PROVIDER_ID || provider === BIGMODEL_PROVIDER_ID;
}
