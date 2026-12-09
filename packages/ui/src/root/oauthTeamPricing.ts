import type { IServiceAccessor } from "@lcode/services";
import type { EnterpriseCodingPlanPricingProduct, ProviderFamilyDomain } from "@lcode/shared";
import { logger } from "@/logger.js";
type EnterprisePricingProductsResult = { status: "success"; productList: EnterpriseCodingPlanPricingProduct[]; } | { status: "error"; };
export async function getEnterprisePricingProducts(services: IServiceAccessor, domain: ProviderFamilyDomain): Promise<EnterprisePricingProductsResult> {
    try {
        const pricing = await services.codingPlanSubscriptionService.getEnterprisePricing({ authenticated: true, family: domain, });
        return { status: "success", productList: pricing.productList };
    }
    catch (error) {
        logger.warn("[Root] \u5237\u65B0\u767B\u5F55\u540E\u56E2\u961F\u5957\u9910\u5931\u8D25", { domain, error });
        return { status: "error" };
    }
}
export async function getEnterprisePricingProductsOrEmpty(services: IServiceAccessor, domain: ProviderFamilyDomain): Promise<EnterpriseCodingPlanPricingProduct[]> {
    const pricing = await getEnterprisePricingProducts(services, domain);
    return pricing.status === "success" ? pricing.productList : [];
}
