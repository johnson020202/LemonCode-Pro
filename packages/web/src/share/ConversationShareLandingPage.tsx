import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { ArrowUpRightIcon, MoonIcon, SunIcon } from "lucide-react";
import { BIGMODEL_PROVIDER_ID, ZAI_PROVIDER_ID } from "@lcode/shared";
import type { ConversationSharePreview } from "@lcode/shared";
import { ConversationShareReadonlyTimeline } from "@lcode/ui/conversation-share-readonly";
import { renderOAuthProviderIcon } from "@lcode/ui/oauth-provider-icon";
import { applyTheme, resolveTheme, type Theme } from "@lcode/ui/useTheme";
import "./conversationShareLandingPage.css";
import type { WebOAuthProviderId } from "../auth/browserOAuthCredentialRepo.js";
import { buildShareImportDeepLink, type ConversationSharePreviewClientError, type ConversationSharePreviewErrorKind } from "./conversationSharePreviewClient.js";
import { resolveShareHeaderView, type ShareHeaderView } from "./shareHeaderLayout.js";
const SHARE_LOGIN_PROVIDERS: readonly WebOAuthProviderId[] = [ ZAI_PROVIDER_ID, BIGMODEL_PROVIDER_ID, ];
type ConversationShareLandingLocale = "zh-CN" | "en-US";
type ConversationShareLandingState = { kind: "loading"; } | { kind: "login_required"; } | { kind: "ready"; preview: ConversationSharePreview; } | { kind: "error"; error: ConversationSharePreviewErrorKind; };
function logPreviewLoadFailure(stage: "anonymous" | "authenticated", error: unknown, kind: ConversationSharePreviewErrorKind): void {
    const clientError = error as Partial<ConversationSharePreviewClientError> | null;
    console.warn("[conversation-share-web]", "preview_load_failed", {
        stage,
        kind,
        errorName: error instanceof Error ? error.name : typeof error,
        status: typeof clientError?.status === "number" ? clientError.status : undefined,
        code: typeof clientError?.code === "number" ? clientError.code : undefined,
    });
}
interface Copy {
    brand: string;
    loading: string;
    loadingDescription: string;
    loginTitle: string;
    loginDescription: string;
    login: string;
    loginWith: Record<WebOAuthProviderId, string>;
    loginRegion: Record<WebOAuthProviderId, string>;
    expiredTitle: string;
    expiredDescription: string;
    notFoundTitle: string;
    notFoundDescription: string;
    notFoundAccountHint: string;
    backToHome: string;
    networkTitle: string;
    networkDescription: string;
    invalidTitle: string;
    invalidDescription: string;
    outdatedTitle: string;
    outdatedDescription: string;
    unavailableTitle: string;
    unavailableDescription: string;
    retry: string;
    continueInLCode: string;
    switchToDarkTheme: string;
    switchToLightTheme: string;
    continueHelp: string;
    downloadLCode: string;
    retryOpen: string;
    artifactCountOne: string;
    artifactCountOther: string;
}
const LCODE_DOWNLOAD_URL = "https://zcode.z.ai";
const COPY: Record<ConversationShareLandingLocale, Copy> = {
    "zh-CN": {
        brand: "LCode \u4F1A\u8BDD\u5206\u4EAB",
        loading: "\u6B63\u5728\u52A0\u8F7D\u5206\u4EAB\u5185\u5BB9",
        loadingDescription: "\u8BF7\u7A0D\u5019\uFF0C\u6211\u4EEC\u6B63\u5728\u9A8C\u8BC1\u5206\u4EAB\u94FE\u63A5\u3002",
        loginTitle: "\u767B\u5F55\u540E\u67E5\u770B\u5206\u4EAB",
        loginDescription: "\u8BF7\u767B\u5F55\u540E\u786E\u8BA4\u4F60\u662F\u5426\u6709\u6743\u9650\u67E5\u770B\u8FD9\u4E2A\u5206\u4EAB\u3002",
        login: "\u767B\u5F55",
        loginWith: { zai: "\u8FDE\u63A5 Z.ai \u7EE7\u7EED\u4F7F\u7528", bigmodel: "\u8FDE\u63A5 BigModel \u7EE7\u7EED\u4F7F\u7528", },
        loginRegion: { zai: "\u5168\u7403", bigmodel: "\u4E2D\u56FD" },
        expiredTitle: "\u5206\u4EAB\u5DF2\u8FC7\u671F",
        expiredDescription: "\u8FD9\u4E2A\u5206\u4EAB\u94FE\u63A5\u5DF2\u7ECF\u8FC7\u671F\uFF0C\u8BF7\u8BA9\u5206\u4EAB\u8005\u91CD\u65B0\u751F\u6210\u94FE\u63A5\u3002",
        notFoundTitle: "\u627E\u4E0D\u5230\u5206\u4EAB\u5185\u5BB9",
        notFoundDescription: "\u94FE\u63A5\u53EF\u80FD\u65E0\u6548\u3001\u5206\u4EAB\u5DF2\u88AB\u79FB\u9664\uFF0C\u6216\u5F53\u524D\u767B\u5F55\u8D26\u53F7\u65E0\u6CD5\u8BBF\u95EE\u3002",
        notFoundAccountHint: "Z.ai \u4E0E BigModel \u7684\u8D26\u53F7\u6570\u636E\u4E0D\u4E92\u901A\u3002\u8BF7\u68C0\u67E5\u662F\u5426\u9009\u9519\u4E86\u767B\u5F55\u5E73\u53F0\u6216\u4F7F\u7528\u4E86\u5176\u4ED6\u8D26\u53F7\u3002",
        backToHome: "\u56DE\u5230\u9996\u9875",
        networkTitle: "\u6682\u65F6\u65E0\u6CD5\u52A0\u8F7D\u5206\u4EAB",
        networkDescription: "\u8BF7\u68C0\u67E5\u7F51\u7EDC\u540E\u91CD\u8BD5\u3002",
        invalidTitle: "\u5206\u4EAB\u683C\u5F0F\u65E0\u6548",
        invalidDescription: "\u670D\u52A1\u8FD4\u56DE\u7684\u5206\u4EAB\u5185\u5BB9\u65E0\u6CD5\u901A\u8FC7\u5B89\u5168\u6821\u9A8C\u3002",
        outdatedTitle: "\u9700\u8981\u66F4\u65B0 LCode",
        outdatedDescription: "\u8FD9\u4E2A\u5206\u4EAB\u7531\u66F4\u65B0\u7248\u672C\u7684 LCode \u521B\u5EFA\uFF0C\u8BF7\u5347\u7EA7\u540E\u518D\u67E5\u770B\u3002",
        unavailableTitle: "\u5206\u4EAB\u4E0D\u53EF\u8BBF\u95EE",
        unavailableDescription: "\u5F53\u524D\u8D26\u53F7\u6CA1\u6709\u6743\u9650\uFF0C\u6216\u8005\u5206\u4EAB\u5185\u5BB9\u5DF2\u4E0D\u5B58\u5728\u3002",
        retry: "\u91CD\u8BD5",
        continueInLCode: "\u53BB LCode \u7EE7\u7EED",
        switchToDarkTheme: "\u5207\u6362\u5230\u6DF1\u8272\u4E3B\u9898",
        switchToLightTheme: "\u5207\u6362\u5230\u6D45\u8272\u4E3B\u9898",
        continueHelp: "\u5982\u679C\u6CA1\u6709\u81EA\u52A8\u6253\u5F00 LCode\uFF0C\u8BF7\u5148\u4E0B\u8F7D\u5BA2\u6237\u7AEF\uFF0C\u6216\u518D\u6B21\u5C1D\u8BD5\u6253\u5F00\u3002",
        downloadLCode: "\u4E0B\u8F7D LCode",
        artifactCountOne: "{count} \u4E2A\u7ED3\u679C\u7269",
        artifactCountOther: "{count} \u4E2A\u7ED3\u679C\u7269",
        retryOpen: "\u518D\u6B21\u6253\u5F00",
    },
    "en-US": {
        brand: "LCode Conversation Share",
        loading: "Loading shared conversation",
        loadingDescription: "Please wait while we verify this share link.",
        loginTitle: "Sign in to view this share",
        loginDescription: "Sign in to check whether you can view this shared conversation.",
        login: "Sign in",
        loginWith: { zai: "Connect to Z.ai", bigmodel: "Connect to BigModel", },
        loginRegion: { zai: "Global", bigmodel: "CN" },
        expiredTitle: "Share expired",
        expiredDescription: "This share link has expired. Ask the author to create a new one.",
        notFoundTitle: "Share not found",
        notFoundDescription: "The link may be invalid, the share may have been removed, or your current account may not have access.",
        notFoundAccountHint: "Z.ai and BigModel do not share account data. Check whether you selected the wrong sign-in platform or used a different account.",
        backToHome: "Back to home",
        networkTitle: "Unable to load share",
        networkDescription: "Check your network connection and try again.",
        invalidTitle: "Invalid share content",
        invalidDescription: "The shared content failed the public safety contract.",
        outdatedTitle: "Update LCode to continue",
        outdatedDescription: "This share was created by a newer version of LCode. Please update to view it.",
        unavailableTitle: "Share unavailable",
        unavailableDescription: "This account is not allowed to view the share, or it no longer exists.",
        retry: "Try again",
        continueInLCode: "Continue in LCode",
        switchToDarkTheme: "Switch to dark theme",
        switchToLightTheme: "Switch to light theme",
        continueHelp: "If LCode did not open, download the app or try opening it again.",
        downloadLCode: "Download LCode",
        artifactCountOne: "{count} artifact",
        artifactCountOther: "{count} artifacts",
        retryOpen: "Try again",
    },
};
function localeOf(locale?: ConversationShareLandingLocale): ConversationShareLandingLocale {
    if (locale)
        return locale;
    return /^zh(?:-|$)/iu.test(globalThis.navigator?.language ?? "") ? "zh-CN" : "en-US";
}
function formatDate(timestamp: number, locale: ConversationShareLandingLocale): string {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(timestamp));
}
const SHARE_CONTENT_RAIL_CLASS = "@container/conversation mx-auto w-full max-w-4xl px-4 sm:px-8 xl:max-w-6xl";
const SHARE_CONTINUE_LINK_CLASS = "inline-flex max-w-full items-center gap-2 rounded-xl bg-primary px-4 py-2 text-ui-base font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/80 focus-visible:ring-2 focus-visible:ring-input-border-focused sm:gap-3 sm:px-5 sm:py-2.5";
const SHARE_CONTINUE_MEASURE_CLASS = "inline-flex max-w-none items-center gap-2 rounded-xl bg-primary px-4 py-2 text-ui-base font-medium text-primary-foreground sm:gap-3 sm:px-5 sm:py-2.5";
const SHARE_CONTINUE_COMPACT_CLASS = "inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm transition-colors hover:bg-primary/80 focus-visible:ring-2 focus-visible:ring-input-border-focused";
const SHARE_THEME_TOGGLE_CLASS = "inline-flex size-8 shrink-0 items-center justify-center rounded-md text-foreground transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-input-border-focused";
function ShareThemeToggle({ theme, copy, onThemeChange, }: { theme: Theme; copy: Pick<Copy, "switchToDarkTheme" | "switchToLightTheme">; onThemeChange?: (theme: Theme) => void; }) {
    const resolvedTheme = resolveTheme(theme);
    const nextTheme = resolvedTheme === "dark" ? "zai-light" : "zai-dark";
    const label = resolvedTheme === "dark" ? copy.switchToLightTheme : copy.switchToDarkTheme;
    const Icon = resolvedTheme === "dark" ? SunIcon : MoonIcon;
    return (<button type="button" data-share-theme-toggle="true" className={SHARE_THEME_TOGGLE_CLASS} aria-label={label} title={label} onClick={() => onThemeChange?.(nextTheme)}>
      <Icon className="size-4" aria-hidden="true"/>
    </button>);
}
function ShareContentRail({ children, className = "", body = false, }: { children: React.ReactNode; className?: string; body?: boolean; }) {
    return (<div data-share-content-rail="true" data-share-body-rail={body ? "true" : undefined} className={`${SHARE_CONTENT_RAIL_CLASS} ${className}`}>
      {children}
    </div>);
}
function ShareContentInset({ children, className = "", }: { children: React.ReactNode; className?: string; }) {
    return (<div data-share-content-inset="true" className={`w-full px-4 @md/conversation:px-6 ${className}`}>
      {children}
    </div>);
}
export function ConversationShareLandingPage({ shareCode, preview, locale, theme, onThemeChange, }: {
    shareCode: string;
    preview: ConversationSharePreview;
    locale?: ConversationShareLandingLocale;
    theme?: Theme;
    onThemeChange?: (theme: Theme) => void;
}) {
    const resolvedLocale = localeOf(locale);
    const copy = COPY[resolvedLocale];
    const activeTheme = theme ?? "zai-light";
    const shareTitle = preview.share.title;
    useEffect(() => {
        document.title = `${shareTitle} · ${copy.brand}`;
    }, [copy.brand, shareTitle]);
    const [showContinueHelp, setShowContinueHelp] = useState(false);
    const importLink = preview.share.access_mode === "public_importable" || preview.share.access_mode === "private"
        ? buildShareImportDeepLink(shareCode)
        : null;
    const artifactCount = preview.rows.filter((row) => row.kind === "artifact").length;
    const artifactCountLabel = (artifactCount === 1 ? copy.artifactCountOne : copy.artifactCountOther).replace("{count}", String(artifactCount));
    const artifactUrls = new Map(preview.artifacts.map((artifact) => [artifact.artifact_id, artifact.url]));
    const artifactNames = new Map(preview.artifacts.map((artifact) => [artifact.artifact_id, artifact.display_name]));
    const headerRowRef = useRef<HTMLDivElement>(null);
    const headerShellRef = useRef<HTMLDivElement>(null);
    const brandRef = useRef<HTMLDivElement>(null);
    const titleRef = useRef<HTMLHeadingElement>(null);
    const titleMeasureRef = useRef<HTMLSpanElement>(null);
    const continueMeasureRef = useRef<HTMLSpanElement>(null);
    const compactContinueMeasureRef = useRef<HTMLSpanElement>(null);
    const [headerMeasured, setHeaderMeasured] = useState(false);
    const [headerView, setHeaderView] = useState<ShareHeaderView>({
        progress: 0,
        brandLeft: 0,
        titleLeft: 0,
        titleWidth: 0,
        continueRight: 0,
        titleTruncated: false,
        continueVisible: Boolean(importLink),
        continueCompact: false,
    });
    useLayoutEffect(() => {
        const row = headerRowRef.current;
        if (!row)
            return;
        const updateLayout = () => {
            const rowRect = row.getBoundingClientRect();
            const shellRect = headerShellRef.current?.getBoundingClientRect();
            if (!shellRect)
                return;
            const nextView = resolveShareHeaderView({
                shellWidth: shellRect.width,
                railContentLeft: rowRect.left - shellRect.left,
                railContentRight: shellRect.right - rowRect.right,
                brandWidth: brandRef.current?.getBoundingClientRect().width ?? 50,
                titleContentWidth: titleMeasureRef.current?.getBoundingClientRect().width ?? 0,
                continueWidth: continueMeasureRef.current?.getBoundingClientRect().width ?? 0,
                compactContinueWidth: compactContinueMeasureRef.current?.getBoundingClientRect().width ?? 0,
                hasContinueAction: Boolean(importLink),
            });
            setHeaderMeasured(true);
            setHeaderView((current) => current.progress === nextView.progress &&
                current.brandLeft === nextView.brandLeft &&
                current.titleLeft === nextView.titleLeft &&
                current.titleWidth === nextView.titleWidth &&
                current.continueRight === nextView.continueRight &&
                current.titleTruncated === nextView.titleTruncated &&
                current.continueVisible === nextView.continueVisible &&
                current.continueCompact === nextView.continueCompact
                ? current
                : nextView);
        };
        updateLayout();
        if (typeof ResizeObserver === "undefined")
            return;
        const observer = new ResizeObserver(updateLayout);
        observer.observe(row);
        if (headerShellRef.current)
            observer.observe(headerShellRef.current);
        if (brandRef.current)
            observer.observe(brandRef.current);
        if (titleRef.current)
            observer.observe(titleRef.current);
        if (titleMeasureRef.current)
            observer.observe(titleMeasureRef.current);
        if (continueMeasureRef.current)
            observer.observe(continueMeasureRef.current);
        if (compactContinueMeasureRef.current)
            observer.observe(compactContinueMeasureRef.current);
        return () => observer.disconnect();
    }, [resolvedLocale, importLink]);
    const headerGeometryStyle = {
        "--share-brand-left": `${headerView.brandLeft}px`,
        "--share-title-left": `${headerView.titleLeft}px`,
        "--share-title-width": `${headerView.titleWidth}px`,
        "--share-continue-right": `${headerView.continueRight}px`,
    } as CSSProperties;
    const handleContinue = useCallback((event: MouseEvent<HTMLAnchorElement>) => {
        event.preventDefault();
        setShowContinueHelp(false);
        window.location.href = importLink!;
        window.setTimeout(() => {
            if (document.visibilityState === "visible") {
                setShowContinueHelp(true);
            }
        }, 1500);
    }, [importLink]);
    return (<main className="h-full min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain bg-background text-foreground [scrollbar-gutter:stable]" data-markdown-table-layout-root="true" data-share-scroll-viewport="true">
      <header data-share-header="true" className="sticky top-0 z-20 border-b border-border bg-background backdrop-blur">
        <div ref={headerShellRef} data-share-header-shell="true" data-share-header-layout="continuous" data-share-header-ready={headerMeasured ? "true" : "false"} className="w-full" style={headerGeometryStyle}>
          <ShareContentRail className="flex h-16 items-center">
            <ShareContentInset>
              <div ref={headerRowRef} data-share-header-row="true" className="h-full w-full min-w-0">
                <div ref={brandRef} data-share-brand="true" className="shrink-0 text-ui-lg font-semibold text-foreground" aria-label="LCode">
                  LCode
                </div>
                <h1 ref={titleRef} data-share-title="true" data-share-title-truncated={headerView.titleTruncated ? "true" : "false"} className="truncate text-left text-ui-lg font-medium" title={preview.share.title}>
                  {preview.share.title}
                </h1>
                <span ref={titleMeasureRef} data-share-title-measure="true" className="text-ui-lg font-medium" aria-hidden="true">
                  {preview.share.title}
                </span>
                <div data-share-continue-slot="true" data-share-continue-visible={importLink && headerView.continueVisible ? "true" : "false"}>
                  <div className="flex items-center gap-2">
                    <ShareThemeToggle theme={activeTheme} copy={copy} onThemeChange={onThemeChange}/>
                    {importLink && headerView.continueVisible ? (<a data-share-continue-link="true" data-share-continue-compact={headerView.continueCompact ? "true" : "false"} className={headerView.continueCompact
                ? SHARE_CONTINUE_COMPACT_CLASS
                : SHARE_CONTINUE_LINK_CLASS} href={importLink} aria-label={copy.continueInLCode} title={copy.continueInLCode} onClick={handleContinue}>
                        <span className={headerView.continueCompact ? "sr-only" : "truncate"}>
                          {copy.continueInLCode}
                        </span>
                        <ArrowUpRightIcon className={headerView.continueCompact ? "size-4 shrink-0" : "size-4 shrink-0 sm:size-5"} aria-hidden="true"/>
                      </a>) : null}
                  </div>
                  <span ref={continueMeasureRef} data-share-continue-measure="true" className="inline-flex items-center gap-2" aria-hidden="true" tabIndex={-1}>
                    <span className={SHARE_THEME_TOGGLE_CLASS}>
                      <MoonIcon className="size-4" aria-hidden="true"/>
                    </span>
                    {importLink ? (<span className={SHARE_CONTINUE_MEASURE_CLASS}>
                        <span>{copy.continueInLCode}</span>
                        <ArrowUpRightIcon className="size-4 shrink-0 sm:size-5" aria-hidden="true"/>
                      </span>) : null}
                  </span>
                  <span ref={compactContinueMeasureRef} data-share-continue-compact-measure="true" className="inline-flex items-center gap-2" aria-hidden="true" tabIndex={-1}>
                    <span className={SHARE_THEME_TOGGLE_CLASS}>
                      <MoonIcon className="size-4" aria-hidden="true"/>
                    </span>
                    {importLink ? (<span className={SHARE_CONTINUE_COMPACT_CLASS}>
                        <ArrowUpRightIcon className="size-4" aria-hidden="true"/>
                      </span>) : null}
                  </span>
                </div>
              </div>
            </ShareContentInset>
          </ShareContentRail>
        </div>
      </header>
      <ShareContentRail body className="py-6 sm:py-10">
        <ShareContentInset>
          <div data-share-metadata="true" className="mb-6 flex flex-wrap items-center gap-x-2 gap-y-1 text-ui-sm text-foreground-subtle">
            <span>{formatDate(preview.share.created_at, resolvedLocale)}</span>
            {artifactCount ? (<span aria-label={artifactCountLabel}>· {artifactCountLabel}</span>) : null}
          </div>
        </ShareContentInset>
        {importLink && showContinueHelp ? (<ShareContentInset>
            <div className="mb-6 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-ui-sm text-foreground-subtle" role="status">
              <span>{copy.continueHelp}</span>
              <a className="text-brand underline underline-offset-2" href={importLink} onClick={handleContinue}>
                {copy.retryOpen}
              </a>
              <a className="text-brand underline underline-offset-2" href={LCODE_DOWNLOAD_URL}>
                {copy.downloadLCode}
              </a>
            </div>
          </ShareContentInset>) : null}
        <ConversationShareReadonlyTimeline rows={preview.rows} unsupportedRowCount={preview.unsupportedRowCount} locale={resolvedLocale} theme={theme} artifactUrls={artifactUrls} artifactNames={artifactNames}/>
        {importLink ? (<ShareContentInset>
            <div data-share-continue-footer="true" className="flex justify-center pb-2 pt-8 sm:pt-10">
              <a data-share-continue-link="true" className={SHARE_CONTINUE_LINK_CLASS} href={importLink} onClick={handleContinue}>
                <span className="truncate">{copy.continueInLCode}</span>
                <ArrowUpRightIcon className="size-4 shrink-0 sm:size-5" aria-hidden="true"/>
              </a>
            </div>
          </ShareContentInset>) : null}
      </ShareContentRail>
    </main>);
}
export function ConversationShareLandingStatus({ state, locale, onLogin, onRetry, }: {
    state: Exclude<ConversationShareLandingState, { kind: "ready"; }>;
    locale?: ConversationShareLandingLocale;
    onLogin?: (provider: WebOAuthProviderId) => void;
    onRetry?: () => void;
}) {
    const copy = COPY[localeOf(locale)];
    const content = state.kind === "loading"
        ? { title: copy.loading, description: copy.loadingDescription }
        : state.kind === "login_required"
            ? { title: copy.loginTitle, description: copy.loginDescription }
            : state.error === "expired"
                ? { title: copy.expiredTitle, description: copy.expiredDescription }
                : state.error === "not_found"
                    ? { title: copy.notFoundTitle, description: copy.notFoundDescription }
                    : state.error === "unsupported_schema_version"
                        ? { title: copy.outdatedTitle, description: copy.outdatedDescription }
                        : state.error === "invalid_contract"
                            ? { title: copy.invalidTitle, description: copy.invalidDescription }
                            : state.error === "authentication_required"
                                ? { title: copy.loginTitle, description: copy.loginDescription }
                                : { title: copy.networkTitle, description: copy.networkDescription };
    const showLogin = state.kind === "login_required" ||
        (state.kind === "error" && state.error === "authentication_required");
    const isNotFound = state.kind === "error" && state.error === "not_found";
    const canRetry = Boolean(onRetry) &&
        state.kind !== "loading" &&
        !showLogin &&
        !(state.kind === "error" &&
            (state.error === "expired" || state.error === "unsupported_schema_version"));
    return (<main className="flex h-full min-h-0 items-center justify-center overflow-y-auto bg-background px-4 py-8 text-foreground">
      <section className="w-full max-w-md rounded-lg border border-card-border bg-card p-6 shadow-sm">
        <div className="mb-4 text-ui-sm font-medium text-brand">{copy.brand}</div>
        <h1 className="text-ui-xl font-semibold">{content.title}</h1>
        <p className="mt-3 text-ui-base leading-6 text-foreground-subtle">{content.description}</p>
        
        {isNotFound ? (<p className="mt-4 text-ui-base leading-6 text-foreground-subtle">
            {copy.notFoundAccountHint}
          </p>) : null}
        
        {showLogin && onLogin ? (<div className="mt-5 space-y-2">
            {SHARE_LOGIN_PROVIDERS.map((provider) => (<button key={provider} type="button" data-share-login-provider={provider} className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary px-4 text-ui-base text-primary-foreground" onClick={() => onLogin(provider)}>
                {renderOAuthProviderIcon(provider, "size-4")}
                <span className="min-w-0 truncate">{copy.loginWith[provider]}</span>
                <span className="ml-1 inline-flex h-5 shrink-0 items-center rounded-full border border-primary-foreground/30 px-2 text-ui-xs font-medium leading-none text-primary-foreground/60">
                  {copy.loginRegion[provider]}
                </span>
              </button>))}
          </div>) : null}
        {canRetry || isNotFound ? (<div className="mt-5 flex flex-wrap gap-2">
            {canRetry ? (<button type="button" className="rounded-md border border-border px-4 py-2 text-ui-base text-foreground" onClick={onRetry}>
                {copy.retry}
              </button>) : null}
            {isNotFound ? (<a className="rounded-md bg-primary px-4 py-2 text-ui-base text-primary-foreground" href={LCODE_DOWNLOAD_URL}>
                {copy.backToHome}
              </a>) : null}
          </div>) : null}
      </section>
    </main>);
}
export function ConversationShareLandingLoader({ shareCode, client, getAccessToken, onLogin, onLogout, locale, theme, }: {
    shareCode: string;
    client: { getPreview: (shareCode: string, accessToken?: string) => Promise<ConversationSharePreview>; };
    getAccessToken?: () => string | null;
    onLogin?: (provider: WebOAuthProviderId) => void;
    onLogout?: () => void;
    locale?: ConversationShareLandingLocale;
    theme?: Theme;
}) {
    const [state, setState] = useState<ConversationShareLandingState>({ kind: "loading" });
    const [activeTheme, setActiveTheme] = useState<Theme>(theme ?? "zai-light");
    const handleThemeChange = useCallback((nextTheme: Theme) => {
        localStorage.setItem("lcode-theme", nextTheme);
        setActiveTheme(nextTheme);
        applyTheme(nextTheme);
    }, []);
    useEffect(() => {
        if (activeTheme !== "system")
            return;
        const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
        const handleSystemThemeChange = () => applyTheme("system");
        mediaQuery.addEventListener("change", handleSystemThemeChange);
        return () => mediaQuery.removeEventListener("change", handleSystemThemeChange);
    }, [activeTheme]);
    const load = useCallback(async () => {
        setState({ kind: "loading" });
        const initialToken = getAccessToken?.() ?? null;
        try {
            const preview = await client.getPreview(shareCode, initialToken ?? undefined);
            setState({ kind: "ready", preview });
        }
        catch (error) {
            const kind = error && typeof error === "object" && "kind" in error
                ? (error as ConversationSharePreviewClientError).kind
                : "network";
            logPreviewLoadFailure(initialToken ? "authenticated" : "anonymous", error, kind);
            if (kind === "authentication_required" || kind === "not_found") {
                if (initialToken) {
                    setState({ kind: "error", error: kind });
                    if (kind === "authentication_required")
                        onLogout?.();
                    return;
                }
                setState({ kind: "login_required" });
                return;
            }
            setState({ kind: "error", error: kind });
        }
    }, [client, getAccessToken, onLogout, shareCode]);
    useEffect(() => {
        void load();
    }, [load]);
    if (state.kind === "ready")
        return (<ConversationShareLandingPage shareCode={shareCode} preview={state.preview} locale={locale} theme={activeTheme} onThemeChange={handleThemeChange}/>);
    return (<ConversationShareLandingStatus state={state} locale={locale} onLogin={onLogin} onRetry={() => void load()}/>);
}
