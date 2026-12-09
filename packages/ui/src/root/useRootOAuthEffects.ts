import { useEffect, useRef } from "react";
import type { IPlatformService, OAuthProviderId, OAuthSessionCallbackResult, UserInfo } from "@lcode/shared";
import { DesktopCommandIds, resolveProviderFamilyDomainFromOAuthProvider, LCODE_JWT_INVALID_BROADCAST_CHANNEL } from "@lcode/shared";
import type { IServiceAccessor } from "@lcode/services";
import { useAlertDialog } from "@/hooks/useAlertDialog.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { reportAppTelemetryEvent, resolveProviderTelemetryLabel } from "@/lib/appTelemetry.js";
import { logger } from "@/logger.js";
import { setProviderFamilyDomain } from "@/lib/providerFamilyDomainSettings.js";
import type { ModelProviderFamilyConnectionSelection } from "@/lib/modelProviderFamilyConnectionSelection.js";
import { refreshLatestModelProviderFamilySelectionAfterLogin, refreshRestoredOAuthProviderFamilyAfterStartup } from "@/root/oauthProviderFamilySelectionRefresh.js";
import { applyCachedOAuthSessionRestoreResult } from "@/root/oauthCachedSessionRestore.js";
import { markLcodeJwtInvalidRestart } from "@/root/lcodeJwtInvalidRestartMarker.js";
import { shouldApplyOAuthPollingFailure } from "@/root/oauthLoginAttemptGuard.js";
import { useAccountConnectionLossNotification } from "@/root/useAccountConnectionLossNotification.js";
export { refreshRestoredOAuthProviderFamilyAfterStartup } from "@/root/oauthProviderFamilySelectionRefresh.js";
async function handleOAuthCallbackSuccess(params: {
    result: OAuthSessionCallbackResult;
    platform: Pick<IPlatformService, "reportTelemetryEvent">;
    refreshLatestModelProviderFamilySelection?: (provider: OAuthProviderId) => Promise<ModelProviderFamilyConnectionSelection | null>;
    refreshAppSettings?: () => Promise<void>;
    refreshProviderState: () => Promise<void>;
    setProviderFamilyDomain: (provider: OAuthProviderId) => Promise<void>;
    setUser: (user: UserInfo | null) => void;
    setOAuthError: (error: string | null) => void;
}) {
    const loginProvider = resolveProviderTelemetryLabel(params.result.provider);
    params.setUser(params.result.userInfo);
    params.setOAuthError(null);
    await params.setProviderFamilyDomain(params.result.provider);
    if (params.refreshLatestModelProviderFamilySelection) {
        let selection: ModelProviderFamilyConnectionSelection | null = null;
        try {
            selection = await params.refreshLatestModelProviderFamilySelection(params.result.provider);
        }
        catch (error) {
            logger.warn("[Root] OAuth \u767B\u5F55\u540E\u5237\u65B0 provider family selectedKey \u5931\u8D25", { provider: params.result.provider, error, });
        }
        const selectedConnection = selection ? JSON.stringify(selection) : "";
        if (selection && params.refreshAppSettings) {
            try {
                await params.refreshAppSettings();
            }
            catch (error) {
                logger.warn("[Root] OAuth \u767B\u5F55\u540E\u5237\u65B0 App settings \u5FEB\u7167\u5931\u8D25", { provider: params.result.provider, selectedConnection, error, });
            }
        }
    }
    await params.refreshProviderState();
    if (loginProvider) {
        void reportAppTelemetryEvent(params.platform, {
            elementName: "app_login_success",
            eventRegion: "app_profile",
            eventType: "view",
            eventExtraDetail: { login_provider: loginProvider, },
        }, "Root");
    }
    logger.info("[Root] OAuth \u767B\u5F55\u6210\u529F:", params.result.userInfo.username);
}
export function useRootOAuthEffects({ accountIntentKey, platform, services, refreshProviderState, refreshAppSettings, setUser, setIsRestoringOAuthSession, setOAuthError, oauthPollingActive, setOAuthPollingActive, markOAuthSuccess, onReauthenticationRequired, }: {
    accountIntentKey: string;
    platform: IPlatformService;
    services: IServiceAccessor;
    refreshProviderState: () => Promise<void>;
    refreshAppSettings?: () => Promise<void>;
    setUser: (user: UserInfo | null) => void;
    setIsRestoringOAuthSession: (restoring: boolean) => void;
    setOAuthError: (error: string | null) => void;
    oauthPollingActive: boolean;
    setOAuthPollingActive: (active: boolean) => void;
    markOAuthSuccess: (provider?: OAuthProviderId) => void;
    onReauthenticationRequired: () => void;
}) {
    useAccountConnectionLossNotification(services, accountIntentKey, refreshAppSettings);
    const requestAlert = useAlertDialog();
    const { intl } = useLCodeIntl();
    const oauthLoginSucceededRef = useRef(false);
    const oauthLoginSuccessInFlightRef = useRef(false);
    const oauthLoginSuccessOwnerRef = useRef<"polling" | "deep-link" | null>(null);
    useEffect(() => {
        let disposed = false;
        async function restoreOAuthSessionInBackground() {
            logger.info("[Root] \u540E\u53F0\u542F\u52A8 OAuth \u672C\u5730\u4F1A\u8BDD\u6062\u590D");
            let hasRestoredUser = false;
            try {
                const result = await services.oauthService.restoreCachedSessionState();
                if (disposed) {
                    return;
                }
                hasRestoredUser = await applyCachedOAuthSessionRestoreResult({
                    result,
                    setUser,
                    requestAlert,
                    onReauthenticationRequired,
                    copy: {
                        title: intl.formatMessage({ id: "login.expired.title" }),
                        description: intl.formatMessage({ id: "login.expired.description" }),
                        actionLabel: intl.formatMessage({ id: "login.expired.action" }),
                    },
                });
            }
            catch (error) {
                logger.error("[Root] \u6062\u590D OAuth \u672C\u5730\u767B\u5F55\u6001\u5931\u8D25:", error);
                if (disposed) {
                    return;
                }
            }
            setIsRestoringOAuthSession(false);
            try {
                if (hasRestoredUser) {
                    const activeProvider = await services.oauthService.getActiveProvider();
                    if (disposed)
                        return;
                    await refreshRestoredOAuthProviderFamilyAfterStartup({ activeProvider, services, refreshAppSettings, });
                }
                await refreshProviderState();
            }
            catch (error) {
                logger.warn("[Root] \u542F\u52A8\u8D26\u53F7\u914D\u7F6E\u5237\u65B0\u5931\u8D25\uFF0C\u7EE7\u7EED\u89C2\u5BDF\u540E\u7EED\u66F4\u65B0", { error });
            }
        }
        void restoreOAuthSessionInBackground();
        return () => {
            disposed = true;
        };
    }, [
        intl,
        onReauthenticationRequired,
        refreshAppSettings,
        refreshProviderState,
        requestAlert,
        services,
        setIsRestoringOAuthSession,
        setUser,
    ]);
    useEffect(() => {
        let disposed = false;
        const disposable = services.broadcastService.onMessage((message) => {
            if (message.channel !== LCODE_JWT_INVALID_BROADCAST_CHANNEL || disposed) {
                return;
            }
            void (async () => {
                const confirmed = await requestAlert({
                    title: intl.formatMessage({ id: "login.expired.title" }),
                    description: intl.formatMessage({ id: "login.expired.description" }),
                    actionLabel: intl.formatMessage({ id: "login.expired.restart" }),
                });
                if (disposed) {
                    return;
                }
                if (!confirmed) {
                    onReauthenticationRequired();
                    return;
                }
                markLcodeJwtInvalidRestart();
                if (typeof window !== "undefined" && !("lcode" in window)) {
                    window.location.reload();
                    return;
                }
                await platform.executeDesktopCommand(DesktopCommandIds.RelaunchApp);
            })();
        });
        return () => {
            disposed = true;
            disposable.dispose();
        };
    }, [intl, onReauthenticationRequired, platform, requestAlert, services.broadcastService]);
    useEffect(() => {
        if (!oauthPollingActive) {
            return;
        }
        oauthLoginSucceededRef.current = false;
        oauthLoginSuccessInFlightRef.current = false;
        oauthLoginSuccessOwnerRef.current = null;
        let pollInFlight = false;
        const pollTimer = window.setInterval(() => {
            if (pollInFlight) {
                return;
            }
            pollInFlight = true;
            void services.oauthService
                .pollPendingOAuth()
                .then(async (result) => {
                if (!result || result.kind !== "session") {
                    return;
                }
                oauthLoginSuccessOwnerRef.current = "polling";
                oauthLoginSuccessInFlightRef.current = true;
                await handleOAuthCallbackSuccess({
                    result,
                    platform,
                    refreshLatestModelProviderFamilySelection: (provider) => refreshLatestModelProviderFamilySelectionAfterLogin({ provider, services }),
                    refreshAppSettings,
                    refreshProviderState,
                    setProviderFamilyDomain: async (provider) => {
                        const domain = resolveProviderFamilyDomainFromOAuthProvider(provider);
                        if (domain) {
                            await setProviderFamilyDomain(services.settingService, domain);
                        }
                    },
                    setUser,
                    setOAuthError,
                });
                oauthLoginSucceededRef.current = true;
                oauthLoginSuccessOwnerRef.current = null;
                oauthLoginSuccessInFlightRef.current = false;
                markOAuthSuccess(result.provider);
                setOAuthPollingActive(false);
            })
                .catch((error) => {
                setOAuthPollingActive(false);
                const ownSuccessHandlerFailed = oauthLoginSuccessOwnerRef.current === "polling";
                if (ownSuccessHandlerFailed) {
                    oauthLoginSuccessOwnerRef.current = null;
                    oauthLoginSuccessInFlightRef.current = false;
                }
                const shouldApplyFailure = shouldApplyOAuthPollingFailure(oauthLoginSucceededRef.current, ownSuccessHandlerFailed ? false : oauthLoginSuccessInFlightRef.current);
                logger.warn("[Root] OAuth polling \u5931\u8D25\u5224\u5B9A", {
                    succeeded: oauthLoginSucceededRef.current,
                    successInFlight: oauthLoginSuccessInFlightRef.current,
                    shouldApplyFailure,
                });
                if (shouldApplyFailure) {
                    setOAuthError(intl.formatMessage({ id: "login.oauth.loginFailure" }));
                }
                logger.error("[Root] OAuth \u8F6E\u8BE2\u5904\u7406\u5931\u8D25:", error);
            })
                .finally(() => {
                pollInFlight = false;
            });
        }, 1000);
        return () => {
            window.clearInterval(pollTimer);
        };
    }, [
        intl,
        markOAuthSuccess,
        oauthPollingActive,
        platform,
        refreshAppSettings,
        refreshProviderState,
        services,
        setOAuthError,
        setOAuthPollingActive,
        setUser,
    ]);
    useEffect(() => {
        const disposeOAuth = platform.onOAuthCallback(async (url) => {
            try {
                const result = await services.oauthService.handleCallback(url);
                if (!result) {
                    logger.info("[Root] \u5DF2\u5FFD\u7565\u5931\u6548 OAuth \u56DE\u8C03");
                    return;
                }
                if (result.kind === "attribution") {
                    logger.info("[Root] OAuth \u767B\u5F55\u5F52\u56E0\u53C2\u6570\u5DF2\u7F13\u5B58:", result.provider);
                    return;
                }
                if (result.kind === "duplicate") {
                    logger.info("[Root] \u5DF2\u5FFD\u7565 polling \u5B8C\u6210\u540E\u7684\u8FDF\u5230 OAuth deep link");
                    return;
                }
                oauthLoginSuccessOwnerRef.current = "deep-link";
                oauthLoginSuccessInFlightRef.current = true;
                await handleOAuthCallbackSuccess({
                    result,
                    platform,
                    refreshLatestModelProviderFamilySelection: (provider) => refreshLatestModelProviderFamilySelectionAfterLogin({ provider, services, }),
                    refreshAppSettings,
                    refreshProviderState,
                    setProviderFamilyDomain: async (provider) => {
                        const domain = resolveProviderFamilyDomainFromOAuthProvider(provider);
                        if (!domain) {
                            return;
                        }
                        await setProviderFamilyDomain(services.settingService, domain);
                    },
                    setUser,
                    setOAuthError,
                });
                oauthLoginSucceededRef.current = true;
                oauthLoginSuccessOwnerRef.current = null;
                oauthLoginSuccessInFlightRef.current = false;
                setOAuthPollingActive(false);
                markOAuthSuccess(result.provider);
            }
            catch (err) {
                const ownSuccessHandlerFailed = oauthLoginSuccessOwnerRef.current === "deep-link";
                if (ownSuccessHandlerFailed) {
                    oauthLoginSuccessOwnerRef.current = null;
                    oauthLoginSuccessInFlightRef.current = false;
                }
                const shouldApplyFailure = ownSuccessHandlerFailed
                    ? !oauthLoginSucceededRef.current
                    : shouldApplyOAuthPollingFailure(oauthLoginSucceededRef.current, oauthLoginSuccessInFlightRef.current) && !oauthPollingActive;
                logger.warn("[Root] OAuth deep-link \u5931\u8D25\u5224\u5B9A", {
                    succeeded: oauthLoginSucceededRef.current,
                    successInFlight: oauthLoginSuccessInFlightRef.current,
                    pollingActive: oauthPollingActive,
                    shouldApplyFailure,
                });
                if (shouldApplyFailure) {
                    setOAuthError(intl.formatMessage({ id: "login.oauth.loginFailure" }));
                }
                logger.error("[Root] OAuth \u56DE\u8C03\u5904\u7406\u5931\u8D25:", err);
            }
        });
        platform.notifyRendererReady();
        return () => {
            disposeOAuth();
        };
    }, [
        intl,
        platform,
        refreshAppSettings,
        refreshProviderState,
        services,
        markOAuthSuccess,
        oauthPollingActive,
        setUser,
        setOAuthError,
        setOAuthPollingActive,
    ]);
}
