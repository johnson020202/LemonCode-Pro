import type { McpServerConfig, OfficialMcpAuthFailureReason, OfficialMcpTrustedOriginRegistry } from "@lcode/contracts";
import { createOfficialMcpAuthFetch, OfficialMcpAuthError, type OfficialMcpServerResponseInfo } from "./official-auth.js";
import { createMcpTransportFetch } from "./network.js";
import { isOfficialAuthConfig } from "./adapter-protocol.js";
import type { OfficialMcpAuthMetaPayload } from "./adapter-types.js";
const MAX_TRACKED_SERVER_REQUEST_IDS = 64;
import type { McpAdapterOwner } from "./adapter-owner.js";
type McpOfficialAuthContext = Pick<McpAdapterOwner, "records" | "connectionDiagnosticByServer" | "serverRequestIdBySpan" | "officialMcpAuth" | "logger" | "workingDirectory" | "env" | "network" | "lastOfficialAuthKind" | "isCurrentConnection" | "rememberServerResponse">;
export function rememberServerResponse(this: McpOfficialAuthContext, serverName: string, response: OfficialMcpServerResponseInfo): void {
    if (!response.spanId &&
        response.rpcMethod !== "tools/call" &&
        this.records.get(serverName)?.status.status === "connecting") {
        if (response.failureKind) {
            this.connectionDiagnosticByServer.set(serverName, {
                failureKind: response.failureKind,
                ...(response.serverRequestId ? { serverRequestId: response.serverRequestId } : {}),
            });
        }
        return;
    }
    if (!response.spanId)
        return;
    if (!response.serverRequestId)
        return;
    this.serverRequestIdBySpan.set(response.spanId, response.serverRequestId);
    while (this.serverRequestIdBySpan.size > MAX_TRACKED_SERVER_REQUEST_IDS) {
        const oldest = this.serverRequestIdBySpan.keys().next();
        if (oldest.done)
            break;
        this.serverRequestIdBySpan.delete(oldest.value);
    }
}
export function takeServerRequestId(this: McpOfficialAuthContext, spanId: string | undefined): string | undefined {
    if (!spanId)
        return undefined;
    const requestId = this.serverRequestIdBySpan.get(spanId);
    if (requestId !== undefined)
        this.serverRequestIdBySpan.delete(spanId);
    return requestId;
}
export async function resolveOfficialStdioAuthMeta(this: McpOfficialAuthContext, serverName: string, config: McpServerConfig, signal: AbortSignal | undefined): Promise<OfficialMcpAuthMetaPayload | undefined> {
    if (config.type !== "stdio" || !isOfficialAuthConfig(config) || !config.official) {
        return undefined;
    }
    const official = config.official;
    const authHeadersPort = this.officialMcpAuth?.authHeadersPort;
    const trustedOrigins = this.officialMcpAuth?.trustedOrigins;
    const resolveLCodeApiOrigin = this.officialMcpAuth?.resolveLCodeApiOrigin;
    const logBase = { event: "mcp.official_auth.stdio_meta", mcpKey: official.mcpKey, mcpServerName: serverName, module: "adapters.mcp", };
    const fail = (reason: OfficialMcpAuthFailureReason): OfficialMcpAuthMetaPayload => {
        this.logger?.warn("Official MCP stdio auth headers unavailable", { ...logBase, reason, status: "failed", });
        return { ok: false, reason };
    };
    if (!authHeadersPort || !trustedOrigins || !resolveLCodeApiOrigin) {
        return fail("official_auth_unavailable");
    }
    let targetOrigin: string;
    let trust: Awaited<ReturnType<OfficialMcpTrustedOriginRegistry["isTrusted"]>>;
    try {
        targetOrigin = resolveLCodeApiOrigin();
        trust = await trustedOrigins.isTrusted({ mcpKey: official.mcpKey, origin: targetOrigin, pluginId: official.pluginId, });
    }
    catch (error) {
        this.logger?.warn("Official MCP stdio origin resolution failed", {
            ...logBase,
            error: error instanceof Error ? error.message : String(error),
            errorName: error instanceof Error ? error.name : "unknown",
            pluginId: official.pluginId,
        });
        return fail("official_auth_unavailable");
    }
    if (!trust.trusted) {
        this.logger?.warn("Official MCP stdio origin is not trusted", { ...logBase, detail: trust.detail ?? "unknown", pluginId: official.pluginId, targetOrigin, });
        return fail("official_mcp_origin_untrusted");
    }
    const resolved = await authHeadersPort.resolveHeaders({
        mcpKey: official.mcpKey,
        pluginId: official.pluginId,
        targetOrigin,
        ...(this.officialMcpAuth?.workspaceIdentity
            ? { workspaceIdentity: this.officialMcpAuth.workspaceIdentity }
            : {}),
        ...(this.workingDirectory ? { workspacePath: this.workingDirectory } : {}),
        ...(signal ? { signal } : {}),
    });
    if (!resolved.ok)
        return fail(resolved.reason);
    this.logger?.debug("Official MCP stdio auth headers attached", {
        ...logBase,
        identityHeaderNames: Object.keys(resolved.headers)
            .map((name) => name.toLowerCase())
            .sort(),
        ...(resolved.headers["Bigmodel-Target-Type"]
            ? { identityTargetType: resolved.headers["Bigmodel-Target-Type"] }
            : {}),
        status: "completed",
    });
    return { ok: true, headers: resolved.headers };
}
export function createOfficialAuthFetch(this: McpOfficialAuthContext, config: McpServerConfig, serverName: string, generation: number): typeof globalThis.fetch | undefined {
    if (!isOfficialAuthConfig(config) || config.type !== "http" || !config.official) {
        return undefined;
    }
    const official = config.official;
    const authHeadersPort = this.officialMcpAuth?.authHeadersPort;
    const trustedOrigins = this.officialMcpAuth?.trustedOrigins;
    if (!trustedOrigins) {
        return (() => {
            throw new OfficialMcpAuthError("official_auth_unavailable", `official MCP trusted origin registry is not available in this runtime: ${serverName}`);
        }) as unknown as typeof globalThis.fetch;
    }
    return createOfficialMcpAuthFetch({
        baseFetch: createMcpTransportFetch({ env: this.env, network: this.network }),
        official,
        onAuthFailure: (kind) => this.lastOfficialAuthKind.set(serverName, kind),
        onServerResponse: (response) => {
            if (this.isCurrentConnection(serverName, generation)) {
                this.rememberServerResponse(serverName, response);
            }
        },
        serverName,
        trustedOrigins,
        url: config.url,
        ...(authHeadersPort ? { authHeadersPort } : {}),
        ...(this.logger ? { logger: this.logger } : {}),
        ...(this.officialMcpAuth?.workspaceIdentity
            ? { workspaceIdentity: this.officialMcpAuth.workspaceIdentity }
            : {}),
        ...(this.workingDirectory ? { workspacePath: this.workingDirectory } : {}),
    });
}
