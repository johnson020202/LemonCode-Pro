import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type Logger } from "@lcode/contracts";
import { LCODE_CUA_OFFICIAL_PLUGIN_ID } from "@lcode/shared";
import { createOfficialPluginCacheRetryBudget, getOfficialPluginCacheRetryAttempts, isTransientOfficialPluginCacheFsError, type OfficialPluginCacheRetryBudget, removeOfficialPluginCacheDirectory } from "./official-plugin-cache-fs.js";
import { type OfficialPluginDefinition } from "./official-plugin-definitions.js";
import { writeOfficialPluginRuntimeManifest } from "./official-plugin-runtime.js";
import { isOfficialPluginSeedLockTimeoutError, withOfficialPluginSeedLock } from "./official-plugin-seed-lock.js";
import { resolveSeedSource, readSeedFileBytes, modeForSeedFile, hashBytes } from "./bundled-plugin-source.js";
import { SEED_MARKER_FILE, writeOfficialMarketplace, isSeedCurrent, findUsableOfficialPluginFallback, replaceSeedRoot, cleanupLegacySeedBackup, isNotFoundFsError, seedMarker, officialPluginCacheRoot } from "./bundled-plugin-cache.js";
import { OFFICIAL_PLUGIN_MARKETPLACE } from "./bundled-plugin-types.js";
function seedBundledOfficialPlugins(input: { logger?: Logger; storageRoot: string; }): OfficialPluginDefinition[] {
    const source = resolveSeedSource();
    if (!source)
        return [];
    writeOfficialMarketplace(input.storageRoot, source);
    const retryBudget = createOfficialPluginCacheRetryBudget();
    const seedLockDeadlineAt = Date.now() + SEED_LOCK_TOTAL_BUDGET_MS;
    const failedSeeds: OfficialPluginDefinition[] = [];
    for (const plugin of source.plugins) {
        const pluginId = `${plugin.definition.name}@${OFFICIAL_PLUGIN_MARKETPLACE}`;
        const targetRoot = officialPluginCacheRoot(input.storageRoot, plugin.definition);
        if (plugin.missingSeedPaths.length > 0) {
            warnCacheDegraded(input.logger, {
                error: Object.assign(new Error(`Bundled official plugin ${plugin.definition.name} is missing required seed assets: ${plugin.missingSeedPaths.join(", ")}`), { code: "LCODE_PLUGIN_SEED_INCOMPLETE" }),
                missingSeedPaths: plugin.missingSeedPaths,
                operation: "seed_plugin",
                pluginId,
                targetRoot,
            });
            failedSeeds.push(plugin.definition);
            continue;
        }
        try {
            withOfficialPluginSeedLock(targetRoot, () => {
                if (isSeedCurrent(targetRoot, plugin)) {
                    cleanupLegacySeedBackup(targetRoot, retryBudget);
                    const manifestWritten = tryWriteOfficialPluginRuntimeManifest({
                        pluginName: plugin.definition.name,
                        retryBudget,
                        rootPath: targetRoot,
                    });
                    if (manifestWritten)
                        return;
                }
                const temporaryRoot = `${targetRoot}.tmp-${process.pid}-${Date.now()}`;
                removeOfficialPluginCacheDirectory(temporaryRoot, retryBudget);
                mkdirSync(temporaryRoot, { recursive: true });
                try {
                    for (const file of plugin.files) {
                        const bytes = readSeedFileBytes(source, plugin, file);
                        if (hashBytes(bytes) !== file.sha256) {
                            throw new Error(`Bundled plugin asset hash mismatch: ${plugin.definition.name}/${file.path}`);
                        }
                        const outputPath = join(temporaryRoot, ...file.path.split("/"));
                        mkdirSync(dirname(outputPath), { recursive: true });
                        writeFileSync(outputPath, bytes);
                        chmodSync(outputPath, modeForSeedFile(file.path, file.mode));
                    }
                    writeFileSync(join(temporaryRoot, SEED_MARKER_FILE), JSON.stringify(seedMarker(source, plugin), null, 2));
                    replaceSeedRoot(temporaryRoot, targetRoot, plugin, retryBudget);
                    writeOfficialPluginRuntimeManifest({
                        pluginName: plugin.definition.name,
                        retryBudget,
                        rootPath: targetRoot,
                    });
                }
                catch (error) {
                    try {
                        removeOfficialPluginCacheDirectory(temporaryRoot, retryBudget);
                    }
                    catch {
                    }
                    throw error;
                }
            }, { timeoutMs: Math.max(0, seedLockDeadlineAt - Date.now()) });
        }
        catch (error) {
            if (isTransientOfficialPluginCacheFsError(error) ||
                isOfficialPluginSeedLockTimeoutError(error) ||
                (isNotFoundFsError(error) && isSeedCurrent(targetRoot, plugin))) {
                warnCacheDegraded(input.logger, { error, operation: "seed_plugin", pluginId, targetRoot, });
                failedSeeds.push(plugin.definition);
                continue;
            }
            throw error;
        }
    }
    return failedSeeds;
}
function tryWriteOfficialPluginRuntimeManifest(input: { pluginName: string; retryBudget: OfficialPluginCacheRetryBudget; rootPath: string; }): boolean {
    try {
        writeOfficialPluginRuntimeManifest(input);
        return true;
    }
    catch (error) {
        if (isTransientOfficialPluginCacheFsError(error))
            throw error;
        return false;
    }
}
export function resolveOfficialPluginRoots(input: { env?: NodeJS.ProcessEnv; extraRoots?: string[]; logger?: Logger; storageRoot: string; suppressedBuiltins?: ReadonlySet<string>; }): string[] {
    const failedSeeds = seedBundledOfficialPlugins({ logger: input.logger, storageRoot: input.storageRoot, });
    const fallbackRoots = failedSeeds.flatMap((definition) => {
        if (`${definition.name}@${OFFICIAL_PLUGIN_MARKETPLACE}` === LCODE_CUA_OFFICIAL_PLUGIN_ID) {
            return [];
        }
        const fallbackRoot = findUsableOfficialPluginFallback(input.storageRoot, definition);
        return fallbackRoot ? [fallbackRoot] : [];
    });
    return uniquePaths([...(input.extraRoots ?? []), ...fallbackRoots]);
}
function warnCacheDegraded(logger: Logger | undefined, input: {
    error: NodeJS.ErrnoException;
    missingSeedPaths?: readonly string[];
    operation: "remove_suppressed_plugin" | "seed_plugin";
    pluginId: string;
    targetRoot: string;
}): void {
    logger?.warn("Official plugin cache operation degraded", {
        attempts: getOfficialPluginCacheRetryAttempts(input.error),
        degraded: true,
        errorCode: input.error.code,
        ...(input.missingSeedPaths ? { missingSeedPaths: input.missingSeedPaths } : {}),
        module: "bootstrap.official_plugin_cache",
        operation: input.operation,
        pluginId: input.pluginId,
        targetRoot: input.targetRoot,
    });
}
function uniquePaths(paths: string[]): string[] {
    return paths.filter((path, index) => paths.indexOf(path) === index);
}
const SEED_LOCK_TOTAL_BUDGET_MS = 15000;
