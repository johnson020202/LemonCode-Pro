import { ZAI_PROVIDER_ID, buildRuntimeZaiBusinessUrl, buildRuntimeZaiOAuthUrl, resolveZaiOAuthClientId } from "@lcode/shared";
import type { OAuthProviderRuntimeConfig } from "../runtimeConfig.js";
import { buildDesktopOAuthRedirectUriFromEnv, buildLCodeApiUrlFromEnv, readBoolean, readEnv } from "./configUtils.js";
const ZAI_OAUTH_PROVIDER_CONFIG: Omit<OAuthProviderRuntimeConfig, "appSecret"> = {
    id: ZAI_PROVIDER_ID,
    displayName: "Z.ai",
    enabled: true,
    order: 1,
    authorizeUrl: "https://chat.z.ai/api/oauth/authorize",
    tokenUrl: "https://zcode.z.ai/api/v1/oauth/token",
    userinfoUrl: "https://chat.z.ai/api/oauth/userinfo",
    businessLoginUrl: "https://api.z.ai/api/auth/z/login",
    appId: "client_P8X5CMWmlaRO9gyO-KSqtg",
    redirectUri: "lcode://oauth/callback",
};
export function createZaiProviderRuntimeConfig(env: NodeJS.ProcessEnv): OAuthProviderRuntimeConfig {
    return {
        ...ZAI_OAUTH_PROVIDER_CONFIG,
        enabled: readBoolean(env, "ZAI_OAUTH_ENABLED", ZAI_OAUTH_PROVIDER_CONFIG.enabled),
        authorizeUrl: readEnv(env, "ZAI_OAUTH_AUTHORIZE_URL") ??
            buildRuntimeZaiOAuthUrl(env, "/api/oauth/authorize"),
        tokenUrl: readEnv(env, "ZAI_OAUTH_TOKEN_URL") ?? buildLCodeApiUrlFromEnv(env, "/api/v1/oauth/token"),
        userinfoUrl: resolveZaiUserinfoUrl(env),
        businessLoginUrl: readEnv(env, "ZAI_BUSINESS_LOGIN_URL") ??
            buildRuntimeZaiBusinessUrl(env, "/api/auth/z/login"),
        appId: resolveZaiOAuthClientId(env),
        redirectUri: buildDesktopOAuthRedirectUriFromEnv(env),
    };
}
export function resolveZaiUserinfoUrl(env: NodeJS.ProcessEnv): string {
    return (readEnv(env, "ZAI_OAUTH_USERINFO_URL") ?? buildRuntimeZaiOAuthUrl(env, "/api/oauth/userinfo"));
}
