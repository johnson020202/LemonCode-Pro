import { createHash } from "node:crypto";
import type { OAuthClientInformationMixed, OAuthClientMetadata, OAuthClientProvider, OAuthDiscoveryState, OAuthTokens } from "@modelcontextprotocol/client";
import type { Logger, McpOAuthConfig } from "@lcode/contracts";
import type { LocalhostOAuthCallbackServer } from "../auth/localhost-callback.js";
import type { SharedLCodeCredentialStore } from "../auth/shared-credentials.js";
import { publishCanonicalCredentials } from "./oauth-credentials.js";
import { publishPendingAuthorization } from "./oauth-lease.js";
import { loadDiscoveryRecord, saveDiscoveryRecord, type McpOAuthAuthorizationContext } from "./oauth-shared.js";
export type McpAuthorizationCodeOAuthConfig = Extract<McpOAuthConfig, { type: "authorization_code"; }>;
export class InteractiveAuthorizationProvider implements OAuthClientProvider {
    private readonly attemptId: string;
    private readonly baselineGeneration?: string;
    private readonly callbackServer: LocalhostOAuthCallbackServer;
    private readonly config: McpAuthorizationCodeOAuthConfig;
    private readonly credentialStore: SharedLCodeCredentialStore;
    private readonly keyPrefix: string;
    private readonly logger?: Logger;
    private readonly onAuthorizationRequired?: (context: McpOAuthAuthorizationContext) => Promise<void> | void;
    private readonly openAuthorizationUrl?: (context: McpOAuthAuthorizationContext) => Promise<void> | void;
    private readonly requestedScope?: string;
    private readonly serverName: string;
    private readonly stateValue: string;
    private readonly transactionId: string;
    private readonly transactionTtlMs: number;
    private issuer?: string;
    private memoryCodeVerifier?: string;
    private memoryDiscoveryState?: OAuthDiscoveryState;
    private transactionClientInformation?: OAuthClientInformationMixed;
    constructor(input: {
        attemptId: string;
        baselineGeneration?: string;
        callbackServer: LocalhostOAuthCallbackServer;
        config: McpAuthorizationCodeOAuthConfig;
        credentialStore: SharedLCodeCredentialStore;
        keyPrefix: string;
        logger?: Logger;
        onAuthorizationRequired?: (context: McpOAuthAuthorizationContext) => Promise<void> | void;
        openAuthorizationUrl?: (context: McpOAuthAuthorizationContext) => Promise<void> | void;
        requestedScope?: string;
        serverName: string;
        state: string;
        transactionTtlMs: number;
    }) {
        this.attemptId = input.attemptId;
        this.baselineGeneration = input.baselineGeneration;
        this.callbackServer = input.callbackServer;
        this.config = input.config;
        this.credentialStore = input.credentialStore;
        this.keyPrefix = input.keyPrefix;
        this.logger = input.logger;
        this.onAuthorizationRequired = input.onAuthorizationRequired;
        this.openAuthorizationUrl = input.openAuthorizationUrl;
        this.requestedScope = input.requestedScope;
        this.serverName = input.serverName;
        this.stateValue = input.state;
        this.transactionId = createHash("sha256").update(input.state).digest("hex");
        this.transactionTtlMs = input.transactionTtlMs;
    }
    get redirectUrl(): string {
        return this.callbackServer.callbackUrl;
    }
    get clientMetadata(): OAuthClientMetadata {
        return {
            client_name: this.config.clientName ?? `LCode ${this.serverName}`,
            grant_types: ["authorization_code", "refresh_token"],
            redirect_uris: [this.redirectUrl],
            response_types: ["code"],
            ...(this.config.clientSecret ? { token_endpoint_auth_method: "client_secret_basic" } : {}),
            ...((this.requestedScope ?? this.config.scope)
                ? { scope: this.requestedScope ?? this.config.scope }
                : {}),
        };
    }
    state(): string {
        return this.stateValue;
    }
    clientInformation(): OAuthClientInformationMixed | undefined {
        if (this.config.clientId) {
            return {
                client_id: this.config.clientId,
                ...(this.config.clientSecret ? { client_secret: this.config.clientSecret } : {}),
            };
        }
        return this.transactionClientInformation;
    }
    saveClientInformation(clientInformation: OAuthClientInformationMixed): void {
        this.transactionClientInformation = clientInformation;
    }
    tokens(): undefined {
        return undefined;
    }
    async saveTokens(tokens: OAuthTokens): Promise<void> {
        const clientInformation = this.clientInformation();
        if (!clientInformation) {
            throw new Error(`Missing MCP OAuth client information for ${this.serverName}`);
        }
        const published = await publishCanonicalCredentials(this.credentialStore, this.keyPrefix, {
            clientInformation,
            ...(this.issuer ? { issuer: this.issuer } : {}),
            publishedBy: this.transactionId,
            tokens,
        });
        this.logger?.info("MCP OAuth credentials published", {
            event: "mcp.oauth.credentials.published",
            ...this.logContext(),
            clientIdHash: hashIdentifier(clientInformation.client_id),
            grantKind: "authorization_code",
            hasRefreshToken: Boolean(tokens.refresh_token),
            publishedGeneration: published.generation.slice(0, 12),
            status: "completed",
            tokenExpiresInSeconds: tokens.expires_in,
        });
    }
    async redirectToAuthorization(authorizationUrl: URL): Promise<void> {
        const context: McpOAuthAuthorizationContext = { authorizationUrl: authorizationUrl.toString(), redirectUrl: this.redirectUrl, serverName: this.serverName, };
        await publishPendingAuthorization(this.credentialStore, this.keyPrefix, {
            attemptId: this.attemptId,
            authorizationUrl: context.authorizationUrl,
            ...(this.baselineGeneration ? { baselineGeneration: this.baselineGeneration } : {}),
            expiresAt: Date.now() + this.transactionTtlMs,
            state: this.stateValue,
        });
        this.logger?.info("MCP OAuth authorization required", {
            event: "mcp.oauth.authorization.required",
            ...this.logContext(),
            callbackPort: Number(new URL(this.redirectUrl).port),
            status: "waiting",
        });
        await this.onAuthorizationRequired?.(context);
        await this.openAuthorizationUrl?.(context);
    }
    saveCodeVerifier(codeVerifier: string): void {
        this.memoryCodeVerifier = codeVerifier;
    }
    codeVerifier(): string {
        if (!this.memoryCodeVerifier) {
            throw new Error(`Missing MCP OAuth PKCE verifier for ${this.serverName}`);
        }
        return this.memoryCodeVerifier;
    }
    saveAuthorizationServerUrl(authorizationServerUrl: string): void {
        this.issuer = authorizationServerUrl;
    }
    authorizationServerUrl(): string | undefined {
        return this.issuer;
    }
    async saveDiscoveryState(state: OAuthDiscoveryState): Promise<void> {
        this.memoryDiscoveryState = state;
        await saveDiscoveryRecord(this.credentialStore, this.keyPrefix, state);
    }
    async discoveryState(): Promise<OAuthDiscoveryState | undefined> {
        if (this.memoryDiscoveryState)
            return this.memoryDiscoveryState;
        return await loadDiscoveryRecord(this.credentialStore, this.keyPrefix);
    }
    private logContext(): Record<string, unknown> {
        return {
            credentialKeyPrefix: this.keyPrefix,
            mcpServerName: this.serverName,
            oauthAttemptId: this.attemptId.slice(0, 12),
            oauthStateId: this.transactionId.slice(0, 16),
            processId: process.pid,
        };
    }
}
export function hashIdentifier(value: string | undefined): string | undefined {
    if (!value)
        return undefined;
    return createHash("sha256").update(value).digest("hex").slice(0, 12);
}
