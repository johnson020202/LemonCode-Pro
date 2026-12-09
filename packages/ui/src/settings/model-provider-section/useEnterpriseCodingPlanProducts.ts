import { useCallback, useEffect, useMemo, useState } from "react";
import { getModelProviderFamilySpec, type CodingPlanStaticTeamProduct, type EnterpriseCodingPlanPricingResponse, type ProviderFamilyDomain } from "@lcode/shared";
import { useOptionalServices } from "@/hooks/useServices.js";
import { isRemoteWorkspaceDisconnectedError } from "@/lib/remoteWorkspaceServiceError.js";
import { logger } from "@/logger.js";
import { resolveEnterpriseCodingPlanProductList, type EnterpriseCodingPlanProductDisplay } from "@/settings/model-provider-section/enterpriseCodingPlanProducts.js";
import { normalizeErrorMessage } from "@/settings/model-provider-section/useCodingPlanProducts.js";
interface EnterpriseCodingPlanProductsState { snapshot: EnterpriseCodingPlanProductsSnapshot | null; loading: boolean; error: string | null; }
interface EnterpriseCodingPlanProductsSnapshot {
    productList: EnterpriseCodingPlanProductDisplay[];
    raw: EnterpriseCodingPlanPricingResponse;
    authenticated: boolean;
    staticProductIds?: string[];
}
function shouldRetainEnterprisePricingSnapshotForRefresh(snapshot: EnterpriseCodingPlanProductsSnapshot | null, authenticated: boolean): boolean {
    return snapshot?.authenticated === authenticated;
}
function resolveEnterprisePricingFailureSnapshot({ currentSnapshot, authenticated, staticProducts, family = "bigmodel", }: {
    currentSnapshot: EnterpriseCodingPlanProductsSnapshot | null;
    authenticated: boolean;
    staticProducts: CodingPlanStaticTeamProduct[] | undefined;
    family?: ProviderFamilyDomain;
}): EnterpriseCodingPlanProductsSnapshot | null {
    if (shouldRetainEnterprisePricingSnapshotForRefresh(currentSnapshot, authenticated)) {
        return currentSnapshot;
    }
    if (!Array.isArray(staticProducts)) {
        return null;
    }
    const raw: EnterpriseCodingPlanPricingResponse = { productList: [] };
    return {
        raw,
        productList: tagEnterpriseProductsFamily(resolveEnterpriseCodingPlanProductList(staticProducts, raw.productList), family),
        authenticated,
    };
}
function tagEnterpriseProductsFamily(products: EnterpriseCodingPlanProductDisplay[], family: ProviderFamilyDomain): EnterpriseCodingPlanProductDisplay[] {
    return products.map((product) => ({ ...product, family }));
}
export function useEnterpriseCodingPlanProducts({ enabled, authenticated, family = "bigmodel", staticOnly = false, }: { enabled: boolean; staticOnly?: boolean; authenticated: boolean; family?: ProviderFamilyDomain; }) {
    const services = useOptionalServices();
    const service = services?.codingPlanSubscriptionService;
    const codingPlanProviderId = getModelProviderFamilySpec(family).individualCodingPlanProviderId;
    const [state, setState] = useState<EnterpriseCodingPlanProductsState>({ snapshot: null, loading: enabled, error: null, });
    const refresh = useCallback(async (_options?: { force?: boolean; }) => {
        if (!enabled) {
            setState((current) => ({ snapshot: current.snapshot, loading: false, error: null, }));
            return;
        }
        if (!service) {
            setState({ snapshot: null, loading: false, error: "service_unavailable", });
            return;
        }
        setState((current) => ({
            snapshot: shouldRetainEnterprisePricingSnapshotForRefresh(current.snapshot, authenticated)
                ? current.snapshot
                : null,
            loading: true,
            error: null,
        }));
        try {
            const [staticResult, pricingResult] = await Promise.allSettled([
                service.getStaticTeamProducts(),
                staticOnly
                    ? Promise.resolve<EnterpriseCodingPlanPricingResponse>({ productList: [] })
                    : service.getEnterprisePricing({ authenticated, family }),
            ]);
            const staticProducts = staticResult.status === "fulfilled"
                ? Object.prototype.hasOwnProperty.call(staticResult.value, codingPlanProviderId)
                    ? staticResult.value[codingPlanProviderId]
                    : undefined
                : undefined;
            const raw: EnterpriseCodingPlanPricingResponse = pricingResult.status === "fulfilled" ? pricingResult.value : { productList: [] };
            const pricingError = pricingResult.status === "rejected" ? pricingResult.reason : null;
            if (pricingError) {
                const message = normalizeErrorMessage(pricingError);
                setState((current) => ({
                    snapshot: resolveEnterprisePricingFailureSnapshot({
                        currentSnapshot: current.snapshot,
                        authenticated,
                        staticProducts,
                        family,
                    }),
                    loading: false,
                    error: message,
                }));
                if (!isRemoteWorkspaceDisconnectedError(pricingError)) {
                    logger.warn("[useEnterpriseCodingPlanProducts] \u8BFB\u53D6\u4F01\u4E1A\u5B9E\u65F6\u5B9A\u4EF7\u5931\u8D25", { authenticated, error: message, });
                }
                return;
            }
            setState({
                snapshot: {
                    raw,
                    staticProductIds: staticProducts?.map((product) => product.productId) ?? [],
                    productList: tagEnterpriseProductsFamily(resolveEnterpriseCodingPlanProductList(staticProducts, raw.productList), family),
                    authenticated,
                },
                loading: false,
                error: pricingError ? normalizeErrorMessage(pricingError) : null,
            });
            if (staticResult.status === "rejected" &&
                !isRemoteWorkspaceDisconnectedError(staticResult.reason)) {
                logger.warn("[useEnterpriseCodingPlanProducts] \u8BFB\u53D6\u56E2\u961F\u9759\u6001\u914D\u7F6E\u5931\u8D25\uFF0C\u56DE\u9000\u5B9E\u65F6 pricing", { authenticated, error: normalizeErrorMessage(staticResult.reason), });
            }
        }
        catch (error) {
            const message = normalizeErrorMessage(error);
            if (!isRemoteWorkspaceDisconnectedError(error)) {
                logger.warn("[useEnterpriseCodingPlanProducts] \u8BFB\u53D6\u4F01\u4E1A Coding Plan \u5957\u9910\u5931\u8D25", { authenticated, error: message, });
            }
            setState((current) => ({
                snapshot: shouldRetainEnterprisePricingSnapshotForRefresh(current.snapshot, authenticated)
                    ? current.snapshot
                    : null,
                loading: false,
                error: message,
            }));
        }
    }, [authenticated, codingPlanProviderId, enabled, family, service, staticOnly]);
    useEffect(() => {
        void refresh();
    }, [refresh]);
    return useMemo(() => ({ ...state, refresh, }), [refresh, state]);
}
