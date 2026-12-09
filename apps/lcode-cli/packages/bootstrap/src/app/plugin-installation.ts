import { rm } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { addSuppressedBuiltinInFileConfig, enablePluginsByDefaultInFileConfig, removePluginFromFileConfig, removeSuppressedBuiltinInFileConfig } from "@lcode/adapters/config";
import { ensureDefaultPluginMarketplaces, getPluginDataDir, installMarketplacePlugin, listInstalledPluginRecords, loadKnownMarketplacesSync, loadMarketplaceManifestSync, uninstallMarketplacePlugin, validateMarketplacePlugin, validateMarketplaceSource } from "@lcode/adapters/plugins";
import { LCODE_OFFICIAL_PLUGIN_MARKETPLACE } from "@lcode/contracts";
import { withPluginStorageLock } from "../lib/plugin-storage-lock.js";
import { type LCodeInstalledPluginData, type InstallLCodeMarketplacePluginOptions, type UninstallLCodeMarketplacePluginOptions, type UpdateLCodeMarketplacePluginOptions, type LCodePluginUpdateData, type LCodePluginInstallData } from "./plugin-management-types.js";
import { resolvePluginContext, resolvePluginIdForMutation } from "./plugin-management-context.js";
import { resolveLCodePlugins } from "./plugin-catalog.js";
import { toInstalledPluginData } from "./plugin-catalog-data.js";
import { resolveDeclaredMarketplaceSources, materializeDeclaredMarketplaceForExplicitAction } from "./plugin-marketplace-sources.js";
import { createMarketplaceSourceRepointDiagnostic, toPluginDiagnostic, toMarketplaceInstallDiagnostic } from "./plugin-marketplace-diagnostics.js";
import { updateLCodePluginMarketplace } from "./plugin-marketplace-actions.js";
import { restoreBuiltinPluginCore } from "./plugin-configuration.js";
export async function installLCodeMarketplacePlugin(options: InstallLCodeMarketplacePluginOptions): Promise<LCodePluginInstallData> {
    const { configResult, pluginStorageRoot, workingDirectory } = resolvePluginContext(options);
    ensureDefaultPluginMarketplaces(pluginStorageRoot);
    if (options.dryRun === true) {
        const declarationSource = resolveDeclaredMarketplaceSources({ configResult, }).get(options.marketplace);
        const known = loadKnownMarketplacesSync(pluginStorageRoot).find((record) => record.id === options.marketplace);
        if (declarationSource && known && !isDeepStrictEqual(known.source, declarationSource)) {
            return {
                dependencyClosure: [],
                installedPlugins: [],
                diagnostics: [createMarketplaceSourceRepointDiagnostic(options.marketplace)],
            };
        }
        if (declarationSource &&
            (!known || !loadMarketplaceManifestSync(pluginStorageRoot, options.marketplace))) {
            return {
                dependencyClosure: [],
                installedPlugins: [],
                diagnostics: (await validateMarketplaceSource({
                    expectedId: options.marketplace,
                    pluginName: options.pluginName,
                    signal: options.abortSignal,
                    source: declarationSource,
                    storageRoot: pluginStorageRoot,
                })).map(toPluginDiagnostic),
            };
        }
        return {
            dependencyClosure: [],
            installedPlugins: [],
            diagnostics: (await validateMarketplacePlugin({ marketplace: options.marketplace, name: options.pluginName, storageRoot: pluginStorageRoot, })).map(toPluginDiagnostic),
        };
    }
    const pluginId = `${options.pluginName}@${options.marketplace}`;
    const bundledEntry = loadMarketplaceManifestSync(pluginStorageRoot, options.marketplace)?.plugins.find((entry) => entry.name === options.pluginName);
    const isSuppressedBundledOfficial = options.marketplace === LCODE_OFFICIAL_PLUGIN_MARKETPLACE &&
        configResult.config.plugins.suppressedBuiltins.includes(pluginId) &&
        (bundledEntry?.source === "filesystem" || bundledEntry?.source === "sea");
    if (isSuppressedBundledOfficial) {
        await restoreBuiltinPluginCore({ ...options, configResult, pluginId });
        const fresh = resolvePluginContext({ ...options, configResult: undefined });
        const outcome = resolveLCodePlugins({ ...options, configResult: fresh.configResult, pluginStorageRoot: fresh.pluginStorageRoot, });
        const restored = outcome.plugins.find((plugin) => plugin.id === pluginId);
        if (!restored) {
            return {
                dependencyClosure: [],
                installedPlugins: [],
                diagnostics: [
                    toPluginDiagnostic({
                        code: "plugin_not_found",
                        message: `Bundled plugin could not be restored: ${pluginId}`,
                        pluginId,
                        severity: "error",
                    }),
                ],
            };
        }
        const now = new Date().toISOString();
        return {
            dependencyClosure: [pluginId],
            installedPlugins: [
                toInstalledPluginData({
                    id: restored.id,
                    name: restored.name,
                    marketplace: restored.marketplace,
                    version: restored.version ?? "",
                    installPath: restored.rootPath,
                    installedAt: now,
                    updatedAt: now,
                    scope: "user",
                }, restored.enabled, restored),
            ],
            diagnostics: [],
        };
    }
    let installed: Awaited<ReturnType<typeof installMarketplacePlugin>>;
    try {
        await materializeDeclaredMarketplaceForExplicitAction({
            configResult,
            marketplaceId: options.marketplace,
            pluginStorageRoot,
            abortSignal: options.abortSignal,
            workingDirectory,
        });
        installed = await installMarketplacePlugin({
            signal: options.abortSignal,
            marketplace: options.marketplace,
            name: options.pluginName,
            scope: "user",
            storageRoot: pluginStorageRoot,
        });
    }
    catch (error) {
        return {
            dependencyClosure: [],
            installedPlugins: [],
            diagnostics: [ toMarketplaceInstallDiagnostic(error, `${options.pluginName}@${options.marketplace}`), ],
        };
    }
    if (options.marketplace === LCODE_OFFICIAL_PLUGIN_MARKETPLACE) {
        for (const record of installed.installed) {
            await removeSuppressedBuiltinInFileConfig(configResult.sources.user.path, record.id);
        }
    }
    const { enabledIds } = await enablePluginsByDefaultInFileConfig(configResult.sources.user.path, installed.installed.map((record) => record.id));
    const enabledIdSet = new Set(enabledIds);
    const enabledById = (id: string): boolean => enabledIdSet.has(id) || (configResult.config.plugins.enabledPlugins[id] ?? false);
    return {
        dependencyClosure: installed.closure,
        installedPlugins: installed.installed.map((record) => toInstalledPluginData(record, enabledById(record.id))),
        diagnostics: [],
    };
}
export async function uninstallLCodeMarketplacePlugin(options: UninstallLCodeMarketplacePluginOptions): Promise<LCodeInstalledPluginData | null> {
    const { configResult, pluginStorageRoot, workingDirectory } = resolvePluginContext(options);
    return withPluginStorageLock(pluginStorageRoot, async () => {
        const pluginId = resolvePluginIdForMutation(options);
        const installedRecord = listInstalledPluginRecords(pluginStorageRoot).find((record) => record.id === pluginId);
        if (installedRecord) {
            const removed = await uninstallMarketplacePlugin({
                pluginId,
                removeCache: options.removeCache ?? true,
                keepData: options.keepData,
                storageRoot: pluginStorageRoot,
            });
            if (!removed)
                return null;
            await removePluginFromFileConfig(configResult.sources.user.path, removed.id);
            await removeSuppressedBuiltinInFileConfig(configResult.sources.user.path, removed.id);
            return toInstalledPluginData(removed, false);
        }
        const outcome = resolveLCodePlugins({ ...options, configResult, pluginStorageRoot, workingDirectory, });
        const builtin = outcome.plugins.find((plugin) => plugin.id === pluginId && plugin.source === "official");
        if (builtin) {
            await addSuppressedBuiltinInFileConfig(configResult.sources.user.path, pluginId);
            await removePluginFromFileConfig(configResult.sources.user.path, pluginId);
            if (options.keepData !== true) {
                await rm(getPluginDataDir(pluginStorageRoot, pluginId), { force: true, recursive: true });
            }
            const now = new Date().toISOString();
            return toInstalledPluginData({
                id: builtin.id,
                name: builtin.name,
                marketplace: builtin.marketplace,
                version: builtin.version ?? "",
                installPath: builtin.rootPath,
                installedAt: now,
                updatedAt: now,
                scope: "user",
            }, false);
        }
        return null;
    });
}
export async function updateLCodeMarketplacePlugin(options: UpdateLCodeMarketplacePluginOptions): Promise<LCodePluginUpdateData> {
    const { pluginStorageRoot } = resolvePluginContext(options);
    const record = listInstalledPluginRecords(pluginStorageRoot).find((installed) => installed.id === options.pluginId);
    if (!record)
        throw new Error(`Plugin not installed: ${options.pluginId}`);
    const refreshed = await updateLCodePluginMarketplace({ ...options, marketplace: record.marketplace, });
    const refreshErrors = refreshed.diagnostics.filter((item) => item.severity === "error");
    if (refreshErrors.length > 0) {
        return {
            dependencyClosure: [],
            installedPlugins: [],
            diagnostics: refreshErrors,
            previousVersion: record.version,
        };
    }
    const installed = await installLCodeMarketplacePlugin({ ...options, marketplace: record.marketplace, pluginName: record.name, scope: record.scope, });
    return { ...installed, previousVersion: record.version };
}
