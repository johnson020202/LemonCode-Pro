import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { AccountProviderUnavailableReason, AccountProviderConnectionResolver, AccountProviderConnectionResult, ProviderConfigSnapshot, ProviderSource } from "@lcode/provider";
import { AccountProviderService, createAccountProviderConfigResolver } from "@lcode/provider";
import { type ApiClient, type ProviderFamilyConnectionSelectionSettings, type ProviderFamilyDomain, type LCodeAccountAccess, type LCodeProviderAccountAccess } from "@lcode/shared";
import type { CodingPlanAvailabilityProvider, CodingPlanAvailabilityResult, CodingPlanUnavailableReason } from "#src/model-provider/codingPlanProviderAvailability.js";
import { validateBigModelAccountProviderAvailability, validateZaiAccountProviderAvailability } from "#src/model-provider/codingPlanProviderAvailability.js";
export interface AccountProviderConnectionSettings {
    readonly providerFamilyDomain: ProviderFamilyDomain | null;
    readonly selections: ProviderFamilyConnectionSelectionSettings;
    readonly unresolvedFamilies?: readonly ProviderFamilyDomain[];
}
export interface AccountProviderFamilyAvailabilityInput {
    readonly family: ProviderFamilyDomain;
    readonly providers: readonly CodingPlanAvailabilityProvider[];
    readonly selections: ProviderFamilyConnectionSelectionSettings;
}
export type AccountProviderFamilyAvailabilityResolver = (input: AccountProviderFamilyAvailabilityInput) => Promise<Partial<Record<string, CodingPlanAvailabilityResult>>>;
export interface AccountProviderConnectionResolverOptions {
    readonly readSettings: () => Promise<AccountProviderConnectionSettings>;
    readonly loadCodingPlanApiKey: (providerId: string, family: ProviderFamilyDomain, accountIdentity: string, forceRefresh: boolean) => Promise<string | null>;
    readonly loadAccountIdentity: (family: ProviderFamilyDomain) => Promise<string | null>;
    readonly resolveFamilyAvailability: AccountProviderFamilyAvailabilityResolver;
}
export interface CodingPlanFamilyAvailabilityResolverOptions {
    readonly apiClient: ApiClient;
    readonly credentialService?: { load(key: string): Promise<string | null>; };
}
export interface AccountProviderConfigSourceOptions extends AccountProviderConnectionResolverOptions {
    readonly configSource: ProviderSource<ProviderConfigSnapshot>;
}
export function createAccountProviderConnectionResolver(options: AccountProviderConnectionResolverOptions): AccountProviderConnectionResolver {
    let previousScopes = new Map<string, string>();
    return async ({ configuredProviders, reasons = [] }) => {
        const settings = structuredClone(await options.readSettings());
        const forceCredentialRefresh = reasons.some(isCredentialRefreshReason);
        const accountIdentityByFamily = new Map<ProviderFamilyDomain, Promise<string | null>>();
        const loadAccountIdentity = (family: ProviderFamilyDomain) => {
            const existing = accountIdentityByFamily.get(family);
            if (existing)
                return existing;
            const pending = options.loadAccountIdentity(family).then((identity) => {
                const normalized = identity?.trim() ?? "";
                return normalized || null;
            });
            accountIdentityByFamily.set(family, pending);
            return pending;
        };
        const availabilityByProviderId = new Map<string, CodingPlanAvailabilityResult>();
        for (const family of ["zai", "bigmodel"] as const) {
            const configured = configuredProviders
                .entries()
                .flatMap(([providerId, config]) => config.access?.type === "zhipu-account" &&
                config.access.accountType === family &&
                config.access.mode &&
                config.access.mode !== "off-peak"
                ? [{ providerId, config, planKind: config.access.mode }]
                : []);
            if (configured.length === 0)
                continue;
            const queryable = configured.filter(({ providerId, planKind }) => {
                if (settings.unresolvedFamilies?.includes(family) && planKind !== "start-plan") {
                    availabilityByProviderId.set(providerId, { kind: "unknown" });
                    return false;
                }
                return true;
            });
            if (queryable.length === 0)
                continue;
            const accountIdentity = await loadAccountIdentity(family);
            if (!accountIdentity) {
                for (const { providerId } of queryable) {
                    availabilityByProviderId.set(providerId, { kind: "unavailable", reason: "coding_plan_not_connected", });
                }
                continue;
            }
            const availabilityProviders = await Promise.all(queryable.map(async ({ providerId, planKind }) => ({
                providerId,
                family,
                planKind,
                apiKey: planKind !== "team-coding-plan"
                    ? await options
                        .loadCodingPlanApiKey(providerId, family, accountIdentity, forceCredentialRefresh)
                        .catch(() => null)
                    : null,
            })));
            const resolved = await options.resolveFamilyAvailability({ family, providers: availabilityProviders, selections: settings.selections, });
            for (const { providerId } of queryable) {
                availabilityByProviderId.set(providerId, resolved[providerId] ?? { kind: "unknown" });
            }
        }
        const connections: AccountProviderConnectionResult[] = [];
        const scopes = new Map<string, string>();
        for (const [providerId, config] of configuredProviders.entries()) {
            const access = config.access;
            if (access?.type !== "zhipu-account")
                continue;
            if (!access.accountType || !access.mode) {
                connections.push({ providerId, status: "unavailable" });
                continue;
            }
            const selection = settings.selections[access.accountType];
            const scope = JSON.stringify([
                await loadAccountIdentity(access.accountType),
                access.mode === "team-coding-plan" && selection?.kind === "team-coding-plan"
                    ? [selection.organizationId, selection.projectId, selection.productId]
                    : null,
            ]);
            scopes.set(providerId, scope);
            const resetPrevious = previousScopes.has(providerId) && previousScopes.get(providerId) !== scope;
            if (access.mode === "off-peak") {
                const selectedPlanKind = selection?.kind;
                const matchingPlanAvailable = settings.providerFamilyDomain === access.accountType &&
                    (selectedPlanKind === "individual-coding-plan" ||
                        selectedPlanKind === "team-coding-plan") &&
                    configuredProviders
                        .entries()
                        .some(([candidateId, candidate]) => candidate.access?.type === "zhipu-account" &&
                        candidate.access.accountType === access.accountType &&
                        candidate.access.mode === selectedPlanKind &&
                        availabilityByProviderId.get(candidateId)?.kind === "available");
                connections.push({ providerId, status: matchingPlanAvailable ? "available" : "unavailable", });
                continue;
            }
            const availability = availabilityByProviderId.get(providerId) ?? { kind: "unknown" as const, };
            connections.push({
                providerId,
                status: availability.kind,
                ...(availability.kind === "unavailable"
                    ? { unavailableReason: resolveAccountUnavailableReason(availability.reason), }
                    : {}),
                current: settings.providerFamilyDomain === access.accountType &&
                    (access.mode === "start-plan"
                        ? Boolean(await loadAccountIdentity(access.accountType))
                        : selection?.kind === access.mode),
                connectionKey: createHash("sha256")
                    .update(JSON.stringify([
                    await loadAccountIdentity(access.accountType),
                    access.accountType,
                    access.mode === "start-plan" ? { kind: "start-plan" } : (selection ?? null),
                ]))
                    .digest("hex"),
                ...("models" in availability ? { models: availability.models } : {}),
                ...("effectiveAt" in availability ? { effectiveAt: availability.effectiveAt } : {}),
                ...(resetPrevious ? { resetPrevious: true } : {}),
            });
        }
        const identitiesUnchanged = await Promise.all([...accountIdentityByFamily].map(async ([family, captured]) => (await captured) === ((await options.loadAccountIdentity(family))?.trim() || null)));
        if (identitiesUnchanged.some((unchanged) => !unchanged) ||
            !isDeepStrictEqual(settings, await options.readSettings())) {
            throw new Error("\u8D26\u53F7\u67E5\u8BE2\u671F\u95F4\u8FDE\u63A5\u6216\u8EAB\u4EFD\u53D1\u751F\u53D8\u5316\uFF0C\u4E22\u5F03\u8FC7\u671F\u7ED3\u679C");
        }
        previousScopes = scopes;
        return Object.freeze(connections);
    };
}
function isCredentialRefreshReason(reason: string): boolean {
    return (reason.includes("oauth-callback") || reason.split(":").at(-1) === "oauth-login-entitlement");
}
function resolveAccountUnavailableReason(reason: CodingPlanUnavailableReason): AccountProviderUnavailableReason {
    switch (reason) {
        case "coding_plan_not_authenticated":
            return "not-authenticated";
        case "coding_plan_not_connected":
            return "not-connected";
        case "coding_plan_auth_failed":
            return "credential-failed";
        case "coding_plan_not_entitled":
            return "not-entitled";
    }
}
export function createAccountProviderConfigSource(options: AccountProviderConfigSourceOptions): AccountProviderService {
    return new AccountProviderService({ configSource: options.configSource, resolve: createAccountProviderConfigResolver(createAccountProviderConnectionResolver(options)), });
}
export function createCodingPlanFamilyAvailabilityResolver(options: CodingPlanFamilyAvailabilityResolverOptions): AccountProviderFamilyAvailabilityResolver {
    return ({ family, providers, selections }) => {
        const context = {
            apiClient: options.apiClient,
            credentialService: options.credentialService,
            providerFamilyConnectionSelections: selections,
        };
        return family === "zai"
            ? validateZaiAccountProviderAvailability(providers, context)
            : validateBigModelAccountProviderAvailability(providers, context);
    };
}
export async function resolveCurrentAccountAccess(input: {
    readonly access: LCodeProviderAccountAccess;
    readonly readSettings: () => Promise<AccountProviderConnectionSettings>;
    readonly loadAccountIdentity: (family: ProviderFamilyDomain) => Promise<string | null>;
}): Promise<LCodeAccountAccess | null> {
    const settings = await input.readSettings();
    const { accountType, mode } = input.access;
    if (settings.providerFamilyDomain !== accountType)
        return null;
    if (mode === "start-plan") {
        if (!(await input.loadAccountIdentity(accountType))?.trim())
            return null;
        return { type: "zhipu-account", family: accountType, planKind: "start-plan" };
    }
    const selection = settings.selections[accountType];
    if (!selection)
        return null;
    if (mode === "off-peak") {
        if (selection.kind !== "individual-coding-plan" && selection.kind !== "team-coding-plan") {
            return null;
        }
    }
    else if (selection.kind !== mode) {
        return null;
    }
    if (!(await input.loadAccountIdentity(accountType))?.trim())
        return null;
    if (selection.kind === "team-coding-plan") {
        return {
            type: "zhipu-account",
            family: accountType,
            planKind: selection.kind,
            productId: selection.productId,
            organizationId: selection.organizationId,
            projectId: selection.projectId,
        };
    }
    return { type: "zhipu-account", family: accountType, planKind: selection.kind, };
}
