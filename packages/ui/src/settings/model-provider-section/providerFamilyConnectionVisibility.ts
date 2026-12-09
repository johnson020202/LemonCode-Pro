import type { ProviderFamilyDomain, ProviderFamilyConnectionSelection, ProviderFamilyConnectionSelectionSettings, UsageEntitlementSubscriptionDetail, UsageQuotaLimit } from "@lcode/shared";
import { getModelProviderFamilySpec, isIndividualCodingPlanModelProviderId, isStartPlanModelProviderId, MODEL_PROVIDER_FAMILY_SPECS, resolveModelProviderFamilySpecByProviderId } from "@lcode/shared";
import { resolveMcpQuotaLimit } from "@/lib/codingPlanQuotaPresentation.js";
import { resolveUsageEntitlementOutcome } from "@/lib/codingPlanProvider.js";
import { formatTeamPlanDisplayName } from "@/lib/teamPlanDisplayName.js";
import { resolveEnterpriseCodingPlanProductFamily, type EnterpriseCodingPlanProductDisplay } from "@/settings/model-provider-section/enterpriseCodingPlanProducts.js";
import { type CodingPlanEntitlementState, type CodingPlanStatus, type ModelProviderNavGroup } from "@/settings/model-provider-section/constants.js";
type TeamPlanNavItem = Extract<ModelProviderNavGroup["items"][number], { type: "teamPlan"; }>;
function createTeamPlanNavigationKey(family: ProviderFamilyDomain, input: { productId: string; organizationId: string; projectId: string; }): string {
    return ["team", family, input.productId, input.organizationId, input.projectId]
        .map(encodeURIComponent)
        .join(":");
}
interface ResolvedCodingPlanEntitlementState {
    statusLabelId?: string;
    status: CodingPlanStatus;
    planLevel: string | null;
    currentProductId: string | null;
    subscriptionBillingCycle: string | null;
    subscriptionRenewTime: string | null;
    subscriptionExpireTime: string | null;
    subscriptionDetails?: UsageEntitlementSubscriptionDetail[];
    quotaLimits: UsageQuotaLimit[];
    mcpQuotaLimit?: UsageQuotaLimit | null;
}
export function resolveCodingPlanEntitlementState({ providerId, accountEntitled, accountAvailability, accountUnavailableReason, entitlement, modelProvidersLoading, }: {
    providerId: string;
    accountEntitled: boolean;
    accountAvailability?: import("@lcode/provider").AccountProviderState["availability"];
    accountUnavailableReason?: import("@lcode/provider").AccountProviderState["unavailableReason"];
    entitlement?: CodingPlanEntitlementState;
    modelProvidersLoading: boolean;
}): ResolvedCodingPlanEntitlementState {
    const canInspect = accountEntitled ||
        accountAvailability === "pending" ||
        (isStartPlanModelProviderId(providerId) && accountAvailability === "unknown");
    if (!canInspect && modelProvidersLoading) {
        return {
            status: "checking",
            planLevel: null,
            currentProductId: null,
            subscriptionBillingCycle: null,
            subscriptionRenewTime: null,
            subscriptionExpireTime: null,
            quotaLimits: [],
        };
    }
    if (!canInspect) {
        if (accountAvailability === "unavailable" &&
            (isIndividualCodingPlanModelProviderId(providerId) || isStartPlanModelProviderId(providerId))) {
            if (accountUnavailableReason === "not-entitled") {
                return {
                    status: "notPurchased",
                    ...(isStartPlanModelProviderId(providerId) && entitlement?.snapshot?.startPlanExpired
                        ? { statusLabelId: "settings.modelProvider.startPlan.status.expired" }
                        : {}),
                    planLevel: null,
                    currentProductId: null,
                    subscriptionBillingCycle: null,
                    subscriptionRenewTime: null,
                    subscriptionExpireTime: null,
                    quotaLimits: [],
                };
            }
            if (accountUnavailableReason === "credential-failed") {
                return {
                    status: "unavailable",
                    planLevel: null,
                    currentProductId: null,
                    subscriptionBillingCycle: null,
                    subscriptionRenewTime: null,
                    subscriptionExpireTime: null,
                    quotaLimits: [],
                };
            }
        }
        return {
            status: isStartPlanModelProviderId(providerId) && accountAvailability === "unknown"
                ? "unavailable"
                : "disconnected",
            planLevel: null,
            currentProductId: null,
            subscriptionBillingCycle: null,
            subscriptionRenewTime: null,
            subscriptionExpireTime: null,
            quotaLimits: [],
        };
    }
    const snapshot = entitlement?.snapshot ?? null;
    if (entitlement?.loading && !snapshot?.subscription) {
        return {
            status: "checking",
            planLevel: null,
            currentProductId: null,
            subscriptionBillingCycle: null,
            subscriptionRenewTime: null,
            subscriptionExpireTime: null,
            quotaLimits: [],
        };
    }
    if (!snapshot && entitlement?.error) {
        return {
            status: "unavailable",
            planLevel: null,
            currentProductId: null,
            subscriptionBillingCycle: null,
            subscriptionRenewTime: null,
            subscriptionExpireTime: null,
            quotaLimits: [],
        };
    }
    const currentSubscription = snapshot?.subscription?.details[0] ?? null;
    const subscriptionDetails = snapshot?.subscription?.details ?? [];
    const currentProductId = currentSubscription?.productId ?? null;
    const planLevel = currentSubscription?.productName ?? snapshot?.quota?.level ?? currentProductId ?? null;
    const subscriptionBillingCycle = currentSubscription?.billingCycle ?? null;
    const subscriptionRenewTime = currentSubscription?.renewTime ?? null;
    const subscriptionExpireTime = currentSubscription?.expireTime ?? null;
    if (currentSubscription) {
        return {
            status: "purchased",
            ...(entitlement?.error
                ? { statusLabelId: "settings.modelProvider.codingPlan.status.unavailable" }
                : {}),
            planLevel,
            currentProductId,
            subscriptionBillingCycle,
            subscriptionRenewTime,
            subscriptionExpireTime,
            subscriptionDetails,
            quotaLimits: snapshot?.quota?.limits ?? [],
            mcpQuotaLimit: resolveMcpQuotaLimit(snapshot),
        };
    }
    const entitlementOutcome = resolveUsageEntitlementOutcome(snapshot);
    if (entitlementOutcome === "inactive") {
        return {
            status: "notPurchased",
            ...(isStartPlanModelProviderId(providerId) && snapshot?.startPlanExpired
                ? { statusLabelId: "settings.modelProvider.startPlan.status.expired" }
                : {}),
            planLevel: null,
            currentProductId: null,
            subscriptionBillingCycle: null,
            subscriptionRenewTime: null,
            subscriptionExpireTime: null,
            quotaLimits: [],
        };
    }
    if (entitlementOutcome === "unknown") {
        return {
            status: "unavailable",
            planLevel: null,
            currentProductId: null,
            subscriptionBillingCycle: null,
            subscriptionRenewTime: null,
            subscriptionExpireTime: null,
            quotaLimits: [],
        };
    }
    return {
        status: "purchased",
        ...(entitlement?.error
            ? { statusLabelId: "settings.modelProvider.codingPlan.status.unavailable" }
            : {}),
        planLevel,
        currentProductId,
        subscriptionBillingCycle,
        subscriptionRenewTime,
        subscriptionExpireTime,
        subscriptionDetails,
        quotaLimits: snapshot?.quota?.limits ?? [],
        mcpQuotaLimit: resolveMcpQuotaLimit(snapshot),
    };
}
export function buildVisibleFamilyConnectionItems({ items, codingPlanEntitlements = {}, subscribedTeamProducts, connectionSelections, teamPlanSelections, showPurchasedTeamPlanFallback, }: {
    items: Array<Extract<ModelProviderNavGroup["items"][number], { type: "codingPlan"; }>>;
    codingPlanEntitlements?: Partial<Record<string, CodingPlanEntitlementState>>;
    subscribedTeamProducts: EnterpriseCodingPlanProductDisplay[];
    showPurchasedTeamPlanFallback: boolean;
    connectionSelections?: ProviderFamilyConnectionSelectionSettings;
    teamPlanSelections?: Partial<Record<ProviderFamilyDomain, Extract<ProviderFamilyConnectionSelection, { kind: "team-coding-plan"; }>>>;
}): ModelProviderNavGroup["items"] {
    return appendSubscribedTeamPlanItems({
        items: filterStartPlanItemsByEntitlement({ items, codingPlanEntitlements, subscribedTeamProducts, connectionSelections, }),
        codingPlanEntitlements,
        teamPlanSelections,
        showPurchasedTeamPlanFallback,
        subscribedTeamProducts,
    });
}
function filterStartPlanItemsByEntitlement({ items, codingPlanEntitlements, subscribedTeamProducts, connectionSelections, }: {
    items: Array<Extract<ModelProviderNavGroup["items"][number], { type: "codingPlan"; }>>;
    codingPlanEntitlements: Partial<Record<string, CodingPlanEntitlementState>>;
    subscribedTeamProducts: EnterpriseCodingPlanProductDisplay[];
    connectionSelections?: ProviderFamilyConnectionSelectionSettings;
}): Array<Extract<ModelProviderNavGroup["items"][number], { type: "codingPlan"; }>> {
    const hasAnyTeamPlan = hasEntitlementTeamPlan(codingPlanEntitlements) || subscribedTeamProducts.length > 0;
    return items.filter((item) => {
        if (!isStartPlanModelProviderId(item.presetId)) {
            return true;
        }
        const familySpec = resolveModelProviderFamilySpecByProviderId(item.presetId);
        if (!familySpec) {
            return false;
        }
        const codingItem = items.find((candidate) => candidate.presetId === familySpec.individualCodingPlanProviderId);
        const hasStartPlanEntitlement = item.status === "purchased";
        const isSelectedStartPlan = connectionSelections?.[familySpec.id]?.kind === "start-plan";
        const shouldPreserveUnresolvedSelection = isSelectedStartPlan && (item.status === "checking" || item.status === "unavailable");
        const loggedIn = item.accountEntitled === true ||
            codingItem?.accountEntitled === true ||
            isResolvedEntitlementStatus(item.status) ||
            isResolvedEntitlementStatus(codingItem?.status ?? "disconnected") ||
            hasAnyTeamPlan;
        if (!loggedIn) {
            return false;
        }
        return hasStartPlanEntitlement || shouldPreserveUnresolvedSelection;
    });
}
function resolveCodingPlanItemForFamily(items: Array<Extract<ModelProviderNavGroup["items"][number], { type: "codingPlan"; }>>, family: ProviderFamilyDomain): Extract<ModelProviderNavGroup["items"][number], { type: "codingPlan"; }> | undefined {
    const codingPlanProviderId = getModelProviderFamilySpec(family).individualCodingPlanProviderId;
    return items.find((item) => item.presetId === codingPlanProviderId);
}
function appendSubscribedTeamPlanItems({ items, codingPlanEntitlements, teamPlanSelections, showPurchasedTeamPlanFallback, subscribedTeamProducts, }: {
    items: Array<Extract<ModelProviderNavGroup["items"][number], { type: "codingPlan"; }>>;
    codingPlanEntitlements: Partial<Record<string, CodingPlanEntitlementState>>;
    teamPlanSelections?: Partial<Record<ProviderFamilyDomain, Extract<ProviderFamilyConnectionSelection, { kind: "team-coding-plan"; }>>>;
    showPurchasedTeamPlanFallback: boolean;
    subscribedTeamProducts: EnterpriseCodingPlanProductDisplay[];
}): ModelProviderNavGroup["items"] {
    const entitlementTeamItems: TeamPlanNavItem[] = MODEL_PROVIDER_FAMILY_SPECS.flatMap(({ id: family }) => {
        const codingPlanItem = resolveCodingPlanItemForFamily(items, family);
        if (!codingPlanItem) {
            return [];
        }
        return buildEntitlementTeamPlanItems(codingPlanItem, codingPlanEntitlements, family);
    });
    const fallbackTeamItems: TeamPlanNavItem[] = MODEL_PROVIDER_FAMILY_SPECS.flatMap(({ id: family }) => {
        const selection = teamPlanSelections?.[family];
        const codingPlanItem = resolveCodingPlanItemForFamily(items, family);
        return selection && codingPlanItem
            ? buildSelectedTeamPlanFallbackItems({ codingPlanItem, selection, showPurchasedTeamPlanFallback, family, })
            : [];
    });
    if (entitlementTeamItems.length === 0 &&
        fallbackTeamItems.length === 0 &&
        subscribedTeamProducts.length === 0) {
        return items;
    }
    const seenTeamKeys = new Set<string>();
    const productTeamItems: TeamPlanNavItem[] = subscribedTeamProducts.flatMap((product) => {
        const productFamily = resolveEnterpriseCodingPlanProductFamily(product);
        const codingPlanItemForProduct = resolveCodingPlanItemForFamily(items, productFamily);
        if (!codingPlanItemForProduct) {
            return [];
        }
        const projectContexts = product.teamProjects && product.teamProjects.length > 0
            ? product.teamProjects
            : [
                {
                    organizationId: product.organizationId ?? null,
                    organizationName: product.organizationName ?? null,
                    projectId: product.projectId ?? null,
                    projectName: product.projectName ?? null,
                    apiKeyStatus: product.apiKeyStatus,
                    apiKeyUnavailableReason: product.apiKeyUnavailableReason,
                    apiKeyUnavailableMessage: product.apiKeyUnavailableMessage,
                },
            ];
        return projectContexts.flatMap((projectContext) => {
            const organizationId = projectContext.organizationId?.trim() ?? "";
            const projectKey = projectContext.projectId?.trim() ?? "";
            if (!organizationId || !projectKey) {
                return [];
            }
            const teamKey = `${productFamily}:${product.productId}:${organizationId}:${projectKey}`;
            if (seenTeamKeys.has(teamKey)) {
                return [];
            }
            seenTeamKeys.add(teamKey);
            const teamPlanName = resolveTeamPlanDisplayName({
                ...product,
                organizationName: projectContext.organizationName ?? product.organizationName,
                projectName: projectContext.projectName ?? product.projectName,
            });
            if (!teamPlanName) {
                return [];
            }
            const teamProjectApiKeyUnavailable = projectContext.apiKeyStatus === "unavailable";
            const teamQuotaUnavailable = isTeamPlanQuotaUnavailable({
                codingPlanEntitlements,
                family: productFamily,
                organizationId,
                projectId: projectKey,
            });
            const teamPlanUnavailable = teamProjectApiKeyUnavailable || teamQuotaUnavailable;
            const availabilityReason = teamProjectApiKeyUnavailable
                ? ("credential-unavailable" as const)
                : teamQuotaUnavailable
                    ? ("not-allocated" as const)
                    : undefined;
            return [
                {
                    ...codingPlanItemForProduct,
                    key: createTeamPlanNavigationKey(productFamily, {
                        productId: product.productId,
                        organizationId,
                        projectId: projectKey,
                    }),
                    presetId: getModelProviderFamilySpec(productFamily).teamCodingPlanProviderId,
                    type: "teamPlan" as const,
                    label: `${codingPlanItemForProduct.providerName} - ${teamPlanName}`,
                    teamPlanName,
                    organizationId,
                    projectId: projectKey,
                    planLevel: teamPlanName,
                    inactivePlanTitle: teamPlanName,
                    currentProductId: product.productId,
                    purchaseUrl: getModelProviderFamilySpec(productFamily).teamCodingPlanManageUrl,
                    status: teamPlanUnavailable ? ("unavailable" as const) : ("purchased" as const),
                    statusLabelId: availabilityReason === "not-allocated"
                        ? "settings.modelProvider.codingPlan.status.teamUnavailable"
                        : undefined,
                    availabilityReason,
                    statusMessage: teamProjectApiKeyUnavailable
                        ? (projectContext.apiKeyUnavailableMessage?.trim() ?? null)
                        : null,
                    subscriptionBillingCycle: null,
                    subscriptionRenewTime: null,
                    subscriptionExpireTime: null,
                    statusActive: !teamPlanUnavailable,
                },
            ];
        });
    });
    const productTeamItemsByProjectKey = new Map(productTeamItems.map((item) => [resolveTeamPlanProjectKey(item), item] as const));
    const correctedEntitlementTeamItems = entitlementTeamItems.map((item) => productTeamItemsByProjectKey.get(resolveTeamPlanProjectKey(item)) ?? item);
    const correctedFallbackTeamItems = fallbackTeamItems.map((item) => productTeamItemsByProjectKey.get(resolveTeamPlanProjectKey(item)) ?? item);
    const correctedProjectKeys = new Set(correctedEntitlementTeamItems.map(resolveTeamPlanProjectKey));
    const correctedFallbackProjectKeys = new Set(correctedFallbackTeamItems.map(resolveTeamPlanProjectKey));
    const teamItems: ModelProviderNavGroup["items"] = [
        ...correctedEntitlementTeamItems,
        ...correctedFallbackTeamItems.filter((item) => !correctedProjectKeys.has(resolveTeamPlanProjectKey(item))),
        ...productTeamItems.filter((item) => !correctedProjectKeys.has(resolveTeamPlanProjectKey(item)) &&
            !correctedFallbackProjectKeys.has(resolveTeamPlanProjectKey(item))),
    ];
    if (teamItems.length === 0) {
        return items;
    }
    const firstTeamFamily = resolveModelProviderFamilySpecByProviderId((teamItems[0] as TeamPlanNavItem | undefined)?.presetId ?? "")?.id;
    const anchorCodingPlanItem = firstTeamFamily
        ? resolveCodingPlanItemForFamily(items, firstTeamFamily)
        : undefined;
    const codingPlanIndex = anchorCodingPlanItem
        ? items.findIndex((item) => item.key === anchorCodingPlanItem.key)
        : -1;
    if (codingPlanIndex < 0) {
        return [...items, ...teamItems];
    }
    return [ ...items.slice(0, codingPlanIndex + 1), ...teamItems, ...items.slice(codingPlanIndex + 1), ];
}
function resolveTeamPlanDisplayName(product: EnterpriseCodingPlanProductDisplay): string | null {
    return formatTeamPlanDisplayName(product);
}
function hasEntitlementTeamPlan(codingPlanEntitlements: Partial<Record<string, CodingPlanEntitlementState>>): boolean {
    return Object.values(codingPlanEntitlements).some((entitlement) => entitlement?.snapshot?.context?.scope === "team" &&
        Boolean(entitlement.snapshot.context.organizationId?.trim()) &&
        Boolean(entitlement.snapshot.context.projectId?.trim()));
}
function buildEntitlementTeamPlanItems(codingPlanItem: Extract<ModelProviderNavGroup["items"][number], { type: "codingPlan"; }>, codingPlanEntitlements: Partial<Record<string, CodingPlanEntitlementState>>, family: ProviderFamilyDomain): TeamPlanNavItem[] {
    const familySpec = getModelProviderFamilySpec(family);
    const codingPlanProviderId = familySpec.teamCodingPlanProviderId;
    const entitlement = codingPlanEntitlements[codingPlanProviderId];
    if (!entitlement) {
        return [];
    }
    const snapshot = entitlement.snapshot ?? null;
    if (snapshot?.context?.scope !== "team") {
        return [];
    }
    const organizationId = snapshot.context.organizationId?.trim() ?? "";
    const projectId = snapshot.context.projectId?.trim() ?? "";
    if (!organizationId || !projectId) {
        return [];
    }
    const currentSubscription = snapshot.subscription?.details[0] ?? null;
    const productId = snapshot.context.productId?.trim() ||
        currentSubscription?.productId?.trim() ||
        codingPlanItem.currentProductId?.trim() ||
        "current";
    const teamPlanName = snapshot.context.displayName?.trim() ||
        currentSubscription?.productName?.trim() ||
        codingPlanItem.planLevel?.trim() ||
        "Team";
    return [
        {
            ...codingPlanItem,
            key: createTeamPlanNavigationKey(family, { productId, organizationId, projectId, }),
            presetId: codingPlanProviderId,
            type: "teamPlan" as const,
            label: `${codingPlanItem.providerName} - ${teamPlanName}`,
            teamPlanName,
            organizationId,
            projectId,
            status: "purchased" as const,
            planLevel: teamPlanName,
            currentProductId: productId,
            purchaseUrl: familySpec.teamCodingPlanManageUrl,
            subscriptionBillingCycle: null,
            subscriptionRenewTime: null,
            subscriptionExpireTime: null,
            statusActive: true,
        },
    ];
}
function buildSelectedTeamPlanFallbackItems({ codingPlanItem, selection, showPurchasedTeamPlanFallback, family, }: {
    codingPlanItem: Extract<ModelProviderNavGroup["items"][number], { type: "codingPlan"; }>;
    selection: Extract<ProviderFamilyConnectionSelection, { kind: "team-coding-plan"; }>;
    showPurchasedTeamPlanFallback: boolean;
    family: ProviderFamilyDomain;
}): TeamPlanNavItem[] {
    if (!showPurchasedTeamPlanFallback) {
        return [];
    }
    const teamPlanName = codingPlanItem.planLevel?.trim() || "Team";
    const familySpec = getModelProviderFamilySpec(family);
    const teamProviderId = familySpec.teamCodingPlanProviderId;
    return [
        {
            ...codingPlanItem,
            key: createTeamPlanNavigationKey(family, {
                productId: selection.productId,
                organizationId: selection.organizationId,
                projectId: selection.projectId,
            }),
            presetId: teamProviderId,
            type: "teamPlan" as const,
            label: `${codingPlanItem.providerName} - ${teamPlanName}`,
            teamPlanName,
            organizationId: selection.organizationId,
            projectId: selection.projectId,
            status: "purchased" as const,
            planLevel: teamPlanName,
            currentProductId: selection.productId,
            purchaseUrl: familySpec.teamCodingPlanManageUrl,
            subscriptionBillingCycle: null,
            subscriptionRenewTime: null,
            subscriptionExpireTime: null,
            statusActive: true,
        },
    ];
}
function isTeamPlanQuotaUnavailable({ codingPlanEntitlements, family, organizationId, projectId, }: {
    codingPlanEntitlements: Partial<Record<string, CodingPlanEntitlementState>>;
    family: ProviderFamilyDomain;
    organizationId: string;
    projectId: string;
}): boolean {
    const codingPlanProviderId = getModelProviderFamilySpec(family).teamCodingPlanProviderId;
    const entitlement = codingPlanEntitlements[codingPlanProviderId];
    if (!entitlement || entitlement.loading || entitlement.error) {
        return false;
    }
    const snapshot = entitlement.snapshot ?? null;
    if (snapshot?.context?.scope !== "team") {
        return false;
    }
    if (snapshot.context.organizationId?.trim() !== organizationId ||
        snapshot.context.projectId?.trim() !== projectId) {
        return false;
    }
    return !snapshot.quota;
}
function resolveTeamPlanProjectKey(item: TeamPlanNavItem): string {
    const organizationId = item.organizationId?.trim() || "";
    const projectId = item.projectId?.trim() || "";
    if (organizationId && projectId) {
        return `${organizationId}:${projectId}`;
    }
    return item.key;
}
function isResolvedEntitlementStatus(status: CodingPlanStatus): boolean {
    return status !== "checking" && status !== "disconnected";
}
