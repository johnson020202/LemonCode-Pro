import { BUILTIN_MODEL_PROVIDER_IDS } from "@lcode/shared";
import type { CodingPlanProviderId } from "@/settings/model-provider-section/constants.js";
export type CodingPlanLoginOptions = { forceOAuth?: boolean; };
export function resolveCodingPlanUpgradeProductsProviderId(providerId: CodingPlanProviderId): CodingPlanProviderId {
    if (providerId === BUILTIN_MODEL_PROVIDER_IDS.zaiStartPlan) {
        return BUILTIN_MODEL_PROVIDER_IDS.zaiIndividualCodingPlan;
    }
    return providerId === BUILTIN_MODEL_PROVIDER_IDS.bigmodelStartPlan
        ? BUILTIN_MODEL_PROVIDER_IDS.bigmodelIndividualCodingPlan
        : providerId;
}
