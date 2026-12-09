import { resolve } from "node:path";
import { createConfig, removePluginEnabledFromFileConfig, removePluginFromFileConfig, removeSuppressedBuiltinInFileConfig, updatePluginEnabledInFileConfig, updatePluginOptionsInFileConfig } from "@lcode/adapters/config";
import { resolveOfficialPluginRoots } from "./bundled-plugins.js";
import { withPluginStorageLock } from "../lib/plugin-storage-lock.js";
import { type SetLCodePluginEnabledOptions, type SetLCodePluginEnabledResult, type RestoreBuiltinPluginOptions, type ConfigureLCodePluginOptions, type ResetLCodePluginConfigOptions } from "./plugin-management-types.js";
import { resolvePluginContext, resolvePluginSelector, normalizePluginOptions, normalizePluginOptionKeys, resolvePluginConfigPath } from "./plugin-management-context.js";
import { resolveLCodePlugins } from "./plugin-catalog.js";
export async function setLCodePluginEnabled(options: SetLCodePluginEnabledOptions): Promise<SetLCodePluginEnabledResult> {
    const workingDirectory = resolve(options.workingDirectory ?? process.cwd());
    const configResult = options.configResult ??
        createConfig({
            env: options.env,
            projectConfigPath: options.projectConfigPath,
            workingDirectory,
            skipUserConfig: options.skipUserConfig,
            userConfigPath: options.userConfigPath,
        });
    const outcome = resolveLCodePlugins({ ...options, configResult, workingDirectory, });
    const plugin = resolvePluginSelector(options.plugin, outcome.plugins);
    const patch = await updatePluginEnabledInFileConfig(resolvePluginConfigPath(options, configResult, workingDirectory), plugin.id, options.enabled);
    return { enabled: patch.enabled, path: patch.path, plugin: { ...plugin, enabled: patch.enabled, }, };
}
export async function restoreBuiltinPluginCore(options: RestoreBuiltinPluginOptions): Promise<void> {
    const { configResult } = resolvePluginContext(options);
    await removeSuppressedBuiltinInFileConfig(configResult.sources.user.path, options.pluginId);
    const fresh = resolvePluginContext({ ...options, configResult: undefined });
    resolveOfficialPluginRoots({ storageRoot: fresh.pluginStorageRoot, suppressedBuiltins: new Set(fresh.configResult.config.plugins.suppressedBuiltins), });
}
export async function restoreBuiltinPlugin(options: RestoreBuiltinPluginOptions): Promise<void> {
    const { pluginStorageRoot } = resolvePluginContext(options);
    await withPluginStorageLock(pluginStorageRoot, () => restoreBuiltinPluginCore(options));
}
export async function configureLCodePlugin(options: ConfigureLCodePluginOptions): Promise<void> {
    const normalizedOptions = normalizePluginOptions(options.options);
    const clearOptionKeys = normalizePluginOptionKeys(options.clearOptionKeys);
    const { configResult, pluginStorageRoot, workingDirectory } = resolvePluginContext(options);
    const outcome = resolveLCodePlugins({ ...options, configResult, pluginStorageRoot, workingDirectory, });
    const plugin = resolvePluginSelector(options.pluginId, outcome.plugins);
    if (options.dryRun === true)
        return;
    await updatePluginOptionsInFileConfig(resolvePluginConfigPath(options, configResult, workingDirectory), plugin.id, normalizedOptions, clearOptionKeys);
}
export async function resetLCodePluginConfig(options: ResetLCodePluginConfigOptions): Promise<{ path: string; pluginId: string; }> {
    const { configResult, workingDirectory } = resolvePluginContext(options);
    const path = resolvePluginConfigPath(options, configResult, workingDirectory);
    if (options.scope === "workspace") {
        await removePluginEnabledFromFileConfig(path, options.pluginId);
    }
    else {
        await removePluginFromFileConfig(path, options.pluginId);
    }
    return { path, pluginId: options.pluginId };
}
