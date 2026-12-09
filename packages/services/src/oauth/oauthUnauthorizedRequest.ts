import { BIGMODEL_PROVIDER_ID, ZAI_PROVIDER_ID, buildBigModelApiUrl, buildRuntimeZaiBusinessUrl } from "@lcode/shared";
import type { ICredentialService } from "#src/credential/credential.js";
import { resolveBigModelUserinfoUrl } from "#src/oauth/providers/bigmodelProviderConfig.js";
import { resolveZaiUserinfoUrl } from "#src/oauth/providers/zaiProviderConfig.js";
function tryResolveHttpUrl(resolve: () => string | URL): URL | null {
    try {
        const url = new URL(resolve());
        return url.protocol === "http:" || url.protocol === "https:" ? url : null;
    }
    catch {
        return null;
    }
}
export async function isCurrentOAuthCredentialRequest(options: { input: string | URL; headers: Headers; credentialService: Pick<ICredentialService, "load">; env?: NodeJS.ProcessEnv; }): Promise<boolean> {
    const authorization = options.headers.get("authorization")?.trim() ?? "";
    if (!authorization)
        return false;
    const currentJwt = (await options.credentialService.load("lcodejwttoken"))?.trim() ?? "";
    if (currentJwt && authorization === `Bearer ${currentJwt}`)
        return true;
    const provider = await options.credentialService.load("oauth:active_provider");
    if (provider !== BIGMODEL_PROVIDER_ID && provider !== ZAI_PROVIDER_ID)
        return false;
    const env = options.env ?? process.env;
    const requestUrl = tryResolveHttpUrl(() => options.input);
    if (!requestUrl)
        return false;
    const customerInfoPath = "/api/biz/customer/getCustomerInfo";
    const urls = provider === BIGMODEL_PROVIDER_ID
        ? [() => buildBigModelApiUrl(env, customerInfoPath), () => resolveBigModelUserinfoUrl(env)]
        : [() => buildRuntimeZaiBusinessUrl(env, customerInfoPath), () => resolveZaiUserinfoUrl(env)];
    if (!urls.some((resolve) => {
        const expected = tryResolveHttpUrl(resolve);
        return (expected !== null &&
            requestUrl.origin === expected.origin &&
            requestUrl.pathname === expected.pathname);
    }))
        return false;
    const accessToken = (await options.credentialService.load(`oauth:${provider}:access_token`))?.trim();
    if (!accessToken || (authorization !== accessToken && authorization !== `Bearer ${accessToken}`))
        return false;
    return (await options.credentialService.load("oauth:active_provider")) === provider;
}
