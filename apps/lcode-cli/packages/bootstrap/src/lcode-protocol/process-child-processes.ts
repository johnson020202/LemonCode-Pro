import type { McpTrackedProcess } from "@lcode/adapters";
import type { LCodeProcessChildProcessesResult } from "@lcode/shared";
import { resolveOfficialPluginNameByHostMcpServerName } from "../app/official-plugin-definitions.js";
export function listChildProcesses(tracked: readonly McpTrackedProcess[]): LCodeProcessChildProcessesResult {
    return {
        processes: tracked.map((process) => {
            const pluginName = process.pluginName ??
                (process.mcpSource === "builtin"
                    ? resolveOfficialPluginNameByHostMcpServerName(process.serverName)
                    : undefined);
            return {
                pid: process.pid,
                serverName: process.serverName,
                mcpSource: process.mcpSource,
                ...(pluginName ? { pluginName } : {}),
            };
        }),
    };
}
