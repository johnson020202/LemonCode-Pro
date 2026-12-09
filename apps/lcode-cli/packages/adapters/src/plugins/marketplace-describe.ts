import type { PluginDiagnostic, PluginManifest } from "@lcode/contracts";
import { cleanupPluginSourceBestEffort, directoryExists } from "./helpers.js";
import { enumeratePluginComponents, type PluginComponentGroup } from "./plugin-components.js";
import { getMarketplaceManifestPath } from "./marketplace-files.js";
import { loadMarketplaceManifestSync } from "./marketplace-storage.js";
import { loadInstalledPluginsSync, resolveInstalledPluginRoot } from "./marketplace-installed-storage.js";
import { ensureMarketplaceManifestAvailable } from "./marketplace-management.js";
import { normalizeAuthorValue } from "./marketplace-manifest.js";
import { resolvePluginSourceRoot } from "./marketplace-plugin-source.js";
import { readPluginManifestFromRoot } from "./marketplace-plugin-manifest.js";
import { toValidationDiagnostic } from "./marketplace-errors.js";
import type { DescribeMarketplacePluginResult, PluginManifestDisplayMetadata, PluginMarketplaceEntry, PluginMarketplaceManifest, PluginValidationDiagnostic, ResolvedPluginSourceRoot } from "./marketplace-types.js";
export async function describeMarketplacePlugin(input: { marketplace: string; name: string; storageRoot: string; }): Promise<DescribeMarketplacePluginResult> {
  const diagnostics: PluginValidationDiagnostic[] = [];
  const pluginId = `${input.name}@${input.marketplace}`;
  const installedRecord = loadInstalledPluginsSync(input.storageRoot).plugins.find(
    (record) => record.marketplace === input.marketplace && record.name === input.name,
  );
  if (installedRecord) {
    const rootPath = resolveInstalledPluginRoot(input.storageRoot, installedRecord);
    if (directoryExists(rootPath)) {
      const read = readComponentsAtRoot({ diagnostics, marketplace: input.marketplace, rootPath, });
      return { components: read.components, diagnostics, ...(read.metadata ? { metadata: read.metadata } : {}), };
    }
  }
  let manifest: PluginMarketplaceManifest | null = null;
  try {
    await ensureMarketplaceManifestAvailable({ marketplace: input.marketplace, storageRoot: input.storageRoot, });
    manifest = loadMarketplaceManifestSync(input.storageRoot, input.marketplace);
  } catch (error) {
    diagnostics.push(toValidationDiagnostic(error, pluginId));
    return { components: [], diagnostics };
  }
  if (!manifest) {
    diagnostics.push({
      code: "plugin_marketplace_invalid",
      message: `Marketplace not found: ${input.marketplace}`,
      path: getMarketplaceManifestPath(input.storageRoot, input.marketplace),
      severity: "error",
    });
    return { components: [], diagnostics };
  }
  const entry = manifest.plugins.find((candidate) => candidate.name === input.name);
  if (!entry) {
    diagnostics.push({
      code: "plugin_not_found",
      message: `Plugin not found: ${pluginId}`,
      path: getMarketplaceManifestPath(input.storageRoot, input.marketplace),
      severity: "error",
    });
    return { components: [], diagnostics };
  }
  let resolved: ResolvedPluginSourceRoot | null = null;
  try {
    resolved = await resolvePluginSourceRoot({ entry, marketplace: input.marketplace, storageRoot: input.storageRoot, });
    const read = readComponentsAtRoot({ diagnostics, entry, marketplace: input.marketplace, rootPath: resolved.path, });
    return { components: read.components, diagnostics, ...(read.metadata ? { metadata: read.metadata } : {}), };
  } catch (error) {
    diagnostics.push(toValidationDiagnostic(error, pluginId));
    return { components: [], diagnostics };
  } finally {
    await cleanupPluginSourceBestEffort(resolved?.cleanup);
  }
}
export function readComponentsAtRoot(input: { diagnostics: PluginValidationDiagnostic[]; entry?: PluginMarketplaceEntry; marketplace: string; rootPath: string; }): { components: PluginComponentGroup[]; metadata?: PluginManifestDisplayMetadata } {
  let loadedManifest: { manifest: PluginManifest; manifestPath?: string } | null = null;
  try {
    loadedManifest = readPluginManifestFromRoot(
      input.rootPath,
      input.entry ?? { name: "__describe__", raw: {} },
    );
  } catch {
    loadedManifest = null;
  }
  const loaded = loadedManifest
    ? {
        id: `${loadedManifest.manifest.name}@${input.marketplace}`,
        manifest: loadedManifest.manifest,
        manifestPath: loadedManifest.manifestPath ?? input.rootPath,
        marketplace: input.marketplace,
        rootPath: input.rootPath,
        source: "cache" as const,
      }
    : undefined;
  const components = enumeratePluginComponents(input.rootPath, loadedManifest?.manifest ?? null, { diagnostics: input.diagnostics as PluginDiagnostic[], ...(loaded ? { loaded } : {}), });
  const metadata = loadedManifest ? toManifestDisplayMetadata(loadedManifest.manifest) : undefined;
  return { components, ...(metadata ? { metadata } : {}) };
}
export function toManifestDisplayMetadata(
  manifest: PluginManifest,
): PluginManifestDisplayMetadata | undefined {
  const author = normalizeAuthorValue(manifest.author);
  const homepage =
    typeof manifest.homepage === "string" && manifest.homepage.trim().length > 0
      ? manifest.homepage
      : undefined;
  const metadata: PluginManifestDisplayMetadata = {
    ...(author?.name ? { author: author.name } : {}),
    ...(author?.url ? { authorUrl: author.url } : {}),
    ...(homepage ? { homepage } : {}),
    ...(manifest.version ? { version: manifest.version } : {}),
  };
  return Object.keys(metadata).length > 0 ? metadata : undefined;
}
