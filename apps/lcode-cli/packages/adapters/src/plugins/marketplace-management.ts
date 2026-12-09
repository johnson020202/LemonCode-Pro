import { isOfficialMarketplaceId, LCODE_OFFICIAL_PLUGIN_MARKETPLACE } from "@lcode/contracts";
import { appendPluginSourceCleanupError, cleanupPluginSourceBestEffort } from "./helpers.js";
import type { AtomicDirectoryActivation } from "./atomic-directory.js";
import { throwIfPluginOperationAborted } from "./marketplace-files.js";
import { ensureDefaultPluginMarketplaces, loadKnownMarketplacesSync, loadMarketplaceManifestSync, persistMarketplaceRefreshFailure, stageMarketplaceDirectoryPlugins, stageMarketplaceManifest, upsertKnownMarketplace, writeKnownMarketplaces } from "./marketplace-storage.js";
import { parseRequiredMarketplaceManifest } from "./marketplace-manifest.js";
import { loadMarketplaceFromSource } from "./marketplace-source.js";
import { toValidationDiagnostic } from "./marketplace-errors.js";
import { writeCdnOfficialMarketplacePartitionSync } from "./official-marketplace.js";
import type { KnownMarketplaceActivation, KnownMarketplaceRecord, LoadMarketplaceResult, MarketplaceSource } from "./marketplace-types.js";
export async function ensureMarketplaceManifestAvailable(input: { marketplace: string; signal?: AbortSignal; storageRoot: string; }): Promise<KnownMarketplaceRecord | null> {
    throwIfPluginOperationAborted(input.signal);
    ensureDefaultPluginMarketplaces(input.storageRoot);
    if (loadMarketplaceManifestSync(input.storageRoot, input.marketplace)) {
        return (loadKnownMarketplacesSync(input.storageRoot).find((record) => record.id === input.marketplace) ?? null);
    }
    const record = loadKnownMarketplacesSync(input.storageRoot).find((item) => item.id === input.marketplace);
    if (!record)
        return null;
    return await addMarketplace({ signal: input.signal, source: record.source, storageRoot: input.storageRoot, trustedId: record.id, });
}
export async function addMarketplace(input: { expectedId?: string; signal?: AbortSignal; source: MarketplaceSource; storageRoot: string; trustedId?: string; }): Promise<KnownMarketplaceRecord> {
    throwIfPluginOperationAborted(input.signal);
    const operationSignal = input.signal;
    let loaded: LoadMarketplaceResult | undefined;
    let knownMarketplaceActivation: KnownMarketplaceActivation | undefined;
    let marketplaceActivation: AtomicDirectoryActivation | undefined;
    try {
        loaded = await loadMarketplaceFromSource(input.source, input.storageRoot, { persist: false, signal: operationSignal, });
        throwIfPluginOperationAborted(operationSignal);
        if (isOfficialMarketplaceId(loaded.manifest.name) && loaded.manifest.name !== input.trustedId) {
            throw new Error(`Cannot add a marketplace named "${loaded.manifest.name}": that id is reserved for the official marketplace.`);
        }
        if (input.expectedId && loaded.manifest.name !== input.expectedId) {
            throw new Error(`Marketplace declaration id mismatch: expected ${input.expectedId}, received ${loaded.manifest.name}`);
        }
        if (input.trustedId === LCODE_OFFICIAL_PLUGIN_MARKETPLACE &&
            loaded.manifest.name !== LCODE_OFFICIAL_PLUGIN_MARKETPLACE) {
            throw new Error(`Official marketplace source must provide ${LCODE_OFFICIAL_PLUGIN_MARKETPLACE}, received ${loaded.manifest.name}`);
        }
        const persistedManifest = loaded.manifest.name === LCODE_OFFICIAL_PLUGIN_MARKETPLACE
            ? parseRequiredMarketplaceManifest(writeCdnOfficialMarketplacePartitionSync({ manifest: loaded.manifest.raw, storageRoot: input.storageRoot, }))
            : loaded.manifest;
        if (loaded.sourceRoot) {
            marketplaceActivation = await stageMarketplaceDirectoryPlugins(loaded.sourceRoot, input.storageRoot, loaded.manifest.name, persistedManifest.raw, operationSignal);
        }
        else if (loaded.manifest.name !== LCODE_OFFICIAL_PLUGIN_MARKETPLACE) {
            marketplaceActivation = await stageMarketplaceManifest(input.storageRoot, loaded.manifest.name, loaded.manifest.raw, operationSignal);
        }
        throwIfPluginOperationAborted(operationSignal);
        const now = new Date().toISOString();
        const record: KnownMarketplaceRecord = {
            id: loaded.manifest.name,
            source: input.source,
            name: loaded.manifest.name,
            ...(loaded.manifest.description ? { description: loaded.manifest.description } : {}),
            addedAt: now,
            lastUpdated: now,
            pluginCount: persistedManifest.plugins.length,
            ...(marketplaceActivation ? { cacheTransactionId: marketplaceActivation.transactionId } : {}),
        };
        knownMarketplaceActivation = await upsertKnownMarketplace(input.storageRoot, record);
        if (marketplaceActivation) {
            throwIfPluginOperationAborted(operationSignal);
        }
        await marketplaceActivation?.finalize();
        knownMarketplaceActivation.finalize();
        return record;
    }
    catch (error) {
        let rollbackError: unknown;
        try {
            await knownMarketplaceActivation?.rollback();
        }
        catch (currentRollbackError) {
            rollbackError = currentRollbackError;
        }
        try {
            if (rollbackError === undefined) {
                await marketplaceActivation?.rollback();
            }
            else {
                await marketplaceActivation?.finalize();
            }
        }
        catch (currentRollbackError) {
            rollbackError =
                rollbackError === undefined
                    ? currentRollbackError
                    : appendPluginSourceCleanupError(currentRollbackError, rollbackError);
        }
        throw appendPluginSourceCleanupError(error, rollbackError);
    }
    finally {
        await cleanupPluginSourceBestEffort(loaded?.cleanup);
    }
}
export async function updateMarketplace(input: { marketplace?: string; signal?: AbortSignal; storageRoot: string; }): Promise<KnownMarketplaceRecord[]> {
    ensureDefaultPluginMarketplaces(input.storageRoot);
    const known = loadKnownMarketplacesSync(input.storageRoot);
    const selected = input.marketplace
        ? known.filter((record) => record.id === input.marketplace)
        : known;
    if (input.marketplace && selected.length === 0) {
        throw new Error(`Marketplace not found: ${input.marketplace}`);
    }
    const updated: KnownMarketplaceRecord[] = [];
    for (const record of selected) {
        throwIfPluginOperationAborted(input.signal);
        try {
            updated.push(await addMarketplace({
                signal: input.signal,
                source: record.source,
                storageRoot: input.storageRoot,
                trustedId: record.id,
            }));
        }
        catch (error) {
            if (input.signal?.aborted)
                throw error;
            const diagnostic = toValidationDiagnostic(error, record.id);
            await persistMarketplaceRefreshFailure(input.storageRoot, record.id, { code: diagnostic.code, failedAt: new Date().toISOString(), message: diagnostic.message, });
        }
    }
    return updated;
}
export async function removeMarketplace(input: { marketplace: string; storageRoot: string; }): Promise<void> {
    const known = loadKnownMarketplacesSync(input.storageRoot).filter((record) => record.id !== input.marketplace);
    await writeKnownMarketplaces(input.storageRoot, known);
}
