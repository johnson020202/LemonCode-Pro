import type { JsonSchema } from "../model/index.js";
import type { TraceContext } from "../tracing/tracer.js";
import type { ExecutionEnvOverlay } from "./execution.port.js";
import type { McpServerFailureKind, OfficialMcpAuthPortFailureReason } from "@lcode/shared";
export type McpServerTransportType = "stdio" | "http" | "sse";
export type McpProtocolVersion = "legacy" | "auto" | "2026-07-28";
export type McpServerIsolation = "session" | "workspace";
export interface McpServerRuntimeSource { kind: "builtin" | "plugin"; }
export interface McpServerConfigBase {
  enabled?: boolean;
  isolation?: McpServerIsolation;
  protocolVersion?: McpProtocolVersion;
  source?: McpServerRuntimeSource;
  timeoutMs?: number;
}
export interface McpClientCredentialsOAuthConfig {
  type: "client_credentials";
  clientId: string;
  clientSecret: string;
  clientName?: string;
  scope?: string;
}
export interface McpAuthorizationCodeOAuthConfig {
  type: "authorization_code";
  clientId?: string;
  clientSecret?: string;
  clientName?: string;
  redirectPath?: string;
  scope?: string;
}
export type McpOAuthConfig = McpAuthorizationCodeOAuthConfig | McpClientCredentialsOAuthConfig;
export interface LCodeOfficialMcpAuthConfig { type: "lcode_official"; provider: "jwt_token"; }
export interface McpOfficialProvenance { pluginId: string; mcpKey: string; source: "plugin"; }
export interface McpProjectEnvironment {
  ownerId: string;
  environmentRef?: McpConnectOptions["environmentRef"];
  overlay: ExecutionEnvOverlay;
  authorizeSpawn(): Promise<void>;
  reportCloseFailure(error: unknown): void;
}
export interface McpStdioServerConfig extends McpServerConfigBase {
  type: "stdio";
  command: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  projectEnvironment?: McpProjectEnvironment;
  auth?: LCodeOfficialMcpAuthConfig;
  official?: McpOfficialProvenance;
}
export interface McpHttpServerConfig extends McpServerConfigBase {
  type: "http";
  url: string;
  headers?: Record<string, string>;
  oauth?: McpOAuthConfig;
  auth?: LCodeOfficialMcpAuthConfig;
  official?: McpOfficialProvenance;
}
export interface McpSseServerConfig extends McpServerConfigBase {
  type: "sse";
  url: string;
  headers?: Record<string, string>;
  oauth?: McpOAuthConfig;
}
export type McpServerConfig = McpStdioServerConfig | McpHttpServerConfig | McpSseServerConfig;
export type McpServerStatusKind = | "connecting" | "connected" | "disabled" | "disconnected" | "failed" | "untrusted";
export interface McpServerStatus {
  status: McpServerStatusKind;
  transport: McpServerTransportType;
  toolCount: number;
  updatedAt: string;
  error?: string;
  failureKind?: McpServerFailureKind;
  serverRequestId?: string;
  protocolEra?: "legacy" | "modern";
  authorization?: { type: "oauth_authorization_code"; authorizationUrl: string; startedAt: string; };
}
export interface McpToolAnnotations { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean; }
export const LCODE_MCP_ERROR_PRESENTATION_META_KEY = "lcode/errorPresentation";
export const LCODE_MCP_ERROR_PRESENTATION_MESSAGE_ONLY = "message-only";
export const LCODE_MCP_BROWSER_SCREENSHOT_CONTENT_INDICES_META_KEY =
  "lcode/browserScreenshotContentIndices";
export const LCODE_MCP_NODE_REPL_CUA_APP_META_KEY = "lcode/nodeReplCuaApp";
export const LCODE_MCP_SERVER_REQUEST_ID_META_KEY = "lcode/officialMcpServerRequestId";
export interface McpToolDescriptor {
  serverName: string;
  toolName: string;
  name?: string;
  description?: string;
  timeoutMs?: number;
  inputSchema: JsonSchema;
  outputSchema?: JsonSchema;
  annotations?: McpToolAnnotations;
  official?: boolean;
}
export type McpContentBlock = Record<string, unknown>;
export interface McpToolCallResult {
  content: McpContentBlock[];
  structuredContent?: unknown;
  isError?: boolean;
  _meta?: Record<string, unknown>;
}
export interface McpConnectionSnapshot { statuses: Record<string, McpServerStatus>; tools: McpToolDescriptor[]; }
export interface McpConnectOptions {
  oauthAuthorizationTimeoutMs?: number;
  revalidate?: boolean;
  signal?: AbortSignal;
  trace?: TraceContext;
  workingDirectory?: string;
  workspaceIdentity?: string;
  environmentRef?: { environmentId: string; revision: number; manifestDigest?: string };
}
export interface McpCallToolRequest {
  serverName: string;
  toolName: string;
  arguments?: Record<string, unknown>;
  trace?: TraceContext;
  runtimeScope?: "main" | "subagent";
  workspacePath?: string;
  workspaceIdentity?: string;
  workspaceKey?: string;
  remoteSessionId?: string;
  clientMode?: string;
  deliveryKind?: string;
  turnId?: string;
}
export interface McpCallToolOptions { signal?: AbortSignal; timeoutMs?: number; }
export type OfficialMcpAuthFailureReason = OfficialMcpAuthPortFailureReason;
export type OfficialMcpAuthHeadersResult = | { ok: true; headers: Record<string, string> } | { ok: false; reason: OfficialMcpAuthFailureReason };
export interface OfficialMcpAuthHeadersPort {
  resolveHeaders(input: { pluginId: string; mcpKey: string; targetOrigin: string; workspaceIdentity?: string; workspacePath?: string; signal?: AbortSignal; }): Promise<OfficialMcpAuthHeadersResult>;
}
export interface OfficialMcpTrustedOriginRegistry {
  isTrusted(input: { pluginId: string; mcpKey: string; origin: string }): Promise<{ detail?: string; trusted: boolean; }>;
}
export interface McpPort {
  connectConfiguredServers(
    servers: Record<string, McpServerConfig>,
    options?: McpConnectOptions,
  ): Promise<McpConnectionSnapshot>;
  connectServer(
    name: string,
    config: McpServerConfig,
    options?: McpConnectOptions,
  ): Promise<McpServerStatus>;
  disconnectServer(name: string): Promise<McpServerStatus | undefined>;
  pingServer?(name: string, options?: { timeoutMs?: number }): Promise<boolean>;
  status(): Promise<Record<string, McpServerStatus>>;
  listTools(): Promise<McpToolDescriptor[]>;
  callTool(request: McpCallToolRequest, options?: McpCallToolOptions): Promise<McpToolCallResult>;
  close(): Promise<void>;
}
