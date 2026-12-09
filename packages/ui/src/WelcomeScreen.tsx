import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LoaderIcon, QrCodeIcon, TriangleAlertIcon } from "lucide-react";
import { type OAuthProviderMeta, TID_LOGIN_USE_API_KEY_BUTTON, TID_OAUTH_CANCEL, TID_OAUTH_ERROR } from "@lcode/shared";
import { Alert, AlertDescription } from "./components/ui/alert.js";
import { Button } from "./components/ui/button.js";
import { LCodeAboutLogo } from "@/components/ui/LCodeAboutLogo.js";
import { useOAuth } from "./hooks/useOAuth.js";
import { usePlatform } from "./hooks/usePlatform.js";
import { useLCodeIntl } from "./i18n/IntlProvider.js";
import { LoginApiKeyForm } from "./login/LoginApiKeyForm.js";
import { ThemeHeroVisual } from "./openWorkspacePageThemeHero.js";
import { useLCodeStore } from "./store/StoreProvider.js";
interface WelcomeScreenProps { onComplete: (reason: LoginCompleteReason) => void | Promise<void>; }
export type LoginCompleteReason = "oauth" | "apiKey" | "skip" | "cancel";
export function WelcomeScreen({ onComplete }: WelcomeScreenProps) {
    return (<main className="relative flex h-full min-h-dvh items-center justify-center overflow-hidden bg-background px-4 py-6 text-foreground sm:px-6">
      <ThemeHeroVisual className="absolute inset-0"/>
      <div className="pointer-events-none absolute left-0 top-0 right-0 z-10 flex h-12 w-full items-center [app-region:drag]"/>
      <section className="relative z-10 w-full flex flex-col gap-10 max-w-sm rounded-2xl border border-popover-border bg-background p-8 text-ui-base/relaxed shadow-md sm:p-10">
        <LoginPanel active onComplete={onComplete}/>
      </section>
    </main>);
}
interface LoginPanelProps { active: boolean; onComplete: (reason: LoginCompleteReason) => void | Promise<void>; }
interface ActiveLoginEntryAttempt { id: number; providerId: OAuthProviderMeta["id"]; }
function shouldCompleteProviderLoginAttempt(params: { attempt: ActiveLoginEntryAttempt | null; successProvider: OAuthProviderMeta["id"] | null; }): boolean {
    return !params.attempt || params.successProvider === params.attempt.providerId;
}
function shouldCompleteLoginFromExistingUser(params: { hasUser: boolean; attempt: ActiveLoginEntryAttempt | null; }): boolean {
    return params.hasUser && !params.attempt;
}
function LoginPanel({ active, onComplete }: LoginPanelProps) {
    const { intl } = useLCodeIntl();
    const platform = usePlatform();
    const scanRemoteConnection = platform.scanRemoteConnection;
    const enterRemoteConnectionUrl = platform.enterRemoteConnectionUrl;
    const { startLogin, cancel, reset, status, error, providers, pendingProvider, refreshProviders } = useOAuth();
    const user = useLCodeStore((s) => s.user);
    const oauthError = useLCodeStore((s) => s.oauthError);
    const setOAuthError = useLCodeStore((s) => s.setOAuthError);
    const oauthSuccessSeq = useLCodeStore((s) => s.oauthSuccessSeq);
    const lastOAuthSuccessProvider = useLCodeStore((s) => s.lastOAuthSuccessProvider);
    const loginEntryRequest = useLCodeStore((s) => s.loginEntryRequest);
    const clearLoginEntryRequest = useLCodeStore((s) => s.clearLoginEntryRequest);
    const markLoginEntryAttemptStatus = useLCodeStore((s) => s.markLoginEntryAttemptStatus);
    const [loginMode, setLoginMode] = useState<"providers" | "apiKey">("providers");
    const wasActiveRef = useRef(active);
    const consumedLoginRequestRef = useRef<number | null>(null);
    const observedOAuthSuccessSeqRef = useRef(oauthSuccessSeq);
    const lastAttemptProviderRef = useRef<OAuthProviderMeta["id"] | null>(null);
    const activeLoginEntryAttemptRef = useRef<ActiveLoginEntryAttempt | null>(null);
    const finishActiveLoginEntryAttempt = useCallback((status: "succeeded" | "cancelled" | "failed") => {
        const attempt = activeLoginEntryAttemptRef.current;
        if (!attempt) {
            return;
        }
        activeLoginEntryAttemptRef.current = null;
        markLoginEntryAttemptStatus(attempt.id, status);
    }, [markLoginEntryAttemptStatus]);
    const startTrackedLogin = useCallback((provider: OAuthProviderMeta["id"], options?: Parameters<typeof startLogin>[1], loginEntryAttemptId?: number) => {
        const activeAttempt = activeLoginEntryAttemptRef.current;
        if (activeAttempt && activeAttempt.id !== loginEntryAttemptId) {
            finishActiveLoginEntryAttempt("cancelled");
        }
        setOAuthError(null);
        if (loginEntryAttemptId !== undefined) {
            activeLoginEntryAttemptRef.current = { id: loginEntryAttemptId, providerId: provider, };
            markLoginEntryAttemptStatus(loginEntryAttemptId, "waiting");
        }
        lastAttemptProviderRef.current = provider;
        return startLogin(provider, options);
    }, [finishActiveLoginEntryAttempt, markLoginEntryAttemptStatus, setOAuthError, startLogin]);
    const providerNameMap = useMemo(() => new Map(providers.map((provider) => [provider.id, provider.displayName])), [providers]);
    const pendingProviderName = pendingProvider
        ? (providerNameMap.get(pendingProvider) ?? pendingProvider)
        : null;
    useEffect(() => {
        if (active) {
            void refreshProviders();
        }
    }, [active, refreshProviders]);
    useEffect(() => {
        if (!active ||
            !loginEntryRequest?.providerId ||
            consumedLoginRequestRef.current === loginEntryRequest.id) {
            return;
        }
        consumedLoginRequestRef.current = loginEntryRequest.id;
        clearLoginEntryRequest(loginEntryRequest.id);
        void startTrackedLogin(loginEntryRequest.providerId, { purpose: loginEntryRequest.purpose, }, loginEntryRequest.id);
    }, [active, clearLoginEntryRequest, loginEntryRequest, startTrackedLogin]);
    useEffect(() => {
        if (oauthError && active) {
            finishActiveLoginEntryAttempt("failed");
            reset();
        }
    }, [active, finishActiveLoginEntryAttempt, oauthError, reset]);
    useEffect(() => {
        if (active && status === "error") {
            finishActiveLoginEntryAttempt("failed");
        }
    }, [active, finishActiveLoginEntryAttempt, status]);
    useEffect(() => {
        if (active &&
            shouldCompleteLoginFromExistingUser({ hasUser: Boolean(user), attempt: activeLoginEntryAttemptRef.current, })) {
            reset();
            setOAuthError(null);
            void onComplete("oauth");
        }
    }, [active, finishActiveLoginEntryAttempt, onComplete, reset, setOAuthError, user]);
    useEffect(() => {
        if (!active) {
            observedOAuthSuccessSeqRef.current = oauthSuccessSeq;
            return;
        }
        if (oauthSuccessSeq > observedOAuthSuccessSeqRef.current) {
            observedOAuthSuccessSeqRef.current = oauthSuccessSeq;
        }
        else {
            return;
        }
        if (status === "waiting" &&
            shouldCompleteProviderLoginAttempt({ attempt: activeLoginEntryAttemptRef.current, successProvider: lastOAuthSuccessProvider, })) {
            finishActiveLoginEntryAttempt("succeeded");
            reset();
            setOAuthError(null);
            void onComplete("oauth");
        }
    }, [
        active,
        finishActiveLoginEntryAttempt,
        lastOAuthSuccessProvider,
        oauthSuccessSeq,
        onComplete,
        reset,
        setOAuthError,
        status,
    ]);
    const resetApiKeyForm = useCallback(() => {
        setLoginMode("providers");
    }, []);
    useEffect(() => {
        if (active) {
            wasActiveRef.current = true;
            return;
        }
        if (!wasActiveRef.current) {
            return;
        }
        wasActiveRef.current = false;
        if (status === "waiting") {
            void cancel(pendingProvider ?? undefined);
        }
        finishActiveLoginEntryAttempt("cancelled");
        reset();
        setOAuthError(null);
        clearLoginEntryRequest();
        resetApiKeyForm();
    }, [
        active,
        cancel,
        clearLoginEntryRequest,
        finishActiveLoginEntryAttempt,
        pendingProvider,
        reset,
        resetApiKeyForm,
        setOAuthError,
        status,
    ]);
    return (<>
      
      <LoginPanelHeader title={intl.formatMessage({ id: "login.title" })}>{null}</LoginPanelHeader>
      <div className="space-y-6">
        
        {status === "idle" && !oauthError && loginMode === "providers" && (<div className="space-y-2">
            {scanRemoteConnection && enterRemoteConnectionUrl ? (<div className="space-y-2 rounded-xl border border-border bg-surface p-3">
                <Button variant="default" className="h-10 w-full gap-2 text-ui-base" size="lg" data-testid="login-scan-remote" onClick={scanRemoteConnection}>
                  <QrCodeIcon className="size-4" aria-hidden="true"/>
                  {intl.formatMessage({ id: "login.remote.scan" })}
                </Button>
                <Button variant="outline" className="h-10 w-full text-ui-base" size="lg" data-testid="login-enter-remote-url" onClick={enterRemoteConnectionUrl}>
                  {intl.formatMessage({ id: "login.remote.enterUrl" })}
                </Button>
                <p className="text-center text-ui-sm text-foreground-subtle">
                  {intl.formatMessage({ id: "login.remote.hint" })}
                </p>
              </div>) : null}
            <Button variant="default" className="h-10 w-full text-ui-base" size="lg" data-testid={TID_LOGIN_USE_API_KEY_BUTTON} onClick={() => void onComplete("skip")}>
              {intl.formatMessage({ id: "login.enter" })}
            </Button>
            <Button variant="outline" className="h-10 w-full text-ui-base" size="lg" data-testid={TID_OAUTH_CANCEL} onClick={() => void onComplete("cancel")}>
              {intl.formatMessage({ id: "login.apiKey.cancel" })}
            </Button>
          </div>)}
        {status === "idle" && loginMode === "apiKey" ? (<LoginApiKeyForm onCancel={() => setLoginMode("providers")} onSaved={() => {
                resetApiKeyForm();
                return onComplete("apiKey");
            }} onSkipped={() => {
                resetApiKeyForm();
                return onComplete("skip");
            }}/>) : null}
        {status === "waiting" && (<div className="space-y-4">
            <div className="flex items-center justify-center gap-2 rounded-lg border border-border bg-surface p-2 text-ui-base text-foreground-subtle">
              <LoaderIcon className="size-4 animate-spin"/>
              {intl.formatMessage({ id: "login.oauth.waiting" }, { provider: pendingProviderName ?? "OAuth" })}
            </div>
            <Button variant="outline" className="h-10 w-full text-ui-base" size="lg" data-testid={TID_OAUTH_CANCEL} onClick={() => {
                finishActiveLoginEntryAttempt("cancelled");
                void cancel(pendingProvider ?? undefined);
            }}>
              {intl.formatMessage({ id: "login.oauth.cancel" })}
            </Button>
          </div>)}
        {(status === "error" || oauthError) && (<div className="space-y-4">
            <Alert variant="warning" className="flex items-center justify-center gap-2 text-center" data-testid={TID_OAUTH_ERROR}>
              <TriangleAlertIcon className="size-4"/>
              <AlertDescription className="text-center">
                
                {oauthError || error}
              </AlertDescription>
            </Alert>
            <Button className="h-10 w-full text-ui-base" size="lg" onClick={() => {
                const retryProvider = resolveLoginRetryProvider({ pendingProvider, lastAttemptProvider: lastAttemptProviderRef.current, providers, });
                if (!retryProvider) {
                    return;
                }
                void startTrackedLogin(retryProvider);
            }}>
              {intl.formatMessage({ id: "login.oauth.retry" })}
            </Button>
            <Button variant="outline" className="h-10 w-full text-ui-base" size="lg" data-testid={TID_OAUTH_CANCEL} onClick={() => {
                finishActiveLoginEntryAttempt("cancelled");
                setOAuthError(null);
                void cancel(pendingProvider ?? undefined);
            }}>
              {intl.formatMessage({ id: "login.oauth.cancel" })}
            </Button>
          </div>)}
      </div>
    </>);
}
function LoginPanelHeader({ title, children }: { title: string; children: ReactNode; }) {
    return (<header className="flex flex-col items-center gap-3 text-center">
      <LoginPanelLogo />
      <div className="flex flex-col items-center gap-1 text-center">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      </div>
      {children}
    </header>);
}
function LoginPanelLogo() {
    return (<div className="relative mb-1 flex size-16 items-center justify-center rounded-2xl bg-[linear-gradient(180deg,#000000_0%,#151718_100%)] text-[#ffffff] shadow-lg/20 before:pointer-events-none before:absolute before:inset-0 before:rounded-2xl before:border before:border-[rgba(255,255,255,0.1)]" aria-label="LCode" role="img">
      <LCodeAboutLogo className="h-auto w-10"/>
    </div>);
}
function resolveLoginRetryProvider({ pendingProvider, lastAttemptProvider, providers, }: { pendingProvider: OAuthProviderMeta["id"] | null; lastAttemptProvider: OAuthProviderMeta["id"] | null; providers: OAuthProviderMeta[]; }): OAuthProviderMeta["id"] | null {
    return pendingProvider ?? lastAttemptProvider ?? providers[0]?.id ?? null;
}
