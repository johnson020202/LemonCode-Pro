import type { OAuthCachedSessionRestoreResult, OAuthCallbackResult, OAuthProviderId, OAuthProviderMeta, OAuthStartResponse, UserInfo } from "@lcode/shared";
import { ServiceChannels } from "@lcode/shared";
import { createServiceDescriptor } from "../descriptors.js";
export interface IOAuthService {
  getProviders(): Promise<OAuthProviderMeta[]>;
  getActiveProvider(): Promise<OAuthProviderId | null>;
  restoreCachedSession(): Promise<UserInfo | null>;
  restoreCachedSessionState(): Promise<OAuthCachedSessionRestoreResult>;
  restoreSession(): Promise<UserInfo | null>;
  startOAuth(provider: OAuthProviderId): Promise<OAuthStartResponse>;
  startOAuthWithPolling(provider: OAuthProviderId): Promise<OAuthStartResponse>;
  pollPendingOAuth(): Promise<OAuthCallbackResult | null>;
  handleCallback(url: string): Promise<OAuthCallbackResult | null>;
  refreshToken(provider?: OAuthProviderId): Promise<void>;
  logout(provider?: OAuthProviderId): Promise<void>;
  logoutAll(): Promise<void>;
  cancelPending(provider?: OAuthProviderId): Promise<void>;
}
export const IOAuthService = createServiceDescriptor<IOAuthService>(ServiceChannels.OAuth);
