import { lcodePluginsConfigureParamsSchema, lcodePluginsResetConfigParamsSchema, lcodePluginsInstallParamsSchema, lcodePluginsMarketplaceAddParamsSchema, lcodePluginsMarketplaceRemoveParamsSchema, lcodePluginsMarketplaceUpdateParamsSchema, lcodePluginsOverviewParamsSchema, lcodePluginsListParamsSchema, lcodePluginsSetEnabledParamsSchema, lcodePluginsUninstallParamsSchema, lcodePluginsUpdateParamsSchema, lcodePluginsValidateParamsSchema, lcodePluginsDescribeParamsSchema, lcodePluginsRestoreBuiltinParamsSchema, type LCodeInstalledPluginSummary, type LCodePluginComponentGroup, type LCodePluginDiagnostic, type LCodePluginsConfigureResult, type LCodePluginsDescribeResult, type LCodePluginsInstallResult, type LCodePluginsListResult, type LCodePluginsMarketplaceMutationResult, type LCodePluginsOverviewResult, type LCodePluginsRestoreBuiltinResult, type LCodePluginsSetEnabledResult, type LCodePluginsUninstallResult, type LCodePluginsValidateResult } from "@lcode/shared";
import { addLCodePluginMarketplace, configureLCodePlugin, describeLCodePlugin, getLCodePluginsOverview, installLCodeMarketplacePlugin, removeLCodePluginMarketplace, resolveLCodePlugins, resetLCodePluginConfig, restoreBuiltinPlugin as restoreBuiltinPluginCore, setLCodePluginEnabled, uninstallLCodeMarketplacePlugin, updateLCodePluginMarketplace, validateLCodePlugin } from "../plugins.js";
import { listInstalledPluginRecords } from "@lcode/adapters/plugins";
import { withPluginStorageLock } from "../lib/plugin-storage-lock.js";
import { getCliStorageRoot, getPluginStorageRoot } from "../app/paths.js";
import { createConfig, resolvePath, type ConfigResult } from "@lcode/adapters/config";
import { parseParams, type LCodeProtocolAgentServerContext } from "./server-types.js";
import { toPluginInfo, createMissingConfiguredPluginInfos, toPluginDiagnostic, toMarketplaceSummary, toAvailablePluginSummary, toInstalledPluginSummary } from "./plugin-projection.js";
function createPluginConfigView(context: LCodeProtocolAgentServerContext, workspacePath: string, configScope: "user" | "workspace" | undefined): ConfigResult {
    return createConfig({ env: context.deps?.env, ...(configScope === "user" ? {} : { workingDirectory: workspacePath }), });
}
export async function listPlugins(context: LCodeProtocolAgentServerContext, rawParams: unknown): Promise<LCodePluginsListResult> {
    const params = parseParams(lcodePluginsListParamsSchema, rawParams);
    const configResult = createPluginConfigView(context, params.workspace.workspacePath, params.configScope);
    const outcome = resolveLCodePlugins({ configResult, logger: context.logger, workingDirectory: params.workspace.workspacePath, });
    const plugins = outcome.plugins.map((plugin) => toPluginInfo(plugin, configResult));
    return {
        plugins: [ ...plugins, ...createMissingConfiguredPluginInfos(configResult, new Set(plugins.map((plugin) => plugin.id))), ],
        diagnostics: outcome.diagnostics.map(toPluginDiagnostic),
    };
}
export async function setPluginEnabled(context: LCodeProtocolAgentServerContext, rawParams: unknown, abortSignal?: AbortSignal): Promise<LCodePluginsSetEnabledResult> {
    const params = parseParams(lcodePluginsSetEnabledParamsSchema, rawParams);
    abortSignal?.throwIfAborted();
    const result = await setLCodePluginEnabled({
        enabled: params.enabled,
        logger: context.logger,
        plugin: params.pluginId,
        scope: params.scope,
        workingDirectory: params.workspace.workspacePath,
    });
    abortSignal?.throwIfAborted();
    return {
        plugin: { ...toPluginInfo(result.plugin), enabledSource: params.scope ?? "user", },
        enabled: result.enabled,
    };
}
export async function getPluginsOverview(context: LCodeProtocolAgentServerContext, rawParams: unknown): Promise<LCodePluginsOverviewResult> {
    const params = parseParams(lcodePluginsOverviewParamsSchema, rawParams);
    const overview = getLCodePluginsOverview({
        configResult: createPluginConfigView(context, params.workspace.workspacePath, params.configScope),
        logger: context.logger,
        workingDirectory: params.workspace.workspacePath,
    });
    return {
        marketplaces: overview.marketplaces.map(toMarketplaceSummary),
        availablePlugins: overview.availablePlugins.map(toAvailablePluginSummary),
        installedPlugins: overview.installedPlugins.map(toInstalledPluginSummary),
        restorableBuiltins: overview.restorableBuiltins.map(toAvailablePluginSummary),
        diagnostics: overview.diagnostics.map(toPluginDiagnostic),
        capability: { supported: true },
    };
}
export async function addPluginMarketplace(context: LCodeProtocolAgentServerContext, rawParams: unknown, abortSignal?: AbortSignal): Promise<LCodePluginsMarketplaceMutationResult> {
    const params = parseParams(lcodePluginsMarketplaceAddParamsSchema, rawParams);
    const pluginStorageRoot = resolvePluginStorageRoot(params.workspace.workspacePath);
    const marketplace = await withPluginStorageLock(pluginStorageRoot, async () => addLCodePluginMarketplace({
        abortSignal,
        dryRun: params.dryRun,
        logger: context.logger,
        source: params.source,
        workingDirectory: params.workspace.workspacePath,
    }));
    return { marketplace: toMarketplaceSummary(marketplace), diagnostics: [] };
}
export async function removePluginMarketplace(context: LCodeProtocolAgentServerContext, rawParams: unknown): Promise<LCodePluginsMarketplaceMutationResult> {
    const params = parseParams(lcodePluginsMarketplaceRemoveParamsSchema, rawParams);
    const pluginStorageRoot = resolvePluginStorageRoot(params.workspace.workspacePath);
    await withPluginStorageLock(pluginStorageRoot, async () => removeLCodePluginMarketplace({ logger: context.logger, marketplace: params.marketplace, workingDirectory: params.workspace.workspacePath, }));
    return { diagnostics: [] };
}
export async function updatePluginMarketplace(context: LCodeProtocolAgentServerContext, rawParams: unknown, abortSignal?: AbortSignal): Promise<LCodePluginsMarketplaceMutationResult> {
    const params = parseParams(lcodePluginsMarketplaceUpdateParamsSchema, rawParams);
    const pluginStorageRoot = resolvePluginStorageRoot(params.workspace.workspacePath);
    const result = await withPluginStorageLock(pluginStorageRoot, async () => updateLCodePluginMarketplace({ abortSignal, logger: context.logger, marketplace: params.marketplace, workingDirectory: params.workspace.workspacePath, }));
    return { marketplaces: result.marketplaces.map(toMarketplaceSummary), diagnostics: result.diagnostics.map(toPluginDiagnostic), };
}
export async function installPlugin(context: LCodeProtocolAgentServerContext, rawParams: unknown, abortSignal?: AbortSignal): Promise<LCodePluginsInstallResult> {
    const params = parseParams(lcodePluginsInstallParamsSchema, rawParams);
    const pluginStorageRoot = resolvePluginStorageRoot(params.workspace.workspacePath);
    const result = await withPluginStorageLock(pluginStorageRoot, async () => installLCodeMarketplacePlugin({
        abortSignal,
        dryRun: params.dryRun,
        logger: context.logger,
        marketplace: params.marketplace,
        pluginName: params.pluginName,
        scope: params.scope,
        workingDirectory: params.workspace.workspacePath,
    }));
    return {
        dependencyClosure: result.dependencyClosure,
        installedPlugins: result.installedPlugins.map(toInstalledPluginSummary),
        diagnostics: result.diagnostics.map(toPluginDiagnostic),
    };
}
export async function uninstallPlugin(context: LCodeProtocolAgentServerContext, rawParams: unknown): Promise<LCodePluginsUninstallResult> {
    const params = parseParams(lcodePluginsUninstallParamsSchema, rawParams);
    const removed = await uninstallLCodeMarketplacePlugin({
        logger: context.logger,
        marketplace: params.marketplace,
        pluginId: params.pluginId,
        pluginName: params.pluginName,
        removeCache: params.removeCache,
        workingDirectory: params.workspace.workspacePath,
    });
    return { ...(removed ? { removedPlugin: toInstalledPluginSummary(removed) } : {}), diagnostics: [], };
}
export async function updatePlugin(context: LCodeProtocolAgentServerContext, rawParams: unknown): Promise<LCodePluginsInstallResult> {
    const params = parseParams(lcodePluginsUpdateParamsSchema, rawParams);
    const pluginStorageRoot = resolvePluginStorageRoot(params.workspace.workspacePath);
    const installed = listInstalledPluginRecords(pluginStorageRoot).filter((record) => {
        if (params.pluginId)
            return record.id === params.pluginId;
        if (params.marketplace)
            return record.marketplace === params.marketplace;
        return true;
    });
    return withPluginStorageLock(pluginStorageRoot, async () => {
        const installedPlugins: LCodeInstalledPluginSummary[] = [];
        const dependencyClosure: string[] = [];
        const diagnostics: LCodePluginDiagnostic[] = [];
        for (const record of installed) {
            const result = await installLCodeMarketplacePlugin({
                logger: context.logger,
                marketplace: record.marketplace,
                pluginName: record.name,
                scope: record.scope,
                workingDirectory: params.workspace.workspacePath,
            });
            installedPlugins.push(...result.installedPlugins.map(toInstalledPluginSummary));
            dependencyClosure.push(...result.dependencyClosure);
            diagnostics.push(...result.diagnostics.map(toPluginDiagnostic));
        }
        return { dependencyClosure, installedPlugins, diagnostics };
    });
}
export async function restoreBuiltinPlugin(context: LCodeProtocolAgentServerContext, rawParams: unknown): Promise<LCodePluginsRestoreBuiltinResult> {
    const params = parseParams(lcodePluginsRestoreBuiltinParamsSchema, rawParams);
    await restoreBuiltinPluginCore({ logger: context.logger, pluginId: params.pluginId, workingDirectory: params.workspace.workspacePath, });
    return { pluginId: params.pluginId, diagnostics: [] };
}
export async function configurePlugin(context: LCodeProtocolAgentServerContext, rawParams: unknown): Promise<LCodePluginsConfigureResult> {
    const params = parseParams(lcodePluginsConfigureParamsSchema, rawParams);
    await configureLCodePlugin({
        clearOptionKeys: params.clearOptionKeys,
        dryRun: params.dryRun,
        logger: context.logger,
        options: params.options,
        pluginId: params.pluginId,
        scope: params.scope,
        workingDirectory: params.workspace.workspacePath,
    });
    return { pluginId: params.pluginId, diagnostics: [] };
}
export async function resetPluginConfig(context: LCodeProtocolAgentServerContext, rawParams: unknown): Promise<LCodePluginsConfigureResult> {
    const params = parseParams(lcodePluginsResetConfigParamsSchema, rawParams);
    await resetLCodePluginConfig({
        logger: context.logger,
        pluginId: params.pluginId,
        scope: params.scope,
        workingDirectory: params.workspace.workspacePath,
    });
    return { pluginId: params.pluginId, diagnostics: [] };
}
export async function validatePlugin(context: LCodeProtocolAgentServerContext, rawParams: unknown): Promise<LCodePluginsValidateResult> {
    const params = parseParams(lcodePluginsValidateParamsSchema, rawParams);
    const pluginStorageRoot = resolvePluginStorageRoot(params.workspace.workspacePath);
    const diagnostics = await withPluginStorageLock(pluginStorageRoot, async () => validateLCodePlugin({
        logger: context.logger,
        marketplace: params.marketplace,
        pluginName: params.pluginName,
        source: params.source,
        workingDirectory: params.workspace.workspacePath,
    }));
    return {
        ok: diagnostics.every((diagnostic) => diagnostic.severity !== "error"),
        diagnostics: diagnostics.map(toPluginDiagnostic),
        compatibility: {
            runnable: ["skills", "commands", "hooks", "mcpServers", "userConfig"],
            diagnosticOnly: ["agents", "lspServers", "outputStyles", "channels", "settings"],
            unsupported: ["mcpb", "dxt", "npm", "hostPattern", "pathPattern"],
        },
    };
}
export async function describePlugin(context: LCodeProtocolAgentServerContext, rawParams: unknown): Promise<LCodePluginsDescribeResult> {
    const params = parseParams(lcodePluginsDescribeParamsSchema, rawParams);
    const pluginStorageRoot = resolvePluginStorageRoot(params.workspace.workspacePath);
    const result = await withPluginStorageLock(pluginStorageRoot, async () => describeLCodePlugin({
        logger: context.logger,
        marketplace: params.marketplace,
        pluginName: params.pluginName,
        workingDirectory: params.workspace.workspacePath,
    }));
    const components: LCodePluginComponentGroup[] = result.components.map((group) => ({
        kind: group.kind,
        items: group.items.map((item) => ({ name: item.name, ...(item.description ? { description: item.description } : {}), })),
    }));
    const diagnostics = result.diagnostics.map(toPluginDiagnostic);
    return { components, ...(diagnostics.length > 0 ? { diagnostics } : {}), ...(result.metadata ? { metadata: result.metadata } : {}), };
}
function resolvePluginStorageRoot(workingDirectory: string): string {
    const config = createConfig({ workingDirectory });
    const storageRoot = resolvePath(config.config.storage.dir);
    return getPluginStorageRoot(getCliStorageRoot(storageRoot));
}
