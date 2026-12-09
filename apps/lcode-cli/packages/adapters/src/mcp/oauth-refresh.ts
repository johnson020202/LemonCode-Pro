import { dirname, join } from "node:path";
import { discoverOAuthServerInfo, OAuthError, OAuthErrorCode, refreshAuthorization, selectResourceURL, type AuthorizationServerMetadata, type FetchLike, type OAuthDiscoveryState } from "@modelcontextprotocol/client";
import type { Logger } from "@lcode/contracts";
import { isLCodeFileLockTimeoutError } from "@lcode/shared";
import { withFileLock } from "@lcode/shared/node";
import type { SharedLCodeCredentialStore } from "../auth/shared-credentials.js";
import { invalidateCanonicalCredentials, loadCredentialPair, publishCanonicalCredentials, type CredentialPairSnapshot } from "./oauth-credentials.js";
import { createInteractiveAuthorizationRequiredError, createTemporaryRefreshFailureError } from "./oauth-errors.js";
import { sanitizeKeyPrefix } from "./oauth-lease.js";
import { loadDiscoveryRecord, saveDiscoveryRecord } from "./oauth-shared.js";
const REFRESH_LOCK_MAX_WAIT_MS = 45000;
interface RefreshMcpOAuthTokensInput {
    credentialStore: SharedLCodeCredentialStore;
    fetchFn?: FetchLike;
    keyPrefix: string;
    logger?: Logger;
    reactive: boolean;
    serverName: string;
    serverUrl: string;
    staticClientId?: string;
}
interface ResolvedAsMetadata { authorizationServerUrl: string; metadata?: AuthorizationServerMetadata; resource?: URL; }
export async function refreshMcpOAuthTokensUnderLock(input: RefreshMcpOAuthTokensInput): Promise<string> {
    const observedGeneration = (await loadCredentialPair(input.credentialStore, input.keyPrefix))
        ?.generation;
    const lockPath = resolveRefreshLockPath(input.credentialStore.filePath, input.keyPrefix);
    try {
        return await withFileLock(lockPath, async () => await refreshLocked(input, observedGeneration), { lockMaxWaitMs: REFRESH_LOCK_MAX_WAIT_MS, });
    }
    catch (error) {
        if (!isLCodeFileLockTimeoutError(error))
            throw error;
        const current = await loadCredentialPair(input.credentialStore, input.keyPrefix);
        if (current?.tokens && current.generation !== observedGeneration) {
            return current.tokens.access_token;
        }
        throw createTemporaryRefreshFailureError({ cause: error, serverName: input.serverName });
    }
}
async function refreshLocked(input: RefreshMcpOAuthTokensInput, observedGeneration: string | undefined): Promise<string> {
    const current = await loadCredentialPair(input.credentialStore, input.keyPrefix);
    if (current?.tokens && current.generation !== observedGeneration) {
        return current.tokens.access_token;
    }
    if (!current?.tokens) {
        throw createInteractiveAuthorizationRequiredError({ reason: "no_credentials", serverName: input.serverName, });
    }
    const refreshToken = current.tokens.refresh_token;
    const clientInformation = current.clientInformation;
    if (!refreshToken || !clientInformation) {
        throw createInteractiveAuthorizationRequiredError({ reason: "no_refresh_token", serverName: input.serverName, });
    }
    let resolved: ResolvedAsMetadata;
    try {
        resolved = await resolveAsMetadata(input, current);
    }
    catch (error) {
        return failSoft(input, current, error);
    }
    try {
        const next = await refreshAuthorization(resolved.authorizationServerUrl, {
            clientInformation,
            refreshToken,
            ...(resolved.metadata ? { metadata: resolved.metadata } : {}),
            ...(resolved.resource ? { resource: resolved.resource } : {}),
            ...(input.fetchFn ? { fetchFn: input.fetchFn } : {}),
        });
        const published = await publishCanonicalCredentials(input.credentialStore, input.keyPrefix, {
            clientInformation,
            ...(current.issuer ? { issuer: current.issuer } : {}),
            publishedBy: `refresh:${input.keyPrefix}`,
            tokens: next,
        });
        input.logger?.info("MCP OAuth access token refreshed", {
            event: "mcp.oauth.refresh.completed",
            credentialKeyPrefix: input.keyPrefix,
            mcpServerName: input.serverName,
            processId: process.pid,
            publishedGeneration: published.generation.slice(0, 12),
            reactive: input.reactive,
            refreshTokenRotated: next.refresh_token !== refreshToken,
            status: "completed",
        });
        return next.access_token;
    }
    catch (error) {
        return await handleRefreshFailure(input, current, error);
    }
}
async function handleRefreshFailure(input: RefreshMcpOAuthTokensInput, current: CredentialPairSnapshot, error: unknown): Promise<never | string> {
    const oauthErrorCode = error instanceof OAuthError ? error.code : undefined;
    input.logger?.warn("MCP OAuth access token refresh failed", {
        event: "mcp.oauth.refresh.failed",
        credentialKeyPrefix: input.keyPrefix,
        credentialSource: current.source,
        mcpServerName: input.serverName,
        oauthErrorCode,
        processId: process.pid,
        reactive: input.reactive,
        status: "failed",
    });
    if (oauthErrorCode === OAuthErrorCode.InvalidGrant) {
        if (current.raw) {
            await invalidateCanonicalCredentials(input.credentialStore, input.keyPrefix, current.raw, "tokens");
        }
        throw createInteractiveAuthorizationRequiredError({ cause: error, reason: "invalid_grant", serverName: input.serverName, });
    }
    if (oauthErrorCode === OAuthErrorCode.InvalidClient ||
        oauthErrorCode === OAuthErrorCode.UnauthorizedClient) {
        if (input.staticClientId) {
            throw new Error(`MCP server ${input.serverName} OAuth client was rejected by the authorization server (invalid_client). ` +
                `The configured clientId is not usable; fix the MCP oauth configuration.`, { cause: error });
        }
        if (current.raw) {
            await invalidateCanonicalCredentials(input.credentialStore, input.keyPrefix, current.raw, "all");
        }
        throw createInteractiveAuthorizationRequiredError({ cause: error, reason: "invalid_client", serverName: input.serverName, });
    }
    return failSoft(input, current, error);
}
function failSoft(input: RefreshMcpOAuthTokensInput, current: CredentialPairSnapshot, error: unknown): string {
    if (input.reactive || !current.tokens) {
        throw createTemporaryRefreshFailureError({ cause: error, serverName: input.serverName });
    }
    return current.tokens.access_token;
}
async function resolveAsMetadata(input: Pick<RefreshMcpOAuthTokensInput, "credentialStore" | "fetchFn" | "keyPrefix" | "serverUrl">, current: Pick<CredentialPairSnapshot, "issuer">): Promise<ResolvedAsMetadata> {
    const cached = await loadDiscoveryRecord(input.credentialStore, input.keyPrefix, current.issuer ? { expectedIssuer: current.issuer } : {});
    const discovered: OAuthDiscoveryState = cached ??
        (await discoverOAuthServerInfo(input.serverUrl, input.fetchFn ? { fetchFn: input.fetchFn } : {}));
    if (!cached) {
        await saveDiscoveryRecord(input.credentialStore, input.keyPrefix, discovered);
    }
    const resource = await selectResourceURL(input.serverUrl, {} as never, discovered.resourceMetadata);
    return {
        authorizationServerUrl: discovered.authorizationServerUrl,
        ...(discovered.authorizationServerMetadata
            ? { metadata: discovered.authorizationServerMetadata }
            : {}),
        ...(resource ? { resource } : {}),
    };
}
function resolveRefreshLockPath(credentialsFilePath: string, keyPrefix: string): string {
    return join(dirname(credentialsFilePath), `${sanitizeKeyPrefix(keyPrefix)}.refresh`);
}
