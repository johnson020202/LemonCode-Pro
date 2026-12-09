import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { LCODE_OFFICIAL_PLUGIN_MARKETPLACE, LCODE_PLUGIN_HOST_COMMAND, type McpServerConfig } from "@lcode/contracts";
import { LCODE_PLUGIN_ID_ENV_KEY } from "@lcode/shared";
import { createOfficialPluginCacheRetryBudget, type OfficialPluginCacheRetryBudget, writeTextFileAtomicallyWithRetry } from "./official-plugin-cache-fs.js";
type SeaModule = typeof import("node:sea");
const MCP_SERVER_RELATIVE_PATH = ["dist", "mcp", "server.js"] as const;
export function createBundledMcpRuntimeConfig(input: { cwd: string; env?: Record<string, string>; relativeServerPath?: readonly string[]; rootPath: string; timeoutMs?: number; }): McpServerConfig | undefined {
  const hostPrefixArgs = officialPluginHostPrefixArgs();
  if (!hostPrefixArgs) return undefined;
  return {
    args: [ ...hostPrefixArgs, join(input.rootPath, ...(input.relativeServerPath ?? MCP_SERVER_RELATIVE_PATH)), ],
    command: process.execPath,
    cwd: input.cwd,
    env: { ...input.env, ELECTRON_RUN_AS_NODE: "1", },
    timeoutMs: input.timeoutMs,
    type: "stdio",
  };
}
interface OfficialRuntimeManifestInput { pluginName: string; retryBudget?: OfficialPluginCacheRetryBudget; rootPath: string; }
export function writeOfficialPluginRuntimeManifest(input: OfficialRuntimeManifestInput): void {
  const manifestPath = join(input.rootPath, ".lcode-plugin", "plugin.json");
  const currentContents = readFileSync(manifestPath, "utf8");
  const manifest = JSON.parse(currentContents) as Record<string, unknown>;
  if (manifest.mcpServers === undefined) return;
  const mcpServers = asRecord(manifest.mcpServers);
  const hostPrefixArgs = officialPluginHostPrefixArgs();
  if (!hostPrefixArgs) return;
  for (const [serverKey, serverRaw] of Object.entries(mcpServers)) {
    const mcpServer = asRecord(serverRaw);
    const mcpServerEnv = isRecord(mcpServer.env) ? mcpServer.env : {};
    mcpServer.command = process.execPath;
    mcpServer.args = [...hostPrefixArgs, join(input.rootPath, ...MCP_SERVER_RELATIVE_PATH)];
    mcpServer.env = { ...mcpServerEnv, ELECTRON_RUN_AS_NODE: "1", [LCODE_PLUGIN_ID_ENV_KEY]: `${input.pluginName}@${LCODE_OFFICIAL_PLUGIN_MARKETPLACE}`, };
    mcpServers[serverKey] = mcpServer;
  }
  manifest.mcpServers = mcpServers;
  const nextContents = `${JSON.stringify(manifest, null, 2)}\n`;
  if (nextContents === currentContents) return;
  writeTextFileAtomicallyWithRetry(
    manifestPath,
    nextContents,
    input.retryBudget ?? createOfficialPluginCacheRetryBudget(),
  );
}
export function officialPluginHostPrefixArgs(): string[] | undefined {
  if (isSeaRuntime()) return [LCODE_PLUGIN_HOST_COMMAND];
  const entrypoint = process.argv[1];
  if (!entrypoint) return undefined;
  return [...process.execArgv, resolve(entrypoint), LCODE_PLUGIN_HOST_COMMAND];
}
function isSeaRuntime(): boolean {
  const getBuiltinModule = process.getBuiltinModule as ((id: "node:sea") => SeaModule) | undefined;
  try {
    return getBuiltinModule?.("node:sea").isSea() === true;
  } catch {
    return false;
  }
}
function asRecord(value: unknown): Record<string, unknown> {
  if (isRecord(value)) {
    return value as Record<string, unknown>;
  }
  throw new Error("Official plugin manifest has invalid mcpServers.");
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
