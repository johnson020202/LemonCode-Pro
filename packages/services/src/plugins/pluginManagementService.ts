import { LCODE_CUA_OFFICIAL_PLUGIN_ID } from "@lcode/shared";
import { createServiceLogger } from "../logger/serviceLogger.js";
import type { ILCodeAgentService } from "../lcode-agent/lcodeAgent.js";
import type { IPluginManagementService } from "./pluginManagement.js";
const logger = createServiceLogger("plugin-management");
interface PluginManagementServiceDependencies {
    lcodeAgentService: Pick<ILCodeAgentService, "listPlugins" | "getPluginReferenceCatalog" | "resolveSuggestedPluginReference" | "onDynamicPluginOperationProgress" | "getPluginsOverview" | "addPluginMarketplace" | "removePluginMarketplace" | "updatePluginMarketplace" | "installPlugin" | "cancelPluginOperation" | "uninstallPlugin" | "updatePlugin" | "restoreBuiltinPlugin" | "configurePlugin" | "resetPluginConfig" | "validatePlugin" | "describePlugin" | "setPluginEnabled" | "disposeWorkspace">;
}
export function createPluginManagementService(dependencies: PluginManagementServiceDependencies): IPluginManagementService {
    const agent = dependencies.lcodeAgentService;
    return {
        listPlugins: (params) => agent.listPlugins(params),
        getPluginReferenceCatalog: (params) => agent.getPluginReferenceCatalog(params),
        resolveSuggestedPluginReference: (params) => agent.resolveSuggestedPluginReference(params),
        onDynamicPluginOperationProgress: (operationId) => agent.onDynamicPluginOperationProgress(operationId),
        getPluginsOverview: (params) => agent.getPluginsOverview(params),
        addPluginMarketplace: (params) => agent.addPluginMarketplace(params),
        removePluginMarketplace: (params) => agent.removePluginMarketplace(params),
        updatePluginMarketplace: (params) => agent.updatePluginMarketplace(params),
        installPlugin: (params) => agent.installPlugin(params),
        cancelPluginOperation: (params) => agent.cancelPluginOperation(params),
        uninstallPlugin: (params) => agent.uninstallPlugin(params),
        updatePlugin: (params) => agent.updatePlugin(params),
        restoreBuiltinPlugin: (params) => agent.restoreBuiltinPlugin(params),
        configurePlugin: (params) => agent.configurePlugin(params),
        resetPluginConfig: (params) => agent.resetPluginConfig(params),
        validatePlugin: (params) => agent.validatePlugin(params),
        describePlugin: (params) => agent.describePlugin(params),
        setPluginEnabled: async (params) => {
            const result = await agent.setPluginEnabled(params);
            if (params.pluginId.trim().toLowerCase() !== LCODE_CUA_OFFICIAL_PLUGIN_ID) {
                return result;
            }
            try {
                await agent.disposeWorkspace({
                    workspacePath: params.workspacePath,
                    ...(params.workspaceIdentity ? { workspaceIdentity: params.workspaceIdentity } : {}),
                    ...(params.remoteSessionId ? { remoteSessionId: params.remoteSessionId } : {}),
                });
            }
            catch (error) {
                logger.warn(undefined, "Computer Use toggle persisted but workspace cleanup reported an error", { enabled: params.enabled, error: error instanceof Error ? error.message : String(error), });
            }
            return result;
        },
    };
}
