import { readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { PluginManifest } from "@lcode/contracts";
import { isRecord } from "./helpers.js";
import { DEFAULT_VERSION, findPluginManifestPath, writeJsonFile } from "./marketplace-files.js";
import type { PluginMarketplaceEntry } from "./marketplace-types.js";
export const PLUGIN_NAME_PATTERN = /^[a-z0-9][a-z0-9._-]{0,127}$/;
export async function ensureMarketplaceEntryManifest(input: { entry: PluginMarketplaceEntry; target: string; }): Promise<void> {
    if (findPluginManifestPath(input.target))
        return;
    if (input.entry.strict !== false)
        return;
    const manifestDir = join(input.target, ".claude-plugin");
    await mkdir(manifestDir, { recursive: true });
    await writeJsonFile(join(manifestDir, "plugin.json"), createManifestFromMarketplaceEntry(input.entry));
}
export function assertZipPluginInstallRoot(rootPath: string, entry: PluginMarketplaceEntry, marketplace: string): void {
    const loaded = readPluginManifestFromRoot(rootPath, entry);
    const pluginId = `${entry.name}@${marketplace}`;
    if (!loaded) {
        throw new Error(`Plugin manifest not found: ${pluginId}`);
    }
    if (loaded.manifest.name !== entry.name) {
        throw new Error(`Plugin manifest name '${loaded.manifest.name}' does not match marketplace entry '${entry.name}'`);
    }
}
export function createManifestFromMarketplaceEntry(entry: PluginMarketplaceEntry): Record<string, unknown> {
    const raw = { ...entry.raw };
    delete raw.source;
    delete raw.category;
    delete raw.tags;
    delete raw.strict;
    delete raw.displayName;
    delete raw.displayName_i18n;
    delete raw.description_i18n;
    delete raw.icon;
    delete raw.privacyPolicy;
    delete raw.termsOfService;
    delete raw.heroImage;
    delete raw.examplePrompts;
    delete raw.examplePrompts_i18n;
    delete raw.requiresPaidPlan;
    return { ...raw, name: entry.name, version: entry.version ?? DEFAULT_VERSION, };
}
export function resolveInstalledPluginVersion(rootPath: string, entry: PluginMarketplaceEntry): string {
    const manifestPath = findPluginManifestPath(rootPath);
    if (manifestPath) {
        try {
            const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as unknown;
            if (isRecord(parsed) &&
                typeof parsed.version === "string" &&
                parsed.version.trim().length > 0) {
                return parsed.version;
            }
        }
        catch {
        }
    }
    return entry.version ?? DEFAULT_VERSION;
}
export function readPluginManifestFromRoot(rootPath: string, entry: PluginMarketplaceEntry): { manifest: PluginManifest; manifestPath?: string; } | null {
    const manifestPath = findPluginManifestPath(rootPath);
    if (manifestPath) {
        const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as unknown;
        if (!isRecord(parsed))
            throw new Error("Plugin manifest must be a JSON object");
        const name = typeof parsed.name === "string" ? parsed.name.trim() : "";
        if (!PLUGIN_NAME_PATTERN.test(name))
            throw new Error(`Invalid plugin name: ${name}`);
        return {
            manifest: { ...parsed, name, version: typeof parsed.version === "string" ? parsed.version : DEFAULT_VERSION, } as PluginManifest,
            manifestPath,
        };
    }
    if (entry.strict === false) {
        const rawManifest = createManifestFromMarketplaceEntry(entry);
        return { manifest: rawManifest as unknown as PluginManifest, };
    }
    return null;
}
