import { BIGMODEL_PROVIDER_ID, isStartPlanModelProviderId, resolveModelProviderFamilySpecByProviderId, type UsageEntitlementSubscriptionDetail, type UsageQuotaLimit, type LCodeAccountAccess, type LCodeProviderAccountAccess } from "@lcode/shared";
import { InfoIcon, Loader2Icon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button.js";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { logger } from "@/logger.js";
import { LocalizedCodingPlanQuotaResetAction } from "@/components/coding-plan-quota-reset/CodingPlanQuotaResetAction.js";
import { CodingPlanQuotaResetOpportunity } from "@/components/coding-plan-quota-reset/CodingPlanQuotaResetOpportunity.js";
import { buildCodingPlanQuotaResetDialogConfig } from "@/components/coding-plan-quota-reset/buildCodingPlanQuotaResetDialogConfig.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { useCodingPlanQuotaResetUi } from "@/hooks/useCodingPlanQuotaResetUi.js";
import { formatQuotaResetTime, isCodingPlanQuotaLimitFull, isSameLimitCategory } from "@/lib/codingPlanQuotaPresentation.js";
import { mergeCodingPlanQuotaResetOpportunityBadges, resolveCodingPlanQuotaResetLimit } from "@/lib/codingPlanQuotaResetUi.js";
import { type CodingPlanStatus, type CodingPlanProviderId, type TeamPlanAvailabilityReason } from "./constants.js";
import type { CodingPlanStatusPanelViewState } from "./codingPlanStatusPanelViewState.js";
import { CodingPlanStatusMeta, StartPlanStatusMeta } from "./CodingPlanStatusMeta.js";
import { CodingPlanStatusActions } from "./CodingPlanStatusActions.js";
import type { CodingPlanLoginOptions } from "./codingPlanPricingCards.js";
import { StartPlanCard } from "./StartPlanCard.js";
import { StartPlanQuotaStatusCard } from "./StartPlanQuotaStatusCard.js";
import { resolveStartPlanQuotaCardEntries } from "./StartPlanBalanceCard.js";
import { useStartPlanPreview } from "./useStartPlanPreview.js";
import { BigModelRegistrationHint, isBigModelUnregisteredAuthError } from "./BigModelRegistrationHint.js";
import { formatQuotaModelDisplayName } from "./quotaModelDisplayName.js";
const CODING_PLAN_USAGE_SUMMARY_COLORS = [ "var(--color-usage-chart-1)", "var(--color-usage-chart-2)", "var(--color-usage-chart-3)", "var(--color-usage-chart-4)", ] as const;
function PlanStatusCardSurface({ planTitle, titleAccessory, statusMeta, trailingAction, usageContent, }: { planTitle: string; titleAccessory?: ReactNode; statusMeta: ReactNode; trailingAction?: ReactNode; usageContent?: ReactNode; }) {
    return (<div className="rounded-xl border border-border bg-surface p-4">
      <div className="flex min-w-0 items-center justify-between gap-3 max-sm:flex-col max-sm:items-stretch">
        <div className="min-w-0 space-y-1">
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            <h3 className="min-w-0 truncate text-ui-lg font-semibold leading-5 text-foreground">
              {planTitle}
            </h3>
            {titleAccessory}
          </div>
          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            {statusMeta}
          </div>
        </div>
        {trailingAction ? (<div className="shrink-0 max-sm:flex max-sm:w-full max-sm:[&>button]:w-full">
            {trailingAction}
          </div>) : null}
      </div>
      {usageContent ? (<>
          <div className="my-4 border-t border-border"/>
          {usageContent}
        </>) : null}
    </div>);
}
export function ModelProviderLoadingCard({ loadingLabel }: { loadingLabel: string; }) {
    return (<div className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-3">
      <div className="flex items-center gap-2 text-ui-base text-foreground-subtle">
        <Loader2Icon className="size-4 animate-spin"/>
        <span>{loadingLabel}</span>
      </div>
    </div>);
}
export function PresetProviderPlaceholderCard({ displayName, messageId = "settings.modelProvider.presetEmpty", }: { displayName: string; messageId?: string; }) {
    const { intl } = useLCodeIntl();
    return (<div className="bg-background/50 rounded-2xl p-3">
      <div className="text-ui-lg font-semibold text-foreground">{displayName}</div>
      <div className="mt-1 text-ui-base text-foreground-subtle">
        {intl.formatMessage({ id: messageId })}
      </div>
    </div>);
}
export function CodingPlanStatusPanel({ providerId, providerName, status, viewState, loginLoading, disconnectLoading, purchaseUrl, planLevel, inactivePlanTitle, subscriptionRenewTime, subscriptionExpireTime, subscriptionDetails, quotaLimits = [], mcpQuotaLimit = null, authError, onOpenRegistration, onLogin, onRetry, reloginOnFailure = false, onOpenPurchase, onDisconnect, loginActionPlacement = "inline", loginActionVisible = false, usageDetailsVisible = true, startPlanPreviewVisible = true, statusLabelId, statusMessage, teamPlanAvailabilityReason, quotaResetSourceKey, quotaResetAccountAccess, onQuotaResetEntitlementRefresh, }: {
    providerId: CodingPlanProviderId;
    providerName: string;
    status: CodingPlanStatus;
    viewState?: CodingPlanStatusPanelViewState;
    loginLoading?: boolean;
    disconnectLoading?: boolean;
    purchaseUrl?: string;
    planLevel?: string | null;
    inactivePlanTitle?: string | null;
    subscriptionRenewTime?: string | null;
    subscriptionExpireTime?: string | null;
    subscriptionDetails?: UsageEntitlementSubscriptionDetail[];
    quotaLimits?: UsageQuotaLimit[];
    mcpQuotaLimit?: UsageQuotaLimit | null;
    authError?: string | null;
    onOpenRegistration?: () => void;
    onLogin?: (options?: CodingPlanLoginOptions) => number | void | Promise<void>;
    reloginOnFailure?: boolean;
    onRetry?: () => void;
    onOpenPurchase?: (url: string) => void;
    onDisconnect?: () => void;
    loginActionPlacement?: "inline" | "trailing";
    loginActionVisible?: boolean;
    usageDetailsVisible?: boolean;
    startPlanPreviewVisible?: boolean;
    statusLabelId?: string;
    statusMessage?: string | null;
    teamPlanAvailabilityReason?: TeamPlanAvailabilityReason;
    quotaResetSourceKey?: string;
    quotaResetAccountAccess?: LCodeProviderAccountAccess | LCodeAccountAccess;
    onQuotaResetEntitlementRefresh?: () => void | Promise<void>;
}) {
    const { intl } = useLCodeIntl();
    const [startPlanEntitlementRefreshing, setStartPlanEntitlementRefreshing] = useState(false);
    const refreshStartPlanEntitlement = async () => {
        if (!onQuotaResetEntitlementRefresh || startPlanEntitlementRefreshing) {
            return;
        }
        setStartPlanEntitlementRefreshing(true);
        try {
            await onQuotaResetEntitlementRefresh();
        }
        catch (error) {
            logger.warn("[ModelProviderSection] \u5237\u65B0 Start Plan \u6743\u76CA\u5931\u8D25", { error: error instanceof Error ? error.message : String(error), providerId, });
        }
        finally {
            setStartPlanEntitlementRefreshing(false);
        }
    };
    const effectiveViewState = viewState ?? { displayStatus: status, actionStatus: status, balanceStatus: status, loginLoading: loginLoading === true, };
    const isDisconnected = effectiveViewState.displayStatus === "disconnected";
    const isChecking = effectiveViewState.displayStatus === "checking";
    const isUnavailable = effectiveViewState.displayStatus === "unavailable";
    const isUnsupported = effectiveViewState.displayStatus === "unsupported";
    const isPurchased = effectiveViewState.displayStatus === "purchased";
    const isNotPurchased = effectiveViewState.displayStatus === "notPurchased";
    const actionIsDisconnected = effectiveViewState.actionStatus === "disconnected";
    const isStartPlanProvider = isStartPlanModelProviderId(providerId);
    const providerIcon = resolveModelProviderFamilySpecByProviderId(providerId)?.oauthProviderId ?? null;
    const canDisconnectProvider = !isStartPlanProvider &&
        Boolean(onDisconnect) &&
        !isDisconnected &&
        !isChecking &&
        !isUnavailable &&
        !isUnsupported;
    const loginButtonId = isStartPlanProvider
        ? isUnavailable
            ? "chat.error.action.relogin"
            : "settings.modelProvider.startPlan.login"
        : "settings.modelProvider.codingPlan.connect";
    const defaultStatusBadgeId = isUnsupported
        ? "settings.modelProvider.codingPlan.status.unsupported"
        : isDisconnected
            ? "settings.modelProvider.codingPlan.status.disconnected"
            : isChecking
                ? "settings.modelProvider.codingPlan.status.checking"
                : isUnavailable
                    ? "settings.modelProvider.codingPlan.status.unavailable"
                    : isPurchased
                        ? "settings.modelProvider.codingPlan.status.purchased"
                        : "settings.modelProvider.codingPlan.status.notPurchased";
    const statusBadgeId = isChecking
        ? defaultStatusBadgeId
        : (statusLabelId ??
            (isStartPlanProvider && isDisconnected
                ? "settings.modelProvider.startPlan.status.loginRequired"
                : isStartPlanProvider && isNotPurchased
                    ? "settings.modelProvider.startPlan.status.noPlan"
                    : defaultStatusBadgeId));
    const statusBadgeMessage = isChecking ? undefined : statusMessage?.trim();
    const teamPlanUnavailableStatusVisible = teamPlanAvailabilityReason === "not-allocated" || teamPlanAvailabilityReason === "expired";
    const teamPlanWarningVisible = !isChecking && teamPlanAvailabilityReason !== undefined;
    const recoverableUnavailable = effectiveViewState.actionStatus === "unavailable" && !teamPlanUnavailableStatusVisible;
    const reloginVisible = recoverableUnavailable && reloginOnFailure && Boolean(onLogin);
    const retryVisible = (recoverableUnavailable ||
        statusLabelId === "settings.modelProvider.codingPlan.status.unavailable") &&
        !reloginVisible &&
        Boolean(onRetry);
    const trailingLoginVisible = !reloginVisible &&
        !retryVisible &&
        loginActionVisible &&
        loginActionPlacement === "trailing" &&
        (actionIsDisconnected || recoverableUnavailable) &&
        Boolean(onLogin);
    const rawPlanLevel = planLevel?.trim() ?? "";
    const normalizedPlanLevel = rawPlanLevel.toUpperCase();
    const displayPlanLevel = /^GLM[\s_-]+CODING\b/i.test(rawPlanLevel)
        ? formatQuotaModelDisplayName(rawPlanLevel)
        : normalizedPlanLevel;
    const canManageCodingPlan = !isDisconnected &&
        !isChecking &&
        !isUnsupported &&
        isPurchased &&
        Boolean(purchaseUrl) &&
        Boolean(onOpenPurchase);
    const disconnectedStartPlanPricingVisible = isStartPlanProvider && (isDisconnected || isNotPurchased);
    const startPlanCardVisible = startPlanPreviewVisible && disconnectedStartPlanPricingVisible;
    const startPlanPreview = useStartPlanPreview({ enabled: startPlanCardVisible, });
    const shouldShowBigModelRegistrationHint = isChecking &&
        providerIcon === BIGMODEL_PROVIDER_ID &&
        isBigModelUnregisteredAuthError(authError);
    const inlineDisconnectVisible = canDisconnectProvider && !isPurchased;
    const planTitle = resolveCodingPlanStatusCardTitle({
        isPurchased,
        isStartPlanProvider,
        inactivePlanTitle,
        rawPlanLevel,
        displayPlanLevel,
        startPlanTitle: intl.formatMessage({ id: "settings.modelProvider.planCard.startPlan", }),
        codingPlanTitle: intl.formatMessage({ id: "settings.modelProvider.planCard.codingPlan", }),
    });
    const notPurchasedStatusLabel = isNotPurchased ? (<span className="flex w-fit items-center gap-1.5 text-foreground-subtle">
      <InfoIcon className="size-3 shrink-0" aria-hidden="true"/>
      <span>{intl.formatMessage({ id: statusBadgeId })}</span>
    </span>) : null;
    const startPlanEntries = resolveStartPlanQuotaCardEntries({ plans: subscriptionDetails ?? [], limits: quotaLimits, });
    const statusMeta = isPurchased && isStartPlanProvider ? (<StartPlanStatusMeta expireTime={subscriptionExpireTime} entitlements={subscriptionDetails?.[0]?.entitlements} hasQuota={hasStartPlanEntitlementQuota(subscriptionDetails?.[0]?.entitlements, startPlanEntries[0]?.limits ?? quotaLimits)} refreshing={startPlanEntitlementRefreshing} onRefresh={refreshStartPlanEntitlement}/>) : isPurchased ? (<CodingPlanStatusMeta renewTime={subscriptionRenewTime} expireTime={subscriptionExpireTime} manageLabel={canManageCodingPlan
            ? intl.formatMessage({ id: "settings.modelProvider.codingPlan.manage", })
            : null} unlinkLabel={canDisconnectProvider
            ? intl.formatMessage({ id: "settings.modelProvider.codingPlan.disconnect", })
            : null} unlinkLoading={disconnectLoading} onManage={canManageCodingPlan && purchaseUrl && onOpenPurchase
            ? () => onOpenPurchase(purchaseUrl)
            : undefined} onUnlink={canDisconnectProvider ? onDisconnect : undefined}/>) : shouldShowBigModelRegistrationHint ? (<BigModelRegistrationHint onOpenRegistration={onOpenRegistration}/>) : inlineDisconnectVisible ? (<CodingPlanStatusMeta statusLabel={notPurchasedStatusLabel ?? intl.formatMessage({ id: statusBadgeId })} unlinkLabel={intl.formatMessage({ id: "settings.modelProvider.codingPlan.disconnect", })} unlinkLoading={disconnectLoading} onUnlink={onDisconnect}/>) : (<span className={teamPlanWarningVisible
            ? "flex w-fit items-center gap-1.5 text-ui-base text-warning"
            : "flex w-fit items-center gap-1.5 text-ui-base text-foreground-subtle"}>
        {isChecking ? <Loader2Icon className="size-3 animate-spin"/> : null}
        {isNotPurchased || teamPlanWarningVisible ? (<InfoIcon className="size-3 shrink-0" aria-hidden="true"/>) : null}
        {statusBadgeMessage || intl.formatMessage({ id: statusBadgeId })}
      </span>);
    const usageCardsVisible = usageDetailsVisible &&
        isPurchased &&
        (isStartPlanProvider || hasDisplayableCodingPlanUsageLimits(quotaLimits));
    const trailingAction = reloginVisible ? (<Button type="button" size="lg" onClick={() => onLogin?.({ forceOAuth: true })} disabled={effectiveViewState.loginLoading}>
      {intl.formatMessage({ id: "login.expired.action" })}
    </Button>) : retryVisible ? (<Button type="button" size="lg" onClick={onRetry} disabled={effectiveViewState.loginLoading}>
      {intl.formatMessage({ id: "common.retry" })}
    </Button>) : trailingLoginVisible ? (<Button type="button" size="lg" onClick={() => onLogin?.()} disabled={effectiveViewState.loginLoading}>
      {effectiveViewState.loginLoading ? <Loader2Icon className="size-3.5 animate-spin"/> : null}
      {intl.formatMessage({ id: loginButtonId }, { provider: providerName })}
    </Button>) : null;
    const statusContent = (<>
      {isPurchased && statusLabelId === "settings.modelProvider.codingPlan.status.unavailable" ? (<span className="text-ui-base text-warning">
          {intl.formatMessage({ id: statusLabelId })}
        </span>) : null}
      {statusMeta}
      <CodingPlanStatusActions providerName={providerName} isDisconnected={actionIsDisconnected} isUnavailable={recoverableUnavailable} isPurchased={isPurchased} loginLoading={effectiveViewState.loginLoading} loginButtonId={loginButtonId} loginVisible={loginActionVisible && !trailingLoginVisible && !reloginVisible && !retryVisible} canDisconnectProvider={inlineDisconnectVisible ? false : canDisconnectProvider} disconnectLoading={disconnectLoading} onLogin={onLogin} onDisconnect={onDisconnect}/>
    </>);
    const planCards = isStartPlanProvider && isPurchased && startPlanEntries.length > 0
        ? startPlanEntries.map(({ plan, limits: planLimits }, index) => (<PlanStatusCardSurface key={`${plan.productId}:${index}`} planTitle={plan.productName.trim() || planTitle} statusMeta={index === 0 ? (statusContent) : (<StartPlanStatusMeta expireTime={plan.expireTime} entitlements={plan.entitlements} hasQuota={hasStartPlanEntitlementQuota(plan.entitlements, planLimits)} refreshing={startPlanEntitlementRefreshing} onRefresh={refreshStartPlanEntitlement}/>)} trailingAction={index === 0 ? trailingAction : undefined} usageContent={usageDetailsVisible &&
                (effectiveViewState.balanceStatus === "checking" || planLimits.length > 0) ? (<StartPlanQuotaStatusCard isChecking={effectiveViewState.balanceStatus === "checking"} limits={planLimits} embedded/>) : undefined}/>))
        : [
            <PlanStatusCardSurface key="current-plan" planTitle={planTitle} statusMeta={statusContent} trailingAction={trailingAction} usageContent={usageCardsVisible ? (isStartPlanProvider ? (effectiveViewState.balanceStatus === "checking" ? (<StartPlanQuotaStatusCard isChecking limits={[]} expireTime={subscriptionExpireTime} embedded/>) : undefined) : (<CodingPlanUsageSummaryCards limits={quotaLimits} mcpQuotaLimit={mcpQuotaLimit} sourceKey={quotaResetSourceKey ?? providerId} preferredProviderId={providerId} accountAccess={quotaResetAccountAccess} onEntitlementRefresh={onQuotaResetEntitlementRefresh}/>)) : undefined}/>,
        ];
    return (<div className="space-y-3">
      {planCards}
      {startPlanCardVisible && !startPlanPreview.loading && startPlanPreview.preview ? (<StartPlanCard preview={startPlanPreview.preview}/>) : null}
    </div>);
}
function hasStartPlanEntitlementQuota(entitlements: UsageEntitlementSubscriptionDetail["entitlements"], limits: readonly UsageQuotaLimit[]): boolean {
    const entitlementIds = new Set((entitlements ?? [])
        .map((entitlement) => entitlement.entitlementId.trim().toLowerCase())
        .filter(Boolean));
    if (entitlementIds.size === 0) {
        return limits.length > 0;
    }
    return limits.some((limit) => entitlementIds.has(limit.type.trim().toLowerCase()));
}
function resolveCodingPlanStatusCardTitle({ isPurchased, isStartPlanProvider, inactivePlanTitle, rawPlanLevel, displayPlanLevel, startPlanTitle, codingPlanTitle, }: {
    isPurchased: boolean;
    isStartPlanProvider: boolean;
    inactivePlanTitle?: string | null;
    rawPlanLevel: string;
    displayPlanLevel: string;
    startPlanTitle: string;
    codingPlanTitle: string;
}): string {
    if (!isPurchased) {
        return inactivePlanTitle?.trim() || (isStartPlanProvider ? startPlanTitle : codingPlanTitle);
    }
    if (isStartPlanProvider) {
        return isStartPlanEntitlementName(rawPlanLevel)
            ? startPlanTitle
            : displayPlanLevel || startPlanTitle;
    }
    return displayPlanLevel || codingPlanTitle;
}
function isStartPlanEntitlementName(planLevel: string): boolean {
    const normalized = planLevel.trim().toLowerCase();
    return (normalized === "start" || normalized === "start plan" || normalized.endsWith(" start plan"));
}
function CodingPlanUsageSummaryCards({ limits, mcpQuotaLimit, sourceKey, preferredProviderId, accountAccess, onEntitlementRefresh, }: {
    limits: UsageQuotaLimit[];
    mcpQuotaLimit: UsageQuotaLimit | null;
    sourceKey: string;
    preferredProviderId: string;
    accountAccess?: LCodeProviderAccountAccess | LCodeAccountAccess;
    onEntitlementRefresh?: () => void | Promise<void>;
}) {
    const { intl, locale } = useLCodeIntl();
    const [quotaResetDialogOpen, setQuotaResetDialogOpen] = useState(false);
    const resetUi = useCodingPlanQuotaResetUi({ sourceKey, preferredProviderId, accountAccess, onEntitlementRefresh, });
    const fiveHourLimit = resolveCodingPlanQuotaResetLimit(findUsageLimit(limits, "TOKENS_LIMIT", 3, 5), resetUi.entry);
    const weeklyLimit = resolveCodingPlanQuotaResetLimit(findUsageLimit(limits, "TOKENS_LIMIT", 6), resetUi.week.entry);
    const fiveHourQuotaFull = isCodingPlanQuotaLimitFull(fiveHourLimit);
    const weeklyQuotaFull = isCodingPlanQuotaLimitFull(weeklyLimit);
    const standardCards = [
        createCodingPlanUsageSummaryCard({
            key: "fiveHour",
            label: intl.formatMessage({ id: "settings.usage.entitlementFiveHourUsage", }),
            limit: fiveHourLimit ?? undefined,
            progressColor: CODING_PLAN_USAGE_SUMMARY_COLORS[0],
            resetTimeFormat: "dateTime",
        }),
        createCodingPlanUsageSummaryCard({
            key: "weekly",
            label: intl.formatMessage({ id: "settings.usage.entitlementWeeklyUsage", }),
            limit: weeklyLimit ?? undefined,
            progressColor: CODING_PLAN_USAGE_SUMMARY_COLORS[1],
            resetTimeFormat: "date",
        }),
        createCodingPlanUsageSummaryCard({
            key: "monthlyTool",
            label: intl.formatMessage({ id: "settings.usage.entitlementMonthlyMcpUsage", }),
            limit: findUsageLimit(limits, "TIME_LIMIT", 5, 1),
            progressColor: CODING_PLAN_USAGE_SUMMARY_COLORS[2],
            resetTimeFormat: "date",
        }),
        createCodingPlanUsageSummaryCard({
            key: "serverMcp",
            label: intl.formatMessage({ id: "settings.usage.entitlementServerMcpUsage", }),
            limit: mcpQuotaLimit ?? undefined,
            progressColor: "var(--color-usage-chart-5)",
            resetTimeFormat: "date",
        }),
    ].filter((card): card is CodingPlanUsageSummaryCard => card !== null);
    const cards = standardCards.length > 0
        ? standardCards
        : limits
            .filter(isDisplayableUsageLimit)
            .slice(0, 3)
            .map((limit, index) => ({
            key: `generic-${index}`,
            label: resolveGenericUsageLimitLabel(limit, intl),
            limit,
            progressColor: CODING_PLAN_USAGE_SUMMARY_COLORS[index % CODING_PLAN_USAGE_SUMMARY_COLORS.length] ??
                CODING_PLAN_USAGE_SUMMARY_COLORS[0],
            resetTimeFormat: "date" as const,
        }));
    const fiveHourCardVisible = cards.some((card) => card.key === "fiveHour");
    const weeklyCardVisible = cards.some((card) => card.key === "weekly");
    const opportunityBadge = mergeCodingPlanQuotaResetOpportunityBadges([
        {
            count: resetUi.entry?.opportunityCount ?? 0,
            expiresAt: resetUi.entry?.opportunityExpiresAt ?? null,
            visible: fiveHourCardVisible && resetUi.opportunityVisible && !fiveHourQuotaFull,
        },
        {
            count: resetUi.week.entry?.opportunityCount ?? 0,
            expiresAt: resetUi.week.entry?.opportunityExpiresAt ?? null,
            visible: weeklyCardVisible && resetUi.week.opportunityVisible && !weeklyQuotaFull,
        },
    ]);
    const quotaResetDialog = buildCodingPlanQuotaResetDialogConfig({
        fiveHourEnabled: Boolean(fiveHourLimit),
        fiveHourQuotaFull,
        resetUi,
        usageItems: cards.map((card) => {
            const percentage = resolveLimitRemainingPercentage(card.limit);
            return {
                color: card.progressColor,
                id: card.key,
                label: card.label,
                percentage,
                resetTime: formatQuotaResetTime({
                    locale,
                    value: card.limit.nextResetTime,
                    format: card.resetTimeFormat,
                    compactToday: card.resetTimeFormat === "dateTime",
                }),
                value: formatRemainingPercentage(locale, percentage),
            };
        }),
        weekEnabled: Boolean(weeklyLimit),
        weekQuotaFull: weeklyQuotaFull,
    });
    return (<div className="space-y-2">
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <h4 className="text-ui-base font-medium text-foreground">
          {intl.formatMessage({ id: "settings.usage.quotaTitle" })}
        </h4>
        {(fiveHourCardVisible && resetUi.entry) || (weeklyCardVisible && resetUi.week.entry) ? (<CodingPlanQuotaResetOpportunity count={opportunityBadge.count} dialog={quotaResetDialog} dialogOpen={quotaResetDialogOpen} expiresAt={opportunityBadge.expiresAt} placement="inline" visible={opportunityBadge.visible} onDialogOpenChange={setQuotaResetDialogOpen}/>) : null}
      </div>
      <div className="flex w-full gap-2 max-sm:flex-col">
        {cards.map((card) => (<PlanUsageMetricCard key={card.key} action={card.key === "fiveHour" &&
                resetUi.entry &&
                ((resetUi.opportunityVisible && !fiveHourQuotaFull && opportunityBadge.count <= 1) ||
                    resetUi.processing ||
                    resetUi.entry.status === "completed") ? (<LocalizedCodingPlanQuotaResetAction completedAt={resetUi.entry.completedAt} processing={resetUi.processing} onOpenDialog={() => setQuotaResetDialogOpen(true)}/>) : card.key === "weekly" &&
                resetUi.week.entry &&
                ((resetUi.week.opportunityVisible &&
                    !weeklyQuotaFull &&
                    opportunityBadge.count <= 1) ||
                    resetUi.week.processing ||
                    resetUi.week.entry.status === "completed") ? (<LocalizedCodingPlanQuotaResetAction completedAt={resetUi.week.entry.completedAt} processing={resetUi.week.processing} resetType="WEEK" onOpenDialog={() => setQuotaResetDialogOpen(true)}/>) : undefined} label={card.label} limit={card.limit} infoDescription={card.key === "serverMcp"
                ? intl.formatMessage({ id: "sidebar.usage.plan.lcodeMcpDescription", })
                : undefined} progressColor={card.progressColor} resetTimeFormat={card.resetTimeFormat}/>))}
      </div>
    </div>);
}
interface CodingPlanUsageSummaryCard {
    key: string;
    label: string;
    limit: UsageQuotaLimit;
    progressColor: string;
    resetTimeFormat: "date" | "dateTime";
}
function createCodingPlanUsageSummaryCard(card: { key: string; label: string; limit: UsageQuotaLimit | undefined; progressColor: string; resetTimeFormat: "date" | "dateTime"; }): CodingPlanUsageSummaryCard | null {
    if (!card.limit) {
        return null;
    }
    return {
        key: card.key,
        label: card.label,
        limit: card.limit,
        progressColor: card.progressColor,
        resetTimeFormat: card.resetTimeFormat,
    };
}
function hasDisplayableCodingPlanUsageLimits(limits: UsageQuotaLimit[]): boolean {
    return Boolean(findUsageLimit(limits, "TOKENS_LIMIT", 3, 5) ||
        findUsageLimit(limits, "TOKENS_LIMIT", 6) ||
        findUsageLimit(limits, "TIME_LIMIT", 5, 1) ||
        limits.some(isDisplayableUsageLimit));
}
function isDisplayableUsageLimit(limit: UsageQuotaLimit): boolean {
    return (typeof limit.percentage === "number" ||
        typeof limit.remaining === "number" ||
        typeof limit.currentValue === "number" ||
        typeof limit.usage === "number");
}
function resolveGenericUsageLimitLabel(limit: UsageQuotaLimit, intl: ReturnType<typeof useLCodeIntl>["intl"]): string {
    if (limit.type === "TIME_LIMIT") {
        return intl.formatMessage({ id: "settings.usage.entitlementMonthlyMcpUsage", });
    }
    return intl.formatMessage({ id: "settings.modelProvider.planCard.usage.totalTokens", });
}
function PlanUsageMetricCard({ action, infoDescription, label, limit, progressColor, resetTimeFormat, }: {
    action?: ReactNode;
    infoDescription?: string;
    label?: string;
    limit?: UsageQuotaLimit;
    progressColor: string;
    resetTimeFormat: "date" | "dateTime";
}) {
    const { locale } = useLCodeIntl();
    const remainingPercentage = resolveLimitRemainingPercentage(limit);
    const progressPercentage = remainingPercentage ?? 0;
    const modelLabel = limit && limit.type !== "TIME_LIMIT" ? formatLimitModels(limit) : "";
    const resetTime = formatQuotaResetTime({ locale, value: limit?.nextResetTime, format: resetTimeFormat, compactToday: resetTimeFormat === "dateTime", });
    return (<div className="min-w-0 flex-1 rounded-lg bg-surface p-3">
      {label ? (<div className="flex min-h-6 min-w-0 items-center gap-1">
          <span className="min-w-0 truncate text-ui-base font-medium text-foreground">{label}</span>
          {infoDescription ? (<ControlHintTooltip title={infoDescription} standalone>
              <button type="button" aria-label={infoDescription} className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-foreground-subtle transition-colors hover:text-foreground" data-lcode-mcp-info="model-settings">
                <InfoIcon className="size-3.5" aria-hidden="true"/>
              </button>
            </ControlHintTooltip>) : null}
          {action ? <span className="shrink-0">{action}</span> : null}
        </div>) : null}
      {modelLabel ? (<div className={`truncate text-ui-xs text-foreground-subtle ${label ? "mt-1" : ""}`}>
          {modelLabel}
        </div>) : null}
      <div className="mt-2 flex min-w-0 items-baseline gap-1.5">
        <span className="text-ui-lg font-semibold leading-none text-foreground">
          {formatRemainingPercentage(locale, remainingPercentage)}
        </span>
        {resetTime ? (<span className="min-w-0 truncate text-ui-sm text-foreground-subtle">{resetTime}</span>) : null}
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
        <div className="h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none" style={{ width: `${progressPercentage}%`, backgroundColor: progressColor, }}/>
      </div>
    </div>);
}
function findUsageLimit(limits: UsageQuotaLimit[], type: UsageQuotaLimit["type"], unit: number, number?: number): UsageQuotaLimit | undefined {
    return limits.find((limit) => isSameLimitCategory(limit.type, type) &&
        limit.unit === unit &&
        (number == null || limit.number === number));
}
function resolveLimitRemainingPercentage(limit: UsageQuotaLimit | undefined): number | null {
    const usedPercentage = normalizeUsagePercentage(limit?.percentage);
    if (usedPercentage !== null) {
        return Math.max(0, Math.min(100, 100 - usedPercentage));
    }
    const remaining = limit?.remaining;
    const total = limit?.number;
    if (typeof remaining === "number" &&
        Number.isFinite(remaining) &&
        typeof total === "number" &&
        Number.isFinite(total) &&
        total > 0) {
        return Math.max(0, Math.min(100, (remaining / total) * 100));
    }
    return null;
}
function normalizeUsagePercentage(value: number | undefined): number | null {
    if (value == null || !Number.isFinite(value)) {
        return null;
    }
    return Math.max(0, Math.min(100, value));
}
function formatRemainingPercentage(locale: string, value: number | null): string {
    if (value == null || !Number.isFinite(value)) {
        return "--";
    }
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: value >= 10 ? 0 : 1, }).format(Math.max(0, Math.min(100, value)))}%`;
}
function formatLimitModels(limit: UsageQuotaLimit): string {
    const modelNames = limit.usageDetails
        .map((detail) => {
        const displayName = detail.displayName?.trim();
        return formatQuotaModelDisplayName(displayName || formatModelCode(detail.modelCode.trim()));
    })
        .filter((modelName) => modelName.length > 0);
    return Array.from(new Set(modelNames)).join(" / ");
}
function formatModelCode(modelCode: string): string {
    const normalized = modelCode
        .replace(/^model:/i, "")
        .replace(/[_-]+/g, " ")
        .trim();
    return normalized || modelCode;
}
