import { isDeepStrictEqual } from "node:util";
import type { McpConnectOptions, McpConnectionSnapshot, McpServerConfig, McpServerStatus } from "@lcode/contracts";
import { DEFAULT_MCP_TIMEOUT_MS, MCP_PING_TIMEOUT_MS, type McpServerRecord } from "./adapter-types.js";
import { isPeerAnsweredError } from "./adapter-protocol.js";
import type { McpAdapterOwner } from "./adapter-owner.js";
type McpConnectionsContext = Pick<McpAdapterOwner, "logger" | "records" | "disconnectServer" | "waitForSharedConnection" | "connectServer" | "status" | "listTools" | "nextConnectionGeneration" | "lastOfficialAuthKind" | "connectionDiagnosticByServer" | "closeRecord" | "createStatus" | "openServerConnection" | "connectionGenerations" | "isCurrentConnection" | "connectionContext">;
export async function connectConfiguredServers(this: McpConnectionsContext, servers: Record<string, McpServerConfig>, options: McpConnectOptions = {}): Promise<McpConnectionSnapshot> {
    const startedAt = Date.now();
    const serverNames = Object.keys(servers);
    this.logger?.info("MCP configured servers connection started", { event: "mcp.configured_servers.connect.started", serverCount: serverNames.length, serverNames, status: "started", });
    const configuredNames = new Set(Object.keys(servers));
    await Promise.all(Array.from(this.records.keys())
        .filter((name) => !configuredNames.has(name))
        .map((name) => this.disconnectServer(name)));
    await Promise.all(Object.entries(servers).map(([name, config]) => {
        const record = this.records.get(name);
        if (record?.connecting &&
            record.status.status === "connecting" &&
            record.status.authorization &&
            isDeepStrictEqual(record.config, config)) {
            return this.waitForSharedConnection(name, record, options);
        }
        return this.connectServer(name, config, options);
    }));
    const statuses = await this.status();
    const tools = await this.listTools();
    const statusCounts = Object.values(statuses).reduce<Record<string, number>>((counts, status) => {
        counts[status.status] = (counts[status.status] ?? 0) + 1;
        return counts;
    }, {});
    this.logger?.info("MCP configured servers connection completed", {
        durationMs: Date.now() - startedAt,
        event: "mcp.configured_servers.connect.completed",
        serverCount: serverNames.length,
        status: "completed",
        statusCounts,
        toolCount: tools.length,
    });
    return { statuses, tools, };
}
export async function connectServer(this: McpConnectionsContext, name: string, config: McpServerConfig, options: McpConnectOptions = {}): Promise<McpServerStatus> {
    const startedAt = Date.now();
    const timeoutMs = config.timeoutMs ?? DEFAULT_MCP_TIMEOUT_MS;
    const generation = this.nextConnectionGeneration(name);
    this.lastOfficialAuthKind.delete(name);
    this.connectionDiagnosticByServer.delete(name);
    this.logger?.info("MCP server connection started", { event: "mcp.server.connect.started", mcpServerName: name, status: "started", timeoutMs, transport: config.type, });
    await this.closeRecord(name);
    if (config.enabled === false) {
        const status = this.createStatus(config, "disabled");
        this.records.set(name, { config, status, tools: [] });
        this.logger?.info("MCP server connection skipped", {
            durationMs: Date.now() - startedAt,
            event: "mcp.server.connect.skipped",
            mcpServerName: name,
            status: "completed",
            transport: config.type,
        });
        return status;
    }
    const abortController = new AbortController();
    const abortExternal = () => {
        abortController.abort(options.signal?.reason instanceof Error ? options.signal.reason : undefined);
    };
    if (options.signal?.aborted) {
        abortExternal();
    }
    else {
        options.signal?.addEventListener("abort", abortExternal, { once: true });
    }
    const connectingStatus = this.createStatus(config, "connecting");
    const record: McpServerRecord = { abortController, config, status: connectingStatus, tools: [], };
    this.records.set(name, record);
    const connecting = this.openServerConnection({
        config,
        generation,
        name,
        oauthAuthorizationTimeoutMs: options.oauthAuthorizationTimeoutMs,
        signal: abortController.signal,
        timeoutMs,
        workingDirectory: options.workingDirectory,
    }).finally(() => {
        options.signal?.removeEventListener("abort", abortExternal);
    });
    record.connecting = connecting;
    return await this.waitForSharedConnection(name, record, options);
}
export async function disconnectServer(this: McpConnectionsContext, name: string): Promise<McpServerStatus | undefined> {
    const record = this.records.get(name);
    if (!record)
        return undefined;
    this.nextConnectionGeneration(name);
    await this.closeRecord(name);
    const status = this.createStatus(record.config, "disconnected");
    this.records.set(name, { config: record.config, status, tools: [], });
    return status;
}
export async function pingServer(this: McpConnectionsContext, name: string, options: { timeoutMs?: number; } = {}): Promise<boolean> {
    const record = this.records.get(name);
    if (!record?.client || record.status.status !== "connected") {
        return false;
    }
    const timeoutMs = Math.min(options.timeoutMs ?? MCP_PING_TIMEOUT_MS, record.config.timeoutMs ?? DEFAULT_MCP_TIMEOUT_MS);
    const generation = this.connectionGenerations.get(name) ?? 0;
    try {
        await record.client.ping({ timeout: timeoutMs });
        return true;
    }
    catch (error) {
        if (isPeerAnsweredError(error)) {
            return true;
        }
        if (!this.isCurrentConnection(name, generation))
            return false;
        const current = this.records.get(name);
        if (current && current.client === record.client) {
            current.status = this.createStatus(current.config, "disconnected", { error: "MCP server did not answer ping", failureKind: "unexpected_disconnect", });
        }
        this.logger?.warn("MCP server ping failed", {
            ...this.connectionContext,
            error: error instanceof Error ? error.message : String(error),
            event: "mcp.server.ping.failed",
            mcpServerName: name,
            status: "failed",
            transport: record.config.type,
        });
        return false;
    }
}
export function waitForSharedConnection(this: McpConnectionsContext, name: string, record: McpServerRecord, options: McpConnectOptions): Promise<McpServerStatus> {
    const connecting = record.connecting;
    if (!connecting)
        return Promise.resolve(record.status);
    if (options.oauthAuthorizationTimeoutMs === undefined && !options.signal) {
        return connecting;
    }
    let abortHandler: (() => void) | undefined;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const currentStatus = () => this.records.get(name)?.status ?? record.status;
    const waiters: Promise<McpServerStatus>[] = [connecting];
    const timeoutMs = options.oauthAuthorizationTimeoutMs;
    if (timeoutMs !== undefined) {
        waiters.push(new Promise((resolvePromise) => {
            timeoutId = setTimeout(() => resolvePromise(currentStatus()), timeoutMs);
        }));
    }
    if (options.signal) {
        waiters.push(new Promise((resolvePromise) => {
            if (options.signal?.aborted) {
                resolvePromise(currentStatus());
                return;
            }
            abortHandler = () => resolvePromise(currentStatus());
            options.signal?.addEventListener("abort", abortHandler, { once: true, });
        }));
    }
    return Promise.race(waiters).finally(() => {
        if (timeoutId !== undefined)
            clearTimeout(timeoutId);
        if (abortHandler)
            options.signal?.removeEventListener("abort", abortHandler);
    });
}
