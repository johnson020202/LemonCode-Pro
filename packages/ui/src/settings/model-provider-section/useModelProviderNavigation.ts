import { useEffect, useMemo } from "react";
import type { ProviderSettingsFormProvider } from "@/lib/providerSettingsFormTypes.js";
import { getProviderFormLabel } from "@/lib/providerSettingsFormTypes.js";
import type { ProviderFamilyConnectionSelection, ProviderFamilyConnectionSelectionSettings, ProviderFamilyDomain } from "@lcode/shared";
import { BUILTIN_MODEL_PROVIDER_IDS, isStartPlanModelProviderId, resolveModelProviderFamilySpecByProviderId, resolveProviderFamilyDomainFromOAuthProvider, type OAuthProviderId } from "@lcode/shared";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { CODING_PLAN_PROVIDER_SPECS, type CodingPlanEntitlementState, type ModelProviderNavGroup, type ModelProviderNavItem, type PresetProviderSpec } from "@/settings/model-provider-section/constants.js";
import { pickCodingPlanEntitlementProvider } from "@/lib/codingPlanProvider.js";
import { createCodingPlanProviderNodeKey, createCustomProviderNodeKey, createPresetProviderNodeKey } from "@/settings/model-provider-section/utils.js";
import { sortModelProvidersForDisplay, type ProviderOrderView } from "@/lib/modelProviderOrdering.js";
import type { EnterpriseCodingPlanProductDisplay } from "@/settings/model-provider-section/enterpriseCodingPlanProducts.js";
import { buildVisibleFamilyConnectionItems, resolveCodingPlanEntitlementState } from "@/settings/model-provider-section/providerFamilyConnectionVisibility.js";
interface PresetProviderWithConfig extends PresetProviderSpec { provider: ProviderSettingsFormProvider | null; }
interface UseModelProviderNavigationOptions {
    presetProviders: PresetProviderWithConfig[];
    modelProviders: ProviderSettingsFormProvider[];
    entitledAccountProviderIds?: ReadonlySet<string>;
    modelProvidersLoading?: boolean;
    displayOrder?: ProviderOrderView;
    codingPlanEntitlements?: Partial<Record<string, CodingPlanEntitlementState>>;
    providerFamilyDomain?: ProviderFamilyDomain | null;
    connectionSelections?: ProviderFamilyConnectionSelectionSettings;
    pendingConnectionSelections?: ProviderFamilyConnectionSelectionSettings;
    familyConnectionSettingsLoading?: boolean;
    familyConnectionSettingsFailed?: boolean;
    subscribedTeamProducts?: EnterpriseCodingPlanProductDisplay[];
    showPurchasedTeamPlanFallback?: boolean;
    selectedNodeKey: string | null;
    setSelectedNodeKey: (key: string | null) => void;
    intl: ReturnType<typeof useLCodeIntl>["intl"];
}
export function useModelProviderNavigation({ presetProviders, modelProviders, entitledAccountProviderIds = new Set(), modelProvidersLoading = false, displayOrder, codingPlanEntitlements = {}, providerFamilyDomain = null, connectionSelections = {}, pendingConnectionSelections = {}, familyConnectionSettingsLoading = false, familyConnectionSettingsFailed = false, subscribedTeamProducts = [], showPurchasedTeamPlanFallback = false, selectedNodeKey, setSelectedNodeKey, intl, }: UseModelProviderNavigationOptions) {
    const customProviders = useMemo(() => {
        const allCustomProviders = modelProviders.filter((provider) => provider.config.group === "standard-personal");
        return sortModelProvidersForDisplay(allCustomProviders, displayOrder);
    }, [displayOrder, modelProviders]);
    const codingPlanItems = useMemo(() => CODING_PLAN_PROVIDER_SPECS.filter((spec) => shouldShowCodingPlanForProviderFamilyDomain(spec.oauthProviderId, providerFamilyDomain)).map((spec) => {
        const provider = modelProviders.find((item) => item.providerId === spec.id) ?? null;
        const accountEntitled = entitledAccountProviderIds.has(spec.id);
        const entitlementProvider = pickCodingPlanEntitlementProvider(provider);
        const entitlement = codingPlanEntitlements[spec.id];
        const state = resolveCodingPlanEntitlementState({
            providerId: spec.id,
            accountEntitled,
            accountAvailability: provider?.accountState?.availability,
            accountUnavailableReason: provider?.accountState?.unavailableReason,
            entitlement,
            modelProvidersLoading,
        });
        return {
            key: createCodingPlanProviderNodeKey(spec.id),
            type: "codingPlan" as const,
            presetId: spec.id,
            oauthProviderId: spec.oauthProviderId,
            label: isStartPlanModelProviderId(spec.id)
                ? "Start Plan"
                : `${spec.providerName} - ${intl.formatMessage({ id: "settings.modelProvider.connectionMode.codingPlan", })}`,
            providerName: spec.providerName,
            provider: entitlementProvider,
            accountEntitled,
            status: state.status,
            statusLabelId: state.statusLabelId,
            ...(isStartPlanModelProviderId(spec.id) &&
                entitlement?.snapshot?.unavailableReason === "not_authenticated"
                ? { accountLoginRequired: true, statusLabelId: "settings.modelProvider.startPlan.status.loginExpired", }
                : {}),
            planLevel: state.planLevel,
            currentProductId: state.currentProductId,
            subscriptionBillingCycle: state.subscriptionBillingCycle,
            subscriptionRenewTime: state.subscriptionRenewTime,
            subscriptionExpireTime: state.subscriptionExpireTime,
            subscriptionDetails: state.subscriptionDetails,
            quotaLimits: state.quotaLimits,
            mcpQuotaLimit: state.mcpQuotaLimit ?? null,
            purchaseUrl: spec.purchaseUrl,
            statusActive: entitlementProvider?.executable === true,
        };
    }), [
        entitledAccountProviderIds,
        codingPlanEntitlements,
        intl,
        modelProviders,
        modelProvidersLoading,
        providerFamilyDomain,
    ]);
    const connectionModeCodingPlanItems = useMemo(() => buildVisibleFamilyConnectionItems({
        items: codingPlanItems.filter((item) => !isStartPlanModelProviderId(item.presetId)),
        codingPlanEntitlements,
        subscribedTeamProducts,
        showPurchasedTeamPlanFallback,
        connectionSelections: { ...connectionSelections, ...pendingConnectionSelections, },
        teamPlanSelections: Object.fromEntries(Object.entries({ ...connectionSelections, ...pendingConnectionSelections }).filter(([, selection]) => selection?.kind === "team-coding-plan")),
    }), [
        codingPlanEntitlements,
        showPurchasedTeamPlanFallback,
        codingPlanItems,
        connectionSelections,
        pendingConnectionSelections,
        subscribedTeamProducts,
    ]);
    const navigationGroups = useMemo<ModelProviderNavGroup[]>(() => {
        const suppressedAccountProviderIds = new Set<string>([
            ...presetProviders.map((provider) => provider.id),
            ...codingPlanItems.map((item) => item.presetId),
            ...connectionModeCodingPlanItems.flatMap((item) => "presetId" in item && item.presetId ? [item.presetId] : []),
        ]);
        const presetItems: ModelProviderNavItem[] = [
            ...presetProviders.map(({ id, displayName, provider }) => ({
                key: createPresetProviderNodeKey(id),
                type: "preset" as const,
                presetId: id,
                label: displayName,
                provider,
                displayName,
                statusProvider: provider,
                statusActive: provider?.executable === true,
            })),
            ...codingPlanItems.filter((item) => isStartPlanModelProviderId(item.presetId)),
        ];
        const customItems: ModelProviderNavItem[] = customProviders
            .filter((provider) => !suppressedAccountProviderIds.has(provider.providerId))
            .map((provider) => ({
            key: createCustomProviderNodeKey(provider.providerId),
            type: "custom" as const,
            label: getProviderFormLabel(provider),
            provider,
            statusActive: provider.executable === true,
        }));
        const groups: ModelProviderNavGroup[] = [];
        if (presetItems.length > 0) {
            groups.push({
                id: "preset",
                title: intl.formatMessage({ id: "settings.modelProvider.presetTitle" }),
                items: presetItems,
            });
        }
        groups.push({ id: "custom", title: intl.formatMessage({ id: "settings.modelProvider.customTitle" }), items: customItems, });
        return groups;
    }, [
        customProviders,
        codingPlanItems,
        connectionModeCodingPlanItems,
        intl,
        connectionSelections,
        pendingConnectionSelections,
        presetProviders,
        modelProviders,
    ]);
    const navigationItems = useMemo(() => {
        return navigationGroups.flatMap((group) => group.items);
    }, [navigationGroups]);
    const selectableNavigationItems = useMemo(() => navigationItems.filter((item) => item.type !== "codingPlanLoading"), [navigationItems]);
    const selectableSideNavigationItems = useMemo(() => navigationGroups
        .flatMap((group) => group.items)
        .filter((item) => item.type !== "codingPlanLoading"), [navigationGroups]);
    const navigationItemByKey = useMemo(() => new Map(selectableNavigationItems.map((item) => [item.key, item])), [selectableNavigationItems]);
    const sideNavigationItemByKey = useMemo(() => new Map(selectableSideNavigationItems.map((item) => [item.key, item])), [selectableSideNavigationItems]);
    const selectedNavItem = selectedNodeKey
        ? resolveSelectedProviderFamilyConnectionItem({
            selectedNodeKey,
            navigationItemByKey,
            selectableNavigationItems,
            connectionSelections,
            pendingConnectionSelections,
            familyConnectionSettingsLoading,
            familyConnectionSettingsFailed,
            modelProvidersLoading,
        })
        : null;
    const requestedItem = selectedNodeKey ? navigationItemByKey.get(selectedNodeKey) : undefined;
    const requestedFamily = requestedItem?.type === "preset"
        ? resolveModelProviderFamilySpecByProviderId(requestedItem.presetId)
        : null;
    const requestedSelection = requestedFamily ? connectionSelections[requestedFamily.id] : undefined;
    const navigationUnavailable = !modelProvidersLoading &&
        !familyConnectionSettingsLoading &&
        (familyConnectionSettingsFailed ||
            Boolean(requestedFamily &&
                requestedSelection &&
                requestedSelection.kind !== "start-plan" &&
                !selectableNavigationItems.some((item) => connectionSelectionMatchesNavigationItem(requestedFamily.id, requestedSelection, item))));
    const fallbackNodeKey = resolveFallbackModelProviderNodeKey({ selectedNodeKey, selectableNavigationItems, });
    useEffect(() => {
        const hasSelectedNode = selectedNodeKey ? sideNavigationItemByKey.has(selectedNodeKey) : false;
        if (hasSelectedNode) {
            return;
        }
        if (selectedNodeKey !== fallbackNodeKey) {
            setSelectedNodeKey(fallbackNodeKey);
        }
    }, [ fallbackNodeKey, selectedNavItem, selectedNodeKey, setSelectedNodeKey, sideNavigationItemByKey, ]);
    return { navigationGroups, navigationItems, selectedNavItem, navigationUnavailable, };
}
function shouldShowCodingPlanForProviderFamilyDomain(oauthProviderId: OAuthProviderId, providerFamilyDomain: ProviderFamilyDomain | null): boolean {
    if (!providerFamilyDomain) {
        return true;
    }
    return resolveProviderFamilyDomainFromOAuthProvider(oauthProviderId) === providerFamilyDomain;
}
function resolveFallbackModelProviderNodeKey({ selectedNodeKey, selectableNavigationItems, }: {
    selectedNodeKey: string | null;
    selectableNavigationItems: Array<Exclude<ModelProviderNavGroup["items"][number], { type: "codingPlanLoading"; }>>;
}): string | null {
    const initialConnectionItem = pickInitialConnectionNavigationItem(selectableNavigationItems);
    const initialSideNodeKey = initialConnectionItem
        ? resolveSideNavigationNodeKeyForConnectionItem(initialConnectionItem)
        : null;
    if (isFamilyPresetNodeKey(selectedNodeKey) && initialSideNodeKey) {
        return initialSideNodeKey;
    }
    return (initialSideNodeKey ??
        resolveSideNavigationNodeKeyForConnectionItem(selectableNavigationItems[0] ?? null));
}
function resolveSelectedProviderFamilyConnectionItem({ selectedNodeKey, navigationItemByKey, selectableNavigationItems, connectionSelections, pendingConnectionSelections, familyConnectionSettingsLoading, familyConnectionSettingsFailed, modelProvidersLoading, }: {
    selectedNodeKey: string;
    navigationItemByKey: Map<string, Exclude<ModelProviderNavGroup["items"][number], { type: "codingPlanLoading"; }>>;
    selectableNavigationItems: Array<Exclude<ModelProviderNavGroup["items"][number], { type: "codingPlanLoading"; }>>;
    connectionSelections: ProviderFamilyConnectionSelectionSettings;
    pendingConnectionSelections: ProviderFamilyConnectionSelectionSettings;
    familyConnectionSettingsLoading?: boolean;
    familyConnectionSettingsFailed?: boolean;
    modelProvidersLoading?: boolean;
}): Exclude<ModelProviderNavGroup["items"][number], { type: "codingPlanLoading"; }> | null {
    const selectedItem = navigationItemByKey.get(selectedNodeKey) ?? null;
    if (!selectedItem) {
        return null;
    }
    if (selectedItem.type !== "preset") {
        return selectedItem;
    }
    const familySpec = resolveModelProviderFamilySpecByProviderId(selectedItem.presetId);
    if (!familySpec) {
        return selectedItem;
    }
    if (familyConnectionSettingsLoading) {
        return null;
    }
    const mergedSelections = { ...connectionSelections, ...pendingConnectionSelections };
    const resolvedItem = !familyConnectionSettingsFailed &&
        pickFamilyModeNavigationItem(selectableNavigationItems, familySpec.id, mergedSelections);
    if (resolvedItem) {
        return resolvedItem;
    }
    if (modelProvidersLoading)
        return null;
    return pickInitialConnectionNavigationItem(selectableNavigationItems.filter((item) => "presetId" in item &&
        resolveModelProviderFamilySpecByProviderId(item.presetId)?.id === familySpec.id));
}
function resolveSideNavigationNodeKeyForConnectionItem(item: Exclude<ModelProviderNavGroup["items"][number], { type: "codingPlanLoading"; }> | null): string | null {
    if (!item) {
        return null;
    }
    if (item.type !== "preset" && item.type !== "codingPlan" && item.type !== "teamPlan") {
        return item.key;
    }
    if (item.type === "codingPlan" && isStartPlanModelProviderId(item.presetId))
        return item.key;
    const familySpec = resolveModelProviderFamilySpecByProviderId(item.presetId);
    if (!familySpec) {
        return item.key;
    }
    return createPresetProviderNodeKey(familySpec.startPlanProviderId);
}
function pickInitialConnectionNavigationItem(selectableNavigationItems: Array<Exclude<ModelProviderNavGroup["items"][number], { type: "codingPlanLoading"; }>>): Exclude<ModelProviderNavGroup["items"][number], { type: "codingPlanLoading"; }> | null {
    const planItems = selectableNavigationItems.filter(isPlanConnectionNavigationItem);
    const personalCodingPlanItem = planItems.find((item) => item.type === "codingPlan" &&
        !isStartPlanModelProviderId(item.presetId) &&
        item.status === "purchased");
    if (personalCodingPlanItem) {
        return personalCodingPlanItem;
    }
    const teamPlanItem = planItems.find((item) => item.type === "teamPlan");
    if (teamPlanItem) {
        return teamPlanItem;
    }
    const personalCodingPlanFallback = planItems.find((item) => item.type === "codingPlan" && !isStartPlanModelProviderId(item.presetId));
    if (personalCodingPlanFallback) {
        return personalCodingPlanFallback;
    }
    if (planItems[0]) {
        return planItems[0];
    }
    return selectableNavigationItems.find((item) => item.type === "preset") ?? null;
}
function pickFamilyModeNavigationItem(selectableNavigationItems: Array<Exclude<ModelProviderNavGroup["items"][number], { type: "codingPlanLoading"; }>>, familyId: "zai" | "bigmodel", connectionSelections: ProviderFamilyConnectionSelectionSettings): Exclude<ModelProviderNavGroup["items"][number], { type: "codingPlanLoading"; }> | null {
    const selection = connectionSelections[familyId];
    if (!selection)
        return null;
    return (selectableNavigationItems.find((item) => connectionSelectionMatchesNavigationItem(familyId, selection, item)) ?? null);
}
export function connectionSelectionMatchesNavigationItem(family: ProviderFamilyDomain, selection: ProviderFamilyConnectionSelection, item: Exclude<ModelProviderNavGroup["items"][number], { type: "codingPlanLoading"; }>): boolean {
    if (item.type === "custom")
        return false;
    const familySpec = resolveModelProviderFamilySpecByProviderId(item.presetId ?? "");
    if (familySpec?.id !== family)
        return false;
    if (selection.kind === "start-plan") {
        return false;
    }
    if (selection.kind === "individual-coding-plan") {
        return (item.type === "codingPlan" && item.presetId === familySpec.individualCodingPlanProviderId);
    }
    return (item.type === "teamPlan" &&
        item.presetId === familySpec.teamCodingPlanProviderId &&
        item.organizationId === selection.organizationId &&
        item.projectId === selection.projectId);
}
function isPlanConnectionNavigationItem(item: Exclude<ModelProviderNavGroup["items"][number], { type: "codingPlanLoading"; }>): item is Extract<ModelProviderNavGroup["items"][number], { type: "codingPlan" | "teamPlan"; }> {
    return ((item.type === "codingPlan" && !isStartPlanModelProviderId(item.presetId)) ||
        item.type === "teamPlan");
}
function isFamilyPresetNodeKey(nodeKey: string | null): boolean {
    return (nodeKey?.startsWith("coding-plan:") === true ||
        nodeKey?.startsWith("team:") === true ||
        nodeKey === `preset:${BUILTIN_MODEL_PROVIDER_IDS.zaiStartPlan}` ||
        nodeKey === `preset:${BUILTIN_MODEL_PROVIDER_IDS.bigmodelStartPlan}`);
}
