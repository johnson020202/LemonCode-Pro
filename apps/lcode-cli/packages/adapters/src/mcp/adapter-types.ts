import type { Client, SSEClientTransport, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import type { Logger, McpOAuthConfig, McpServerConfig, McpServerStatus, McpToolDescriptor, OfficialMcpAuthFailureReason, OfficialMcpAuthHeadersPort, OfficialMcpTrustedOriginRegistry } from "@lcode/contracts";
import type { NetworkEgressEnvPolicy } from "./network.js";
import type { McpConnectionContext } from "./pool.js";
import type { McpOAuthRuntimeOptions } from "./oauth.js";
import type { McpTelemetryTracker } from "./telemetry.js";
export const DEFAULT_MCP_TIMEOUT_MS = 30_000;
export const MCP_PING_TIMEOUT_MS = 5_000;
export interface CreateMcpAdapterOptions {
  clientName?: string;
  clientVersion?: string;
  connectionContext?: McpConnectionContext;
  env?: NodeJS.ProcessEnv;
  logger?: Logger;
  telemetry?: McpTelemetryTracker;
  mcpOAuth?: McpOAuthRuntimeOptions;
  network?: NetworkEgressEnvPolicy;
  officialMcpAuth?: {
    authHeadersPort?: OfficialMcpAuthHeadersPort;
    trustedOrigins: OfficialMcpTrustedOriginRegistry;
    resolveLCodeApiOrigin?: () => string;
    workspaceIdentity?: string;
  };
  workingDirectory?: string;
}
export type McpClient = Client;
export type McpTransport = | StdioClientTransport | StreamableHTTPClientTransport | SSEClientTransport;
export type AuthorizationCodeOAuthConfig = Extract<McpOAuthConfig, { type: "authorization_code" }>;
export type OfficialMcpAuthMetaPayload = | { ok: true; headers: Record<string, string> } | { ok: false; reason: OfficialMcpAuthFailureReason };
export interface McpServerRecord {
  client?: McpClient;
  abortController?: AbortController;
  connecting?: Promise<McpServerStatus>;
  config: McpServerConfig;
  status: McpServerStatus;
  tools: McpToolDescriptor[];
  transport?: McpTransport;
}
