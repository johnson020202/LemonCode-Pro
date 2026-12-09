import { ProviderConfig, ProviderConfigMap, ProviderTemplateMap, ZhipuAccountAccessConfig, type ModelConfigRules } from "./config/index.js";
import type { AccountProviderStates } from "./account-provider-state.js";
export interface ProviderSource<TSnapshot> { read(): Promise<TSnapshot>; onDidChange(listener: (reason: string) => void): () => void; }
export interface ProviderConfigSnapshot {
    readonly revision: string;
    readonly lcodeBuiltinRevision: string;
    readonly personalRevision: string;
    readonly lcodeBuiltinProviders: ProviderConfigMap;
    readonly lcodeBuiltinProviderTemplates: ProviderTemplateMap;
    readonly personalProviders: ProviderConfigMap;
    readonly lcodeBuiltinModelRules: ModelConfigRules;
    readonly personalModels: ModelConfigRules;
    readonly personalProviderOrder?: readonly string[];
    readonly personalSaveGenerations?: Readonly<Record<string, string>>;
}
export interface AccountProviderConfigSnapshot {
    readonly revision: string;
    readonly basedOnLCodeBuiltinRevision: string;
    readonly providers: ProviderConfigMap;
    readonly states?: AccountProviderStates;
}
export function createFailClosedAccountProviderConfigSnapshot(config: ProviderConfigSnapshot): AccountProviderConfigSnapshot {
    const unentitledProviders = new ProviderConfigMap(config.lcodeBuiltinProviders.entries().flatMap(([providerId, provider]) => provider.access?.type === "zhipu-account"
        ? ([
            [
                providerId,
                new ProviderConfig({ access: new ZhipuAccountAccessConfig({ entitled: false }), }),
            ],
        ] as const)
        : []));
    return createAccountProviderConfigSnapshot(config.lcodeBuiltinRevision, unentitledProviders);
}
export function createAccountProviderConfigSnapshot(basedOnLCodeBuiltinRevision: string, providers: ProviderConfigMap, states?: AccountProviderStates): AccountProviderConfigSnapshot {
    return Object.freeze({
        revision: `account:${JSON.stringify([basedOnLCodeBuiltinRevision, providers.toJSON(), states])}`,
        basedOnLCodeBuiltinRevision,
        providers,
        ...(states ? { states } : {}),
    });
}
const EMPTY_ACCOUNT_PROVIDER_CONFIG_SNAPSHOT: AccountProviderConfigSnapshot = Object.freeze({ revision: "empty-account-config-v1", basedOnLCodeBuiltinRevision: "uninitialized", providers: ProviderConfigMap.empty(), });
export class MutableAccountProviderConfigSource implements ProviderSource<AccountProviderConfigSnapshot> {
    readonly #listeners = new Set<(reason: string) => void>();
    #snapshot: AccountProviderConfigSnapshot = EMPTY_ACCOUNT_PROVIDER_CONFIG_SNAPSHOT;
    async read(): Promise<AccountProviderConfigSnapshot> {
        return this.#snapshot;
    }
    onDidChange(listener: (reason: string) => void): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }
    replace(snapshot: AccountProviderConfigSnapshot, reason = "replace"): boolean {
        if (snapshot.revision === this.#snapshot.revision)
            return false;
        this.#snapshot = freezeAccountProviderConfigSnapshot(snapshot);
        for (const listener of this.#listeners)
            listener(reason);
        return true;
    }
}
function freezeAccountProviderConfigSnapshot(snapshot: AccountProviderConfigSnapshot): AccountProviderConfigSnapshot {
    return Object.freeze({
        revision: snapshot.revision,
        basedOnLCodeBuiltinRevision: snapshot.basedOnLCodeBuiltinRevision,
        providers: snapshot.providers,
        ...(snapshot.states ? { states: snapshot.states } : {}),
    });
}
