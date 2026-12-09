import type { McpPort, McpServerConfig, McpServerStatus, McpStdioServerConfig } from "@lcode/contracts";
import { getCapturedLCodeCuaBrokerCredentials, isLCodeCuaMcpCommand, isLCodeCuaMcpPackageArg, LCODE_CUA_BROKER_SOCKET_ENV_KEY, LCODE_CUA_NODE_REPL_HOST_ENV_KEY, LCODE_CUA_OFFICIAL_PLUGIN_ID, LCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY, LCODE_PLUGIN_ID_ENV_KEY } from "@lcode/shared";
export { LCODE_CUA_BROKER_SOCKET_ENV_KEY as LCODE_CUA_BROKER_SOCKET_ENV } from "@lcode/shared";
function resolveLCodeCuaBrokerSocket(): string | undefined {
    return (getCapturedLCodeCuaBrokerCredentials().socket ||
        process.env[LCODE_CUA_BROKER_SOCKET_ENV_KEY]?.trim());
}
function resolveLCodeCuaBrokerToken(): string | undefined {
    return undefined;
}
const NODE_REPL_SERVER_NAME = "node_repl";
const REFRESH_MARKER_ENV = "LCODE_CUA_PERMISSION_BROKER_REFRESH_MARKER";
export function resolveTrustedOfficialCuaServerNames(configuredServers: Record<string, McpServerConfig>, pluginServers: Record<string, McpServerConfig>): Set<string> {
    return new Set(Object.entries(pluginServers)
        .filter(([name, config]) => configuredServers[name] === config &&
        config.type === "stdio" &&
        config.env?.[LCODE_PLUGIN_ID_ENV_KEY]?.trim().toLowerCase() ===
            LCODE_CUA_OFFICIAL_PLUGIN_ID)
        .map(([name]) => name));
}
export async function listMcpServerStatuses(mcpPort: McpPort | undefined, servers: Record<string, McpServerConfig>, untrustedServerNames: ReadonlySet<string> = new Set()): Promise<Record<string, McpServerStatus>> {
    const liveStatuses = mcpPort ? await mcpPort.status() : {};
    const updatedAt = new Date().toISOString();
    const statuses: Record<string, McpServerStatus> = {};
    for (const [name, config] of Object.entries(servers)) {
        if (isRetiredCuaMcpServer(name, config))
            continue;
        const configuredStatus = getConfiguredServerStatus(name, config, untrustedServerNames);
        statuses[name] = liveStatuses[name] ?? {
            status: configuredStatus,
            transport: config.type,
            toolCount: 0,
            updatedAt,
            error: getConfiguredServerError(name, config, untrustedServerNames),
            ...(configuredStatus === "untrusted" ? { failureKind: "status_unavailable" as const } : {}),
        };
    }
    for (const [name, status] of Object.entries(liveStatuses)) {
        if (!(name in statuses) && !isRetiredCuaMcpServer(name, servers[name]))
            statuses[name] = status;
    }
    return statuses;
}
export function omitMcpServers(servers: Record<string, McpServerConfig>, omittedNames: ReadonlySet<string>, trustedOfficialCuaServerNames: ReadonlySet<string> = new Set()): Record<string, McpServerConfig> {
    const kept = Object.fromEntries(Object.entries(servers).filter(([name, config]) => !omittedNames.has(name) && !isRetiredCuaMcpServer(name, config)));
    return injectLCodeCuaBrokerMcpServers(kept, resolveLCodeCuaBrokerSocket(), resolveLCodeCuaBrokerToken(), trustedOfficialCuaServerNames);
}
function injectLCodeCuaBrokerMcpServers(servers: Record<string, McpServerConfig>, socketPath: string | undefined, token: string | undefined = undefined, trustedOfficialCuaServerNames: ReadonlySet<string> = new Set()): Record<string, McpServerConfig> {
    const normalizedSocketPath = socketPath?.trim();
    const normalizedToken = token?.trim();
    let changed = false;
    const next: Record<string, McpServerConfig> = {};
    for (const [name, config] of Object.entries(servers)) {
        if (isRetiredCuaMcpServer(name, config)) {
            changed = true;
            continue;
        }
        if (name !== NODE_REPL_SERVER_NAME ||
            !normalizedSocketPath ||
            !trustedOfficialCuaServerNames.has(name)) {
            next[name] = config;
            continue;
        }
        const injected = injectCuaCredentialsIntoNodeRepl(config, normalizedSocketPath, normalizedToken);
        next[name] = injected;
        changed ||= injected !== config;
    }
    return changed ? next : servers;
}
function injectCuaCredentialsIntoNodeRepl(config: McpServerConfig, socketPath: string, _token: string | undefined): McpServerConfig {
    if (config.type !== "stdio")
        return config;
    const captured = getCapturedLCodeCuaBrokerCredentials();
    const pluginAuthority = captured.pluginAuthority;
    const refreshMarker = captured.refreshMarker || process.env[REFRESH_MARKER_ENV]?.trim();
    return {
        ...config,
        env: {
            ...config.env,
            [LCODE_CUA_BROKER_SOCKET_ENV_KEY]: socketPath,
            ...(refreshMarker ? { [REFRESH_MARKER_ENV]: refreshMarker } : {}),
            ...(pluginAuthority ? { [LCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY]: pluginAuthority } : {}),
            [LCODE_CUA_NODE_REPL_HOST_ENV_KEY]: "1",
            [LCODE_PLUGIN_ID_ENV_KEY]: LCODE_CUA_OFFICIAL_PLUGIN_ID,
        },
    };
}
function isLCodeCuaStdioServer(name: string, config: McpServerConfig): config is McpStdioServerConfig {
    if (config.type !== "stdio")
        return false;
    if (name === "computer-use")
        return true;
    if (config.env?.[LCODE_PLUGIN_ID_ENV_KEY]?.trim().toLowerCase() === LCODE_CUA_OFFICIAL_PLUGIN_ID) {
        return true;
    }
    if (isLCodeCuaMcpCommand(config.command))
        return true;
    return (config.args ?? []).some(isLCodeCuaMcpPackageArg);
}
function isRetiredCuaMcpServer(name: string, config: McpServerConfig | undefined): boolean {
    return (name !== NODE_REPL_SERVER_NAME && config !== undefined && isLCodeCuaStdioServer(name, config));
}
function getConfiguredServerStatus(name: string, config: McpServerConfig, untrustedServerNames: ReadonlySet<string>): McpServerStatus["status"] {
    if (config.enabled === false)
        return "disabled";
    return untrustedServerNames.has(name) ? "untrusted" : "disconnected";
}
function getConfiguredServerError(name: string, config: McpServerConfig, untrustedServerNames: ReadonlySet<string>): string | undefined {
    if (config.enabled === false || !untrustedServerNames.has(name))
        return undefined;
    return "Project MCP server requires explicit connection before use.";
}
