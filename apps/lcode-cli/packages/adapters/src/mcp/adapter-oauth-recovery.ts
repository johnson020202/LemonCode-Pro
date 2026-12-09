import { isDeepStrictEqual } from "node:util";
import { computeScopeUnion } from "@modelcontextprotocol/client";
import type { McpServerConfig, McpServerStatus } from "@lcode/contracts";
import { createSharedLCodeCredentialStore } from "../auth/shared-credentials.js";
import { createMcpTransportFetch } from "./network.js";
import { createCredentialKeyPrefix } from "./oauth.js";
import { loadCredentialPair } from "./oauth-credentials.js";
import type { InteractiveAuthorizationTrigger } from "./oauth-errors.js";
import { MCP_OAUTH_AUTHORIZATION_TRANSACTION_TTL_MS, runMcpInteractiveAuthorization, type McpInteractiveAuthorizationOutcome } from "./oauth-interactive.js";
import { DEFAULT_MCP_TIMEOUT_MS, type AuthorizationCodeOAuthConfig, type McpClient, type McpServerRecord, type McpTransport } from "./adapter-types.js";
import type { McpAdapterOwner } from "./adapter-owner.js";
type McpOAuthRecoveryContext = Pick<McpAdapterOwner, "records" | "nextConnectionGeneration" | "createStatus" | "runToolCallAuthorizationRecovery" | "closeClientAndTransport" | "runInteractiveOAuthAuthorization" | "openServerConnection" | "failConnection" | "createAuthorizationCodeOAuthOptions" | "adapterInstanceId" | "env" | "network" | "logger">;
export function ensureToolCallAuthorizationRecovery(this: McpOAuthRecoveryContext, input: {
    config: Extract<McpServerConfig, { type: "http" | "sse"; }>;
    name: string;
    oauthConfig: AuthorizationCodeOAuthConfig;
    record: McpServerRecord;
    trigger: InteractiveAuthorizationTrigger;
}): Promise<McpServerStatus> {
    const current = this.records.get(input.name);
    if (current?.connecting &&
        current.status.status === "connecting" &&
        isDeepStrictEqual(current.config, input.config)) {
        return current.connecting;
    }
    const generation = this.nextConnectionGeneration(input.name);
    const abortController = new AbortController();
    const recoveryRecord: McpServerRecord = {
        abortController,
        config: input.config,
        status: this.createStatus(input.config, "connecting", { toolCount: input.record.tools.length, }),
        tools: input.record.tools,
    };
    this.records.set(input.name, recoveryRecord);
    const connecting = this.runToolCallAuthorizationRecovery({
        abortController,
        config: input.config,
        generation,
        name: input.name,
        oauthConfig: input.oauthConfig,
        previousClient: input.record.client,
        previousTransport: input.record.transport,
        trigger: input.trigger,
    });
    recoveryRecord.connecting = connecting;
    return connecting;
}
export async function runToolCallAuthorizationRecovery(this: McpOAuthRecoveryContext, input: {
    abortController: AbortController;
    config: Extract<McpServerConfig, { type: "http" | "sse"; }>;
    generation: number;
    name: string;
    oauthConfig: AuthorizationCodeOAuthConfig;
    previousClient?: McpClient;
    previousTransport?: McpTransport;
    trigger: InteractiveAuthorizationTrigger;
}): Promise<McpServerStatus> {
    const startedAt = Date.now();
    try {
        await this.closeClientAndTransport(input.name, input.previousClient, input.previousTransport);
        const outcome = await this.runInteractiveOAuthAuthorization({
            config: input.config,
            generation: input.generation,
            name: input.name,
            oauthConfig: input.oauthConfig,
            serverUrl: input.config.url,
            signal: input.abortController.signal,
            trigger: input.trigger,
        });
        if (outcome.status === "authorized" || outcome.status === "already-authorized") {
            return await this.openServerConnection({
                config: input.config,
                generation: input.generation,
                name: input.name,
                oauthAuthorizationAttempted: true,
                signal: input.abortController.signal,
                timeoutMs: input.config.timeoutMs ?? DEFAULT_MCP_TIMEOUT_MS,
            });
        }
        return await this.failConnection({
            config: input.config,
            error: outcome.status === "pending"
                ? new Error(`MCP server ${input.name} OAuth authorization is still in progress; complete it in the browser and reconnect`)
                : outcome.error,
            failureKind: "oauth_authorization_failed",
            generation: input.generation,
            name: input.name,
            startedAt,
        });
    }
    catch (error) {
        return await this.failConnection({
            config: input.config,
            error,
            failureKind: "oauth_authorization_failed",
            generation: input.generation,
            name: input.name,
            startedAt,
        });
    }
}
export async function runInteractiveOAuthAuthorization(this: McpOAuthRecoveryContext, input: {
    config: Extract<McpServerConfig, { type: "http" | "sse"; }>;
    generation: number;
    name: string;
    oauthConfig: AuthorizationCodeOAuthConfig;
    serverUrl: string;
    signal: AbortSignal;
    trigger: InteractiveAuthorizationTrigger;
}): Promise<McpInteractiveAuthorizationOutcome> {
    try {
        const oauthOptions = this.createAuthorizationCodeOAuthOptions(input.config, input.name, input.generation);
        const credentialStore = oauthOptions?.credentialStore ?? createSharedLCodeCredentialStore();
        const keyPrefix = createCredentialKeyPrefix(input.name, input.serverUrl, input.oauthConfig);
        let requestedScope: string | undefined = input.oauthConfig.scope;
        if (input.trigger.requiredScope) {
            const currentPair = await loadCredentialPair(credentialStore, keyPrefix);
            requestedScope = computeScopeUnion(input.oauthConfig.scope, currentPair?.tokens?.scope, input.trigger.requiredScope);
        }
        return await runMcpInteractiveAuthorization({
            adapterInstanceId: this.adapterInstanceId,
            config: input.oauthConfig,
            credentialStore,
            fetchFn: createMcpTransportFetch({ env: this.env, network: this.network }),
            ...(input.trigger.reason === "insufficient_scope" ? { forceReauthorization: true } : {}),
            keyPrefix,
            logger: this.logger,
            ...(oauthOptions?.onAuthorizationRequired
                ? { onAuthorizationRequired: oauthOptions.onAuthorizationRequired }
                : {}),
            ...(oauthOptions?.openAuthorizationUrl
                ? { openAuthorizationUrl: oauthOptions.openAuthorizationUrl }
                : {}),
            ...(requestedScope ? { requestedScope } : {}),
            ...(input.trigger.resourceMetadataUrl
                ? { resourceMetadataUrl: new URL(input.trigger.resourceMetadataUrl) }
                : {}),
            serverName: input.name,
            serverUrl: input.serverUrl,
            signal: input.signal,
            transactionTtlMs: MCP_OAUTH_AUTHORIZATION_TRANSACTION_TTL_MS,
        });
    }
    catch (error) {
        this.logger?.warn("MCP OAuth authorization orchestration failed", {
            error: error instanceof Error ? error.message : String(error),
            errorName: error instanceof Error ? error.name : "unknown",
            event: "mcp.oauth.authorization.orchestration_failed",
            mcpServerName: input.name,
            status: "failed",
        });
        return { status: "failed", error };
    }
}
