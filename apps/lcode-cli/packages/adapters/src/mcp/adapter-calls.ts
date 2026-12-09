import type { McpCallToolOptions, McpCallToolRequest, McpContentBlock, McpServerConfig, McpToolCallResult } from "@lcode/contracts";
import { LCODE_MCP_SERVER_REQUEST_ID_META_KEY } from "@lcode/contracts";
import { DEFAULT_MCP_TIMEOUT_MS, type McpClient, type McpServerRecord } from "./adapter-types.js";
import { isRecord, mcpRequestMeta, resolveAuthorizationCodeOAuthConfig } from "./adapter-protocol.js";
import { classifyInteractiveAuthorizationTrigger, type InteractiveAuthorizationTrigger } from "./oauth-errors.js";
import { createMcpDeadline, remainingMcpDeadlineMs, waitWithinMcpDeadline, type McpDeadline } from "./timeout.js";
import type { McpAdapterOwner } from "./adapter-owner.js";
type McpCallsContext = Pick<McpAdapterOwner, "records" | "reconnectForCall" | "callToolOnClient" | "recoverToolCallAuthorization" | "logger" | "takeServerRequestId" | "connectServer" | "ensureToolCallAuthorizationRecovery">;
export async function callTool(this: McpCallsContext, request: McpCallToolRequest, options: McpCallToolOptions = {}): Promise<McpToolCallResult> {
    const initialRecord = this.records.get(request.serverName);
    const timeoutMs = options.timeoutMs ?? initialRecord?.config.timeoutMs ?? DEFAULT_MCP_TIMEOUT_MS;
    const deadline = createMcpDeadline(timeoutMs);
    const timeoutMessage = `MCP tool ${request.serverName}/${request.toolName} timed out after ${timeoutMs}ms`;
    const pending = initialRecord?.connecting;
    if (pending) {
        await waitWithinMcpDeadline(pending, deadline, timeoutMessage, options.signal);
    }
    const disconnected = this.records.get(request.serverName);
    if (disconnected && disconnected.status.status === "disconnected") {
        await waitWithinMcpDeadline(this.reconnectForCall(request.serverName, disconnected.config), deadline, timeoutMessage, options.signal);
    }
    const record = this.records.get(request.serverName);
    if (!record?.client || record.status.status !== "connected") {
        throw new Error(`MCP server is not connected: ${request.serverName}`);
    }
    try {
        return await this.callToolOnClient(record.client, request, remainingMcpDeadlineMs(deadline, timeoutMessage), options.signal);
    }
    catch (error) {
        const trigger = classifyInteractiveAuthorizationTrigger(error);
        if (trigger && record.config.type !== "stdio") {
            return await this.recoverToolCallAuthorization({
                error,
                record,
                request,
                deadline,
                timeoutMessage,
                trigger,
                ...(options.signal ? { signal: options.signal } : {}),
            });
        }
        if (!(error instanceof Error) || error.message !== "Not connected")
            throw error;
        try {
            await waitWithinMcpDeadline(this.reconnectForCall(request.serverName, record.config), deadline, timeoutMessage, options.signal);
        }
        catch (reconnectError) {
            this.logger?.warn("MCP server reconnect failed", {
                error: reconnectError instanceof Error ? reconnectError.message : String(reconnectError),
                event: "mcp.server.reconnect.failed",
                mcpServerName: request.serverName,
                status: "failed",
            });
            throw error;
        }
        const revived = this.records.get(request.serverName);
        if (!revived?.client || revived.status.status !== "connected")
            throw error;
        return await this.callToolOnClient(revived.client, request, remainingMcpDeadlineMs(deadline, timeoutMessage), options.signal);
    }
}
export async function callToolOnClient(this: McpCallsContext, client: McpClient, request: McpCallToolRequest, timeoutMs: number, signal: AbortSignal | undefined): Promise<McpToolCallResult> {
    const logBase = {
        event: "mcp.tool.call",
        mcpServerName: request.serverName,
        mcpToolName: request.toolName,
        module: "adapters.mcp",
        timeoutMs,
    };
    const argumentKeys = Object.keys(request.arguments ?? {}).sort();
    this.logger?.debug("MCP tool call started", { ...logBase, argumentKeys, status: "started", });
    const startedAt = Date.now();
    try {
        const result = await client.callTool({
            name: request.toolName,
            arguments: request.arguments ?? {},
            ...(request.trace || request.runtimeScope || request.workspaceKey || request.workspacePath
                ? { _meta: mcpRequestMeta(request) }
                : {}),
        }, { signal, timeout: timeoutMs, resetTimeoutOnProgress: true, });
        const durationMs = Date.now() - startedAt;
        const isError = typeof result.isError === "boolean" ? result.isError : false;
        const serverRequestId = this.takeServerRequestId(request.trace?.spanId);
        const outcome = {
            ...logBase,
            contentBlocks: Array.isArray(result.content) ? result.content.length : 0,
            durationMs,
            hasStructuredContent: result.structuredContent !== undefined,
            isError,
            ...(serverRequestId ? { serverRequestId } : {}),
        };
        if (isError) {
            this.logger?.warn("MCP tool returned an error", { ...outcome, status: "failed" });
        }
        else {
            this.logger?.debug("MCP tool call completed", { ...outcome, status: "completed" });
        }
        const meta = isRecord(result._meta) ? result._meta : undefined;
        return {
            content: Array.isArray(result.content)
                ? (result.content as McpContentBlock[])
                : [{ type: "text", text: "" }],
            structuredContent: result.structuredContent,
            isError: typeof result.isError === "boolean" ? result.isError : undefined,
            _meta: isError && serverRequestId
                ? { ...meta, [LCODE_MCP_SERVER_REQUEST_ID_META_KEY]: serverRequestId }
                : meta,
        };
    }
    catch (error) {
        const durationMs = Date.now() - startedAt;
        const message = error instanceof Error ? error.message : String(error);
        const timedOut = /timed?\s*out|timeout/i.test(message) ||
            (error instanceof Error && error.name === "AbortError");
        const serverRequestId = this.takeServerRequestId(request.trace?.spanId);
        this.logger?.warn("MCP tool call failed", {
            ...logBase,
            argumentKeys,
            durationMs,
            error: message,
            ...(serverRequestId ? { serverRequestId } : {}),
            errorName: error instanceof Error ? error.name : "unknown",
            status: "failed",
            timedOut,
            ...(timedOut ? { budgetExhausted: durationMs >= timeoutMs * 0.9 } : {}),
        });
        throw error;
    }
}
export async function reconnectForCall(this: McpCallsContext, name: string, config: McpServerConfig): Promise<void> {
    this.logger?.warn("MCP server reconnecting after lost connection", { event: "mcp.server.reconnect.started", mcpServerName: name, status: "started", transport: config.type, });
    await this.connectServer(name, config);
}
export async function recoverToolCallAuthorization(this: McpCallsContext, input: {
    deadline: McpDeadline;
    error: unknown;
    record: McpServerRecord;
    request: McpCallToolRequest;
    signal?: AbortSignal;
    timeoutMessage: string;
    trigger: InteractiveAuthorizationTrigger;
}): Promise<McpToolCallResult> {
    const { record, request } = input;
    const config = record.config;
    if (config.type === "stdio")
        throw input.error;
    const oauthConfig = resolveAuthorizationCodeOAuthConfig(config);
    if (!oauthConfig)
        throw input.error;
    this.logger?.warn("MCP tool call requires OAuth authorization", {
        event: "mcp.oauth.tool_call.authorization_required",
        mcpServerName: request.serverName,
        oauthTriggerReason: input.trigger.reason,
        status: "started",
        toolName: request.toolName,
    });
    const recovery = this.ensureToolCallAuthorizationRecovery({ config, name: request.serverName, oauthConfig, record, trigger: input.trigger, });
    const recoveredStatus = await waitWithinMcpDeadline(recovery, input.deadline, input.timeoutMessage, input.signal);
    if (recoveredStatus.status !== "connected") {
        throw input.error;
    }
    const revived = this.records.get(request.serverName);
    if (!revived?.client || revived.status.status !== "connected")
        throw input.error;
    return await this.callToolOnClient(revived.client, request, remainingMcpDeadlineMs(input.deadline, input.timeoutMessage), input.signal);
}
