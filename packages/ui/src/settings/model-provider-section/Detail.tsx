import type { ProviderApiKeyProbeRunOptions } from "@/hooks/providerApiKeyProbe.js";
import { BIGMODEL_PROVIDER_ID, ZAI_PROVIDER_ID, type BuiltinModelProviderId, type ProviderFamilyConnectionSelectionSettings, isStartPlanModelProviderId, isIndividualCodingPlanModelProviderId, resolveModelProviderFamilySpecByProviderId, type OAuthProviderId } from "@lcode/shared";
import { getProviderFormApiKeyManagementUrl, type ProviderSettingsFormProvider } from "@/lib/providerSettingsFormTypes.js";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { type CodingPlanStatus, type ModelProviderNavItem } from "./constants.js";
import { InlineEditableProviderCard } from "./InlineEditableProviderCard.js";
import { ModelProviderLoadingCard, PresetProviderPlaceholderCard, CodingPlanStatusPanel } from "./StatusCards.js";
import { type CodingPlanLoginOptions } from "./codingPlanPricingCards.js";
import { resolveCodingPlanStatusPanelViewState } from "./codingPlanStatusPanelViewState.js";
import { ProviderFamilyDetailShell, ProviderFamilyHeader, ProviderFamilyPlanModeSwitch } from "./ProviderFamilyModeHeader.js";
import { useUsageEntitlement } from "@/hooks/useUsageEntitlement.js";
import { useProviderSettingsView } from "@/hooks/useProviderSettingsView.js";
import type { TestProviderModelConnectivity } from "@/hooks/useModelProviders.js";
import type { ProviderApiKeyProbeResult, ProviderSettingsView } from "@lcode/services";
import type { SavePersonalModelDraftInput } from "@lcode/provider";
import { resolveAccountProviderInspectionAccess } from "@/lib/accountProviderAccess.js";
import { projectProviderSettingsViewToFormProviders } from "@/lib/providerSettingsFormProjection.js";
function isPlanNavItem(item: ModelProviderNavItem | null): item is Extract<ModelProviderNavItem, { type: "codingPlan" | "teamPlan"; }> {
    return item?.type === "codingPlan" || item?.type === "teamPlan";
}
function hasTeamPlanContext(item: ModelProviderNavItem | null): item is Extract<ModelProviderNavItem, { type: "teamPlan"; }> & { organizationId: string; projectId: string; } {
    return (item?.type === "teamPlan" &&
        (item.organizationId?.trim().length ?? 0) > 0 &&
        (item.projectId?.trim().length ?? 0) > 0);
}
function resolveTeamScopedPlanNavItem(item: Extract<ModelProviderNavItem, { type: "codingPlan" | "teamPlan"; }>, entitlement: ReturnType<typeof useUsageEntitlement>): Extract<ModelProviderNavItem, { type: "codingPlan" | "teamPlan"; }> {
    if (item.type !== "teamPlan" || !hasTeamPlanContext(item)) {
        return item;
    }
    if (item.availabilityReason === "credential-unavailable" &&
        entitlement.snapshot?.unavailableReason !== "no_plan") {
        return {
            ...item,
            status: "unavailable" as const,
            statusLabelId: undefined,
            statusActive: false,
            quotaLimits: [],
        };
    }
    const snapshot = entitlement.snapshot;
    if (!snapshot) {
        if (entitlement.loading) {
            return {
                ...item,
                status: "checking" as const,
                statusLabelId: undefined,
                availabilityReason: undefined,
                statusActive: false,
                quotaLimits: [],
            };
        }
        if (entitlement.error) {
            return {
                ...item,
                status: "unavailable" as const,
                statusLabelId: undefined,
                availabilityReason: undefined,
                statusActive: false,
                quotaLimits: [],
            };
        }
        return item;
    }
    if (entitlement.loading && !snapshot.subscription) {
        return {
            ...item,
            status: "checking" as const,
            statusLabelId: undefined,
            availabilityReason: undefined,
            statusActive: false,
            quotaLimits: [],
        };
    }
    if (entitlement.error && !snapshot.subscription) {
        return {
            ...item,
            status: "unavailable" as const,
            statusLabelId: undefined,
            availabilityReason: undefined,
            statusActive: false,
            quotaLimits: [],
        };
    }
    const hasTeamSubscription = Boolean(snapshot.subscription?.details.length);
    const noPlan = snapshot.unavailableReason === "no_plan";
    const expired = noPlan && snapshot.teamPlanUnavailableReason === "expired";
    return {
        ...item,
        status: hasTeamSubscription ? ("purchased" as const) : ("unavailable" as const),
        planLevel: item.teamPlanName?.trim() || item.planLevel,
        currentProductId: item.currentProductId,
        subscriptionBillingCycle: null,
        subscriptionRenewTime: null,
        subscriptionExpireTime: null,
        subscriptionDetails: [],
        quotaLimits: snapshot.quota?.limits ?? [],
        statusLabelId: !hasTeamSubscription && noPlan
            ? expired
                ? "settings.modelProvider.codingPlan.status.teamExpired"
                : "settings.modelProvider.codingPlan.status.teamUnavailable"
            : undefined,
        statusMessage: noPlan ? undefined : item.statusMessage,
        availabilityReason: !hasTeamSubscription && noPlan ? (expired ? "expired" : "not-allocated") : undefined,
        statusActive: hasTeamSubscription,
    };
}
function resolveTeamPlanInspectionAccess(item: Extract<ModelProviderNavItem, { type: "teamPlan"; }>) {
    const family = resolveModelProviderFamilySpecByProviderId(item.presetId)?.id;
    const productId = item.currentProductId?.trim();
    const organizationId = item.organizationId?.trim();
    const projectId = item.projectId?.trim();
    if (!family || !productId || !organizationId || !projectId)
        return undefined;
    return {
        type: "zhipu-account" as const,
        family,
        planKind: "team-coding-plan" as const,
        productId,
        organizationId,
        projectId,
    };
}
function resolvePlanSettingsProvider({ view, providerId, fallback, }: { view: ProviderSettingsView | null | undefined; providerId: string; fallback: ProviderSettingsFormProvider | null; }): ProviderSettingsFormProvider | null {
    if (view) {
        return (projectProviderSettingsViewToFormProviders(view).find((provider) => provider.providerId === providerId) ?? null);
    }
    return fallback?.providerId === providerId ? fallback : null;
}
export function ModelProviderSectionDetail({ selectedNavItem, navigationItems = selectedNavItem ? [selectedNavItem] : [], connectionSettingsFailed = false, connectionSelections, startPlanSubscriptionCount = 0, presetLoading, codingPlanAuthError, presetSubscriptionProviderId, codingPlanStatusSyncProviderId, codingPlanDisconnectProviderId, onSave, onAddPersonalModel, onSavePersonalModelDraft, onSetPersonalModelEnabled, onDeletePersonalModel, onDelete, onReorderProviderModels, onTestModel, onListRemoteModels, onProbeApiKeys, onCodingPlanLogin, onRetryCodingPlan, onCodingPlanDisconnect, onOpenApiKeyUrl, onOpenBigModelRegistration, onCodingPlanPurchaseComplete, onSelectNavItem, onAddProvider, providerSettingsView: providerSettingsViewOverride, }: {
    selectedNavItem: ModelProviderNavItem | null;
    navigationItems?: ModelProviderNavItem[];
    connectionSettingsFailed?: boolean;
    connectionSelections?: ProviderFamilyConnectionSelectionSettings;
    startPlanSubscriptionCount?: number;
    presetLoading: boolean;
    onAddProvider?: () => void;
    codingPlanAuthError?: string | null;
    presetSubscriptionProviderId: BuiltinModelProviderId | null;
    codingPlanStatusSyncProviderId: BuiltinModelProviderId | null;
    codingPlanDisconnectProviderId: BuiltinModelProviderId | null;
    onSave: (config: ProviderSettingsFormProvider) => void | Promise<void>;
    onAddPersonalModel?: (providerId: string, modelId: string, config: ProviderSettingsFormProvider["models"][number]["personalConfig"], useRecommendedConfig?: boolean) => Promise<unknown>;
    onSavePersonalModelDraft?: (input: SavePersonalModelDraftInput) => Promise<unknown>;
    onSetPersonalModelEnabled?: (providerId: string, modelId: string, enabled: boolean) => Promise<unknown>;
    onDeletePersonalModel?: (providerId: string, modelId: string) => Promise<unknown>;
    onDelete: (provider: ProviderSettingsFormProvider) => Promise<void>;
    onReorderProviderModels?: (providerId: string, modelIds: string[]) => Promise<void>;
    onTestModel: TestProviderModelConnectivity;
    onListRemoteModels?: (providerId: string) => Promise<readonly string[]>;
    onProbeApiKeys?: (providerId: string, keyIds: readonly string[], options?: ProviderApiKeyProbeRunOptions) => Promise<readonly ProviderApiKeyProbeResult[]>;
    onRetryCodingPlan?: () => void | Promise<void>;
    onCodingPlanLogin: (presetId: BuiltinModelProviderId, providerId: OAuthProviderId, providerName: string, status: CodingPlanStatus, options?: CodingPlanLoginOptions) => number | void;
    onCodingPlanDisconnect: (presetId: BuiltinModelProviderId, providerId: OAuthProviderId, providerName: string) => void;
    onOpenApiKeyUrl: (url: string) => void;
    onOpenBigModelRegistration: () => void;
    onCodingPlanPurchaseComplete: () => void | Promise<void>;
    onSelectNavItem?: (item: ModelProviderNavItem) => void;
    providerSettingsView?: ProviderSettingsView | null;
}) {
    const { intl } = useLCodeIntl();
    const loadingLabel = intl.formatMessage({ id: "common.loading" });
    useState<BuiltinModelProviderId | null>(null);
    const rootProviderSettingsRead = useProviderSettingsView();
    const rootProviderSettingsView = rootProviderSettingsRead.state.status === "ready" ? rootProviderSettingsRead.state.view : null;
    const providerSettingsView = providerSettingsViewOverride ?? rootProviderSettingsView;
    const modelEditingProps = {
        onAddPersonalModel,
        onSavePersonalModelDraft,
        onSetPersonalModelEnabled,
        onDeletePersonalModel,
        onListRemoteModels,
        onProbeApiKeys,
        settingsRevision: providerSettingsView?.revision,
    };
    const selectedPlanAccess = useMemo(() => {
        if (!isPlanNavItem(selectedNavItem))
            return undefined;
        if (selectedNavItem.type === "teamPlan")
            return resolveTeamPlanInspectionAccess(selectedNavItem);
        const access = resolveAccountProviderInspectionAccess(providerSettingsView, selectedNavItem.presetId);
        if (!access ||
            (access.access.mode !== "start-plan" && access.access.mode !== "individual-coding-plan"))
            return undefined;
        return { type: "zhipu-account" as const, family: access.access.accountType, planKind: access.access.mode, };
    }, [providerSettingsView, selectedNavItem]);
    const selectedTeamPlanContext = useMemo(() => hasTeamPlanContext(selectedNavItem)
        ? { organizationId: selectedNavItem.organizationId.trim(), projectId: selectedNavItem.projectId.trim(), }
        : null, [selectedNavItem]);
    const selectedTeamPlanEntitlement = useUsageEntitlement({
        enabled: Boolean(selectedTeamPlanContext),
        includeSubscription: true,
        preferredProviderId: selectedNavItem?.type === "teamPlan" ? selectedNavItem.presetId : undefined,
        accountAccess: selectedPlanAccess,
        allowDisabledPreferredProvider: selectedNavItem?.type === "teamPlan",
        requirePreferredProvider: true,
        allowEnvApiKey: false,
        cacheKey: selectedNavItem?.key ?? undefined,
        refreshOnMount: false,
    });
    useEffect(() => {
        if (!selectedTeamPlanContext) {
            return;
        }
        void selectedTeamPlanEntitlement.refresh({ silent: true, reason: "access", });
    }, [selectedTeamPlanContext, selectedTeamPlanEntitlement.refresh]);
    const effectiveSelectedPlanNavItem = isPlanNavItem(selectedNavItem)
        ? resolveTeamScopedPlanNavItem(selectedNavItem, selectedTeamPlanEntitlement)
        : null;
    const planModeSwitch = (<ProviderFamilyPlanModeSwitch selectedNavItem={selectedNavItem} navigationItems={navigationItems} connectionSettingsFailed={connectionSettingsFailed} connectionSelections={connectionSelections} startPlanSubscriptionCount={startPlanSubscriptionCount} onSelectNavItem={onSelectNavItem}/>);
    if (!selectedNavItem) {
        if (presetLoading) {
            return <ModelProviderLoadingCard loadingLabel={loadingLabel}/>;
        }
        return (<div className="flex min-h-64 flex-col items-center justify-center gap-3 text-ui-base">
        <p className="font-medium text-foreground">
          {intl.formatMessage({ id: "settings.modelProvider.emptyTitle" })}
        </p>
        <p className="text-foreground-subtle">
          {intl.formatMessage({ id: "settings.modelProvider.emptyDescription" })}
        </p>
        {onAddProvider ? (<Button type="button" variant="outline" onClick={onAddProvider}>
            {intl.formatMessage({ id: "settings.modelProvider.addProviderAction" })}
          </Button>) : null}
      </div>);
    }
    if (selectedNavItem.type === "preset") {
        if (!selectedNavItem.provider) {
            if (presetLoading) {
                return <ModelProviderLoadingCard loadingLabel={loadingLabel}/>;
            }
            return <PresetProviderPlaceholderCard displayName={selectedNavItem.displayName}/>;
        }
        const presetProvider = selectedNavItem.provider;
        const familySpec = resolveModelProviderFamilySpecByProviderId(selectedNavItem.presetId);
        const presetFamilyHeader = (<ProviderFamilyHeader selectedNavItem={selectedNavItem} trailingAction={familySpec ? planModeSwitch : undefined}/>);
        return (<ProviderFamilyDetailShell header={presetFamilyHeader}>
        <InlineEditableProviderCard provider={presetProvider} onSave={onSave} {...modelEditingProps} onReorderModelIds={onReorderProviderModels
                ? (modelIds) => onReorderProviderModels(presetProvider.providerId, modelIds)
                : undefined} onTestModel={onTestModel} readOnlyEndpoints nameEditable={false} headerVisible={!familySpec} headerActionsVisible={familySpec ? false : undefined}/>
      </ProviderFamilyDetailShell>);
    }
    if (effectiveSelectedPlanNavItem) {
        const selectedNavItem = effectiveSelectedPlanNavItem;
        const dedicatedProvider = resolvePlanSettingsProvider({ view: providerSettingsView, providerId: selectedNavItem.presetId, fallback: selectedNavItem.provider, });
        const codingPlanLoginPending = presetSubscriptionProviderId === selectedNavItem.presetId;
        const codingPlanStatusSyncPending = codingPlanStatusSyncProviderId === selectedNavItem.presetId;
        const codingPlanDisconnectPending = codingPlanDisconnectProviderId === selectedNavItem.presetId;
        const hasResolvedEntitlementStatus = selectedNavItem.status === "purchased" || selectedNavItem.status === "notPurchased";
        const statusPanelViewState = codingPlanDisconnectPending || (codingPlanStatusSyncPending && !hasResolvedEntitlementStatus)
            ? {
                displayStatus: "checking" as const,
                actionStatus: "checking" as const,
                balanceStatus: "checking" as const,
                loginLoading: codingPlanStatusSyncPending,
            }
            : resolveCodingPlanStatusPanelViewState({ status: selectedNavItem.status, loginPending: codingPlanLoginPending || codingPlanStatusSyncPending, });
        const visibleStatusLabelId = statusPanelViewState.displayStatus === "checking" ? undefined : selectedNavItem.statusLabelId;
        const isStartPlanProvider = isStartPlanModelProviderId(selectedNavItem.presetId);
        const hasNoPlanEntitlement = !isStartPlanProvider &&
            (selectedNavItem.type === "teamPlan"
                ? selectedNavItem.availabilityReason === "not-allocated" ||
                    selectedNavItem.availabilityReason === "expired"
                : selectedNavItem.status === "notPurchased");
        const accountAvailable = providerSettingsView?.providers.find((provider) => provider.providerId === selectedNavItem.presetId)?.accountState?.availability === "available";
        const hidePlanModels = hasNoPlanEntitlement ||
            selectedNavItem.status === "disconnected" ||
            selectedNavItem.status === "notPurchased";
        const shouldShowDedicatedProviderDetail = dedicatedProvider !== null &&
            !hidePlanModels &&
            (!isStartPlanProvider || accountAvailable || selectedNavItem.status === "purchased");
        const reloginOnFailure = selectedNavItem.type === "codingPlan" &&
            isIndividualCodingPlanModelProviderId(selectedNavItem.presetId) &&
            selectedNavItem.provider?.accountState?.unavailableReason === "credential-failed";
        const retryTeamPlan = selectedNavItem.type === "teamPlan" &&
            selectedNavItem.status === "unavailable" &&
            selectedNavItem.availabilityReason !== "not-allocated" &&
            selectedNavItem.availabilityReason !== "expired" &&
            onRetryCodingPlan
            ? async () => {
                await onRetryCodingPlan();
                await selectedTeamPlanEntitlement.refresh({ force: true, reason: "manual" });
            }
            : undefined;
        const accessBanner = isStartPlanProvider ||
            (selectedNavItem.type === "teamPlan" &&
                (selectedNavItem.availabilityReason === "not-allocated" ||
                    selectedNavItem.availabilityReason === "expired"))
            ? null
            : resolveCodingPlanAccessBanner(statusPanelViewState.displayStatus, intl, reloginOnFailure);
        const codingPlanFamilyHeader = (<ProviderFamilyHeader selectedNavItem={selectedNavItem} trailingAction={planModeSwitch}/>);
        const hasActivePaidPlan = navigationItems.some((item) => (item.type === "teamPlan" ||
            (item.type === "codingPlan" && isIndividualCodingPlanModelProviderId(item.presetId))) &&
            item.oauthProviderId === selectedNavItem.oauthProviderId &&
            providerSettingsView?.providers.some((provider) => provider.providerId === item.presetId &&
                provider.accountState?.availability === "available" &&
                provider.accountState.entitled));
        const planSupplementalContent = isStartPlanProvider && hasActivePaidPlan
            ? null
            : accessBanner
                ? <CodingPlanAccessBanner title={accessBanner.title} description={accessBanner.description}/>
                : null;
        if (shouldShowDedicatedProviderDetail && dedicatedProvider) {
            const statusPanel = (<CodingPlanStatusPanel providerId={selectedNavItem.presetId} providerName={selectedNavItem.providerName} status={selectedNavItem.status} viewState={statusPanelViewState} planLevel={selectedNavItem.planLevel} subscriptionRenewTime={selectedNavItem.subscriptionRenewTime} subscriptionExpireTime={selectedNavItem.subscriptionExpireTime} subscriptionDetails={selectedNavItem.subscriptionDetails} quotaLimits={selectedNavItem.quotaLimits} mcpQuotaLimit={selectedNavItem.mcpQuotaLimit ?? null} authError={codingPlanAuthError} onOpenRegistration={onOpenBigModelRegistration} purchaseUrl={selectedNavItem.purchaseUrl} inactivePlanTitle={selectedNavItem.inactivePlanTitle} statusLabelId={visibleStatusLabelId} statusMessage={selectedNavItem.statusMessage} teamPlanAvailabilityReason={selectedNavItem.type === "teamPlan" ? selectedNavItem.availabilityReason : undefined} quotaResetSourceKey={selectedNavItem.type === "teamPlan" ? selectedNavItem.key : selectedNavItem.presetId} quotaResetAccountAccess={selectedPlanAccess} onQuotaResetEntitlementRefresh={selectedNavItem.type === "teamPlan"
                    ? () => selectedTeamPlanEntitlement.refresh({ force: true, reason: "manual", })
                    : onCodingPlanPurchaseComplete} onOpenPurchase={onOpenApiKeyUrl} onDisconnect={(selectedNavItem.oauthProviderId === BIGMODEL_PROVIDER_ID ||
                    selectedNavItem.oauthProviderId === ZAI_PROVIDER_ID) &&
                    dedicatedProvider.providerId === selectedNavItem.presetId
                    ? () => {
                        onCodingPlanDisconnect(selectedNavItem.presetId, selectedNavItem.oauthProviderId, selectedNavItem.providerName);
                    }
                    : undefined} disconnectLoading={codingPlanDisconnectProviderId === selectedNavItem.presetId} loginActionVisible loginActionPlacement="trailing" reloginOnFailure={reloginOnFailure} onRetry={retryTeamPlan ??
                    (selectedNavItem.type === "codingPlan" &&
                        !selectedNavItem.accountLoginRequired &&
                        (selectedNavItem.status === "unavailable" ||
                            selectedNavItem.statusLabelId ===
                                "settings.modelProvider.codingPlan.status.unavailable" ||
                            (isIndividualCodingPlanModelProviderId(selectedNavItem.presetId) &&
                                selectedNavItem.provider?.accountState?.unavailableReason === "credential-failed"))
                        ? onRetryCodingPlan
                        : undefined)} onLogin={(options) => {
                    return onCodingPlanLogin(selectedNavItem.presetId, selectedNavItem.oauthProviderId, selectedNavItem.providerName, selectedNavItem.status, options);
                }} startPlanPreviewVisible={false}/>);
            return (<ProviderFamilyDetailShell header={codingPlanFamilyHeader}>
          <InlineEditableProviderCard provider={dedicatedProvider} onSave={onSave} {...modelEditingProps} onReorderModelIds={onReorderProviderModels
                    ? (modelIds) => onReorderProviderModels(dedicatedProvider.providerId, modelIds)
                    : undefined} onTestModel={onTestModel} nameEditable={false} statusSection={<div className="space-y-3">
                {statusPanel}
                {planSupplementalContent}
              </div>} headerActionsVisible={false}/>
        </ProviderFamilyDetailShell>);
        }
        return (<ProviderFamilyDetailShell header={codingPlanFamilyHeader}>
        <div className="space-y-3">
          <CodingPlanStatusPanel providerId={selectedNavItem.presetId} providerName={selectedNavItem.providerName} status={selectedNavItem.status} viewState={statusPanelViewState} loginActionVisible loginActionPlacement="trailing" purchaseUrl={selectedNavItem.purchaseUrl} planLevel={selectedNavItem.planLevel} inactivePlanTitle={selectedNavItem.inactivePlanTitle} statusLabelId={visibleStatusLabelId} statusMessage={selectedNavItem.statusMessage} teamPlanAvailabilityReason={selectedNavItem.type === "teamPlan" ? selectedNavItem.availabilityReason : undefined} quotaResetSourceKey={selectedNavItem.type === "teamPlan" ? selectedNavItem.key : selectedNavItem.presetId} quotaResetAccountAccess={selectedPlanAccess} onQuotaResetEntitlementRefresh={selectedNavItem.type === "teamPlan"
                ? () => selectedTeamPlanEntitlement.refresh({ force: true, reason: "manual", })
                : onCodingPlanPurchaseComplete} subscriptionRenewTime={selectedNavItem.subscriptionRenewTime} subscriptionExpireTime={selectedNavItem.subscriptionExpireTime} subscriptionDetails={selectedNavItem.subscriptionDetails} quotaLimits={selectedNavItem.quotaLimits} mcpQuotaLimit={selectedNavItem.mcpQuotaLimit ?? null} authError={codingPlanAuthError} onOpenRegistration={onOpenBigModelRegistration} onLogin={(options) => {
                return onCodingPlanLogin(selectedNavItem.presetId, selectedNavItem.oauthProviderId, selectedNavItem.providerName, selectedNavItem.status, options);
            }} reloginOnFailure={reloginOnFailure} onRetry={retryTeamPlan ??
                (selectedNavItem.type === "codingPlan" &&
                    !selectedNavItem.accountLoginRequired &&
                    (selectedNavItem.status === "unavailable" ||
                        selectedNavItem.statusLabelId ===
                            "settings.modelProvider.codingPlan.status.unavailable" ||
                        (isIndividualCodingPlanModelProviderId(selectedNavItem.presetId) &&
                            selectedNavItem.provider?.accountState?.unavailableReason ===
                                "credential-failed"))
                    ? onRetryCodingPlan
                    : undefined)} onOpenPurchase={onOpenApiKeyUrl} onDisconnect={(selectedNavItem.oauthProviderId === BIGMODEL_PROVIDER_ID ||
                selectedNavItem.oauthProviderId === ZAI_PROVIDER_ID) &&
                selectedNavItem.provider?.providerId === selectedNavItem.presetId &&
                selectedNavItem.status !== "disconnected"
                ? () => {
                    onCodingPlanDisconnect(selectedNavItem.presetId, selectedNavItem.oauthProviderId, selectedNavItem.providerName);
                }
                : undefined} disconnectLoading={codingPlanDisconnectProviderId === selectedNavItem.presetId} startPlanPreviewVisible={false}/>
          {hidePlanModels ? null : providerSettingsView && !dedicatedProvider ? (<PresetProviderPlaceholderCard displayName={selectedNavItem.providerName} messageId="settings.modelProvider.accountProviderConfigMissing"/>) : !selectedNavItem.provider ||
                selectedNavItem.provider.providerId !== selectedNavItem.presetId ? (<ModelProviderLoadingCard loadingLabel={loadingLabel}/>) : null}
          {planSupplementalContent}
        </div>
      </ProviderFamilyDetailShell>);
    }
    if (selectedNavItem.type === "codingPlanLoading") {
        return null;
    }
    if (!selectedNavItem.provider) {
        return <ModelProviderLoadingCard loadingLabel={loadingLabel}/>;
    }
    const customProvider = selectedNavItem.provider;
    const customApiKeyUrl = customProvider.templateId
        ? getProviderFormApiKeyManagementUrl(customProvider)
        : undefined;
    return (<InlineEditableProviderCard provider={customProvider} onSave={onSave} {...modelEditingProps} onDelete={() => onDelete(customProvider)} onReorderModelIds={onReorderProviderModels
            ? (modelIds) => onReorderProviderModels(customProvider.providerId, modelIds)
            : undefined} onTestModel={onTestModel} presetApiKeyUrl={customApiKeyUrl} readOnlyEndpoints={false} nameEditable onOpenPresetApiKey={customApiKeyUrl
            ? () => {
                onOpenApiKeyUrl(customApiKeyUrl);
            }
            : undefined}/>);
}
function CodingPlanAccessBanner({ title, description }: { title: string; description: string; }) {
    return (<div className="rounded-xl border border-border bg-surface p-4">
      <div className="text-ui-base font-medium text-foreground">{title}</div>
      <p className="mt-1 text-ui-sm leading-6 text-foreground-subtle">{description}</p>
    </div>);
}
function resolveCodingPlanAccessBanner(status: CodingPlanStatus, intl: ReturnType<typeof useLCodeIntl>["intl"], reloginOnFailure = false): { title: string; description: string; } | null {
    if (status !== "disconnected" &&
        status !== "notPurchased" &&
        !(status === "unavailable" && reloginOnFailure)) {
        return null;
    }
    return {
        title: intl.formatMessage({ id: `settings.modelProvider.codingPlan.status.${status}`, }),
        description: intl.formatMessage({
            id: status === "unavailable" && reloginOnFailure
                ? "settings.modelProvider.codingPlan.description.credentialFailed"
                : `settings.modelProvider.codingPlan.description.${status}`,
        }),
    };
}
