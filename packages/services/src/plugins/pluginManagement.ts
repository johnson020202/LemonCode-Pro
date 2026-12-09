import type { Event } from "@lcode/rpc";
import type { LCodePluginOperationProgressNotification, LCodePluginsConfigureResult, LCodePluginsCancelOperationResult, LCodePluginsDescribeResult, LCodePluginsInstallResult, LCodePluginsListResult, LCodePluginsMarketplaceMutationResult, LCodePluginsOverviewResult, LCodePluginsReferenceCatalogResult, LCodePluginsRestoreBuiltinResult, LCodePluginsSetEnabledResult, LCodePluginsUninstallResult, LCodePluginsValidateResult } from "@lcode/shared";
import { ServiceChannels } from "@lcode/shared";
import { createServiceDescriptor } from "../descriptors.js";
import type { LCodeAgentAddPluginMarketplaceParams, LCodeAgentConfigurePluginParams, LCodeAgentCancelPluginOperationParams, LCodeAgentDescribePluginParams, LCodeAgentInstallPluginParams, LCodeAgentPluginReferenceCatalogParams, LCodeAgentResolveSuggestedPluginReferenceParams, LCodeAgentResetPluginConfigParams, LCodeAgentPluginViewParams, LCodeAgentRemovePluginMarketplaceParams, LCodeAgentRestoreBuiltinPluginParams, LCodeAgentSetPluginEnabledParams, LCodeAgentUninstallPluginParams, LCodeAgentUpdatePluginMarketplaceParams, LCodeAgentUpdatePluginParams, LCodeAgentValidatePluginParams } from "../lcode-agent/lcodeAgentPluginParams.js";
export interface IPluginManagementService {
    listPlugins(params: LCodeAgentPluginViewParams): Promise<LCodePluginsListResult>;
    getPluginReferenceCatalog(params: LCodeAgentPluginReferenceCatalogParams): Promise<LCodePluginsReferenceCatalogResult>;
    resolveSuggestedPluginReference(params: LCodeAgentResolveSuggestedPluginReferenceParams): Promise<import("@lcode/shared").LCodePluginsResolveSuggestedReferenceResult>;
    onDynamicPluginOperationProgress(operationId: string): Event<LCodePluginOperationProgressNotification>;
    getPluginsOverview(params: LCodeAgentPluginViewParams): Promise<LCodePluginsOverviewResult>;
    addPluginMarketplace(params: LCodeAgentAddPluginMarketplaceParams): Promise<LCodePluginsMarketplaceMutationResult>;
    removePluginMarketplace(params: LCodeAgentRemovePluginMarketplaceParams): Promise<LCodePluginsMarketplaceMutationResult>;
    updatePluginMarketplace(params: LCodeAgentUpdatePluginMarketplaceParams): Promise<LCodePluginsMarketplaceMutationResult>;
    installPlugin(params: LCodeAgentInstallPluginParams): Promise<LCodePluginsInstallResult>;
    cancelPluginOperation(params: LCodeAgentCancelPluginOperationParams): Promise<LCodePluginsCancelOperationResult>;
    uninstallPlugin(params: LCodeAgentUninstallPluginParams): Promise<LCodePluginsUninstallResult>;
    updatePlugin(params: LCodeAgentUpdatePluginParams): Promise<LCodePluginsInstallResult>;
    restoreBuiltinPlugin(params: LCodeAgentRestoreBuiltinPluginParams): Promise<LCodePluginsRestoreBuiltinResult>;
    configurePlugin(params: LCodeAgentConfigurePluginParams): Promise<LCodePluginsConfigureResult>;
    resetPluginConfig(params: LCodeAgentResetPluginConfigParams): Promise<LCodePluginsConfigureResult>;
    validatePlugin(params: LCodeAgentValidatePluginParams): Promise<LCodePluginsValidateResult>;
    describePlugin(params: LCodeAgentDescribePluginParams): Promise<LCodePluginsDescribeResult>;
    setPluginEnabled(params: LCodeAgentSetPluginEnabledParams): Promise<LCodePluginsSetEnabledResult>;
}
export const IPluginManagementService = createServiceDescriptor<IPluginManagementService>(ServiceChannels.PluginManagement);
