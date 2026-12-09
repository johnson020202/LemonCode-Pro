import { randomBytes } from "node:crypto";
import { ApiError, formatLogPrefix, type ApiClient, BIGMODEL_PROVIDER_ID, ZAI_PROVIDER_ID, type OAuthCallbackResult, type OAuthCachedSessionRestoreResult, type OAuthProviderId, type OAuthProviderMeta, type OAuthStartResponse, type OAuthTokenSet, type OAuthUserProfile, type UserInfo, resolveJwtExpiration } from "@lcode/shared";
import type { ICredentialService } from "../credential/credential.js";
import { createServiceLogger } from "../logger/serviceLogger.js";
import { readApiJson } from "../providers/api/apiJson.js";
import type { IOAuthService } from "./oauth.js";
import { isCurrentOAuthCredentialRequest } from "#src/oauth/oauthUnauthorizedRequest.js";
import { hasOAuthAuthorizationCode, parseOAuthLoginAttribution } from "./callbackAttribution.js";
import { refreshLegacyBigModelCachedProfile, withProviderProfileSchema } from "./oauthProfileSchema.js";
import { createOAuthProviderAdapters, type OAuthProviderAdapter } from "./providers/index.js";
import { OAuthCredentialRepo } from "./repo/oauthCredentialRepo.js";
import { createOAuthRuntimeConfig } from "./runtimeConfig.js";
import { buildDesktopOAuthRedirectUriFromEnv, buildLCodeApiUrlFromEnv } from "./providers/configUtils.js";
const OAUTH_TIMEOUT_MS = 5 * 60 * 1000;
const COMPLETED_POLLING_STATE_GRACE_MS = 30 * 1000;
const LCODE_JWT_TOKEN_KEY = "lcodejwttoken";
const log = (...args: unknown[]) => console.log(formatLogPrefix("oauthService", process.pid), ...args);
const serviceLog = createServiceLogger("oauthService");
interface PendingState {
    state: string;
    provider: OAuthProviderId;
    timeout: NodeJS.Timeout;
    phase: "awaiting-attribution-or-code" | "awaiting-code-after-attribution";
    completionPromise?: Promise<OAuthCallbackResult | null>;
    polling?: {
        expiresAt: number;
        flowId: string;
        nextPollAt: number;
        pollIntervalMs: number;
        pollToken: string;
        pollUrl: string;
    };
}
interface OAuthFlowEnvelope { code?: unknown; msg?: unknown; data?: unknown; }
interface OAuthServiceDependencies {
    adapters?: OAuthProviderAdapter[];
    apiClient?: ApiClient;
    now?: () => number;
    env?: NodeJS.ProcessEnv;
    onProviderLogout?: (provider: OAuthProviderId, accountIdentity?: string | null) => Promise<void>;
}
function readTrimmedString(value: unknown): string | null {
    return typeof value === "string" && value.trim() ? value.trim() : null;
}
function isUnknownRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}
function toUserInfo(profile: OAuthUserProfile): UserInfo {
    return {
        id: profile.id,
        username: profile.username,
        displayName: profile.displayName,
        ...(profile.avatarUrl ? { avatarUrl: profile.avatarUrl } : {}),
    };
}
function isSameOAuthProfile(left: OAuthUserProfile, right: OAuthUserProfile): boolean {
    return (left.id === right.id &&
        left.username === right.username &&
        left.displayName === right.displayName &&
        left.avatarUrl === right.avatarUrl &&
        JSON.stringify(left.rawProfile ?? null) === JSON.stringify(right.rawProfile ?? null));
}
function resolveInactiveOAuthProvider(provider: OAuthProviderId): OAuthProviderId | null {
    if (provider === ZAI_PROVIDER_ID) {
        return BIGMODEL_PROVIDER_ID;
    }
    if (provider === BIGMODEL_PROVIDER_ID) {
        return ZAI_PROVIDER_ID;
    }
    return null;
}
export class OAuthService implements IOAuthService {
    private readonly credentialService: ICredentialService;
    private readonly repo: OAuthCredentialRepo;
    private readonly adapters = new Map<OAuthProviderId, OAuthProviderAdapter>();
    private readonly now: () => number;
    private readonly onProviderLogout?: (provider: OAuthProviderId, accountIdentity?: string | null) => Promise<void>;
    private readonly apiClient?: ApiClient;
    private readonly env: NodeJS.ProcessEnv;
    private pendingState: PendingState | null = null;
    private oauthFlowStartGeneration = 0;
    private oauthFlowStartProvider: OAuthProviderId | null = null;
    private oauthSessionGeneration = 0;
    private sessionMutationQueue: Promise<unknown> = Promise.resolve();
    private recentlyCompletedPollingState: { generation: number; expiresAt: number; provider: OAuthProviderId; state: string; } | null = null;
    constructor(credentialService: ICredentialService, dependencies: OAuthServiceDependencies = {}) {
        this.credentialService = credentialService;
        this.now = dependencies.now ?? Date.now;
        this.onProviderLogout = dependencies.onProviderLogout;
        this.apiClient = dependencies.apiClient;
        this.env = dependencies.env ?? process.env;
        const adapters = dependencies.adapters ??
            createOAuthProviderAdapters(createOAuthRuntimeConfig(dependencies.env), { apiClient: dependencies.apiClient, });
        for (const adapter of adapters) {
            this.adapters.set(adapter.providerId, adapter);
        }
        this.repo = new OAuthCredentialRepo(credentialService, {
            providerIds: adapters.map((adapter) => adapter.providerId),
            onCorruptOAuthSessionCleared: async (providers) => {
                await this.notifyProvidersLogout(providers);
            },
        });
    }
    async getProviders(): Promise<OAuthProviderMeta[]> {
        return [...this.adapters.values()]
            .map((adapter) => adapter.meta)
            .filter((meta) => meta.enabled)
            .sort((a, b) => a.order - b.order);
    }
    async getActiveProvider(): Promise<OAuthProviderId | null> {
        return this.repo.getActiveProvider();
    }
    async restoreCachedSession(): Promise<UserInfo | null> {
        const result = await this.restoreCachedSessionState();
        return result.status === "authenticated" ? result.userInfo : null;
    }
    async restoreCachedSessionState(): Promise<OAuthCachedSessionRestoreResult> {
        const restoreGeneration = this.oauthSessionGeneration;
        const activeProvider = await this.repo.getActiveProvider();
        if (!activeProvider) {
            log("restoreCachedSession skipped: no active provider");
            return { status: "signed-out" };
        }
        const adapter = this.adapters.get(activeProvider);
        if (!adapter || !adapter.meta.enabled) {
            log("restoreCachedSession aborted: provider unavailable, clearing active provider:", activeProvider);
            await this.repo.setActiveProvider(null);
            return { status: "signed-out" };
        }
        const profile = await this.repo.loadActiveUserProfile();
        if (!profile) {
            log("restoreCachedSession skipped: missing cached user profile:", activeProvider);
            return { status: "signed-out" };
        }
        const lcodeJwtToken = (await this.credentialService.load(LCODE_JWT_TOKEN_KEY))?.trim() ?? "";
        if (lcodeJwtToken && resolveJwtExpiration(lcodeJwtToken, this.now()).kind === "expired") {
            serviceLog.info("cached session invalidated because lcode JWT expired", { provider: activeProvider, });
            const invalidated = await this.invalidateExpiredCachedSession(restoreGeneration, activeProvider, profile, lcodeJwtToken);
            if (!invalidated) {
                return this.restoreCachedSessionState();
            }
            return { status: "reauthentication-required", reason: "jwt-expired" };
        }
        if (activeProvider === BIGMODEL_PROVIDER_ID) {
            const migrationGeneration = this.oauthSessionGeneration;
            void refreshLegacyBigModelCachedProfile({
                adapter,
                cachedProfile: profile,
                loadTokenSet: () => this.loadBigModelCachedProfileMigrationTokenSet(migrationGeneration, profile),
                now: this.now,
                runWithAdapterError: (run) => this.runWithAdapterError(adapter, run),
                saveProfile: (nextProfile) => this.saveBigModelCachedProfileMigration(migrationGeneration, profile, nextProfile),
            })
                .then((migratedProfile) => {
                if (migratedProfile !== profile) {
                    log("restoreCachedSession migrated cached profile:", activeProvider, migratedProfile.id);
                }
            })
                .catch((error: unknown) => {
                log("restoreCachedSession background profile migration failed:", activeProvider, error instanceof Error ? error.message : String(error));
            });
        }
        if (activeProvider === ZAI_PROVIDER_ID) {
            if (!lcodeJwtToken) {
                log("restoreCachedSession skipped: missing lcodejwttoken:", activeProvider);
                return { status: "signed-out" };
            }
        }
        log("restoreCachedSession restored:", activeProvider, profile.id);
        return { status: "authenticated", userInfo: toUserInfo(profile) };
    }
    private async invalidateExpiredCachedSession(expectedGeneration: number, expectedProvider: OAuthProviderId, expectedProfile: OAuthUserProfile, expectedJwt: string): Promise<boolean> {
        const invalidated = await this.runSessionMutation(async () => {
            const currentProvider = await this.repo.getActiveProvider();
            const currentProfile = await this.repo.loadUserProfile(expectedProvider);
            const currentJwt = (await this.credentialService.load(LCODE_JWT_TOKEN_KEY))?.trim() ?? "";
            if (this.oauthSessionGeneration !== expectedGeneration ||
                currentProvider !== expectedProvider ||
                !currentProfile ||
                !isSameOAuthProfile(currentProfile, expectedProfile) ||
                currentJwt !== expectedJwt) {
                serviceLog.info("skipped stale expired JWT session invalidation", { provider: expectedProvider, });
                return false;
            }
            this.oauthSessionGeneration += 1;
            await this.repo.clearActiveSession();
            return true;
        });
        if (!invalidated) {
            return false;
        }
        await this.cancelPending(expectedProvider);
        try {
            await this.notifyProviderLogout(expectedProvider, expectedProfile.id);
        }
        catch (error) {
            serviceLog.warn("expired JWT derived provider cleanup failed", { provider: expectedProvider, error, });
        }
        return true;
    }
    private async loadBigModelCachedProfileMigrationTokenSet(expectedGeneration: number, expectedCachedProfile: OAuthUserProfile): Promise<OAuthTokenSet | null> {
        return this.runSessionMutation(async () => {
            if (this.oauthSessionGeneration !== expectedGeneration) {
                log("restoreCachedSession skipped stale BigModel token migration");
                return null;
            }
            const activeProvider = await this.repo.getActiveProvider();
            const currentProfile = await this.repo.loadUserProfile(BIGMODEL_PROVIDER_ID);
            if (activeProvider !== BIGMODEL_PROVIDER_ID ||
                !currentProfile ||
                !isSameOAuthProfile(currentProfile, expectedCachedProfile)) {
                log("restoreCachedSession skipped stale BigModel token migration:", activeProvider);
                return null;
            }
            return this.repo.loadTokenSet(BIGMODEL_PROVIDER_ID);
        });
    }
    private async saveBigModelCachedProfileMigration(expectedGeneration: number, expectedCachedProfile: OAuthUserProfile, nextProfile: OAuthUserProfile): Promise<void> {
        await this.runSessionMutation(async () => {
            if (this.oauthSessionGeneration !== expectedGeneration) {
                log("restoreCachedSession skipped stale BigModel profile migration");
                return;
            }
            const activeProvider = await this.repo.getActiveProvider();
            if (activeProvider !== BIGMODEL_PROVIDER_ID) {
                log("restoreCachedSession skipped stale BigModel profile migration:", activeProvider);
                return;
            }
            const currentProfile = await this.repo.loadUserProfile(BIGMODEL_PROVIDER_ID);
            if (!currentProfile || !isSameOAuthProfile(currentProfile, expectedCachedProfile)) {
                log("restoreCachedSession skipped outdated BigModel profile migration");
                return;
            }
            await this.repo.saveUserProfile(BIGMODEL_PROVIDER_ID, nextProfile);
        });
    }
    private runSessionMutation<T>(run: () => Promise<T>): Promise<T> {
        const next = this.sessionMutationQueue.catch(() => undefined).then(run);
        this.sessionMutationQueue = next.catch(() => undefined);
        return next;
    }
    private async persistOAuthSession(provider: OAuthProviderId, tokenSet: OAuthTokenSet, profile: OAuthUserProfile, isStillCurrent?: () => boolean): Promise<void> {
        const inactiveProvider = resolveInactiveOAuthProvider(provider);
        const previousTokenSet = await this.repo.loadTokenSet(provider);
        const previousProfile = await this.repo.loadUserProfile(provider);
        const previousInactiveTokenSet = inactiveProvider
            ? await this.repo.loadTokenSet(inactiveProvider)
            : null;
        const previousInactiveProfile = inactiveProvider
            ? await this.repo.loadUserProfile(inactiveProvider)
            : null;
        const previousActiveProvider = await this.repo.getActiveProvider();
        const rollback = async () => {
            if (previousTokenSet)
                await this.repo.saveTokenSet(provider, previousTokenSet);
            else
                await this.repo.clearProvider(provider);
            if (previousProfile)
                await this.repo.saveUserProfile(provider, previousProfile);
            else
                await this.repo.clearUserProfile(provider);
            if (inactiveProvider) {
                if (previousInactiveTokenSet)
                    await this.repo.saveTokenSet(inactiveProvider, previousInactiveTokenSet);
                else
                    await this.repo.clearProvider(inactiveProvider);
                if (previousInactiveProfile)
                    await this.repo.saveUserProfile(inactiveProvider, previousInactiveProfile);
                else
                    await this.repo.clearUserProfile(inactiveProvider);
            }
            if (previousActiveProvider)
                await this.repo.setActiveProvider(previousActiveProvider);
            else
                await this.repo.setActiveProvider(null);
        };
        const assertCurrent = async () => {
            if (isStillCurrent && !isStillCurrent()) {
                await rollback();
                throw new Error("OAuth flow \u5DF2\u53D6\u6D88");
            }
        };
        this.oauthSessionGeneration += 1;
        if (inactiveProvider) {
            await assertCurrent();
            await this.repo.clearProvider(inactiveProvider);
        }
        await assertCurrent();
        await this.repo.saveTokenSet(provider, tokenSet);
        await assertCurrent();
        await this.repo.saveUserProfile(provider, withProviderProfileSchema(provider, profile));
        await assertCurrent();
        await this.repo.setActiveProvider(provider);
        if (isStillCurrent && !isStillCurrent()) {
            await rollback();
            throw new Error("OAuth flow \u5DF2\u53D6\u6D88");
        }
    }
    private async runPendingSessionCompletion(pending: PendingState, complete: () => Promise<{ tokenSet: OAuthTokenSet; profile: OAuthUserProfile; }>, preserveAttribution?: () => Promise<void>): Promise<OAuthCallbackResult | null> {
        const completion = this.runSessionMutation(async () => {
            if (this.pendingState !== pending) {
                if (!this.pendingState &&
                    this.recentlyCompletedPollingState?.state === pending.state &&
                    this.recentlyCompletedPollingState.generation === this.oauthFlowStartGeneration) {
                    await preserveAttribution?.();
                    return { kind: "duplicate" as const, provider: pending.provider };
                }
                return null;
            }
            await preserveAttribution?.();
            if (this.pendingState !== pending)
                return null;
            const { tokenSet, profile } = await complete();
            if (this.pendingState !== pending) {
                return null;
            }
            await this.persistOAuthSession(pending.provider, tokenSet, profile, () => this.pendingState === pending);
            if (this.pendingState === pending) {
                this.clearPendingState();
            }
            this.recentlyCompletedPollingState = {
                generation: this.oauthFlowStartGeneration,
                expiresAt: this.now() + COMPLETED_POLLING_STATE_GRACE_MS,
                provider: pending.provider,
                state: pending.state,
            };
            return { kind: "session" as const, provider: pending.provider, userInfo: toUserInfo(profile), };
        });
        pending.completionPromise = completion;
        try {
            return await completion;
        }
        catch (error) {
            const fallback = pending.completionPromise;
            if (fallback && fallback !== completion) {
                try {
                    await fallback;
                }
                catch {
                    throw error;
                }
                if (!this.pendingState &&
                    this.recentlyCompletedPollingState?.state === pending.state &&
                    this.recentlyCompletedPollingState.generation === this.oauthFlowStartGeneration) {
                    return { kind: "duplicate", provider: pending.provider };
                }
                if (this.pendingState !== pending)
                    return null;
            }
            throw error;
        }
        finally {
            if (pending.completionPromise === completion)
                pending.completionPromise = undefined;
        }
    }
    async restoreSession(): Promise<UserInfo | null> {
        const activeProvider = await this.repo.getActiveProvider();
        if (!activeProvider) {
            log("restoreSession skipped: no active provider");
            return null;
        }
        log("restoreSession started:", activeProvider);
        const adapter = this.adapters.get(activeProvider);
        if (!adapter || !adapter.meta.enabled) {
            log("restoreSession aborted: provider unavailable, clearing active provider:", activeProvider);
            await this.repo.setActiveProvider(null);
            return null;
        }
        let tokenSet = await this.repo.loadActiveTokenSet();
        if (!tokenSet && adapter.loadLegacyTokenSet) {
            log("restoreSession fallback: trying provider legacy token set:", activeProvider);
            tokenSet = await adapter.loadLegacyTokenSet((key) => this.credentialService.load(key));
            if (tokenSet) {
                log("restoreSession fallback hit: migrating legacy token set:", activeProvider);
                await this.repo.saveActiveTokenSet(tokenSet);
                await this.repo.saveTokenSet(activeProvider, tokenSet);
            }
        }
        if (!tokenSet || !adapter.fetchUserInfo) {
            log("restoreSession failed: missing token or user-info capability, logging out:", activeProvider);
            await this.logout();
            return null;
        }
        try {
            log("restoreSession validating token with provider userinfo endpoint:", activeProvider);
            const profile = await this.runWithAdapterError(adapter, () => adapter.fetchUserInfo!(tokenSet, {
                providerId: activeProvider,
                state: "",
                redirectUri: adapter.redirectUri,
                now: this.now,
            }));
            await this.repo.saveActiveUserProfile(withProviderProfileSchema(activeProvider, profile));
            await this.repo.setActiveProvider(activeProvider);
            log("restoreSession validated:", activeProvider, profile.id);
            return toUserInfo(profile);
        }
        catch (error) {
            const normalized = adapter.normalizeError(error);
            if (this.isUnauthorizedError(normalized)) {
                log("restoreSession unauthorized, logging out:", activeProvider, normalized.message);
                await this.logout();
                return null;
            }
            log("restoreSession validation error:", activeProvider, normalized.message);
            throw normalized;
        }
    }
    async startOAuth(provider: OAuthProviderId): Promise<OAuthStartResponse> {
        return this.startOAuthInternal(provider);
    }
    async startOAuthWithPolling(provider: OAuthProviderId): Promise<OAuthStartResponse> {
        if (provider !== ZAI_PROVIDER_ID && provider !== BIGMODEL_PROVIDER_ID) {
            return this.startOAuthInternal(provider);
        }
        const adapter = this.getEnabledAdapter(provider);
        if (!this.apiClient) {
            throw new Error("ApiClient \u6CE8\u5165\u7F3A\u5931\uFF1AOAuth polling \u5FC5\u987B\u901A\u8FC7 Providers \u4F20\u5165 apiClient");
        }
        const startGeneration = ++this.oauthFlowStartGeneration;
        this.oauthFlowStartProvider = provider;
        this.clearPendingState();
        const pollToken = randomBytes(32).toString("hex");
        const initUrl = buildLCodeApiUrlFromEnv(this.env, "/api/v1/oauth/cli/init");
        const envelope = await readApiJson<OAuthFlowEnvelope>(this.apiClient, initUrl, {
            method: "POST",
            headers: { Authorization: `Bearer ${pollToken}`, "Content-Type": "application/json", },
            body: JSON.stringify({ provider }),
        });
        if (this.oauthFlowStartGeneration !== startGeneration) {
            throw new Error("OAuth flow \u5DF2\u88AB\u65B0\u7684\u767B\u5F55\u8BF7\u6C42\u66FF\u6362");
        }
        this.oauthFlowStartProvider = null;
        const data = envelope.data;
        if (envelope.code !== 0 ||
            !isUnknownRecord(data) ||
            !readTrimmedString(data.flow_id) ||
            !readTrimmedString(data.authorize_url) ||
            !Number.isFinite(data.expires_at) ||
            !Number.isFinite(data.poll_interval_sec)) {
            throw new Error(readTrimmedString(envelope.msg) || "OAuth flow \u521D\u59CB\u5316\u54CD\u5E94\u65E0\u6548");
        }
        const flowId = readTrimmedString(data.flow_id)!;
        const authorizeUrlString = readTrimmedString(data.authorize_url)!;
        const expiresAt = (data.expires_at as number) * 1000;
        const pollIntervalMs = (data.poll_interval_sec as number) * 1000;
        let authorizeUrl: URL;
        try {
            authorizeUrl = new URL(authorizeUrlString);
        }
        catch {
            throw new Error("OAuth flow \u521D\u59CB\u5316\u54CD\u5E94\u65E0\u6548");
        }
        if (provider === BIGMODEL_PROVIDER_ID) {
            authorizeUrl.searchParams.set("redirect", buildDesktopOAuthRedirectUriFromEnv(this.env));
        }
        else if (provider === ZAI_PROVIDER_ID) {
            authorizeUrl.searchParams.set("redirect_uri", buildDesktopOAuthRedirectUriFromEnv(this.env));
        }
        const state = authorizeUrl.searchParams.get("state")?.trim();
        const remainingLifetimeMs = expiresAt - this.now();
        if (authorizeUrl.protocol !== "https:" ||
            !state ||
            !Number.isFinite(expiresAt) ||
            !Number.isFinite(pollIntervalMs) ||
            remainingLifetimeMs <= 0 ||
            pollIntervalMs < 1000 ||
            pollIntervalMs >= remainingLifetimeMs) {
            throw new Error("OAuth flow \u521D\u59CB\u5316\u54CD\u5E94\u65E0\u6548");
        }
        const timeoutMs = Math.min(OAUTH_TIMEOUT_MS, remainingLifetimeMs);
        const timeout = setTimeout(() => {
            const pending = this.pendingState;
            if (pending?.state === state && pending.polling?.flowId === flowId) {
                this.clearPendingState();
            }
        }, timeoutMs);
        this.pendingState = {
            state,
            provider: adapter.providerId,
            timeout,
            phase: "awaiting-attribution-or-code",
            polling: {
                expiresAt,
                flowId,
                nextPollAt: this.now(),
                pollIntervalMs,
                pollToken,
                pollUrl: buildLCodeApiUrlFromEnv(this.env, `/api/v1/oauth/cli/poll/${encodeURIComponent(flowId)}`),
            },
        };
        serviceLog.info("OAuth polling flow started", { expiresInMs: timeoutMs, pollIntervalMs, provider, });
        return { provider, authorizeUrl: authorizeUrl.toString(), state };
    }
    async pollPendingOAuth(): Promise<OAuthCallbackResult | null> {
        const apiClient = this.apiClient;
        if (!apiClient) {
            return null;
        }
        const pending = this.pendingState;
        const polling = pending?.polling;
        if (!pending || !polling) {
            return null;
        }
        if (this.now() >= polling.expiresAt) {
            this.clearPendingState();
            throw new Error("OAuth flow \u5DF2\u8FC7\u671F");
        }
        if (this.now() < polling.nextPollAt) {
            return null;
        }
        polling.nextPollAt = this.now() + polling.pollIntervalMs;
        let envelope: OAuthFlowEnvelope;
        try {
            envelope = await readApiJson<OAuthFlowEnvelope>(apiClient, polling.pollUrl, { headers: { Authorization: `Bearer ${polling.pollToken}` }, });
        }
        catch (error) {
            if (this.pendingState !== pending)
                return null;
            if (error instanceof ApiError &&
                error.status &&
                error.status >= 400 &&
                error.status < 500 &&
                error.status !== 408 &&
                error.status !== 429) {
                try {
                    return await this.runPendingSessionCompletion(pending, async () => {
                        throw error;
                    });
                }
                catch (terminalError) {
                    if (this.pendingState === pending)
                        this.clearPendingState();
                    throw terminalError;
                }
            }
            serviceLog.debug("OAuth polling request will retry", { error: error instanceof Error ? error.message : String(error), provider: pending.provider, });
            return null;
        }
        if (this.pendingState !== pending) {
            return null;
        }
        if (envelope.code === 0 &&
            isUnknownRecord(envelope.data) &&
            readTrimmedString(envelope.data.status) === "pending") {
            return null;
        }
        try {
            const result = await this.runPendingSessionCompletion(pending, async () => {
                const pollData = envelope.data;
                if (envelope.code !== 0 || !isUnknownRecord(pollData)) {
                    throw new Error(readTrimmedString(envelope.msg) || "OAuth flow \u67E5\u8BE2\u54CD\u5E94\u65E0\u6548");
                }
                const status = readTrimmedString(pollData.status);
                if (status === "failed") {
                    throw new Error("OAuth flow \u6388\u6743\u5931\u8D25");
                }
                if (status !== "ready") {
                    throw new Error("OAuth flow \u67E5\u8BE2\u54CD\u5E94\u65E0\u6548");
                }
                const ready = pollData;
                const user = isUnknownRecord(ready.user) ? ready.user : null;
                const zai = isUnknownRecord(ready.zai) ? ready.zai : null;
                const bigmodel = isUnknownRecord(ready.bigmodel) ? ready.bigmodel : null;
                const providerAccessToken = pending.provider === ZAI_PROVIDER_ID
                    ? readTrimmedString(zai?.access_token)
                    : readTrimmedString(bigmodel?.access_token) || readTrimmedString(bigmodel?.accessToken);
                const lcodeJwtToken = readTrimmedString(ready.token);
                const userId = readTrimmedString(user?.user_id);
                if (!lcodeJwtToken || !providerAccessToken || !userId) {
                    throw new Error("OAuth flow \u67E5\u8BE2\u54CD\u5E94\u65E0\u6548");
                }
                const username = readTrimmedString(user?.name) || readTrimmedString(user?.email) || userId;
                const avatarUrl = readTrimmedString(user?.avatar);
                const profile: OAuthUserProfile = {
                    id: userId,
                    username,
                    displayName: username,
                    ...(avatarUrl ? { avatarUrl } : {}),
                    rawProfile: user,
                };
                const adapter = this.getAdapter(pending.provider);
                const refreshToken = pending.provider === BIGMODEL_PROVIDER_ID
                    ? readTrimmedString(bigmodel?.refresh_token) ||
                        readTrimmedString(bigmodel?.refreshToken)
                    : undefined;
                const tokenSet = adapter.normalizePolledTokenSet
                    ? await adapter.normalizePolledTokenSet({
                        accessToken: providerAccessToken,
                        lcodeJwtToken,
                        ...(refreshToken ? { refreshToken } : {}),
                    })
                    : {
                        accessToken: providerAccessToken,
                        lcodeJwtToken,
                        ...(refreshToken ? { refreshToken } : {}),
                    };
                return { tokenSet, profile };
            });
            if (result?.kind === "session") {
                serviceLog.info("OAuth polling flow completed", { provider: pending.provider });
            }
            return result;
        }
        catch (error) {
            if (this.pendingState === pending)
                this.clearPendingState();
            throw error;
        }
    }
    private async startOAuthInternal(provider: OAuthProviderId): Promise<OAuthStartResponse> {
        const adapter = this.getEnabledAdapter(provider);
        await this.runSessionMutation(async () => {
            this.oauthFlowStartGeneration += 1;
            this.oauthFlowStartProvider = null;
            this.clearPendingState();
        });
        const state = randomBytes(32).toString("hex");
        const timeout = setTimeout(() => {
            if (this.pendingState?.state === state) {
                this.pendingState = null;
            }
        }, OAUTH_TIMEOUT_MS);
        this.pendingState = { state, provider: adapter.providerId, timeout, phase: "awaiting-attribution-or-code", };
        const authorizeUrl = adapter.buildAuthorizeUrl({ providerId: adapter.providerId, state, redirectUri: adapter.redirectUri, now: this.now, });
        return { provider: adapter.providerId, authorizeUrl, state, };
    }
    async handleCallback(url: string): Promise<OAuthCallbackResult | null> {
        const pending = this.pendingState;
        if (!pending) {
            const callbackState = new URL(url).searchParams.get("state")?.trim();
            const completed = this.recentlyCompletedPollingState;
            if (callbackState &&
                completed?.state === callbackState &&
                completed.generation === this.oauthFlowStartGeneration &&
                this.now() < completed.expiresAt) {
                const attribution = parseOAuthLoginAttribution(new URL(url).searchParams);
                await this.runSessionMutation(async () => {
                    if (!this.pendingState &&
                        this.recentlyCompletedPollingState === completed &&
                        completed.generation === this.oauthFlowStartGeneration &&
                        attribution) {
                        await this.repo.saveLoginAttribution(attribution);
                    }
                });
                return { kind: "duplicate", provider: completed.provider };
            }
            throw new Error("OAuth state \u4E0D\u5339\u914D\u6216\u5DF2\u8FC7\u671F");
        }
        const parsedUrl = new URL(url);
        const state = parsedUrl.searchParams.get("state");
        if (!state || state !== pending.state) {
            throw new Error("OAuth state \u4E0D\u5339\u914D\u6216\u5DF2\u8FC7\u671F");
        }
        if (pending.polling && this.now() >= pending.polling.expiresAt) {
            this.clearPendingState();
            throw new Error("OAuth flow \u5DF2\u8FC7\u671F");
        }
        const attribution = parseOAuthLoginAttribution(parsedUrl.searchParams);
        if (attribution && !hasOAuthAuthorizationCode(parsedUrl.searchParams)) {
            if (pending.phase === "awaiting-code-after-attribution") {
                throw new Error("OAuth \u5F52\u56E0\u56DE\u8C03\u5DF2\u5904\u7406");
            }
            pending.phase = "awaiting-code-after-attribution";
            try {
                await this.repo.saveLoginAttribution(attribution);
            }
            catch (error) {
                if (this.pendingState === pending) {
                    pending.phase = "awaiting-attribution-or-code";
                }
                throw error;
            }
            return { kind: "attribution", provider: pending.provider, attribution, };
        }
        const adapter = this.getAdapter(pending.provider);
        const fallbackProfile: OAuthUserProfile = { id: "unknown", username: "user", displayName: "User", };
        return this.runPendingSessionCompletion(pending, async () => {
            const callback = adapter.parseCallbackParams(url);
            const context = {
                providerId: adapter.providerId,
                state: callback.state,
                redirectUri: adapter.redirectUri,
                now: this.now,
            };
            const tokenSet = await this.runWithAdapterError(adapter, () => adapter.exchangeToken(callback, context));
            let profile = fallbackProfile;
            if (adapter.fetchUserInfo) {
                try {
                    profile = await this.runWithAdapterError(adapter, () => adapter.fetchUserInfo!(tokenSet, context));
                }
                catch {
                }
            }
            return { tokenSet, profile };
        }, attribution ? () => this.repo.saveLoginAttribution(attribution) : undefined);
    }
    async refreshToken(provider?: OAuthProviderId): Promise<void> {
        const generation = this.oauthSessionGeneration;
        const targetProvider = await this.resolveProvider(provider);
        if (!targetProvider) {
            throw new Error("\u5F53\u524D\u6CA1\u6709\u53EF\u7528\u7684\u767B\u5F55 provider");
        }
        const adapter = this.getEnabledAdapter(targetProvider);
        if (!adapter.refreshToken) {
            throw new Error(`${adapter.meta.displayName} OAuth 暂未提供 refresh token 交换接口，请重新登录`);
        }
        const activeProvider = await this.repo.getActiveProvider();
        if (targetProvider !== activeProvider) {
            throw new Error("\u53EA\u80FD\u5237\u65B0\u5F53\u524D App \u767B\u5F55 provider\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55");
        }
        const tokenSet = await this.repo.loadActiveTokenSet();
        if (!tokenSet?.refreshToken) {
            throw new Error("\u5F53\u524D\u8D26\u53F7\u7F3A\u5C11 refresh_token\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55");
        }
        const refreshed = await this.runWithAdapterError(adapter, () => adapter.refreshToken!(tokenSet, { providerId: targetProvider, state: "", redirectUri: adapter.redirectUri, now: this.now, }));
        await this.runSessionMutation(async () => {
            if (this.oauthSessionGeneration !== generation ||
                (await this.repo.getActiveProvider()) !== targetProvider ||
                (await this.credentialService.load(`oauth:${targetProvider}:access_token`)) !==
                    tokenSet.accessToken)
                return;
            await this.repo.saveActiveTokenSet(refreshed);
        });
    }
    logoutIfCurrentCredentialRequest(input: string | URL, headers: Headers): Promise<boolean> {
        return this.logoutActiveSession(() => isCurrentOAuthCredentialRequest({ input, headers, credentialService: this.credentialService, env: this.env, }));
    }
    private async logoutActiveSession(isCurrent?: () => Promise<boolean>): Promise<boolean> {
        const result = await this.runSessionMutation(async () => {
            if (isCurrent && !(await isCurrent()))
                return null;
            const activeProvider = await this.repo.getActiveProvider();
            const accountIdentity = activeProvider
                ? ((await this.repo.loadUserProfile(activeProvider))?.id ?? null)
                : null;
            this.oauthSessionGeneration += 1;
            await this.repo.clearActiveSession();
            return { activeProvider, accountIdentity };
        });
        if (!result)
            return false;
        if (result.activeProvider) {
            await this.cancelPending(result.activeProvider);
            try {
                await this.notifyProviderLogout(result.activeProvider, result.accountIdentity);
            }
            catch (error) {
                if (!isCurrent)
                    throw error;
                serviceLog.warn("Unauthorized session provider cleanup failed", { error });
            }
        }
        return true;
    }
    async logout(provider?: OAuthProviderId): Promise<void> {
        if (!provider) {
            await this.logoutActiveSession();
            return;
        }
        const loggedOutIdentity = await this.runSessionMutation(async () => {
            const activeProvider = await this.repo.getActiveProvider();
            if (provider !== activeProvider) {
                return undefined;
            }
            const accountIdentity = (await this.repo.loadUserProfile(provider))?.id ?? null;
            this.oauthSessionGeneration += 1;
            await this.repo.clearActiveSession();
            return accountIdentity;
        });
        if (loggedOutIdentity !== undefined) {
            await this.notifyProviderLogout(provider, loggedOutIdentity);
        }
        await this.cancelPending(provider);
    }
    async logoutAll(): Promise<void> {
        const providers = [...this.adapters.keys()];
        const accountIdentities = await this.runSessionMutation(async () => {
            const identities = new Map<OAuthProviderId, string | null>();
            for (const provider of providers) {
                identities.set(provider, (await this.repo.loadUserProfile(provider))?.id ?? null);
            }
            this.oauthSessionGeneration += 1;
            await this.repo.clearAll(providers);
            return identities;
        });
        await this.cancelPending();
        await this.notifyProvidersLogout(providers, accountIdentities);
    }
    async cancelPending(provider?: OAuthProviderId): Promise<void> {
        if (!this.pendingState) {
            if (provider && this.oauthFlowStartProvider && this.oauthFlowStartProvider !== provider)
                return;
            this.oauthFlowStartGeneration += 1;
            this.oauthFlowStartProvider = null;
            return;
        }
        if (provider && this.pendingState.provider !== provider)
            return;
        this.oauthFlowStartGeneration += 1;
        this.oauthFlowStartProvider = null;
        this.clearPendingState();
    }
    private clearPendingState(): void {
        if (!this.pendingState) {
            return;
        }
        clearTimeout(this.pendingState.timeout);
        this.pendingState = null;
    }
    private async notifyProviderLogout(provider: OAuthProviderId, accountIdentity?: string | null): Promise<void> {
        if (!this.onProviderLogout) {
            return;
        }
        await this.onProviderLogout(provider, accountIdentity);
    }
    private async notifyProvidersLogout(providers: readonly OAuthProviderId[], accountIdentities: ReadonlyMap<OAuthProviderId, string | null> = new Map()): Promise<void> {
        await Promise.all(providers.map((provider) => this.notifyProviderLogout(provider, accountIdentities.get(provider))));
    }
    private getAdapter(provider: OAuthProviderId): OAuthProviderAdapter {
        const adapter = this.adapters.get(provider);
        if (!adapter) {
            throw new Error(`不支持的 OAuth provider: ${provider}`);
        }
        return adapter;
    }
    private getEnabledAdapter(provider: OAuthProviderId): OAuthProviderAdapter {
        const adapter = this.getAdapter(provider);
        if (!adapter.meta.enabled) {
            throw new Error(`OAuth provider 未启用: ${provider}`);
        }
        return adapter;
    }
    private async resolveProvider(provider?: OAuthProviderId): Promise<OAuthProviderId | null> {
        if (provider) {
            return provider;
        }
        return this.repo.getActiveProvider();
    }
    private async runWithAdapterError<T>(adapter: OAuthProviderAdapter, run: () => Promise<T>): Promise<T> {
        try {
            return await run();
        }
        catch (error) {
            throw adapter.normalizeError(error);
        }
    }
    private isUnauthorizedError(error: Error): boolean {
        const lowerMessage = error.message.toLowerCase();
        return (/\b401\b|\b403\b/.test(lowerMessage) ||
            lowerMessage.includes("unauthorized") ||
            lowerMessage.includes("forbidden"));
    }
}
export function createOAuthService(credentialService: ICredentialService, dependencies: Omit<OAuthServiceDependencies, "adapters"> = {}): OAuthService {
    return new OAuthService(credentialService, {
        ...dependencies,
        adapters: createOAuthProviderAdapters(createOAuthRuntimeConfig(dependencies.env), { apiClient: dependencies.apiClient, }),
    });
}
