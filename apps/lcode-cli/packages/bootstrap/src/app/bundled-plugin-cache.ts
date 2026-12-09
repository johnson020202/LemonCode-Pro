import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { writeBundledOfficialMarketplacePartitionSync } from "@lcode/adapters";
import { type OfficialPluginCacheRetryBudget, removeOfficialPluginCacheDirectory, renameOfficialPluginCachePath } from "./official-plugin-cache-fs.js";
import { type OfficialPluginDefinition } from "./official-plugin-definitions.js";
import { readSeedFileBytes } from "./bundled-plugin-source.js";
import { OFFICIAL_PLUGIN_MARKETPLACE, type OfficialPluginSeedPluginSource, type OfficialPluginSeedSource } from "./bundled-plugin-types.js";
export const SEED_MARKER_FILE = ".lcode-plugin-seed.json";
export function writeOfficialMarketplace(storageRoot: string, source: OfficialPluginSeedSource): void {
    writeBundledOfficialMarketplacePartitionSync({
        manifest: {
            name: OFFICIAL_PLUGIN_MARKETPLACE,
            plugins: source.plugins.map((plugin) => {
                const description = readSeedPluginDescription(source, plugin);
                return {
                    cachePath: officialPluginCacheRoot(storageRoot, plugin.definition),
                    ...(description ? { description } : {}),
                    name: plugin.definition.name,
                    source: source.kind,
                    version: plugin.definition.version,
                    ...plugin.definition.listing,
                };
            }),
            version: 1,
        },
        storageRoot,
    });
}
function readSeedPluginDescription(source: OfficialPluginSeedSource, plugin: OfficialPluginSeedPluginSource): string | undefined {
    const manifestFile = plugin.files.find((file) => file.path === ".lcode-plugin/plugin.json");
    if (!manifestFile)
        return undefined;
    try {
        const parsed = JSON.parse(readSeedFileBytes(source, plugin, manifestFile).toString("utf8")) as { description?: unknown; };
        return typeof parsed.description === "string" && parsed.description.trim().length > 0
            ? parsed.description
            : undefined;
    }
    catch {
        return undefined;
    }
}
export function isSeedCurrent(targetRoot: string, plugin: OfficialPluginSeedPluginSource): boolean {
    const markerPath = join(targetRoot, SEED_MARKER_FILE);
    if (!existsSync(markerPath))
        return false;
    try {
        const marker = JSON.parse(readFileSync(markerPath, "utf8")) as ReturnType<typeof seedMarker>;
        return marker.hash === plugin.hash && marker.pluginVersion === plugin.definition.version;
    }
    catch {
        return false;
    }
}
function isSeedUsable(targetRoot: string, definition: OfficialPluginDefinition): boolean {
    try {
        const manifest = JSON.parse(readFileSync(join(targetRoot, ".lcode-plugin", "plugin.json"), "utf8")) as { name?: unknown; };
        if (manifest.name !== definition.name)
            return false;
    }
    catch {
        return false;
    }
    return (definition.requiredSeedPaths ?? []).every((requiredPath) => existsSync(join(targetRoot, ...requiredPath.split("/"))));
}
export function findUsableOfficialPluginFallback(storageRoot: string, definition: OfficialPluginDefinition): string | undefined {
    const targetRoot = officialPluginCacheRoot(storageRoot, definition);
    if (isSeedUsable(targetRoot, definition))
        return undefined;
    let entries;
    try {
        entries = readdirSync(dirname(targetRoot), { withFileTypes: true });
    }
    catch (error) {
        if (isNotFoundFsError(error))
            return undefined;
        throw error;
    }
    return entries
        .filter((entry) => entry.isDirectory() &&
        entry.name !== definition.version &&
        !entry.name.includes(".backup") &&
        !entry.name.includes(".seed-lock") &&
        !entry.name.includes(".tmp-"))
        .sort((left, right) => right.name.localeCompare(left.name, undefined, { numeric: true, sensitivity: "base" }))
        .map((entry) => join(dirname(targetRoot), entry.name))
        .find((rootPath) => isSeedUsable(rootPath, definition));
}
export function replaceSeedRoot(temporaryRoot: string, targetRoot: string, plugin: OfficialPluginSeedPluginSource, retryBudget: OfficialPluginCacheRetryBudget): void {
    const backupRoot = createSeedBackupRoot(targetRoot);
    let movedTargetToBackup = false;
    mkdirSync(dirname(targetRoot), { recursive: true });
    if (existsSync(targetRoot)) {
        try {
            renameOfficialPluginCachePath(targetRoot, backupRoot, retryBudget);
            movedTargetToBackup = true;
        }
        catch (error) {
            if (!isNotFoundFsError(error))
                throw error;
        }
    }
    try {
        renameOfficialPluginCachePath(temporaryRoot, targetRoot, retryBudget);
    }
    catch (error) {
        if (isSeedCurrent(targetRoot, plugin)) {
            removeOfficialPluginCacheDirectory(temporaryRoot, retryBudget);
            if (movedTargetToBackup) {
                removeOfficialPluginCacheDirectory(backupRoot, retryBudget);
            }
            cleanupLegacySeedBackup(targetRoot, retryBudget);
            return;
        }
        if (movedTargetToBackup && !existsSync(targetRoot) && existsSync(backupRoot)) {
            renameOfficialPluginCachePath(backupRoot, targetRoot, retryBudget);
        }
        throw error;
    }
    if (movedTargetToBackup) {
        removeOfficialPluginCacheDirectory(backupRoot, retryBudget);
    }
    cleanupLegacySeedBackup(targetRoot, retryBudget);
}
export function cleanupLegacySeedBackup(targetRoot: string, retryBudget: OfficialPluginCacheRetryBudget): void {
    const backupRoot = `${targetRoot}.backup`;
    if (!existsSync(backupRoot))
        return;
    removeOfficialPluginCacheDirectory(backupRoot, retryBudget);
}
function createSeedBackupRoot(targetRoot: string): string {
    return `${targetRoot}.backup-${process.pid}-${Date.now()}`;
}
export function isNotFoundFsError(error: unknown): error is NodeJS.ErrnoException {
    return (typeof error === "object" &&
        error !== null &&
        String((error as NodeJS.ErrnoException).code) === "ENOENT");
}
export function seedMarker(source: OfficialPluginSeedSource, plugin: OfficialPluginSeedPluginSource) {
    return {
        hash: plugin.hash,
        marketplace: OFFICIAL_PLUGIN_MARKETPLACE,
        plugin: plugin.definition.name,
        pluginVersion: plugin.definition.version,
        source: source.kind,
        version: 1,
    };
}
export function officialPluginCacheRoot(storageRoot: string, definition: OfficialPluginDefinition): string {
    return join(storageRoot, "cache", OFFICIAL_PLUGIN_MARKETPLACE, definition.name, definition.version);
}
