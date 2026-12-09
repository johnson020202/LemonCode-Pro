import { LCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID, lcodeProtocolNotifications, lcodePluginsReferenceCatalogParamsSchema, lcodePluginsResolveSuggestedReferenceParamsSchema, type LCodePluginReferenceCatalogEntry, type LCodePluginDiagnostic as SharedPluginDiagnostic, type LCodePluginsReferenceCatalogResult, type LCodePluginsResolveSuggestedReferenceResult } from "@lcode/shared";
import type { PluginReferenceCatalogEntry } from "@lcode/contracts";
import { buildPluginReferenceCatalog } from "@lcode/core";
import { getLCodePluginsOverview, resolveLCodePlugins, updateLCodePluginMarketplace } from "../plugins.js";
import { parseParams, requireSession, type LCodeProtocolAgentServerContext } from "./server-types.js";
export async function getPluginReferenceCatalog(context: LCodeProtocolAgentServerContext, rawParams: unknown, includeCategory = false): Promise<LCodePluginsReferenceCatalogResult> {
    const params = parseParams(lcodePluginsReferenceCatalogParamsSchema, rawParams);
    if (params.sessionId) {
        const record = requireSession(context, params.sessionId);
        const displayByPluginId = resolveReferenceListingDisplayByPluginId(params.workspace.workspacePath);
        return {
            authority: "session",
            plugins: record.app
                .getPluginReferenceCatalog()
                .plugins.map((entry) => toReferenceCatalogEntry(entry, displayByPluginId, includeCategory)),
        };
    }
    const outcome = resolveLCodePlugins({ workingDirectory: params.workspace.workspacePath, });
    const displayByPluginId = resolveReferenceListingDisplayByPluginId(params.workspace.workspacePath);
    return {
        authority: "workspace",
        plugins: buildPluginReferenceCatalog(outcome.plugins).plugins.map((entry) => toReferenceCatalogEntry(entry, displayByPluginId, includeCategory)),
    };
}
const SUGGESTED_PLUGIN_MARKETPLACE = LCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID;
const SUGGESTED_PLUGIN_MARKETPLACE_REFRESH_TIMEOUT_MS = 10000;
export async function resolveSuggestedPluginReference(context: LCodeProtocolAgentServerContext, rawParams: unknown, signal?: AbortSignal): Promise<LCodePluginsResolveSuggestedReferenceResult> {
    const params = parseParams(lcodePluginsResolveSuggestedReferenceParamsSchema, rawParams);
    const stableId = params.stableId.trim();
    const at = stableId.lastIndexOf("@");
    const pluginName = at > 0 ? stableId.slice(0, at) : "";
    const marketplace = at > 0 ? stableId.slice(at + 1) : "";
    const diagnostic = (code: string, message: string): SharedPluginDiagnostic => ({ code, message, severity: "error", pluginId: stableId, });
    const unavailable = (code: string, message: string) => ({ stableId, status: "unavailable" as const, diagnostics: [diagnostic(code, message)], });
    if (!pluginName ||
        marketplace !== SUGGESTED_PLUGIN_MARKETPLACE ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]*@[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(stableId)) {
        return unavailable("plugin_suggested_reference_untrusted_source", "\u63A8\u8350\u63D2\u4EF6\u4E0D\u662F\u53D7\u4FE1\u4EFB\u7684\u5B98\u65B9 zcode-plugins-official \u6765\u6E90");
    }
    const workingDirectory = params.workspace.workspacePath;
    const readState = () => {
        const outcome = resolveLCodePlugins({ logger: context.logger, workingDirectory });
        const entry = buildPluginReferenceCatalog(outcome.plugins).plugins.find((candidate) => candidate.pluginId === stableId);
        return { outcome, entry };
    };
    let displayByPluginId: Map<string, PluginReferenceListingDisplay> | undefined;
    const resolveIcon = () => {
        displayByPluginId ??= resolveReferenceListingDisplayByPluginId(workingDirectory);
        return displayByPluginId.get(stableId)?.icon;
    };
    const toResult = (entry: PluginReferenceCatalogEntry) => {
        const icon = resolveIcon();
        return {
            stableId,
            status: (entry.conflictingPluginIds.length > 0
                ? "conflict"
                : entry.enabled
                    ? "ready"
                    : "disabled") as "conflict" | "ready" | "disabled",
            marketplace,
            pluginName,
            sourceTrust: "official" as const,
            ...(icon ? { icon } : {}),
            diagnostics: entry.conflictingPluginIds.length > 0
                ? [
                    diagnostic("plugin_suggested_reference_conflict", "\u63A8\u8350\u63D2\u4EF6\u5B58\u5728\u540C\u540D\u51B2\u7A81\uFF0C\u4E0D\u80FD\u81EA\u52A8\u5B89\u88C5\u6216\u5F15\u7528"),
                ]
                : [],
        };
    };
    const initial = readState();
    if (initial.entry)
        return toResult(initial.entry);
    context.notify({ method: lcodeProtocolNotifications.pluginOperationProgress, params: { operationId: params.operationId, state: "refreshing" }, });
    const refreshController = new AbortController();
    const abortRefresh = () => refreshController.abort(signal?.reason);
    if (signal?.aborted)
        abortRefresh();
    else
        signal?.addEventListener("abort", abortRefresh, { once: true });
    let refreshTimedOut = false;
    let refreshTimeout: ReturnType<typeof setTimeout> | undefined;
    try {
        const refreshRequest = updateLCodePluginMarketplace({
            abortSignal: refreshController.signal,
            logger: context.logger,
            marketplace: SUGGESTED_PLUGIN_MARKETPLACE,
            workingDirectory,
        });
        const refreshTimeoutRequest = new Promise<never>((_, reject) => {
            refreshTimeout = setTimeout(() => {
                refreshTimedOut = true;
                const timeoutError = new Error("\u5237\u65B0 zcode-plugins-official \u8D85\u65F6\uFF0810000 ms\uFF09");
                timeoutError.name = "TimeoutError";
                refreshController.abort(timeoutError);
                reject(timeoutError);
            }, SUGGESTED_PLUGIN_MARKETPLACE_REFRESH_TIMEOUT_MS);
        });
        const refreshed = await Promise.race([refreshRequest, refreshTimeoutRequest]);
        if (signal?.aborted)
            return unavailable("plugin_operation_cancelled", "\u63D2\u4EF6\u64CD\u4F5C\u5DF2\u53D6\u6D88");
        const failure = refreshed.diagnostics.find((item) => item.pluginId === SUGGESTED_PLUGIN_MARKETPLACE);
        if (failure)
            return unavailable("marketplace_refresh_failed", failure.message);
    }
    catch (error) {
        if (refreshTimedOut) {
            return unavailable("marketplace_refresh_failed", error instanceof Error ? error.message : String(error));
        }
        if (signal?.aborted) {
            return unavailable("plugin_operation_cancelled", "\u63D2\u4EF6\u64CD\u4F5C\u5DF2\u53D6\u6D88");
        }
        return unavailable("marketplace_refresh_failed", error instanceof Error ? error.message : String(error));
    }
    finally {
        if (refreshTimeout !== undefined)
            clearTimeout(refreshTimeout);
        signal?.removeEventListener("abort", abortRefresh);
    }
    const afterRefresh = readState();
    if (afterRefresh.entry)
        return toResult(afterRefresh.entry);
    const overview = getLCodePluginsOverview({ logger: context.logger, workingDirectory });
    const candidate = overview.availablePlugins.find((item) => item.id === stableId);
    if (!candidate ||
        candidate.name !== pluginName ||
        candidate.marketplace !== SUGGESTED_PLUGIN_MARKETPLACE) {
        return unavailable("plugin_suggested_reference_not_listed", "\u5237\u65B0\u540E\u7684\u5B98\u65B9\u76EE\u5F55\u4E2D\u672A\u627E\u5230\u8BE5\u63D2\u4EF6");
    }
    const icon = candidate.listing?.icon?.trim();
    return {
        stableId,
        status: "missing",
        marketplace: SUGGESTED_PLUGIN_MARKETPLACE,
        pluginName: candidate.name,
        sourceTrust: "official",
        ...(icon ? { icon } : {}),
        ...(candidate.listing ? { listing: candidate.listing } : {}),
        diagnostics: [],
    };
}
interface PluginReferenceListingDisplay {
    category?: string;
    icon?: string;
    displayName?: string;
    displayNameI18n?: Record<string, string>;
    description?: string;
    descriptionI18n?: Record<string, string>;
}
function resolveReferenceListingDisplayByPluginId(workspacePath: string): Map<string, PluginReferenceListingDisplay> {
    const overview = getLCodePluginsOverview({ workingDirectory: workspacePath });
    const displayByPluginId = new Map<string, PluginReferenceListingDisplay>();
    for (const plugin of [ ...overview.availablePlugins, ...overview.installedPlugins, ...overview.restorableBuiltins, ]) {
        const category = plugin.listing?.category?.trim();
        const icon = plugin.listing?.icon?.trim();
        const displayName = plugin.listing?.displayName?.trim();
        const displayNameI18n = plugin.listing?.displayNameI18n;
        const description = plugin.description?.trim();
        const descriptionI18n = plugin.listing?.descriptionI18n;
        if (!category && !icon && !displayName && !displayNameI18n && !description && !descriptionI18n)
            continue;
        displayByPluginId.set(plugin.id, {
            ...displayByPluginId.get(plugin.id),
            ...(category ? { category } : {}),
            ...(icon ? { icon } : {}),
            ...(displayName ? { displayName } : {}),
            ...(displayNameI18n ? { displayNameI18n } : {}),
            ...(description ? { description } : {}),
            ...(descriptionI18n ? { descriptionI18n } : {}),
        });
    }
    return displayByPluginId;
}
function toReferenceCatalogEntry(entry: PluginReferenceCatalogEntry, displayByPluginId: ReadonlyMap<string, PluginReferenceListingDisplay>, includeCategory = false): LCodePluginReferenceCatalogEntry {
    const display = displayByPluginId.get(entry.pluginId);
    return {
        ...(includeCategory ? { category: display?.category ?? "other" } : {}),
        pluginId: entry.pluginId,
        name: entry.name,
        marketplace: entry.marketplace,
        ...(display?.icon ? { icon: display.icon } : {}),
        ...(display?.displayName ? { displayName: display.displayName } : {}),
        ...(display?.displayNameI18n ? { displayNameI18n: display.displayNameI18n } : {}),
        ...(display?.description ? { description: display.description } : {}),
        ...(display?.descriptionI18n ? { descriptionI18n: display.descriptionI18n } : {}),
        enabled: entry.enabled,
        conflictingPluginIds: entry.conflictingPluginIds,
        skillQualifiedNames: entry.skillQualifiedNames,
        mcpServerNames: entry.mcpServerNames,
        subagentNames: entry.subagentNames ?? [],
    };
}
