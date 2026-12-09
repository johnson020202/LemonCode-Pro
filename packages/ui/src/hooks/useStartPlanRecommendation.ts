import { useProviderSettingsView } from "@/hooks/useProviderSettingsView.js";
import { buildStartPlanEntitlementOptions } from "@/lib/startPlanEntitlementOptions.js";
import { useCallback } from "react";
import type { ModelSelectionView } from "@lcode/provider";
import { TID_START_PLAN_RECOMMENDATION_DIALOG, isStartPlanModelProviderId, type ModelSelection } from "@lcode/shared";
import { useOptionalBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { useUsageEntitlementWithService } from "@/hooks/useUsageEntitlement.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { useConfirmDialogStore } from "@/store/confirmDialogStore.js";
import { resolveStartPlanRecommendation } from "@/lib/startPlanRecommendation.js";
import { toast } from "@/components/ui/toast.js";
import { logger } from "@/logger.js";
export function useStartPlanRecommendation(view: ModelSelectionView | null | undefined, surface?: "subagent") {
    const services = useOptionalBaseWorkspaceServices();
    const { intl } = useLCodeIntl();
    const requestChoice = useConfirmDialogStore((state) => state.requestChoice);
    const start = view?.providers.find((provider) => isStartPlanModelProviderId(provider.providerId));
    const settings = useProviderSettingsView();
    const entitlement = useUsageEntitlementWithService(services?.usageStatsService, {
        ...buildStartPlanEntitlementOptions(settings.state.status === "ready" ? settings.state.view : null, start?.providerId ?? ""),
        refreshOnMount: true,
        mountRefreshReason: "access",
    });
    return useCallback(async (selection: ModelSelection): Promise<ModelSelection | null> => {
        void entitlement.refresh({ silent: true, reason: "access" });
        const candidate = entitlement.error
            ? null
            : resolveStartPlanRecommendation(selection, view, entitlement.snapshot);
        if (!candidate || !services)
            return selection;
        try {
            if ((await services.settingService.get()).startPlanRecommendationDismissed)
                return selection;
        }
        catch (error) {
            logger.warn("[StartRecommendation] \u65E0\u6CD5\u8BFB\u53D6\u63A8\u8350\u504F\u597D\uFF0C\u7EE7\u7EED\u539F\u9009\u62E9", { error });
            return selection;
        }
        let dismissed = false;
        const choice = await requestChoice({
            testId: TID_START_PLAN_RECOMMENDATION_DIALOG,
            title: intl.formatMessage({ id: "startPlan.recommendation.title" }),
            description: intl.formatMessage({
                id: surface === "subagent"
                    ? "startPlan.recommendation.subagentDescription"
                    : "startPlan.recommendation.description",
            }, { model: selection.modelId }),
            confirmLabel: intl.formatMessage({ id: "startPlan.recommendation.switch" }),
            cancelLabel: intl.formatMessage({ id: "startPlan.recommendation.decline" }),
            showCloseButton: true,
            showKeyboardHints: false,
            checkbox: {
                label: intl.formatMessage({ id: "startPlan.recommendation.dismiss" }),
                onCheckedChange: (checked) => {
                    dismissed = checked;
                },
            },
        });
        if (choice === "dismiss")
            return null;
        if (dismissed) {
            try {
                await services.settingService.update({ startPlanRecommendationDismissed: true });
            }
            catch (error) {
                logger.warn("[StartRecommendation] \u4FDD\u5B58\u63A8\u8350\u504F\u597D\u5931\u8D25", { error });
                toast(intl.formatMessage({ id: "startPlan.recommendation.preferenceSaveFailed" }));
            }
        }
        return choice === "confirm" ? candidate : selection;
    }, [
        entitlement.error,
        entitlement.snapshot,
        entitlement.refresh,
        intl,
        requestChoice,
        services,
        surface,
        view,
    ]);
}
