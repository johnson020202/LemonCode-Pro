import { useCallback, useEffect, useRef, useState } from "react";
import type { OAuthProviderId, OAuthProviderMeta } from "@lcode/shared";
import { BIGMODEL_PROVIDER_ID, isCredentialDecryptError, resolveSafeTelemetryHostname, ZAI_PROVIDER_ID } from "@lcode/shared";
import { reportAppTelemetryEvent } from "@/lib/appTelemetry.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import type { LoginEntryPurpose } from "@/store/index.js";
import { useLCodeStore } from "@/store/StoreProvider.js";
import { logger } from "../logger.js";
import { usePlatform } from "./usePlatform.js";
import { useServices } from "./useServices.js";
type OAuthStatus = "idle" | "waiting" | "error";
export function useOAuth() {
    const { oauthService } = useServices();
    const platform = usePlatform();
    const { intl } = useLCodeIntl();
    const [status, setStatus] = useState<OAuthStatus>("idle");
    const [error, setError] = useState<string | null>(null);
    const [providers, setProviders] = useState<OAuthProviderMeta[]>([]);
    const [activeProvider, setActiveProvider] = useState<OAuthProviderId | null>(null);
    const [loadingProviders, setLoadingProviders] = useState(true);
    const [pendingProvider, setPendingProvider] = useState<OAuthProviderId | null>(null);
    const loginAttemptRef = useRef(0);
    const setOAuthPollingActive = useLCodeStore((state) => state.setOAuthPollingActive);
    const refreshProviders = useCallback(async () => {
        try {
            setLoadingProviders(true);
            const providerList = await oauthService.getProviders();
            setProviders(providerList);
            try {
                const active = await oauthService.getActiveProvider();
                setActiveProvider(active);
            }
            catch (err) {
                if (!isCredentialDecryptError(err)) {
                    throw err;
                }
                logger.warn("[useOAuth] \u52A0\u8F7D active provider \u51ED\u636E\u5931\u8D25\uFF0C\u5DF2\u6309\u672A\u767B\u5F55\u5904\u7406:", err);
                setActiveProvider(null);
            }
        }
        catch (err) {
            logger.error("[useOAuth] \u52A0\u8F7D provider \u5217\u8868\u5931\u8D25:", err);
            setProviders([]);
            setActiveProvider(null);
        }
        finally {
            setLoadingProviders(false);
        }
    }, [oauthService]);
    useEffect(() => {
        void refreshProviders();
    }, [refreshProviders]);
    const startLogin = useCallback(async (provider: OAuthProviderId, options: { purpose?: LoginEntryPurpose; } = {}) => {
        const loginAttempt = ++loginAttemptRef.current;
        try {
            setStatus("waiting");
            setError(null);
            setPendingProvider(provider);
            const { authorizeUrl, state, provider: startedProvider, } = await oauthService.startOAuthWithPolling(provider);
            if (loginAttemptRef.current !== loginAttempt) {
                return;
            }
            platform.registerOAuthState({ state, provider: startedProvider });
            setOAuthPollingActive(startedProvider === ZAI_PROVIDER_ID || startedProvider === BIGMODEL_PROVIDER_ID);
            platform.openExternal(authorizeUrl);
            void reportAppTelemetryEvent(platform, {
                elementName: "app_login_ck",
                eventRegion: "app",
                eventType: "ck",
                eventExtraDetail: { login_url: resolveSafeTelemetryHostname(authorizeUrl), },
            }, "useOAuth");
            logger.info("[useOAuth] OAuth \u6D41\u7A0B\u5DF2\u542F\u52A8\uFF0C\u7B49\u5F85\u6D4F\u89C8\u5668\u56DE\u8C03", { provider: startedProvider, purpose: options.purpose ?? "app-login", });
        }
        catch (err) {
            if (loginAttemptRef.current !== loginAttempt) {
                return;
            }
            logger.error("[useOAuth] \u542F\u52A8 OAuth \u5931\u8D25:", err);
            setOAuthPollingActive(false);
            setStatus("error");
            setError(intl.formatMessage({ id: "login.oauth.loginFailure" }));
            setPendingProvider(null);
        }
    }, [intl, oauthService, platform, setOAuthPollingActive]);
    const cancel = useCallback(async (provider?: OAuthProviderId) => {
        loginAttemptRef.current += 1;
        await oauthService.cancelPending(provider);
        setOAuthPollingActive(false);
        setStatus("idle");
        setError(null);
        setPendingProvider(null);
    }, [oauthService, setOAuthPollingActive]);
    const reset = useCallback(() => {
        setStatus("idle");
        setError(null);
        setPendingProvider(null);
    }, []);
    const setOAuthError = useCallback((message: string) => {
        setStatus("error");
        setError(message);
        setPendingProvider(null);
    }, []);
    const setOAuthSuccess = useCallback(async () => {
        setStatus("idle");
        setError(null);
        setPendingProvider(null);
        await refreshProviders();
    }, [refreshProviders]);
    return {
        startLogin,
        cancel,
        reset,
        status,
        error,
        providers,
        activeProvider,
        loadingProviders,
        pendingProvider,
        refreshProviders,
        setOAuthError,
        setOAuthSuccess,
    };
}
