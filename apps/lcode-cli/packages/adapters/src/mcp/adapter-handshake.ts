import { Client } from "@modelcontextprotocol/client";
import type { McpServerConfig, McpServerStatus } from "@lcode/contracts";
import { LCODE_OFFICIAL_MCP_AUTH_TYPE, type McpServerFailureKind } from "@lcode/shared";
import { normalizeMcpToolDescriptor } from "./descriptor.js";
import { classifyInteractiveAuthorizationTrigger } from "./oauth-errors.js";
import { OfficialMcpAuthError } from "./official-auth.js";
import { McpTimeoutError, withTimeout } from "./timeout.js";
import { formatVersionNegotiationMode, isProtocolNegotiationFailure, resolveAuthorizationCodeOAuthConfig, resolveVersionNegotiation } from "./adapter-protocol.js";
import { getStdioTransportExitInfo, getStdioTransportPid, isStdioTransportProcessAlive } from "./adapter-stdio-diagnostics.js";
import type { McpClient, McpTransport } from "./adapter-types.js";
import type { McpAdapterOwner } from "./adapter-owner.js";
type McpHandshakeContext = Pick<McpAdapterOwner, "createTransport" | "attachStdioLogging" | "clientName" | "clientVersion" | "updateCurrentRecord" | "createStatus" | "isCurrentConnection" | "closeClientAndTransport" | "records" | "connectionDiagnosticByServer" | "connectionContext" | "telemetry" | "logger" | "runInteractiveOAuthAuthorization" | "openServerConnection" | "failConnection" | "lastOfficialAuthKind">;
export async function openServerConnection(this: McpHandshakeContext, input: {
    config: McpServerConfig;
    generation: number;
    name: string;
    oauthAuthorizationTimeoutMs?: number;
    signal: AbortSignal;
    timeoutMs: number;
    workingDirectory?: string;
    oauthAuthorizationAttempted?: boolean;
}): Promise<McpServerStatus> {
    const { config, generation, name, oauthAuthorizationAttempted = false, oauthAuthorizationTimeoutMs, signal, timeoutMs, workingDirectory, } = input;
    const startedAt = Date.now();
    let client: McpClient | undefined;
    let connectDurationMs: number | undefined;
    let getRecentStderr: (() => string | undefined) | undefined;
    let listToolsDurationMs: number | undefined;
    let transport: McpTransport | undefined;
    let failureKind: McpServerFailureKind = config.type === "stdio" ? "process_start_failed" : "network_unreachable";
    try {
        const transportBundle = await this.createTransport(config, name, generation, oauthAuthorizationTimeoutMs, workingDirectory, signal);
        transport = transportBundle.transport;
        getRecentStderr = this.attachStdioLogging(name, transport);
        client = new Client({ name: this.clientName, version: this.clientVersion, }, { versionNegotiation: resolveVersionNegotiation(config, timeoutMs), });
        this.updateCurrentRecord(name, generation, { client, transport, });
        const connectStartedAt = Date.now();
        await withTimeout(client.connect(transport), timeoutMs, `MCP server ${name} connection timed out after ${timeoutMs}ms`, signal);
        connectDurationMs = Date.now() - connectStartedAt;
        failureKind = "tool_list_failed";
        const listToolsStartedAt = Date.now();
        const listed = await withTimeout(client.listTools(), timeoutMs, `MCP server ${name} tool listing timed out after ${timeoutMs}ms`, signal);
        listToolsDurationMs = Date.now() - listToolsStartedAt;
        const tools = listed.tools.map((tool) => normalizeMcpToolDescriptor(name, tool, config.timeoutMs, config.type === "http" && config.auth?.type === LCODE_OFFICIAL_MCP_AUTH_TYPE));
        const negotiatedProtocolEra = client.getProtocolEra();
        const negotiatedProtocolVersion = client.getNegotiatedProtocolVersion();
        const status = this.createStatus(config, "connected", { protocolEra: negotiatedProtocolEra, toolCount: tools.length, });
        if (!this.isCurrentConnection(name, generation)) {
            await this.closeClientAndTransport(name, client, transport);
            return this.records.get(name)?.status ?? status;
        }
        this.connectionDiagnosticByServer.delete(name);
        this.records.set(name, { client, config, status, tools, transport, });
        const mcpTransportPid = getStdioTransportPid(transport);
        const mcpProcessIdentity = mcpTransportPid != null && this.connectionContext
            ? this.telemetry?.recordProcessStarted({ connectionId: this.connectionContext.mcpConnectionId, pid: mcpTransportPid, })
            : undefined;
        client.onclose = () => {
            if (!this.isCurrentConnection(name, generation))
                return;
            const current = this.records.get(name);
            if (!current || current.client !== client)
                return;
            const recentStderr = getRecentStderr?.();
            const processExit = getStdioTransportExitInfo(transport);
            current.status = this.createStatus(current.config, "disconnected", { error: "MCP server connection closed unexpectedly", failureKind: "unexpected_disconnect", });
            this.logger?.warn("MCP server connection lost", {
                ...this.connectionContext,
                event: "mcp.server.connection_lost",
                mcpServerName: name,
                ...(mcpTransportPid != null ? { mcpTransportPid } : {}),
                ...mcpProcessIdentity,
                ...(processExit
                    ? { exitCode: processExit.exitCode, signal: processExit.signal ?? undefined }
                    : {}),
                status: "failed",
                transport: current.config.type,
                ...(recentStderr ? { stderr: recentStderr } : {}),
            });
            if (current.config.type === "stdio" &&
                this.connectionContext &&
                (processExit || !isStdioTransportProcessAlive(transport))) {
                this.telemetry?.recordProcessCrashed({
                    connectionId: this.connectionContext.mcpConnectionId,
                    exitCode: processExit?.exitCode ?? null,
                    signal: processExit?.signal ?? null,
                });
            }
        };
        this.logger?.info("MCP server connected", {
            ...this.connectionContext,
            connectDurationMs,
            durationMs: Date.now() - startedAt,
            event: "mcp.server.connected",
            listToolsDurationMs,
            mcpClientName: this.clientName,
            mcpClientVersion: this.clientVersion,
            mcpProtocolEra: negotiatedProtocolEra ?? "unknown",
            mcpProtocolVersion: negotiatedProtocolVersion ?? "unknown",
            mcpServerName: name,
            ...mcpProcessIdentity,
            ...(mcpTransportPid != null ? { mcpTransportPid } : {}),
            mcpVersionNegotiationMode: formatVersionNegotiationMode(config),
            status: "completed",
            toolCount: tools.length,
            transport: config.type,
        });
        return status;
    }
    catch (error) {
        const trigger = oauthAuthorizationAttempted
            ? undefined
            : classifyInteractiveAuthorizationTrigger(error);
        const authorizationCodeOAuthConfig = trigger && config.type !== "stdio" ? resolveAuthorizationCodeOAuthConfig(config) : undefined;
        if (trigger && authorizationCodeOAuthConfig && config.type !== "stdio") {
            await this.closeClientAndTransport(name, client, transport);
            const outcome = await this.runInteractiveOAuthAuthorization({
                config,
                generation,
                name,
                oauthConfig: authorizationCodeOAuthConfig,
                serverUrl: config.url,
                signal,
                trigger,
            });
            if (outcome.status === "authorized" || outcome.status === "already-authorized") {
                return await this.openServerConnection({ ...input, oauthAuthorizationAttempted: true, });
            }
            return this.failConnection({
                config,
                connectDurationMs,
                error: outcome.status === "pending"
                    ? new Error(`MCP server ${name} OAuth authorization is still in progress; complete it in the browser and reconnect`)
                    : outcome.error,
                failureKind: "oauth_authorization_failed",
                generation,
                getRecentStderr,
                listToolsDurationMs,
                name,
                startedAt,
            });
        }
        const negotiationFailureKind = isProtocolNegotiationFailure(error)
            ? ("protocol_negotiation_failed" as const)
            : undefined;
        return this.failConnection({
            client,
            config,
            connectDurationMs,
            error,
            generation,
            getRecentStderr,
            listToolsDurationMs,
            name,
            startedAt,
            transport,
            failureKind: negotiationFailureKind ?? failureKind,
        });
    }
}
export async function failConnection(this: McpHandshakeContext, input: {
    client?: McpClient;
    config: McpServerConfig;
    connectDurationMs?: number;
    error: unknown;
    failureKind?: McpServerFailureKind;
    generation: number;
    getRecentStderr?: () => string | undefined;
    listToolsDurationMs?: number;
    name: string;
    startedAt: number;
    transport?: McpTransport;
}): Promise<McpServerStatus> {
    const { client, config, connectDurationMs, error, failureKind: fallbackFailureKind, generation, getRecentStderr, listToolsDurationMs, name, startedAt, transport, } = input;
    const message = error instanceof Error ? error.message : String(error);
    const officialAuthKind = (error instanceof OfficialMcpAuthError ? error.kind : undefined) ??
        this.lastOfficialAuthKind.get(name);
    this.lastOfficialAuthKind.delete(name);
    const responseDiagnostic = this.connectionDiagnosticByServer.get(name);
    this.connectionDiagnosticByServer.delete(name);
    const failureKind = (officialAuthKind === "official_mcp_origin_untrusted"
        ? "official_origin_untrusted"
        : undefined) ??
        responseDiagnostic?.failureKind ??
        (error instanceof McpTimeoutError && fallbackFailureKind !== "tool_list_failed"
            ? "connection_timeout"
            : undefined) ??
        fallbackFailureKind ??
        "connection_failed";
    const displayMessage = responseDiagnostic?.serverRequestId
        ? `${message} - ${responseDiagnostic.serverRequestId}`
        : message;
    const status = this.createStatus(config, "failed", {
        error: displayMessage,
        failureKind,
        ...(responseDiagnostic?.serverRequestId
            ? { serverRequestId: responseDiagnostic.serverRequestId }
            : {}),
    });
    const recentStderr = getRecentStderr?.();
    const mcpTransportPid = getStdioTransportPid(transport);
    await this.closeClientAndTransport(name, client, transport);
    if (!this.isCurrentConnection(name, generation)) {
        return this.records.get(name)?.status ?? status;
    }
    this.records.set(name, { config, status, tools: [] });
    this.logger?.warn("MCP server connection failed", {
        ...this.connectionContext,
        connectDurationMs,
        durationMs: Date.now() - startedAt,
        error: displayMessage,
        event: "mcp.server.failed",
        listToolsDurationMs,
        mcpServerName: name,
        ...(officialAuthKind ? { officialAuthKind } : {}),
        ...(mcpTransportPid != null ? { mcpTransportPid } : {}),
        status: "failed",
        ...(recentStderr ? { stderr: recentStderr } : {}),
        transport: config.type,
    });
    return status;
}
