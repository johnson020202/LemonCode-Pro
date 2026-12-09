import type { IPluginManagementService } from "@lcode/services";
import type { LCodePluginScope } from "@lcode/shared";
import { logger } from "@/logger.js";
import type { PluginManagementState } from "@/store/pluginManagementStore.js";
function toMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
function buildWorkspaceKey(workspacePath: string, workspaceIdentity: string | null): string {
    return workspaceIdentity?.trim() || workspacePath;
}
const inFlightLoads = new Map<string, Promise<void>>();
export async function runWorkspaceOperation(set: (partial: Partial<PluginManagementState>) => void, get: () => PluginManagementState, pluginService: IPluginManagementService, operationId: string, operation: (workspace: { workspacePath: string; workspaceIdentity?: string; }) => Promise<void>): Promise<boolean> {
    const { workspacePath, workspaceIdentity, configScope } = get();
    if (!workspacePath)
        return false;
    const operationVersion = get().operationVersion + 1;
    set({ operationId, operationVersion, error: null, lastFailedPluginId: null });
    const isCurrentContext = (): boolean => {
        const current = get();
        return (current.workspacePath === workspacePath &&
            current.workspaceIdentity === workspaceIdentity &&
            current.configScope === configScope);
    };
    const ownsVisibleOperation = (): boolean => isCurrentContext() && get().operationId === operationId;
    try {
        await operation({ workspacePath, ...(workspaceIdentity ? { workspaceIdentity } : {}), });
        if (!isCurrentContext())
            return false;
        await loadInto(set, get, { workspacePath, workspaceIdentity, configScope, pluginService, });
        return isCurrentContext();
    }
    catch (error) {
        logger.error("[plugins] operation failed", { operationId, error: toMessage(error) });
        if (ownsVisibleOperation()) {
            set({ error: toMessage(error), lastFailedPluginId: null });
        }
        return false;
    }
    finally {
        if (get().operationId === operationId && get().operationVersion === operationVersion) {
            set({ operationId: null });
        }
    }
}
export async function loadInto(set: (partial: Partial<PluginManagementState>) => void, get: () => PluginManagementState, params: { workspacePath: string; workspaceIdentity: string | null; configScope: LCodePluginScope | null; pluginService: IPluginManagementService; }): Promise<void> {
    const workspaceKey = buildWorkspaceKey(params.workspacePath, params.workspaceIdentity);
    const loadKey = `${workspaceKey}\u0000${params.configScope ?? "effective"}`;
    const existing = inFlightLoads.get(loadKey);
    if (existing) {
        logger.debug("[plugins] join in-flight list", { configScope: params.configScope, workspaceKey, });
        await existing;
        return;
    }
    const loadTask = runLoadInto(set, get, { ...params, workspaceKey });
    inFlightLoads.set(loadKey, loadTask);
    try {
        await loadTask;
    }
    finally {
        if (inFlightLoads.get(loadKey) === loadTask) {
            inFlightLoads.delete(loadKey);
        }
    }
}
async function runLoadInto(set: (partial: Partial<PluginManagementState>) => void, get: () => PluginManagementState, params: {
    workspacePath: string;
    workspaceIdentity: string | null;
    configScope: LCodePluginScope | null;
    workspaceKey: string;
    pluginService: IPluginManagementService;
}): Promise<void> {
    const setIfCurrent = (partial: Partial<PluginManagementState>): void => {
        const current = get();
        if (current.workspacePath !== params.workspacePath ||
            current.workspaceIdentity !== params.workspaceIdentity ||
            current.configScope !== params.configScope) {
            return;
        }
        set(partial);
    };
    try {
        const [listResult, overviewResult] = await Promise.all([
            params.pluginService.listPlugins({
                workspacePath: params.workspacePath,
                ...(params.workspaceIdentity ? { workspaceIdentity: params.workspaceIdentity } : {}),
                ...(params.configScope ? { configScope: params.configScope } : {}),
            }),
            params.pluginService.getPluginsOverview({
                workspacePath: params.workspacePath,
                ...(params.workspaceIdentity ? { workspaceIdentity: params.workspaceIdentity } : {}),
                ...(params.configScope ? { configScope: params.configScope } : {}),
            }),
        ]);
        const diagnostics = [...listResult.diagnostics, ...overviewResult.diagnostics];
        setIfCurrent({
            plugins: listResult.plugins,
            marketplaces: overviewResult.marketplaces,
            marketplaceAvailabilityKnown: true,
            availablePlugins: overviewResult.availablePlugins,
            installedPlugins: overviewResult.installedPlugins,
            restorableBuiltins: overviewResult.restorableBuiltins,
            diagnostics,
            loading: false,
        });
    }
    catch (error) {
        logger.error("[plugins] overview/list failed", {
            workspacePath: params.workspacePath,
            workspaceKey: params.workspaceKey,
            lastFailedPluginId: null,
            error: error instanceof Error ? error.message : String(error),
        });
        try {
            const result = await params.pluginService.listPlugins({
                workspacePath: params.workspacePath,
                ...(params.workspaceIdentity ? { workspaceIdentity: params.workspaceIdentity } : {}),
                ...(params.configScope ? { configScope: params.configScope } : {}),
            });
            setIfCurrent({
                plugins: result.plugins,
                marketplaces: [],
                marketplaceAvailabilityKnown: false,
                availablePlugins: [],
                installedPlugins: [],
                restorableBuiltins: [],
                diagnostics: result.diagnostics,
                loading: false,
            });
            return;
        }
        catch (listError) {
            logger.error("[plugins] list fallback failed", {
                workspacePath: params.workspacePath,
                workspaceKey: params.workspaceKey,
                lastFailedPluginId: null,
                error: listError instanceof Error ? listError.message : String(listError),
            });
            setIfCurrent({
                loading: false,
                marketplaceAvailabilityKnown: false,
                lastFailedPluginId: null,
                error: listError instanceof Error ? listError.message : String(listError),
            });
        }
    }
}
