import type { ApiClient, OAuthCallbackParams, OAuthProviderId, OAuthProviderMeta, OAuthTokenSet, OAuthUserProfile } from "@lcode/shared";
export interface OAuthProviderContext { providerId: OAuthProviderId; state: string; redirectUri: string; now: () => number; }
export interface OAuthProviderAdapter {
    readonly providerId: OAuthProviderId;
    readonly meta: OAuthProviderMeta;
    readonly redirectUri: string;
    readonly apiClient: ApiClient;
    parseCallbackParams(url: string): OAuthCallbackParams;
    buildAuthorizeUrl(context: OAuthProviderContext): string;
    exchangeToken(params: OAuthCallbackParams, context: OAuthProviderContext): Promise<OAuthTokenSet>;
    normalizePolledTokenSet?(tokenSet: OAuthTokenSet): Promise<OAuthTokenSet>;
    fetchUserInfo?(tokenSet: OAuthTokenSet, context: OAuthProviderContext): Promise<OAuthUserProfile>;
    refreshToken?(tokenSet: OAuthTokenSet, context: OAuthProviderContext): Promise<OAuthTokenSet>;
    loadLegacyTokenSet?(loadCredential: (key: string) => Promise<string | null>): Promise<OAuthTokenSet | null>;
    normalizeError(error: unknown): Error;
}
