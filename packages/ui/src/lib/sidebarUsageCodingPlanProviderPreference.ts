import { BUILTIN_MODEL_PROVIDER_IDS } from "@lcode/shared";
import { logger } from "@/logger.js";
export type SidebarUsageCodingPlanProviderId = typeof BUILTIN_MODEL_PROVIDER_IDS.zaiIndividualCodingPlan | typeof BUILTIN_MODEL_PROVIDER_IDS.zaiTeamCodingPlan | typeof BUILTIN_MODEL_PROVIDER_IDS.bigmodelIndividualCodingPlan | typeof BUILTIN_MODEL_PROVIDER_IDS.bigmodelTeamCodingPlan;
export type SidebarUsageCodingPlanSourceId = SidebarUsageCodingPlanProviderId | `team:${string}`;
const SIDEBAR_USAGE_CODING_PLAN_PROVIDER_STORAGE_KEY = "lcode:sidebar-usage-coding-plan-provider";
const SIDEBAR_USAGE_CODING_PLAN_PROVIDER_IDS: SidebarUsageCodingPlanProviderId[] = [
    BUILTIN_MODEL_PROVIDER_IDS.zaiIndividualCodingPlan,
    BUILTIN_MODEL_PROVIDER_IDS.zaiTeamCodingPlan,
    BUILTIN_MODEL_PROVIDER_IDS.bigmodelIndividualCodingPlan,
    BUILTIN_MODEL_PROVIDER_IDS.bigmodelTeamCodingPlan,
];
function isSidebarUsageCodingPlanProviderId(providerId: string | null | undefined): providerId is SidebarUsageCodingPlanProviderId {
    return SIDEBAR_USAGE_CODING_PLAN_PROVIDER_IDS.includes(providerId as SidebarUsageCodingPlanProviderId);
}
function isSidebarUsageCodingPlanSourceId(sourceId: string | null | undefined): sourceId is SidebarUsageCodingPlanSourceId {
    return isSidebarUsageCodingPlanProviderId(sourceId) || sourceId?.startsWith("team:") === true;
}
function getLocalStorage(): Storage | null {
    if (typeof window === "undefined") {
        return null;
    }
    try {
        return window.localStorage;
    }
    catch (error) {
        logger.warn("[sidebarUsageCodingPlanProviderPreference] localStorage \u4E0D\u53EF\u7528", { error: error instanceof Error ? error.message : String(error), });
        return null;
    }
}
export function readSidebarUsageCodingPlanSourcePreference(): SidebarUsageCodingPlanSourceId | undefined {
    const storage = getLocalStorage();
    if (!storage) {
        return undefined;
    }
    try {
        const value = storage.getItem(SIDEBAR_USAGE_CODING_PLAN_PROVIDER_STORAGE_KEY);
        return isSidebarUsageCodingPlanSourceId(value) ? value : undefined;
    }
    catch (error) {
        logger.warn("[sidebarUsageCodingPlanProviderPreference] \u8BFB\u53D6\u504F\u597D\u5931\u8D25", { error: error instanceof Error ? error.message : String(error), });
        return undefined;
    }
}
export function writeSidebarUsageCodingPlanProviderPreference(providerId: SidebarUsageCodingPlanSourceId): void {
    const storage = getLocalStorage();
    if (!storage) {
        return;
    }
    try {
        storage.setItem(SIDEBAR_USAGE_CODING_PLAN_PROVIDER_STORAGE_KEY, providerId);
    }
    catch (error) {
        logger.warn("[sidebarUsageCodingPlanProviderPreference] \u5199\u5165\u504F\u597D\u5931\u8D25", { error: error instanceof Error ? error.message : String(error), });
    }
}
