import { LCODE_VERSION, buildRuntimeLCodeApiUrl, buildRuntimeLCodeEndpointUrls } from "@lcode/shared";
const DESKTOP_OAUTH_CALLBACK_URI = "lcode://oauth/callback";
export function readEnv(env: NodeJS.ProcessEnv, key: string): string | undefined {
    const value = env[key];
    if (!value) {
        return undefined;
    }
    const trimmed = value.trim();
    return trimmed === "" ? undefined : trimmed;
}
export function readBoolean(env: NodeJS.ProcessEnv, key: string, fallback: boolean): boolean {
    const raw = readEnv(env, key);
    if (raw == null) {
        return fallback;
    }
    return raw !== "0" && raw.toLowerCase() !== "false";
}
export function buildLCodeApiUrlFromEnv(env: NodeJS.ProcessEnv, path: string): string {
    return buildRuntimeLCodeApiUrl(env, path);
}
export function buildDesktopOAuthRedirectUriFromEnv(env: NodeJS.ProcessEnv): string {
    const url = new URL("/app/oauth/login", buildRuntimeLCodeEndpointUrls(env).origin);
    url.searchParams.set("redirect", readEnv(env, "LCODE_OAUTH_CALLBACK_URI") ?? DESKTOP_OAUTH_CALLBACK_URI);
    url.searchParams.set("app_version", LCODE_VERSION);
    return url.toString();
}
