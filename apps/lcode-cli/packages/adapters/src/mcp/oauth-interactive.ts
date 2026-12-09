import { createHash, randomBytes } from "node:crypto";
import { auth, type FetchLike } from "@modelcontextprotocol/client";
import type { Logger, McpOAuthConfig } from "@lcode/contracts";
import { createLocalhostOAuthCallbackServer, type LocalhostOAuthCallbackServer } from "../auth/localhost-callback.js";
import type { SharedLCodeCredentialStore } from "../auth/shared-credentials.js";
import { loadCanonicalCredentials, type CanonicalCredentialSnapshot } from "./oauth-credentials.js";
import { deletePendingAuthorizationIfOwned, loadPendingAuthorization, tryAcquireAuthorizationLease } from "./oauth-lease.js";
import type { McpOAuthAuthorizationContext } from "./oauth-shared.js";
import { InteractiveAuthorizationProvider } from "./oauth-interactive-provider.js";
import { withTimeout } from "./timeout.js";
type McpAuthorizationCodeOAuthConfig = Extract<McpOAuthConfig, { type: "authorization_code"; }>;
export const MCP_OAUTH_AUTHORIZATION_TRANSACTION_TTL_MS = 5 * 60 * 1000;
const FOLLOWER_POLL_INTERVAL_MS = 500;
export type McpInteractiveAuthorizationOutcome = { status: "authorized"; } | { status: "already-authorized"; } | { status: "pending"; authorizationUrl?: string; } | { status: "failed"; error: unknown; };
interface McpInteractiveAuthorizationInput {
    adapterInstanceId?: string;
    config: McpAuthorizationCodeOAuthConfig;
    credentialStore: SharedLCodeCredentialStore;
    fetchFn?: FetchLike;
    forceReauthorization?: boolean;
    keyPrefix: string;
    logger?: Logger;
    onAuthorizationRequired?: (context: McpOAuthAuthorizationContext) => Promise<void> | void;
    openAuthorizationUrl?: (context: McpOAuthAuthorizationContext) => Promise<void> | void;
    requestedScope?: string;
    resourceMetadataUrl?: URL;
    serverName: string;
    serverUrl: string;
    signal?: AbortSignal;
    transactionTtlMs?: number;
}
export async function runMcpInteractiveAuthorization(input: McpInteractiveAuthorizationInput): Promise<McpInteractiveAuthorizationOutcome> {
    const transactionTtlMs = input.transactionTtlMs ?? MCP_OAUTH_AUTHORIZATION_TRANSACTION_TTL_MS;
    const baseline = await loadCanonicalCredentials(input.credentialStore, input.keyPrefix);
    const baselineGeneration = baseline?.generation;
    const lease = await tryAcquireAuthorizationLease({ credentialsFilePath: input.credentialStore.filePath, keyPrefix: input.keyPrefix, });
    if (!lease) {
        return await followAuthorization(input, baselineGeneration, transactionTtlMs);
    }
    try {
        const current = await loadCanonicalCredentials(input.credentialStore, input.keyPrefix);
        if (hasNewerCredentials(current, baselineGeneration)) {
            return { status: "already-authorized" };
        }
        return await leadAuthorization(input, { attemptId: lease.attemptId, baselineGeneration, transactionTtlMs, });
    }
    finally {
        await deletePendingAuthorizationIfOwned(input.credentialStore, input.keyPrefix, lease.attemptId).catch(() => undefined);
        await lease.release();
    }
}
async function leadAuthorization(input: McpInteractiveAuthorizationInput, context: { attemptId: string; baselineGeneration?: string; transactionTtlMs: number; }): Promise<McpInteractiveAuthorizationOutcome> {
    const state = randomBytes(24).toString("base64url");
    const callbackPath = normalizeCallbackPath(input.config.redirectPath, input.serverName);
    let callbackServer: LocalhostOAuthCallbackServer;
    try {
        callbackServer = await createLocalhostOAuthCallbackServer({ callbackPath, state });
    }
    catch (error) {
        input.logger?.warn("MCP OAuth callback listener failed", {
            event: "mcp.oauth.callback_listener.failed",
            ...logContext(input, state),
            error: error instanceof Error ? error.message : String(error),
            status: "failed",
        });
        return { status: "failed", error };
    }
    const provider = new InteractiveAuthorizationProvider({
        attemptId: context.attemptId,
        baselineGeneration: context.baselineGeneration,
        callbackServer,
        config: input.config,
        credentialStore: input.credentialStore,
        keyPrefix: input.keyPrefix,
        logger: input.logger,
        onAuthorizationRequired: input.onAuthorizationRequired,
        openAuthorizationUrl: input.openAuthorizationUrl,
        requestedScope: input.requestedScope,
        serverName: input.serverName,
        state,
        transactionTtlMs: context.transactionTtlMs,
    });
    try {
        const redirected = await auth(provider, {
            serverUrl: input.serverUrl,
            ...(input.requestedScope ? { scope: input.requestedScope } : {}),
            ...(input.resourceMetadataUrl ? { resourceMetadataUrl: input.resourceMetadataUrl } : {}),
            ...(input.fetchFn ? { fetchFn: input.fetchFn } : {}),
            ...(input.forceReauthorization ? { forceReauthorization: true } : {}),
        });
        if (redirected === "AUTHORIZED") {
            return { status: "authorized" };
        }
        const callback = await withTimeout(callbackServer.waitForCallback(), context.transactionTtlMs, `MCP server ${input.serverName} OAuth authorization timed out`, input.signal);
        const callbackParams = new URL(callback.url).searchParams;
        const authorizationCode = callbackParams.get("code") ?? callback.code;
        const issuerParam = callbackParams.get("iss");
        await auth(provider, {
            serverUrl: input.serverUrl,
            authorizationCode,
            ...(issuerParam ? { iss: issuerParam } : {}),
            ...(input.requestedScope ? { scope: input.requestedScope } : {}),
            ...(input.resourceMetadataUrl ? { resourceMetadataUrl: input.resourceMetadataUrl } : {}),
            ...(input.fetchFn ? { fetchFn: input.fetchFn } : {}),
        });
        input.logger?.info("MCP OAuth authorization completed", { event: "mcp.oauth.authorization.completed", ...logContext(input, state), status: "completed", });
        return { status: "authorized" };
    }
    catch (error) {
        const published = await loadCanonicalCredentials(input.credentialStore, input.keyPrefix);
        if (hasNewerCredentials(published, context.baselineGeneration)) {
            return { status: "already-authorized" };
        }
        input.logger?.warn("MCP OAuth authorization failed", {
            event: "mcp.oauth.authorization.failed",
            ...logContext(input, state),
            error: error instanceof Error ? error.message : String(error),
            status: "failed",
        });
        return { status: "failed", error };
    }
    finally {
        await callbackServer.close().catch(() => undefined);
    }
}
async function followAuthorization(input: McpInteractiveAuthorizationInput, baselineGeneration: string | undefined, transactionTtlMs: number): Promise<McpInteractiveAuthorizationOutcome> {
    const deadline = Date.now() + transactionTtlMs;
    let projectedUrl: string | undefined;
    input.logger?.info("MCP OAuth authorization is already in progress elsewhere", { event: "mcp.oauth.authorization.following", ...logContext(input), status: "waiting", });
    while (Date.now() < deadline && !input.signal?.aborted) {
        const current = await loadCanonicalCredentials(input.credentialStore, input.keyPrefix);
        if (hasNewerCredentials(current, baselineGeneration))
            return { status: "already-authorized" };
        const pending = await loadPendingAuthorization(input.credentialStore, input.keyPrefix);
        if (pending && pending.authorizationUrl !== projectedUrl) {
            projectedUrl = pending.authorizationUrl;
            await input.onAuthorizationRequired?.({ authorizationUrl: pending.authorizationUrl, redirectUrl: "", serverName: input.serverName, });
        }
        await sleep(FOLLOWER_POLL_INTERVAL_MS, input.signal);
    }
    return { status: "pending", ...(projectedUrl ? { authorizationUrl: projectedUrl } : {}) };
}
function hasNewerCredentials(current: CanonicalCredentialSnapshot | undefined, baselineGeneration: string | undefined): boolean {
    return Boolean(current?.tokens && current.generation !== baselineGeneration);
}
function normalizeCallbackPath(value: string | undefined, serverName: string): string {
    const fallback = `/oauth/callback/mcp/${encodeURIComponent(serverName)}`;
    if (!value)
        return fallback;
    return value.startsWith("/") ? value : `/${value}`;
}
function logContext(input: McpInteractiveAuthorizationInput, state?: string): Record<string, unknown> {
    return {
        adapterInstanceId: input.adapterInstanceId,
        credentialKeyPrefix: input.keyPrefix,
        mcpServerName: input.serverName,
        ...(state
            ? { oauthStateId: createHash("sha256").update(state).digest("hex").slice(0, 16) }
            : {}),
        processId: process.pid,
    };
}
function sleep(durationMs: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
        }, durationMs);
        const onAbort = () => {
            clearTimeout(timer);
            resolve();
        };
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}
