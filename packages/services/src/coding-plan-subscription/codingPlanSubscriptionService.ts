import type { ApiClient } from "@lcode/shared";
import type { ICredentialService } from "../credential/credential.js";
import type { ICodingPlanSubscriptionService } from "./codingPlanSubscription.js";
import { BigModelCodingPlanSubscriptionProvider } from "./bigmodelCodingPlanSubscriptionProvider.js";
import type { ModelSelectionView } from "@lcode/provider";
import { ZaiCodingPlanSubscriptionProvider } from "./zaiCodingPlanSubscriptionProvider.js";
interface CodingPlanSubscriptionServiceDependencies {
    apiClient: ApiClient;
    credentialService: Pick<ICredentialService, "load">;
    resolveOffPeakModelSelectionView?: () => Promise<ModelSelectionView>;
}
export function createCodingPlanSubscriptionService(dependencies: CodingPlanSubscriptionServiceDependencies): ICodingPlanSubscriptionService {
    const bigmodelProvider = new BigModelCodingPlanSubscriptionProvider(dependencies);
    const zaiProvider = new ZaiCodingPlanSubscriptionProvider(dependencies);
    const resolveEnterprisePricingProvider = (family?: "bigmodel" | "zai"): BigModelCodingPlanSubscriptionProvider => (family === "zai" ? zaiProvider : bigmodelProvider);
    return {
        batchPreview: (request) => bigmodelProvider.batchPreview(request),
        getStaticProducts: () => bigmodelProvider.getStaticProducts(),
        getStaticTeamProducts: () => bigmodelProvider.getStaticTeamProducts(),
        getStartPlanPreview: () => bigmodelProvider.getStartPlanPreview(),
        getOffPeakClientConfig: (options) => bigmodelProvider.getOffPeakClientConfig(options),
        getDynamicWorkflowClientConfig: (options) => bigmodelProvider.getDynamicWorkflowClientConfig(options),
        getModelContextBudgetStrategy: () => bigmodelProvider.getModelContextBudgetStrategy(),
        getForceUpdateConfig: () => bigmodelProvider.getForceUpdateConfig(),
        productInfo: (request) => bigmodelProvider.productInfo(request),
        preview: (request) => bigmodelProvider.preview(request),
        createSign: (request) => bigmodelProvider.createSign(request),
        updateSign: (request) => bigmodelProvider.updateSign(request),
        checkPayment: (request) => bigmodelProvider.checkPayment(request),
        checkPendingOrders: (request) => bigmodelProvider.checkPendingOrders(request),
        queryStripeCards: (request) => bigmodelProvider.queryStripeCards(request),
        bindStripeCard: (request) => bigmodelProvider.bindStripeCard(request),
        unbindStripeCard: (request) => bigmodelProvider.unbindStripeCard(request),
        payStripe: (request) => bigmodelProvider.payStripe(request),
        checkPaypalSupport: (request) => bigmodelProvider.checkPaypalSupport(request),
        createPaypalSetupToken: (request) => bigmodelProvider.createPaypalSetupToken(request),
        subscribePaypal: (request) => bigmodelProvider.subscribePaypal(request),
        getEnterprisePricing: (request) => resolveEnterprisePricingProvider(request?.family).getEnterprisePricing(request),
        getEnterpriseBalance: () => bigmodelProvider.getEnterpriseBalance(),
        calculateEnterpriseOrder: (request) => bigmodelProvider.calculateEnterpriseOrder(request),
        createEnterpriseOrder: (request) => bigmodelProvider.createEnterpriseOrder(request),
        getEnterprisePendingOrders: () => bigmodelProvider.getEnterprisePendingOrders(),
        cancelEnterpriseOrder: (request) => bigmodelProvider.cancelEnterpriseOrder(request),
        continueEnterpriseOrderPayment: (request) => bigmodelProvider.continueEnterpriseOrderPayment(request),
        checkEnterpriseOrderStatus: (request) => bigmodelProvider.checkEnterpriseOrderStatus(request),
    };
}
