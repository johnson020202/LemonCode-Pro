import type { McpServerConfig, PluginLoadOutcome } from "@lcode/contracts";
import { createBundledMcpRuntimeConfig } from "./official-plugin-runtime.js";
import { OFFICIAL_BROWSER_USE_PLUGIN_ID, OFFICIAL_CUA_PLUGIN_ID, OFFICIAL_NODE_REPL_HOST_PLUGIN_ID } from "./official-plugin-definitions.js";
const BUILT_IN_NODE_REPL_SERVER_NAME = "node_repl";
export function resolveBuiltInNodeReplMcpServers(input: { pluginOutcome: Pick<PluginLoadOutcome, "plugins">; workingDirectory: string; }): Record<string, McpServerConfig> {
    const browserUsePackage = input.pluginOutcome.plugins.find((plugin) => plugin.id === OFFICIAL_BROWSER_USE_PLUGIN_ID && plugin.enabled);
    const cuaPackage = input.pluginOutcome.plugins.find((plugin) => plugin.id === OFFICIAL_CUA_PLUGIN_ID && plugin.enabled);
    if (!browserUsePackage && !cuaPackage)
        return {};
    const hostPackage = input.pluginOutcome.plugins.find((plugin) => plugin.id === OFFICIAL_NODE_REPL_HOST_PLUGIN_ID);
    if (!hostPackage)
        return {};
    const nodeRepl = createBundledMcpRuntimeConfig({
        cwd: input.workingDirectory,
        env: {
            ...(browserUsePackage
                ? { LCODE_PLUGIN_ROOT: browserUsePackage.rootPath, ZCODE_PLUGIN_ROOT: browserUsePackage.rootPath }
                : {}),
            ...(cuaPackage ? { LCODE_CUA_PLUGIN_ROOT: cuaPackage.rootPath } : {}),
        },
        rootPath: hostPackage.rootPath,
        timeoutMs: 600000,
    });
    if (!nodeRepl)
        return {};
    return {
        [BUILT_IN_NODE_REPL_SERVER_NAME]: { ...nodeRepl, isolation: "workspace", protocolVersion: "2026-07-28", },
    };
}
