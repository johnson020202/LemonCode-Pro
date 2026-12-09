import { create } from "zustand";
import type { LCodeAvailablePluginSummary, LCodeInstalledPluginSummary, LCodePluginDiagnostic, LCodePluginInfo, LCodePluginMarketplaceSummary, LCodePluginScope, LCodePluginsDescribeResult } from "@lcode/shared";
import type { IPluginManagementService } from "@lcode/services";
import { logger } from "@/logger.js";
import { loadInto, runWorkspaceOperation } from "@/store/pluginManagementStoreLoading.js";
import { setPluginEnabledOptimistically } from "@/store/pluginManagementStoreEnabled.js";
export interface PluginDescribeEntry { status: "loading" | "loaded" | "error"; data?: LCodePluginsDescribeResult; error?: string; }
export interface PluginManagementState {
    workspacePath: string | null;
    workspaceIdentity: string | null;
    configScope: LCodePluginScope | null;
    plugins: LCodePluginInfo[];
    marketplaces: LCodePluginMarketplaceSummary[];
    marketplaceAvailabilityKnown: boolean;
    availablePlugins: LCodeAvailablePluginSummary[];
    installedPlugins: LCodeInstalledPluginSummary[];
    restorableBuiltins: LCodeAvailablePluginSummary[];
    diagnostics: LCodePluginDiagnostic[];
    loading: boolean;
    error: string | null;
    lastFailedPluginId: string | null;
    togglingPluginId: string | null;
    operationId: string | null;
    operationVersion: number;
    describeCache: Record<string, PluginDescribeEntry>;
    initialize: (params: {
        workspacePath: string;
        workspaceIdentity?: string;
        configScope?: LCodePluginScope;
        pluginService: IPluginManagementService;
    }) => Promise<void>;
    refresh: (pluginService: IPluginManagementService) => Promise<void>;
    addMarketplace: (source: string, pluginService: IPluginManagementService) => Promise<boolean>;
    updateMarketplace: (marketplace: string | null, pluginService: IPluginManagementService) => Promise<boolean>;
    removeMarketplace: (marketplace: string, pluginService: IPluginManagementService) => Promise<void>;
    installPlugin: (pluginName: string, marketplace: string, pluginService: IPluginManagementService, scope?: LCodePluginScope) => Promise<void>;
    uninstallPlugin: (pluginId: string, pluginService: IPluginManagementService, removeCache?: boolean) => Promise<void>;
    updatePlugin: (pluginId: string, pluginService: IPluginManagementService) => Promise<void>;
    restoreBuiltin: (pluginId: string, pluginService: IPluginManagementService) => Promise<void>;
    configurePlugin: (pluginId: string, options: Record<string, string | number | boolean>, pluginService: IPluginManagementService, scope?: LCodePluginScope, clearOptionKeys?: string[]) => Promise<boolean>;
    resetPluginConfig: (pluginId: string, pluginService: IPluginManagementService, scope?: LCodePluginScope) => Promise<boolean>;
    validateSource: (source: string, pluginService: IPluginManagementService) => Promise<void>;
    setEnabled: (pluginId: string, enabled: boolean, pluginService: IPluginManagementService, scope?: LCodePluginScope) => Promise<boolean>;
    describePlugin: (pluginId: string, pluginName: string, marketplace: string, pluginService: IPluginManagementService, force?: boolean) => Promise<void>;
}
function toMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
function throwForErrorDiagnostic(diagnostics: LCodePluginDiagnostic[]): void {
    const blockingDiagnostic = diagnostics.find((diagnostic) => diagnostic.severity === "error");
    if (blockingDiagnostic) {
        throw new Error(blockingDiagnostic.message);
    }
}
export const usePluginManagementStore = create<PluginManagementState>((set, get) => ({
    workspacePath: null,
    workspaceIdentity: null,
    configScope: null,
    plugins: [],
    marketplaces: [],
    marketplaceAvailabilityKnown: false,
    availablePlugins: [],
    installedPlugins: [],
    restorableBuiltins: [],
    diagnostics: [],
    loading: false,
    error: null,
    lastFailedPluginId: null,
    togglingPluginId: null,
    operationId: null,
    operationVersion: 0,
    describeCache: {},
    async initialize({ workspacePath, workspaceIdentity, configScope, pluginService }) {
        const normalizedIdentity = workspaceIdentity?.trim() || null;
        const normalizedConfigScope = configScope ?? null;
        const current = get();
        const contextChanged = current.workspacePath !== workspacePath ||
            current.workspaceIdentity !== normalizedIdentity ||
            current.configScope !== normalizedConfigScope;
        const hasCache = current.plugins.length > 0 &&
            current.workspacePath === workspacePath &&
            current.workspaceIdentity === normalizedIdentity &&
            current.configScope === normalizedConfigScope;
        set({
            workspacePath,
            workspaceIdentity: normalizedIdentity,
            configScope: normalizedConfigScope,
            loading: !hasCache,
            marketplaceAvailabilityKnown: hasCache ? current.marketplaceAvailabilityKnown : false,
            error: null,
            lastFailedPluginId: null,
            ...(contextChanged ? { operationId: null } : {}),
        });
        await loadInto(set, get, {
            workspacePath,
            workspaceIdentity: normalizedIdentity,
            configScope: normalizedConfigScope,
            pluginService,
        });
    },
    async refresh(pluginService) {
        const { workspacePath, workspaceIdentity, configScope } = get();
        if (!workspacePath) {
            return;
        }
        set({ error: null, lastFailedPluginId: null });
        await loadInto(set, get, { workspacePath, workspaceIdentity, configScope, pluginService, });
    },
    async addMarketplace(source, pluginService) {
        return runWorkspaceOperation(set, get, pluginService, `marketplace:add:${source}`, async (workspace) => {
            await pluginService.addPluginMarketplace({ ...workspace, source, });
        });
    },
    async updateMarketplace(marketplace, pluginService) {
        let refreshError: string | null = null;
        const succeeded = await runWorkspaceOperation(set, get, pluginService, `marketplace:update:${marketplace ?? "__all__"}`, async (workspace) => {
            const result = await pluginService.updatePluginMarketplace({ ...workspace, ...(marketplace ? { marketplace } : {}), });
            const blockingDiagnostic = result.diagnostics?.find((diagnostic) => diagnostic.severity === "error");
            if (blockingDiagnostic) {
                refreshError = blockingDiagnostic.message;
                logger.warn("[plugins] marketplace refresh partially failed", { diagnostics: result.diagnostics, });
            }
        });
        if (succeeded && refreshError) {
            set({ error: refreshError, lastFailedPluginId: null });
            return false;
        }
        return succeeded;
    },
    async removeMarketplace(marketplace, pluginService) {
        await runWorkspaceOperation(set, get, pluginService, `marketplace:remove:${marketplace}`, async (workspace) => {
            await pluginService.removePluginMarketplace({ ...workspace, marketplace, });
        });
    },
    async installPlugin(pluginName, marketplace, pluginService, scope = "user") {
        await runWorkspaceOperation(set, get, pluginService, `plugin:install:${pluginName}@${marketplace}`, async (workspace) => {
            const result = await pluginService.installPlugin({ ...workspace, pluginName, marketplace, scope, });
            throwForErrorDiagnostic(result.diagnostics);
        });
    },
    async uninstallPlugin(pluginId, pluginService, removeCache = true) {
        await runWorkspaceOperation(set, get, pluginService, `plugin:uninstall:${pluginId}`, async (workspace) => {
            await pluginService.uninstallPlugin({ ...workspace, pluginId, removeCache, });
        });
    },
    async updatePlugin(pluginId, pluginService) {
        await runWorkspaceOperation(set, get, pluginService, `plugin:update:${pluginId}`, async (workspace) => {
            const result = await pluginService.updatePlugin({ ...workspace, pluginId });
            throwForErrorDiagnostic(result.diagnostics);
        });
    },
    async restoreBuiltin(pluginId, pluginService) {
        await runWorkspaceOperation(set, get, pluginService, `plugin:restore:${pluginId}`, async (workspace) => {
            await pluginService.restoreBuiltinPlugin({ ...workspace, pluginId });
        });
    },
    async configurePlugin(pluginId, options, pluginService, scope = "user", clearOptionKeys = []) {
        return await runWorkspaceOperation(set, get, pluginService, `plugin:configure:${pluginId}`, async (workspace) => {
            await pluginService.configurePlugin({
                ...workspace,
                pluginId,
                options,
                scope,
                ...(clearOptionKeys.length > 0 ? { clearOptionKeys } : {}),
            });
        });
    },
    async resetPluginConfig(pluginId, pluginService, scope = "workspace") {
        return await runWorkspaceOperation(set, get, pluginService, `plugin:reset-config:${pluginId}`, async (workspace) => {
            await pluginService.resetPluginConfig({ ...workspace, pluginId, scope, });
        });
    },
    async validateSource(source, pluginService) {
        const { workspacePath, workspaceIdentity } = get();
        if (!workspacePath)
            return;
        set({ operationId: `marketplace:validate:${source}`, error: null });
        try {
            const result = await pluginService.validatePlugin({ workspacePath, ...(workspaceIdentity ? { workspaceIdentity } : {}), source, });
            set({ diagnostics: result.diagnostics });
        }
        catch (error) {
            logger.error("[plugins] validate source failed", { source, error: toMessage(error) });
            set({ error: toMessage(error), lastFailedPluginId: null });
        }
        finally {
            set({ operationId: null });
        }
    },
    async setEnabled(pluginId, enabled, pluginService, scope = "user") {
        return setPluginEnabledOptimistically(set, get, pluginId, enabled, pluginService, scope);
    },
    async describePlugin(pluginId, pluginName, marketplace, pluginService, force = false) {
        const { workspacePath, workspaceIdentity, describeCache } = get();
        if (!workspacePath)
            return;
        const cached = describeCache[pluginId];
        if (!force && cached && cached.status !== "error")
            return;
        set({ describeCache: { ...get().describeCache, [pluginId]: { status: "loading" } }, });
        try {
            const data = await pluginService.describePlugin({
                workspacePath,
                ...(workspaceIdentity ? { workspaceIdentity } : {}),
                marketplace,
                pluginName,
            });
            const blockingDiagnostic = data.diagnostics?.find((diagnostic) => diagnostic.severity === "error");
            if (data.components.length === 0 && blockingDiagnostic) {
                set({
                    describeCache: {
                        ...get().describeCache,
                        [pluginId]: { status: "error", error: blockingDiagnostic.message },
                    },
                });
                return;
            }
            set({
                describeCache: { ...get().describeCache, [pluginId]: { status: "loaded", data }, },
            });
        }
        catch (error) {
            logger.error("[plugins] describe failed", { pluginId, marketplace, error: toMessage(error), });
            set({
                describeCache: { ...get().describeCache, [pluginId]: { status: "error", error: toMessage(error) }, },
            });
        }
    },
}));
