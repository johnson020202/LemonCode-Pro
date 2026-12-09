import { BIGMODEL_PROVIDER_ID } from "@lcode/shared";
const ACTIVE_PROVIDER_KEY = "oauth:active_provider";
const LCODE_JWT_TOKEN_KEY = "lcodejwttoken";
interface BigModelStartPlanLcodeJwtCredentialService { load(key: string): Promise<string | null>; }
export async function resolveBigModelStartPlanLcodeJwt(params: {
  credentialService?: BigModelStartPlanLcodeJwtCredentialService;
  provider?: { readonly apiKey?: string | null } | null;
  trustCachedLcodeJwt?: boolean;
}): Promise<string> {
  const activeProvider = (await params.credentialService?.load(ACTIVE_PROVIDER_KEY))?.trim() || "";
  if (params.trustCachedLcodeJwt === true || activeProvider === BIGMODEL_PROVIDER_ID) {
    const credentialJwt = (await params.credentialService?.load(LCODE_JWT_TOKEN_KEY))?.trim() || "";
    if (credentialJwt) {
      return credentialJwt;
    }
  }
  return params.provider?.apiKey?.trim() || "";
}
