import { comparePluginUpdate, ensureDefaultPluginMarketplaces, discoverNodePluginsSync, listInstalledPluginRecords, loadKnownMarketplacesSync, loadMarketplaceManifestSync, parseEntryStoreListing, readPluginSourceIdentityPin, type PluginMarketplaceEntry } from "@lcode/adapters/plugins";
import type { PluginLoadOutcome, PluginStoreListing } from "@lcode/contracts";
import { LCODE_OFFICIAL_PLUGIN_MARKETPLACE } from "@lcode/contracts";
import { resolveOfficialPluginRoots } from "./bundled-plugins.js";
import { DEFAULT_ENABLED_OFFICIAL_PLUGIN_IDS, OFFICIAL_NODE_REPL_HOST_PLUGIN_NAME, OFFICIAL_PLUGIN_DEFINITIONS } from "./official-plugin-definitions.js";
import { type ResolveLCodePluginsOptions, type ListLCodePluginsOptions, type LCodeMarketplaceSummaryData, type LCodeAvailablePluginData, type LCodePluginsOverviewData } from "./plugin-management-types.js";
import { resolvePluginContext } from "./plugin-management-context.js";
import { toMarketplaceSummaryData, toAvailablePluginData, toInstalledPluginData } from "./plugin-catalog-data.js";
import { resolveEffectiveMarketplaceRecords, resolveMarketplaceDeclarationDiagnostics } from "./plugin-marketplace-sources.js";
function countVisibleMarketplacePlugins(marketplaceId: string, plugins: readonly { name: string; }[] | undefined): number | undefined {
    if (!plugins)
        return undefined;
    if (marketplaceId !== LCODE_OFFICIAL_PLUGIN_MARKETPLACE)
        return plugins.length;
    return plugins.filter((entry) => entry.name !== OFFICIAL_NODE_REPL_HOST_PLUGIN_NAME).length;
}
export function resolveLCodePlugins(options: ResolveLCodePluginsOptions = {}): PluginLoadOutcome {
    const { configResult, pluginStorageRoot, workingDirectory } = resolvePluginContext(options);
    return discoverNodePluginsSync({
        config: configResult.config.plugins,
        env: options.env ?? process.env,
        officialPluginRoots: resolveOfficialPluginRoots({
            extraRoots: options.officialPluginRoots,
            logger: options.logger,
            storageRoot: pluginStorageRoot,
            suppressedBuiltins: new Set(configResult.config.plugins.suppressedBuiltins),
        }),
        officialPluginsEnabledByDefault: DEFAULT_ENABLED_OFFICIAL_PLUGIN_IDS,
        storageRoot: pluginStorageRoot,
        workingDirectory,
    });
}
export function getLCodePluginsOverview(options: ResolveLCodePluginsOptions = {}): LCodePluginsOverviewData {
    const { configResult, pluginStorageRoot, workingDirectory } = resolvePluginContext(options);
    ensureDefaultPluginMarketplaces(pluginStorageRoot);
    const outcome = resolveLCodePlugins({ ...options, configResult, pluginStorageRoot, });
    const known = loadKnownMarketplacesSync(pluginStorageRoot);
    const effectiveMarketplaces = resolveEffectiveMarketplaceRecords({ configResult, known, workingDirectory, });
    const marketplaceDeclarationDiagnostics = resolveMarketplaceDeclarationDiagnostics({ configResult, known, workingDirectory, });
    const installed = listInstalledPluginRecords(pluginStorageRoot);
    const installedIds = new Set(installed.map((record) => record.id));
    const catalogs: Array<{ summary: LCodeMarketplaceSummaryData; entries: PluginMarketplaceEntry[]; }> = [];
    for (const { record, useCachedManifest } of effectiveMarketplaces) {
        const manifest = useCachedManifest
            ? loadMarketplaceManifestSync(pluginStorageRoot, record.id)
            : null;
        catalogs.push({
            summary: toMarketplaceSummaryData(record, manifest?.featured, countVisibleMarketplacePlugins(record.id, manifest?.plugins)),
            entries: manifest?.plugins ?? [],
        });
    }
    const latestPinByPluginId = new Map<string, { version?: string; sha?: string; }>();
    const listingByPluginId = new Map<string, PluginStoreListing>();
    const availablePlugins = catalogs.flatMap((catalog) => catalog.entries.map((entry) => {
        const data = toAvailablePluginData(entry, catalog.summary.id, installedIds);
        latestPinByPluginId.set(data.id, {
            ...(entry.version ? { version: entry.version } : {}),
            ...(readPluginSourceIdentityPin(entry.source)
                ? { sha: readPluginSourceIdentityPin(entry.source) }
                : {}),
        });
        if (entry.listing)
            listingByPluginId.set(data.id, entry.listing);
        return data;
    }));
    const loadedById = new Map(outcome.plugins.map((plugin) => [plugin.id, plugin]));
    const suppressed = new Set(configResult.config.plugins.suppressedBuiltins);
    const restorableBuiltins: LCodeAvailablePluginData[] = OFFICIAL_PLUGIN_DEFINITIONS.filter((def) => suppressed.has(`${def.name}@${LCODE_OFFICIAL_PLUGIN_MARKETPLACE}`)).map((def) => {
        const listing = def.listing
            ? parseEntryStoreListing({ name: def.name, ...def.listing })
            : undefined;
        return {
            id: `${def.name}@${LCODE_OFFICIAL_PLUGIN_MARKETPLACE}`,
            name: def.name,
            marketplace: LCODE_OFFICIAL_PLUGIN_MARKETPLACE,
            version: def.version,
            installed: false,
            ...(listing ? { listing } : {}),
        };
    });
    return {
        marketplaces: catalogs.map((catalog) => catalog.summary),
        availablePlugins,
        installedPlugins: installed.map((record) => {
            const enabled = configResult.config.plugins.enabledPlugins[record.id] ?? false;
            const data = toInstalledPluginData(record, enabled, loadedById.get(record.id));
            const pin = latestPinByPluginId.get(record.id);
            const installedSha = readPluginSourceIdentityPin(record.source);
            const updateStatus = comparePluginUpdate({
                installedVersion: data.version,
                installedSha,
                latestVersion: pin?.version,
                latestSha: pin?.sha,
            });
            const latestLabel = pin?.version ?? (pin?.sha ? pin.sha.slice(0, 7) : undefined);
            const listing = listingByPluginId.get(record.id);
            return {
                ...data,
                updateStatus,
                ...(latestLabel ? { latestVersion: latestLabel } : {}),
                ...(listing ? { listing } : {}),
            };
        }),
        restorableBuiltins,
        diagnostics: [
            ...outcome.diagnostics,
            ...marketplaceDeclarationDiagnostics,
            ...known.flatMap((record): PluginLoadOutcome["diagnostics"] => record.lastRefreshFailure
                ? [
                    {
                        code: record.lastRefreshFailure.code,
                        message: record.lastRefreshFailure.message,
                        pluginId: record.id,
                        severity: "error",
                    },
                ]
                : []),
        ],
    };
}
export function listLCodePlugins(options: ListLCodePluginsOptions = {}): PluginLoadOutcome {
    const outcome = resolveLCodePlugins(options);
    const { pluginStorageRoot } = resolvePluginContext(options);
    return { ...outcome, pluginListingsById: loadPluginListingsById(pluginStorageRoot), };
}
function loadPluginListingsById(storageRoot: string): Record<string, PluginStoreListing> {
    const listings = new Map<string, PluginStoreListing>();
    for (const definition of OFFICIAL_PLUGIN_DEFINITIONS) {
        if (!definition.listing)
            continue;
        const listing = parseEntryStoreListing({ name: definition.name, ...definition.listing });
        if (listing) {
            listings.set(`${definition.name}@${LCODE_OFFICIAL_PLUGIN_MARKETPLACE}`, listing);
        }
    }
    for (const marketplace of loadKnownMarketplacesSync(storageRoot)) {
        const manifest = loadMarketplaceManifestSync(storageRoot, marketplace.id);
        for (const entry of manifest?.plugins ?? []) {
            if (entry.listing)
                listings.set(`${entry.name}@${marketplace.id}`, entry.listing);
        }
    }
    return Object.fromEntries(listings);
}
