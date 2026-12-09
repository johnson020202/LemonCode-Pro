import { getCapturedLCodeCuaBrokerCredentials, LCODE_CUA_OFFICIAL_PLUGIN_ID, LCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY, LCODE_PLUGIN_ID_ENV_KEY } from "@lcode/shared";
import { registerMcpTools, traceContextToLogContext } from "../deps.js";
import type { McpConnectionSnapshot, McpServerConfig, TraceContext } from "../deps.js";
import type { AgentRuntimeInternal } from "../internal.js";
const MCP_SESSION_OAUTH_AUTHORIZATION_TIMEOUT_MS = 15000;
export function computeOfficialCuaServerNames(servers: Record<string, McpServerConfig>, trustedServerNames: ReadonlySet<string>): Set<string> {
    const expectedAuthority = getCapturedLCodeCuaBrokerCredentials().pluginAuthority;
    const names = new Set<string>();
    if (!expectedAuthority)
        return names;
    for (const [name, config] of Object.entries(servers)) {
        if (!trustedServerNames.has(name))
            continue;
        if (config.type !== "stdio")
            continue;
        if (config.env?.[LCODE_PLUGIN_ID_ENV_KEY]?.trim().toLowerCase() !==
            LCODE_CUA_OFFICIAL_PLUGIN_ID ||
            config.env?.[LCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY]?.trim() !== expectedAuthority) {
            continue;
        }
        names.add(name);
    }
    return names;
}
export function startMcpStartup(this: AgentRuntimeInternal, traceContext: TraceContext): Promise<McpConnectionSnapshot> | undefined {
    if (this.mcpInitialized)
        return this.mcpStartupPromise;
    this.mcpInitialized = true;
    if (!this.mcpPort || this.config.mcp?.enabled === false) {
        this.mcpToolsRegistered = true;
        return undefined;
    }
    const servers = this.config.mcp?.servers ?? {};
    if (Object.keys(servers).length === 0) {
        const startup = Promise.all([this.mcpPort.status(), this.mcpPort.listTools()])
            .then(([statuses, tools]) => ({ statuses, tools }))
            .catch((error) => {
            this.logger?.warn("MCP existing tool discovery failed", {
                ...traceContextToLogContext(traceContext),
                error: error instanceof Error ? error.message : String(error),
                event: "mcp.existing_tools.failed",
                module: "core.runtime",
                status: "failed",
            });
            return { statuses: {}, tools: [] };
        });
        this.mcpStartupPromise = this.trackResidencyBlockingWork(startup);
        return this.mcpStartupPromise;
    }
    const startedAt = Date.now();
    const startup = this.mcpPort
        .connectConfiguredServers(servers, {
        oauthAuthorizationTimeoutMs: MCP_SESSION_OAUTH_AUTHORIZATION_TIMEOUT_MS,
        trace: traceContext,
        workingDirectory: this.workingDirectory,
        workspaceIdentity: this.config.workspaceIdentity?.toString(),
        ...(this.config.workspaceBinding?.environmentRef
            ? { environmentRef: this.config.workspaceBinding.environmentRef }
            : {}),
    })
        .then((snapshot) => {
        const statusCounts = Object.values(snapshot.statuses).reduce<Record<string, number>>((counts, status) => {
            counts[status.status] = (counts[status.status] ?? 0) + 1;
            return counts;
        }, {});
        this.logger?.info("MCP startup completed", {
            ...traceContextToLogContext(traceContext),
            durationMs: Date.now() - startedAt,
            event: "mcp.startup.completed",
            module: "core.runtime",
            serverCount: Object.keys(servers).length,
            status: "completed",
            statusCounts,
            toolCount: snapshot.tools.length,
        });
        return snapshot;
    })
        .catch((error) => {
        this.logger?.warn("MCP startup failed", {
            ...traceContextToLogContext(traceContext),
            durationMs: Date.now() - startedAt,
            error: error instanceof Error ? error.message : String(error),
            event: "mcp.startup.failed",
            module: "core.runtime",
            status: "failed",
        });
        return { statuses: {}, tools: [] };
    });
    this.mcpStartupPromise = this.trackResidencyBlockingWork(startup);
    this.logger?.debug("MCP startup scheduled", {
        ...traceContextToLogContext(traceContext),
        event: "mcp.startup.scheduled",
        module: "core.runtime",
        serverCount: Object.keys(servers).length,
        status: "started",
    });
    return this.mcpStartupPromise;
}
export async function initializeMcp(this: AgentRuntimeInternal, traceContext: TraceContext): Promise<void> {
    if (this.mcpToolsRegistered)
        return;
    const startup = this.startMcpStartup(traceContext);
    const mcpPort = this.mcpPort;
    if (!startup || !mcpPort) {
        this.mcpToolsRegistered = true;
        return;
    }
    const serverCount = Object.keys(this.config.mcp?.servers ?? {}).length;
    try {
        const snapshot = await startup;
        const registered = registerMcpTools(this.registry, mcpPort, snapshot.tools, {
            allowedTools: this.config.toolAllowlist,
            disallowedTools: this.config.toolDisallowlist,
            officialCuaServerNames: computeOfficialCuaServerNames(this.config.mcp?.servers ?? {}, new Set(this.config.mcp?.trustedOfficialCuaServerNames ?? [])),
        });
        if (registered.length > 0) {
            this.invalidateToolCache();
        }
        this.logger?.info("MCP tools registered", {
            ...traceContextToLogContext(traceContext),
            event: "mcp.tools.registered",
            module: "core.runtime",
            registeredToolCount: registered.length,
            serverCount,
            status: "completed",
        });
    }
    catch (error) {
        this.mcpToolsRegistered = true;
        this.logger?.warn("MCP initialization failed", {
            ...traceContextToLogContext(traceContext),
            error: error instanceof Error ? error.message : String(error),
            event: "mcp.initialization.failed",
            module: "core.runtime",
            status: "failed",
        });
    }
    this.mcpToolsRegistered = true;
}
