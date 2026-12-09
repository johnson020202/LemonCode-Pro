import type { IServiceAccessor } from "@lcode/services";
import type { AccountProviderState } from "@lcode/provider";
import type { OAuthProviderId, UsageEntitlementSnapshot, LCodeAccountAccess, LCodeProviderAccountAccess } from "@lcode/shared";
import { getModelProviderFamilySpec, resolveProviderFamilyDomainFromOAuthProvider } from "@lcode/shared";
import { logger } from "@/logger.js";
import { resolveAccountProviderInspectionAccess } from "@/lib/accountProviderAccess.js";
import { type ModelProviderFamilyConnectionSelection, resolveAutomaticModelProviderFamilyConnectionSelection } from "@/lib/modelProviderFamilyConnectionSelection.js";
import { getEnterprisePricingProductsOrEmpty } from "@/root/oauthTeamPricing.js";
function resolveModelProviderFamilySpecFromOAuth(provider: OAuthProviderId | string): ReturnType<typeof getModelProviderFamilySpec> | null {
    const family = resolveProviderFamilyDomainFromOAuthProvider(provider);
    return family ? getModelProviderFamilySpec(family) : null;
}
async function getUsageEntitlementSnapshotOrNull(params: { services: IServiceAccessor; providerId: string; accountAccess?: LCodeProviderAccountAccess | LCodeAccountAccess; }): Promise<UsageEntitlementSnapshot | null> {
    try {
        return await params.services.usageStatsService.getEntitlementSnapshot({
            includeSubscription: true,
            preferredProviderId: params.providerId,
            accountAccess: params.accountAccess,
            allowDisabledPreferredProvider: true,
            requirePreferredProvider: true,
            allowEnvApiKey: false,
        });
    }
    catch (error) {
        logger.warn("[Root] \u5237\u65B0\u767B\u5F55\u540E\u6743\u76CA\u5FEB\u7167\u5931\u8D25", { providerId: params.providerId, error, });
        return null;
    }
}
async function refreshAccountProviderAccesses(params: { services: IServiceAccessor; providerIds: readonly string[]; reason: string; }): Promise<{
    accesses: ReadonlyMap<string, LCodeProviderAccountAccess | LCodeAccountAccess>;
    states: ReadonlyMap<string, AccountProviderState>;
    refreshed: boolean;
    error?: unknown;
}> {
    const providerSettingsService = params.services.providerSettingsService;
    try {
        const view = await providerSettingsService.refresh(params.reason);
        const accesses = new Map(params.providerIds.flatMap((providerId) => {
            const resolved = resolveAccountProviderInspectionAccess(view, providerId);
            if (!resolved)
                return [];
            const access = resolved.access;
            const query: LCodeProviderAccountAccess | LCodeAccountAccess = access.mode === "start-plan" || access.mode === "individual-coding-plan"
                ? { type: "zhipu-account", family: access.accountType, planKind: access.mode }
                : access;
            return [[providerId, query] as const];
        }));
        return {
            refreshed: true,
            accesses,
            states: new Map(view.providers.flatMap((provider) => provider.accountState ? [[provider.providerId, provider.accountState] as const] : [])),
        };
    }
    catch (error) {
        logger.warn("[Root] \u5237\u65B0 Account Provider \u8BBF\u95EE\u8EAB\u4EFD\u5931\u8D25", { providerIds: params.providerIds, error, });
        return { refreshed: false, accesses: new Map(), states: new Map(), error };
    }
}
export async function refreshLatestModelProviderFamilySelectionAfterLogin(params: { provider: OAuthProviderId; services: IServiceAccessor; }): Promise<ModelProviderFamilyConnectionSelection | null> {
    const domain = resolveProviderFamilyDomainFromOAuthProvider(params.provider);
    if (!domain) {
        return null;
    }
    const familySpec = resolveModelProviderFamilySpecFromOAuth(params.provider);
    if (!familySpec)
        return null;
    const currentSettings = await params.services.settingService.get();
    const expectedAccountSettings = {
        providerFamilyDomain: currentSettings.providerFamilyDomain,
        providerFamilyConnectionSelections: currentSettings.providerFamilyConnectionSelections,
    };
    const codingPlanProviderId = familySpec.individualCodingPlanProviderId;
    const startPlanProviderId = familySpec.startPlanProviderId;
    const codingPlanProviderIds = [ familySpec.individualCodingPlanProviderId, familySpec.startPlanProviderId, familySpec.teamCodingPlanProviderId, ];
    const { accesses, states, refreshed } = await refreshAccountProviderAccesses({ services: params.services, providerIds: codingPlanProviderIds, reason: "oauth-login-entitlement", });
    if (!refreshed)
        return null;
    if (!currentSettings.providerFamilyConnectionSelections?.[domain] &&
        codingPlanProviderIds.every((id) => states.get(id)?.availability === "unknown"))
        return null;
    const [codingPlanEntitlement, startPlanEntitlement, teamProducts] = await Promise.all([
        getUsageEntitlementSnapshotOrNull({ services: params.services, providerId: codingPlanProviderId, accountAccess: accesses.get(codingPlanProviderId), }),
        getUsageEntitlementSnapshotOrNull({ services: params.services, providerId: startPlanProviderId, accountAccess: accesses.get(startPlanProviderId), }),
        getEnterprisePricingProductsOrEmpty(params.services, domain),
    ]);
    const savedSelection = currentSettings.providerFamilyConnectionSelections?.[domain];
    if (savedSelection?.kind === "start-plan")
        return savedSelection;
    const selection = resolveAutomaticModelProviderFamilyConnectionSelection({
        providerFamilyDomain: domain,
        codingPlanEntitlement,
        startPlanEntitlement,
        teamProducts,
        codingPlanAvailable: states.has(codingPlanProviderId)
            ? states.get(codingPlanProviderId)!.availability === "available"
            : undefined,
        startPlanAvailable: states.has(startPlanProviderId)
            ? states.get(startPlanProviderId)!.availability === "available"
            : undefined,
    });
    if (!selection) {
        return null;
    }
    await params.services.settingService.update({
        providerFamilyConnectionSelections: { ...currentSettings.providerFamilyConnectionSelections, [domain]: selection, },
    }, expectedAccountSettings);
    return selection;
}
export async function refreshRestoredOAuthProviderFamilyAfterStartup(params: { activeProvider: OAuthProviderId | null; services: IServiceAccessor; refreshAppSettings?: () => Promise<void>; }): Promise<ModelProviderFamilyConnectionSelection | null> {
    if (!params.activeProvider)
        return null;
    const domain = resolveProviderFamilyDomainFromOAuthProvider(params.activeProvider);
    if (!domain)
        return null;
    const settings = await params.services.settingService.get();
    if (settings.providerFamilyDomain && settings.providerFamilyDomain !== domain)
        return null;
    const saved = settings.providerFamilyConnectionSelections?.[domain];
    if (saved) {
        try {
            await params.services.providerSettingsService.refresh("oauth-restore-entitlement");
        }
        catch (error) {
            logger.warn("[Root] \u542F\u52A8\u8D26\u53F7\u5237\u65B0\u5931\u8D25\uFF0C\u4FDD\u7559\u539F\u8FDE\u63A5", { error });
        }
        return saved;
    }
    try {
        const selection = await refreshLatestModelProviderFamilySelectionAfterLogin({ provider: params.activeProvider, services: params.services, });
        if (selection)
            await params.refreshAppSettings?.();
        return selection;
    }
    catch (error) {
        logger.warn("[Root] \u542F\u52A8\u521D\u59CB\u5316\u8FDE\u63A5\u5931\u8D25", { error });
        return null;
    }
}
