import type { ConfirmDialogRequest } from "@/store/confirmDialogStore.js";
import type { ProviderSettingsFormProvider } from "@/lib/providerSettingsFormTypes.js";
import { getProviderFormLabel } from "@/lib/providerSettingsFormTypes.js";
import type { IntlInstance } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";
export async function confirmAndDeleteModelProvider({ provider, confirmDialog, intl, deleteProvider, }: {
    provider: ProviderSettingsFormProvider;
    confirmDialog: (payload: ConfirmDialogRequest) => Promise<boolean>;
    intl: IntlInstance;
    deleteProvider: (providerId: string) => Promise<void>;
}) {
    if (provider.config.group === "zai-family" || provider.config.group === "bigmodel-family") {
        return;
    }
    logger.info("[ModelProviderSection] \u8BF7\u6C42\u5220\u9664\u81EA\u5B9A\u4E49\u6A21\u578B\u4F9B\u5E94\u5546", { providerId: provider.providerId, providerName: getProviderFormLabel(provider), });
    const confirmed = await confirmDialog({
        title: intl.formatMessage({ id: "settings.modelProvider.deleteConfirmTitle" }, { name: getProviderFormLabel(provider) }),
        description: intl.formatMessage({ id: "settings.modelProvider.deleteConfirmDescription", }),
        confirmLabel: intl.formatMessage({ id: "settings.modelProvider.deleteConfirmAction", }),
        cancelLabel: intl.formatMessage({ id: "common.cancel" }),
    });
    if (!confirmed) {
        logger.info("[ModelProviderSection] \u7528\u6237\u53D6\u6D88\u5220\u9664\u81EA\u5B9A\u4E49\u6A21\u578B\u4F9B\u5E94\u5546", { providerId: provider.providerId, providerName: getProviderFormLabel(provider), });
        return;
    }
    try {
        await deleteProvider(provider.providerId);
    }
    catch (error) {
        logger.error("[ModelProviderSection] \u5220\u9664\u6A21\u578B\u4F9B\u5E94\u5546\u5931\u8D25", error);
    }
}
export async function refreshModelProviderSection({ refresh, refreshTeamPlanProducts, }: { refresh: () => Promise<void>; refreshTeamPlanProducts?: () => Promise<void>; }) {
    await Promise.all([refresh(), refreshTeamPlanProducts?.()]);
}
export async function refreshProviderPanelAfterAuthChange({ refreshModelProviders, refreshCodingPlanEntitlements, refreshTeamPlanProducts, refreshCodingPlanProducts, refreshPurchaseTokenState, refreshPlanSnapshots = true, }: {
    refreshModelProviders: () => Promise<void>;
    refreshCodingPlanEntitlements: () => Promise<void>;
    refreshTeamPlanProducts: (options?: { force?: boolean; }) => Promise<void>;
    refreshCodingPlanProducts: () => void;
    refreshPurchaseTokenState: () => Promise<unknown>;
    refreshPlanSnapshots?: boolean;
}): Promise<void> {
    await refreshPurchaseTokenState();
    if (refreshPlanSnapshots) {
        await Promise.all([ refreshModelProviders(), refreshCodingPlanEntitlements(), refreshTeamPlanProducts({ force: true }), ]);
    }
    else {
        await refreshModelProviders();
    }
    refreshCodingPlanProducts();
}
