import { connectionKey, createConnectionContext, type McpConnectionContext } from "./pool-identity.js";
export type { McpConnectionContext } from "./pool-identity.js";
import type { Logger, McpCallToolOptions, McpCallToolRequest, McpConnectOptions, McpConnectionSnapshot, McpPort, McpServerConfig, McpServerStatus, McpToolCallResult, McpToolDescriptor } from "@lcode/contracts";
import type { McpTelemetryTracker } from "./telemetry.js";
import { closeMcpPoolEntry, scheduleMcpPoolEntryClose, type McpPoolCloseEntry } from "./pool-close.js";
const DEFAULT_IDLE_GRACE_MS = 30000;
interface CreateMcpAdapterForPoolInput {
    connectionContext: McpConnectionContext;
    config: McpServerConfig;
    serverName: string;
    workingDirectory?: string;
}
export interface McpConnectionPoolOptions {
    createAdapter(input: CreateMcpAdapterForPoolInput): McpPort;
    idleGraceMs?: number;
    logger?: Logger;
    telemetry?: McpTelemetryTracker;
}
export interface McpConnectionPool {
    acquireLease(options?: { leaseId?: string; sessionId?: string; }): McpPort;
    close(): Promise<void>;
    stats(): { activeConnections: number; pendingCloseConnections: number; };
}
interface PoolEntry extends McpPoolCloseEntry { connecting: Promise<McpServerStatus>; revalidating?: Promise<void>; }
export function createMcpConnectionPool(options: McpConnectionPoolOptions): McpConnectionPool {
    const entries = new Map<string, PoolEntry>();
    const idleGraceMs = options.idleGraceMs ?? DEFAULT_IDLE_GRACE_MS;
    const logger = options.logger?.child({ module: "adapters.mcp.pool" });
    let closed = false;
    let leaseSequence = 0;
    const closeEntry = (entry: PoolEntry): Promise<void> => closeMcpPoolEntry({ entries, idleGraceMs, logger, telemetry: options.telemetry, }, entry);
    const scheduleClose = (entry: PoolEntry): void => scheduleMcpPoolEntryClose({ entries, idleGraceMs, logger, telemetry: options.telemetry, }, entry);
    const revalidateEntry = async (entry: PoolEntry, config: McpServerConfig, connectOptions: McpConnectOptions): Promise<void> => {
        if (entry.revalidating) {
            await entry.revalidating;
            return;
        }
        const run = (async () => {
            const connected = await entry.connecting.then(() => true, () => false);
            const state = connected
                ? (await entry.adapter.status())[entry.serverName]?.status
                : undefined;
            if (state === "connecting" || state === "disabled" || state === "untrusted") {
                return;
            }
            if (state === "connected") {
                const alive = (await entry.adapter.pingServer?.(entry.serverName)) ?? true;
                if (alive) {
                    logger?.debug("MCP pooled connection revalidated", {
                        ...entry.connectionContext,
                        event: "mcp.pool.connection.revalidated",
                        mcpServerName: entry.serverName,
                        status: "completed",
                    });
                    return;
                }
            }
            logger?.warn("MCP pooled connection is stale; reconnecting", {
                ...entry.connectionContext,
                event: "mcp.pool.connection.stale",
                mcpConnectionState: state ?? "unknown",
                mcpServerName: entry.serverName,
                status: "started",
            });
            entry.connecting = entry.adapter.connectServer(entry.serverName, config, connectOptions);
            await entry.connecting.catch(() => undefined);
        })();
        entry.revalidating = run.finally(() => {
            entry.revalidating = undefined;
        });
        await entry.revalidating;
    };
    const acquireLease = (leaseOptions: { leaseId?: string; sessionId?: string; } = {}): McpPort => {
        if (closed)
            throw new Error("MCP connection pool is closed");
        const leaseId = `${++leaseSequence}:${leaseOptions.leaseId ?? "lease"}`;
        const sessionId = leaseOptions.sessionId?.trim() || undefined;
        const leased = new Map<string, string>();
        const configuredServers = new Map<string, McpServerConfig>();
        const managedEntries = new Set<PoolEntry>();
        let leaseClosed = false;
        let leaseClose: Promise<void> | undefined;
        let sessionStartupReported = false;
        const requireEntry = (serverName: string): PoolEntry => {
            const key = leased.get(serverName);
            const entry = key ? entries.get(key) : undefined;
            if (!entry)
                throw new Error(`MCP server is not leased by this session: ${serverName}`);
            return entry;
        };
        const release = async (serverName: string): Promise<void> => {
            const key = leased.get(serverName);
            if (!key)
                return;
            leased.delete(serverName);
            const entry = entries.get(key);
            if (!entry)
                return;
            if (!entry.refs.delete(leaseId))
                return;
            options.telemetry?.releaseOwner({ connectionId: entry.connectionContext.mcpConnectionId, ownerId: leaseId, });
            logger?.info("MCP connection lease released", {
                ...entry.connectionContext,
                event: "mcp.pool.lease.released",
                mcpLeaseId: leaseId,
                mcpServerName: serverName,
                refCount: entry.refs.size,
                ...(sessionId ? { sessionId } : {}),
            });
            if (entry.refs.size === 0) {
                if (entry.managed) {
                    await closeEntry(entry);
                    managedEntries.delete(entry);
                }
                else if (idleGraceMs <= 0)
                    await closeEntry(entry);
                else
                    scheduleClose(entry);
            }
        };
        const acquire = async (serverName: string, config: McpServerConfig, connectOptions: McpConnectOptions = {}): Promise<McpServerStatus> => {
            if (closed || leaseClosed)
                throw new Error("MCP connection lease is closed");
            connectOptions.signal?.throwIfAborted();
            const key = connectionKey({ config, connectOptions, leaseId, serverName, });
            const previousKey = leased.get(serverName);
            if (previousKey && previousKey !== key && entries.get(previousKey)?.managed)
                await release(serverName);
            let entry = entries.get(key);
            let ownerAdded = false;
            if (entry) {
                if (entry.closeTimer)
                    clearTimeout(entry.closeTimer);
                entry.closeTimer = undefined;
                const previousRefCount = entry.refs.size;
                entry.refs.add(leaseId);
                ownerAdded = entry.refs.size !== previousRefCount;
                if (connectOptions.revalidate) {
                    await revalidateEntry(entry, config, connectOptions);
                }
            }
            else {
                const connectionContext = createConnectionContext({ config, connectOptions, sessionId, });
                options.telemetry?.registerConnection({
                    connectionId: connectionContext.mcpConnectionId,
                    isolation: connectionContext.mcpIsolation,
                    serverName,
                    ...(config.source ? { source: config.source.kind } : {}),
                });
                const adapter = options.createAdapter({
                    connectionContext,
                    config,
                    serverName,
                    workingDirectory: connectOptions.workingDirectory,
                });
                entry = {
                    adapter,
                    connectionContext,
                    connecting: adapter.connectServer(serverName, config, connectOptions),
                    key,
                    refs: new Set([leaseId]),
                    serverName,
                    managed: config.type === "stdio" && config.projectEnvironment !== undefined,
                };
                entries.set(key, entry);
                ownerAdded = true;
                logger?.info("MCP pooled connection created", {
                    ...connectionContext,
                    event: "mcp.pool.connection.created",
                    mcpServerName: serverName,
                    transport: config.type,
                });
            }
            if (previousKey && previousKey !== key) {
                const previous = entries.get(previousKey);
                if (previous) {
                    if (previous.refs.delete(leaseId)) {
                        options.telemetry?.releaseOwner({ connectionId: previous.connectionContext.mcpConnectionId, ownerId: leaseId, });
                        logger?.info("MCP connection lease released", {
                            ...previous.connectionContext,
                            event: "mcp.pool.lease.released",
                            mcpLeaseId: leaseId,
                            mcpServerName: serverName,
                            refCount: previous.refs.size,
                            ...(sessionId ? { sessionId } : {}),
                        });
                        if (previous.refs.size === 0) {
                            if (previous.managed) {
                                await closeEntry(previous);
                                managedEntries.delete(previous);
                            }
                            else if (idleGraceMs <= 0)
                                await closeEntry(previous);
                            else
                                scheduleClose(previous);
                        }
                    }
                }
            }
            if (closed || leaseClosed) {
                entry.refs.delete(leaseId);
                if (entry.refs.size === 0)
                    await closeEntry(entry);
                throw new Error("MCP connection lease closed during acquisition");
            }
            leased.set(serverName, key);
            if (entry.managed)
                managedEntries.add(entry);
            if (ownerAdded) {
                options.telemetry?.acquireOwner({
                    connectionId: entry.connectionContext.mcpConnectionId,
                    ownerId: leaseId,
                    ...(sessionId ? { sessionId } : {}),
                });
            }
            if (previousKey !== key) {
                logger?.info("MCP connection lease acquired", {
                    ...entry.connectionContext,
                    event: "mcp.pool.lease.acquired",
                    mcpLeaseId: leaseId,
                    mcpServerName: serverName,
                    refCount: entry.refs.size,
                    ...(sessionId ? { sessionId } : {}),
                });
            }
            return await entry.connecting;
        };
        const snapshot = async (): Promise<McpConnectionSnapshot> => {
            const statuses: Record<string, McpServerStatus> = {};
            const tools: McpToolDescriptor[] = [];
            for (const [serverName, key] of leased) {
                const entry = entries.get(key);
                if (!entry)
                    continue;
                const status = (await entry.adapter.status())[serverName];
                if (status)
                    statuses[serverName] = status;
                tools.push(...(await entry.adapter.listTools()));
            }
            if (sessionId && !sessionStartupReported) {
                sessionStartupReported = true;
                const enabledServers = [...configuredServers].filter(([, config]) => config.enabled !== false);
                const connectedCount = enabledServers.filter(([serverName]) => statuses[serverName]?.status === "connected").length;
                options.telemetry?.recordSessionStartup({
                    configuredCount: enabledServers.length,
                    connectedCount,
                    failedCount: enabledServers.length - connectedCount,
                    processCount: enabledServers.filter(([serverName, config]) => config.type === "stdio" && statuses[serverName]?.status === "connected").length,
                    sessionId,
                });
            }
            return { statuses, tools };
        };
        return {
            async callTool(request: McpCallToolRequest, callOptions?: McpCallToolOptions): Promise<McpToolCallResult> {
                return await requireEntry(request.serverName).adapter.callTool(request, callOptions);
            },
            close(): Promise<void> {
                if (leaseClose)
                    return leaseClose;
                leaseClosed = true;
                leaseClose = (async () => {
                    await Promise.all(Array.from(leased.keys(), release));
                    await Promise.all(Array.from(managedEntries, closeEntry));
                    managedEntries.clear();
                })();
                return leaseClose;
            },
            async connectConfiguredServers(servers: Record<string, McpServerConfig>, connectOptions: McpConnectOptions = {}): Promise<McpConnectionSnapshot> {
                configuredServers.clear();
                for (const [serverName, config] of Object.entries(servers)) {
                    configuredServers.set(serverName, config);
                }
                const configuredNames = new Set(Object.keys(servers));
                for (const serverName of Array.from(leased.keys())) {
                    if (!configuredNames.has(serverName))
                        await release(serverName);
                }
                await Promise.all(Object.entries(servers).map(([serverName, config]) => acquire(serverName, config, connectOptions)));
                return await snapshot();
            },
            async connectServer(serverName: string, config: McpServerConfig, connectOptions: McpConnectOptions = {}): Promise<McpServerStatus> {
                return await acquire(serverName, config, connectOptions);
            },
            async disconnectServer(serverName: string): Promise<McpServerStatus | undefined> {
                const key = leased.get(serverName);
                const entry = key ? entries.get(key) : undefined;
                const status = entry ? (await entry.adapter.status())[serverName] : undefined;
                await release(serverName);
                return status
                    ? {
                        ...status,
                        status: "disconnected",
                        toolCount: 0,
                        updatedAt: new Date().toISOString(),
                    }
                    : undefined;
            },
            async listTools(): Promise<McpToolDescriptor[]> {
                return (await snapshot()).tools;
            },
            async pingServer(serverName: string, pingOptions?: { timeoutMs?: number; }): Promise<boolean> {
                const key = leased.get(serverName);
                const entry = key ? entries.get(key) : undefined;
                if (!entry)
                    return false;
                return (await entry.adapter.pingServer?.(serverName, pingOptions)) ?? true;
            },
            async status(): Promise<Record<string, McpServerStatus>> {
                return (await snapshot()).statuses;
            },
        };
    };
    return {
        acquireLease,
        async close(): Promise<void> {
            closed = true;
            const pending = [...entries.values()];
            await Promise.all(pending.map(closeEntry));
        },
        stats() {
            return {
                activeConnections: entries.size,
                pendingCloseConnections: [...entries.values()].filter((entry) => entry.refs.size === 0)
                    .length,
            };
        },
    };
}
