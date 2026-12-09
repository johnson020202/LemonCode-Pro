import type { ModelConfigRules, ModelId, ProviderConfig, ProviderId, ProviderTemplateId, ProviderConfigRule, ProviderTemplateLocale } from "./config/index.js";
import { ApiKeyAccessConfig, ModelConfig, ProviderApiConfig, ProviderConfigMap, ProviderConfig as ProviderConfigValue, ProviderTemplateMap, resolveProviderTemplateName } from "./config/index.js";
import { resolveOwnedOrder } from "./owned-order.js";
import type { ModelSelection } from "@lcode/shared/model-selection";
import type { ProviderConfigSnapshot, ProviderSource } from "./sources.js";
export interface ProviderConfigLayerSnapshot {
    readonly revision: string;
    readonly saveGenerations?: Readonly<Record<ProviderId, string>>;
    readonly providers: ProviderConfigMap;
    readonly providerTemplates?: ProviderTemplateMap;
    readonly models: ModelConfigRules;
    readonly providerOrder?: readonly ProviderId[];
    readonly defaultModelSelection?: ModelSelection;
}
export interface ProviderConfigLayerUpdate {
    readonly providers: ProviderConfigMap;
    readonly providerTemplates?: ProviderTemplateMap;
    readonly models: ModelConfigRules;
    readonly providerOrder?: readonly ProviderId[];
    readonly defaultModelSelection?: ModelSelection;
    readonly savedProviderId?: ProviderId;
}
export interface PersonalProviderConfigRepository extends ProviderSource<ProviderConfigLayerSnapshot> {
    update(transform: (current: ProviderConfigLayerSnapshot) => ProviderConfigLayerUpdate): Promise<ProviderConfigLayerSnapshot>;
}
export interface ProviderConfigServiceDependencies {
    readonly lcodeBuiltinSource: ProviderSource<ProviderConfigLayerSnapshot>;
    readonly personalRepository: PersonalProviderConfigRepository;
}
export interface PersonalProviderCreation { readonly providerId: ProviderId; }
export interface CreatePersonalProviderInput {
    readonly templateId?: ProviderTemplateId;
    readonly providerName?: string;
    readonly locale?: ProviderTemplateLocale;
    readonly initialConfig?: ProviderConfig;
}
export interface ProviderModelMembership {
    readonly providerId: ProviderId;
    readonly inheritedModelIds: readonly ModelId[];
    readonly personalRevision: string;
    readonly assertCurrent: () => void;
}
function assertMembershipCurrent(membership: ProviderModelMembership | undefined, providerId: ProviderId, current: ProviderConfigLayerSnapshot): void {
    if (!membership)
        return;
    membership.assertCurrent();
    if (membership.providerId !== providerId || membership.personalRevision !== current.revision) {
        throw new Error("Provider Settings membership revision conflict");
    }
}
function writableProviderOverlay(builtin: ProviderConfigLayerSnapshot, current: ProviderConfigLayerSnapshot, providerId: ProviderId): ProviderConfig {
    const provider = current.providers.get(providerId);
    if (provider)
        return provider;
    if (builtin.providers.has(providerId))
        return new ProviderConfigValue({});
    throw new Error(`Provider 不存在: ${providerId}`);
}
export class ProviderConfigService implements ProviderSource<ProviderConfigSnapshot> {
    readonly #lcodeBuiltinSource: ProviderSource<ProviderConfigLayerSnapshot>;
    readonly #personalRepository: PersonalProviderConfigRepository;
    readonly #listeners = new Set<(reason: string) => void>();
    readonly #sourceDisposers: Array<() => void>;
    #disposed = false;
    constructor(dependencies: ProviderConfigServiceDependencies) {
        this.#lcodeBuiltinSource = dependencies.lcodeBuiltinSource;
        this.#personalRepository = dependencies.personalRepository;
        this.#sourceDisposers = [
            this.#lcodeBuiltinSource.onDidChange((reason) => this.#emit(`lcodeBuiltin:${reason}`)),
            this.#personalRepository.onDidChange((reason) => this.#emit(`personal:${reason}`)),
        ];
    }
    async read(): Promise<ProviderConfigSnapshot> {
        this.#assertNotDisposed();
        const [lcodeBuiltin, personal] = await Promise.all([ this.#lcodeBuiltinSource.read(), this.#personalRepository.read(), ]);
        return Object.freeze({
            revision: JSON.stringify([lcodeBuiltin.revision, personal.revision]),
            lcodeBuiltinRevision: lcodeBuiltin.revision,
            personalRevision: personal.revision,
            lcodeBuiltinProviders: lcodeBuiltin.providers,
            lcodeBuiltinProviderTemplates: lcodeBuiltin.providerTemplates ?? ProviderTemplateMap.empty(),
            personalProviders: personal.providers,
            lcodeBuiltinModelRules: lcodeBuiltin.models,
            personalModels: personal.models,
            personalProviderOrder: personal.providerOrder ?? [],
            ...(personal.saveGenerations === undefined
                ? {}
                : { personalSaveGenerations: personal.saveGenerations }),
        });
    }
    onDidChange(listener: (reason: string) => void): () => void {
        this.#assertNotDisposed();
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }
    replacePersonalConfig(config: ProviderConfigLayerUpdate): Promise<ProviderConfigLayerSnapshot> {
        this.#assertNotDisposed();
        return this.#personalRepository.update(() => config);
    }
    async savePersonalProviderOverlay(providerId: ProviderId, config: ProviderConfig, membership?: ProviderModelMembership, metadata?: Pick<ProviderConfigRule, "providerName" | "templateId" | "enabled">): Promise<ProviderConfigLayerSnapshot> {
        assertNonEmptyId("providerId", providerId);
        const lcodeBuiltin = await this.#lcodeBuiltinSource.read();
        return this.#updatePersonal((current) => {
            assertMembershipCurrent(membership, providerId, current);
            const builtin = lcodeBuiltin.providers.get(providerId);
            const currentPersonal = current.providers.get(providerId);
            const currentEffectiveProviders = lcodeBuiltin.providers.overlay(current.providers);
            if (builtin?.access?.type === "zhipu-account" && metadata?.enabled === false) {
                throw new Error(`Account Provider 不允许禁用: ${providerId}`);
            }
            if (builtin?.access?.type === "zhipu-account" && config.access !== undefined) {
                throw new Error(`固定 Account Provider 的 Access 只能由 LCode Built-in Config 声明: ${providerId}`);
            }
            if (!currentPersonal && !builtin) {
                throw new Error(`Personal Provider 尚未创建: ${providerId}`);
            }
            let normalized = config;
            if (builtin) {
                if (normalized.group != null && normalized.group !== builtin.group) {
                    throw new Error(`Personal Overlay 不能改写 Built-in Provider group: ${providerId}`);
                }
                normalized = normalized.withoutGroup();
            }
            else {
                const group = normalized.group ?? currentPersonal?.group;
                if (group !== "standard-personal") {
                    throw new Error(`Personal-only Provider 必须使用 standard-personal group: ${providerId}`);
                }
                normalized = normalized.overlay(new ProviderConfigValue({ group }));
            }
            const membershipBaseline = builtin ?? resolveTemplateBaseline(lcodeBuiltin, current.providers, providerId);
            const next = normalized.withModelMembershipFrom(normalizePersonalProviderMembership(currentPersonal, membershipBaseline, membership?.inheritedModelIds));
            const currentRule = current.providers.getRule(providerId);
            const providers = current.providers.setRule({
                ...currentRule,
                providerId,
                ...(metadata?.templateId === undefined ? {} : { templateId: metadata.templateId }),
                ...(metadata?.enabled === undefined ? {} : { enabled: metadata.enabled }),
                ...(metadata?.providerName === undefined
                    ? {}
                    : { providerName: metadata.providerName?.trim() || null }),
                config: next,
            });
            const nextEffectiveProviders = lcodeBuiltin.providers.overlay(providers);
            assertProviderLabelMutationIsUnique(providerId, currentEffectiveProviders, nextEffectiveProviders);
            return {
                providers,
                models: current.models,
                providerOrder: current.providerOrder,
                savedProviderId: providerId,
            };
        });
    }
    async createPersonalProvider(input: CreatePersonalProviderInput = {}): Promise<PersonalProviderCreation> {
        const lcodeBuiltin = await this.#lcodeBuiltinSource.read();
        const templateId = input.templateId?.trim();
        const template = templateId ? lcodeBuiltin.providerTemplates?.get(templateId) : undefined;
        if (templateId && !template)
            throw new Error(`Provider Template 不存在: ${templateId}`);
        if (input.initialConfig?.group !== undefined) {
            throw new Error("initialConfig \u4E0D\u80FD\u5305\u542B group");
        }
        if (input.initialConfig?.builtinModelIds !== undefined) {
            throw new Error("initialConfig \u4E0D\u80FD\u5305\u542B builtinModelIds");
        }
        let createdProviderId: ProviderId | undefined;
        await this.#updatePersonal((current) => {
            const occupied = new Set([...lcodeBuiltin.providers.keys(), ...current.providers.keys()]);
            const providerId = nextPersonalProviderId(occupied, templateId);
            createdProviderId = providerId;
            const effectiveProviders = resolvePersonalProviderBaselines(lcodeBuiltin, current.providers);
            const label = nextPersonalProviderLabel(input.providerName ??
                (template && templateId
                    ? resolveProviderTemplateName(templateId, template, input.locale ?? "en-US")
                    : "new-provider"), effectiveProviders);
            const initial = input.initialConfig ?? new ProviderConfigValue();
            const providers = current.providers.setRule({
                providerId,
                ...(templateId ? { templateId } : {}),
                providerName: label,
                config: new ProviderConfigValue({
                    group: "standard-personal",
                    access: templateId ? undefined : new ApiKeyAccessConfig(),
                    api: templateId ? undefined : new ProviderApiConfig({ type: "openai-chat-completions" }),
                    personalModelIds: [],
                    modelOrder: [],
                }).overlay(initial),
            });
            return {
                providers,
                models: current.models,
                providerOrder: appendCurrentProviderOrder(lcodeBuiltin.providers, providers, current.providerOrder, providerId),
                savedProviderId: providerId,
            };
        });
        if (!createdProviderId)
            throw new Error("Personal Provider \u521B\u5EFA\u5931\u8D25");
        return Object.freeze({ providerId: createdProviderId });
    }
    deletePersonalProvider(providerId: ProviderId): Promise<ProviderConfigLayerSnapshot> {
        assertNonEmptyId("providerId", providerId);
        return this.#updatePersonal((current) => ({
            providers: current.providers.delete(providerId),
            models: current.models.deleteExactForProvider(providerId),
            providerOrder: current.providerOrder?.filter((candidate) => candidate !== providerId),
            savedProviderId: providerId,
        }));
    }
    async reorderPersonalProviders(providerIds: readonly ProviderId[]): Promise<ProviderConfigLayerSnapshot> {
        const lcodeBuiltin = await this.#lcodeBuiltinSource.read();
        return this.#updatePersonal((current) => ({
            providers: current.providers,
            models: current.models,
            providerOrder: normalizeProviderOrder(lcodeBuiltin.providers, current.providers, providerIds),
        }));
    }
    async reorderPersonalModels(providerId: ProviderId, modelIds: readonly ModelId[], membership?: ProviderModelMembership): Promise<ProviderConfigLayerSnapshot> {
        assertNonEmptyId("providerId", providerId);
        const lcodeBuiltin = await this.#lcodeBuiltinSource.read();
        return this.#updatePersonal((current) => {
            assertMembershipCurrent(membership, providerId, current);
            const builtinProvider = lcodeBuiltin.providers.get(providerId) ??
                resolveTemplateBaseline(lcodeBuiltin, current.providers, providerId);
            const provider = writableProviderOverlay(lcodeBuiltin, current, providerId);
            const modelOrder = normalizeModelOrder(membership?.inheritedModelIds ?? builtinProvider?.builtinModelIds ?? [], provider.personalModelIds ?? [], modelIds, provider.excludedModelIds ?? []);
            return {
                providers: current.providers.set(providerId, provider.withModelOrder(modelOrder)),
                models: current.models,
                providerOrder: current.providerOrder,
                savedProviderId: providerId,
            };
        });
    }
    async addPersonalModel(providerId: ProviderId, modelId: ModelId, config: ModelConfig, membership?: ProviderModelMembership, useRecommendedConfig?: boolean): Promise<ProviderConfigLayerSnapshot> {
        const normalizedProviderId = normalizeId("providerId", providerId);
        const normalizedModelId = normalizeId("modelId", modelId);
        const lcodeBuiltin = await this.#lcodeBuiltinSource.read();
        return this.#updatePersonal((current) => {
            assertMembershipCurrent(membership, normalizedProviderId, current);
            const provider = writableProviderOverlay(lcodeBuiltin, current, normalizedProviderId);
            const builtinModelIds = membership?.inheritedModelIds ??
                resolveProviderBuiltinModelIds(lcodeBuiltin, current.providers, normalizedProviderId);
            const currentModelIds = provider.personalModelIds ?? [];
            const excludedModelIds = provider.excludedModelIds ?? [];
            const inherited = builtinModelIds.includes(normalizedModelId);
            if (!excludedModelIds.includes(normalizedModelId) &&
                (inherited || currentModelIds.includes(normalizedModelId))) {
                return current;
            }
            const nextExcluded = excludedModelIds.filter((id) => id !== normalizedModelId);
            const nextModelIds = inherited
                ? currentModelIds.filter((id) => id !== normalizedModelId)
                : [...currentModelIds, normalizedModelId];
            return {
                providers: current.providers.set(normalizedProviderId, provider
                    .withPersonalModelIds(nextModelIds)
                    .withExcludedModelIds(nextExcluded)
                    .withModelOrder(normalizeModelOrder(builtinModelIds, nextModelIds, provider.modelOrder ?? [], nextExcluded))),
                models: current.models.setExact(normalizedProviderId, normalizedModelId, config.overlay(new ModelConfig({ enabled: true })), useRecommendedConfig),
                providerOrder: current.providerOrder,
                savedProviderId: normalizedProviderId,
            };
        });
    }
    async renamePersonalModel(providerId: ProviderId, currentModelId: ModelId, nextModelId: ModelId, membership?: ProviderModelMembership): Promise<ProviderConfigLayerSnapshot> {
        const normalizedProviderId = normalizeId("providerId", providerId);
        const currentId = normalizeId("modelId", currentModelId);
        const nextId = normalizeId("modelId", nextModelId);
        if (currentId === nextId)
            return this.#personalRepository.read();
        const lcodeBuiltin = await this.#lcodeBuiltinSource.read();
        return this.#updatePersonal((current) => {
            assertMembershipCurrent(membership, normalizedProviderId, current);
            const provider = current.providers.get(normalizedProviderId);
            const builtinModelIds = membership?.inheritedModelIds ??
                resolveProviderBuiltinModelIds(lcodeBuiltin, current.providers, normalizedProviderId);
            if (builtinModelIds.includes(currentId))
                throw new Error(`Built-in Model 不能重命名: ${normalizedProviderId}/${currentId}`);
            if (provider?.excludedModelIds?.includes(currentId) ||
                !provider?.personalModelIds?.includes(currentId)) {
                throw new Error(`Personal Model 不存在: ${normalizedProviderId}/${currentId}`);
            }
            if (provider.excludedModelIds?.includes(nextId)) {
                throw new Error(`Model 已删除，请显式添加: ${normalizedProviderId}/${nextId}`);
            }
            if (provider.personalModelIds.includes(nextId)) {
                throw new Error(`Model 已存在: ${normalizedProviderId}/${nextId}`);
            }
            if (builtinModelIds.includes(nextId)) {
                throw new Error(`Model 已存在: ${normalizedProviderId}/${nextId}`);
            }
            const modelIds = provider.personalModelIds.map((modelId) => modelId === currentId ? nextId : modelId);
            const requestedOrder = (provider.modelOrder ?? []).map((modelId) => modelId === currentId ? nextId : modelId);
            return {
                providers: current.providers.set(normalizedProviderId, provider
                    .withPersonalModelIds(modelIds)
                    .withModelOrder(normalizeModelOrder(builtinModelIds, modelIds, requestedOrder, provider.excludedModelIds ?? []))),
                models: current.models.renameExactModel(normalizedProviderId, currentId, nextId),
                providerOrder: current.providerOrder,
                savedProviderId: normalizedProviderId,
            };
        });
    }
    async setPersonalModelEnabled(providerId: ProviderId, modelId: ModelId, enabled: boolean, membership?: ProviderModelMembership): Promise<ProviderConfigLayerSnapshot> {
        const id = normalizeId("providerId", providerId);
        const model = normalizeId("modelId", modelId);
        if (typeof enabled !== "boolean")
            throw new Error("Model enabled \u5FC5\u987B\u662F boolean");
        const builtin = await this.#lcodeBuiltinSource.read();
        return this.#updatePersonal((current) => {
            assertMembershipCurrent(membership, id, current);
            const provider = current.providers.get(id);
            const inherited = membership?.inheritedModelIds ??
                resolveProviderBuiltinModelIds(builtin, current.providers, id);
            if (provider?.excludedModelIds?.includes(model) ||
                (!inherited.includes(model) && !provider?.personalModelIds?.includes(model))) {
                throw new Error(`Model 不存在: ${id}/${model}`);
            }
            const config = (current.models.getExact(id, model) ?? new ModelConfig({})).overlay(new ModelConfig({ enabled }));
            return {
                providers: current.providers,
                models: current.models.setExact(id, model, config),
                providerOrder: current.providerOrder,
                savedProviderId: id,
            };
        });
    }
    async savePersonalModelDraft(providerId: ProviderId, originalModelId: ModelId, nextModelId: ModelId, config: ModelConfig, expectedPersonalRevision: string, useRecommendedConfig?: boolean, membership?: ProviderModelMembership): Promise<ProviderConfigLayerSnapshot> {
        const normalizedProviderId = normalizeId("providerId", providerId);
        const originalId = normalizeId("modelId", originalModelId);
        const nextId = normalizeId("modelId", nextModelId);
        const lcodeBuiltin = await this.#lcodeBuiltinSource.read();
        return this.#updatePersonal((current) => {
            assertMembershipCurrent(membership, normalizedProviderId, current);
            if (current.revision !== expectedPersonalRevision) {
                throw new Error(`Personal Provider Config revision conflict: expected ${expectedPersonalRevision}, current ${current.revision}`);
            }
            const recommended = useRecommendedConfig ??
                current.models.getExactRule(normalizedProviderId, originalId)?.type !==
                    "manual-provider-model";
            const provider = current.providers.get(normalizedProviderId);
            const builtinModelIds = membership?.inheritedModelIds ??
                resolveProviderBuiltinModelIds(lcodeBuiltin, current.providers, normalizedProviderId);
            const builtinSet = new Set(builtinModelIds);
            if (provider?.excludedModelIds?.includes(originalId)) {
                throw new Error(`Model 不存在: ${normalizedProviderId}/${originalId}`);
            }
            if (provider?.excludedModelIds?.includes(nextId)) {
                throw new Error(`Model 已删除，请显式添加: ${normalizedProviderId}/${nextId}`);
            }
            if (originalId !== nextId && builtinSet.has(originalId)) {
                throw new Error(`Built-in Model 不能重命名: ${normalizedProviderId}/${originalId}`);
            }
            if (originalId !== nextId && builtinSet.has(nextId)) {
                throw new Error(`Model 已存在: ${normalizedProviderId}/${nextId}`);
            }
            const personalModelIds = provider?.personalModelIds ?? [];
            const originalExists = builtinSet.has(originalId) || personalModelIds.includes(originalId);
            if (!originalExists) {
                throw new Error(`Model 不存在: ${normalizedProviderId}/${originalId}`);
            }
            if (originalId !== nextId && (personalModelIds.includes(nextId) || builtinSet.has(nextId))) {
                throw new Error(`Model 已存在: ${normalizedProviderId}/${nextId}`);
            }
            let providers = current.providers;
            let models = current.models;
            if (originalId !== nextId) {
                if (!provider?.personalModelIds?.includes(originalId)) {
                    throw new Error(`Personal Model 不存在: ${normalizedProviderId}/${originalId}`);
                }
                const modelIds = provider.personalModelIds.map((modelId) => modelId === originalId ? nextId : modelId);
                const requestedOrder = (provider.modelOrder ?? []).map((modelId) => modelId === originalId ? nextId : modelId);
                providers = providers.set(normalizedProviderId, provider
                    .withPersonalModelIds(modelIds)
                    .withModelOrder(normalizeModelOrder(builtinModelIds, modelIds, requestedOrder, provider.excludedModelIds ?? [])));
                models = models.renameExactModel(normalizedProviderId, originalId, nextId);
            }
            models =
                recommended && isStructurallyEmpty(config.toJSON())
                    ? models.deleteExact(normalizedProviderId, nextId)
                    : models.setExact(normalizedProviderId, nextId, config, recommended);
            return {
                providers,
                models,
                providerOrder: current.providerOrder,
                savedProviderId: normalizedProviderId,
            };
        });
    }
    async deletePersonalModel(providerId: ProviderId, modelId: ModelId, membership?: ProviderModelMembership): Promise<ProviderConfigLayerSnapshot> {
        const normalizedProviderId = normalizeId("providerId", providerId);
        const normalizedModelId = normalizeId("modelId", modelId);
        const builtin = await this.#lcodeBuiltinSource.read();
        return this.#updatePersonal((current) => {
            assertMembershipCurrent(membership, normalizedProviderId, current);
            const provider = writableProviderOverlay(builtin, current, normalizedProviderId);
            const inherited = membership?.inheritedModelIds ??
                resolveProviderBuiltinModelIds(builtin, current.providers, normalizedProviderId);
            if (!inherited.includes(normalizedModelId) &&
                !provider.personalModelIds?.includes(normalizedModelId)) {
                throw new Error(`Model 不存在: ${normalizedProviderId}/${normalizedModelId}`);
            }
            const personalModelIds = (provider.personalModelIds ?? []).filter((id) => id !== normalizedModelId);
            const excludedModelIds = [...(provider.excludedModelIds ?? []), normalizedModelId];
            return {
                providers: current.providers.set(normalizedProviderId, provider
                    .withPersonalModelIds(personalModelIds)
                    .withExcludedModelIds(excludedModelIds)
                    .withModelOrder(normalizeModelOrder(inherited, personalModelIds, provider.modelOrder ?? [], excludedModelIds))),
                models: current.models.deleteExact(normalizedProviderId, normalizedModelId),
                providerOrder: current.providerOrder,
                savedProviderId: normalizedProviderId,
            };
        });
    }
    dispose(): void {
        if (this.#disposed)
            return;
        this.#disposed = true;
        for (const dispose of this.#sourceDisposers.splice(0))
            dispose();
        this.#listeners.clear();
    }
    #updatePersonal(transform: (current: ProviderConfigLayerSnapshot) => ProviderConfigLayerUpdate): Promise<ProviderConfigLayerSnapshot> {
        this.#assertNotDisposed();
        return this.#personalRepository.update((current) => ({ defaultModelSelection: current.defaultModelSelection, ...transform(current), }));
    }
    #emit(reason: string): void {
        if (this.#disposed)
            return;
        for (const listener of this.#listeners)
            listener(reason || "changed");
    }
    #assertNotDisposed(): void {
        if (this.#disposed)
            throw new Error("ProviderConfigService \u5DF2 dispose");
    }
}
function isStructurallyEmpty(value: unknown): boolean {
    if (value === undefined)
        return true;
    if (value === null || typeof value !== "object")
        return false;
    if (Array.isArray(value))
        return value.length === 0;
    return Object.values(value).every(isStructurallyEmpty);
}
function assertProviderLabelMutationIsUnique(providerId: ProviderId, currentProviders: ProviderConfigMap, nextProviders: ProviderConfigMap): void {
    const currentLabel = currentProviders.getRule(providerId)?.providerName?.trim();
    const nextLabel = nextProviders.getRule(providerId)?.providerName?.trim();
    const currentKey = currentLabel?.toLocaleLowerCase();
    const nextKey = nextLabel?.toLocaleLowerCase();
    if (!nextKey || nextKey === currentKey)
        return;
    for (const candidate of nextProviders.rules()) {
        const candidateId = candidate.providerId;
        if (candidateId === providerId)
            continue;
        if (candidate.providerName?.trim().toLocaleLowerCase() === nextKey) {
            throw new Error(`Provider 名称已存在: ${nextLabel}`);
        }
    }
}
function normalizePersonalProviderMembership(personal: ProviderConfig | undefined, builtin: ProviderConfig | undefined, inheritedModelIds?: readonly ModelId[]): ProviderConfig | undefined {
    if (!personal)
        return undefined;
    const builtinModelIds = uniqueInOrder(inheritedModelIds ?? builtin?.builtinModelIds ?? []);
    const builtinSet = new Set(builtinModelIds);
    const excludedIds = new Set(personal.excludedModelIds ?? []);
    const personalModelIds = uniqueInOrder(personal.personalModelIds ?? []).filter((modelId) => !builtinSet.has(modelId) && !excludedIds.has(modelId));
    let normalized = personal.withPersonalModelIds(personalModelIds);
    if (personal.modelOrder !== undefined && personal.modelOrder !== null) {
        normalized = normalized.withModelOrder(normalizeModelOrder(builtinModelIds, personalModelIds, personal.modelOrder, personal.excludedModelIds ?? []));
    }
    return normalized;
}
function assertNonEmptyId(label: string, value: string): void {
    if (!value.trim())
        throw new Error(`${label} 不能为空`);
}
function normalizeId(label: string, value: string): string {
    const normalized = value.trim();
    if (!normalized)
        throw new Error(`${label} 不能为空`);
    return normalized;
}
function uniqueInOrder<T extends string>(values: readonly T[]): T[] {
    const result: T[] = [];
    for (const value of values)
        if (!result.includes(value))
            result.push(value);
    return result;
}
function normalizeProviderOrder(_lcodeBuiltinProviders: ProviderConfigMap, personalProviders: ProviderConfigMap, requested: readonly ProviderId[]): ProviderId[] {
    const personalIds = personalProviders
        .entries()
        .filter(([, config]) => config.group === "standard-personal")
        .map(([providerId]) => providerId);
    return [...resolveOwnedOrder([], personalIds, requested)];
}
function appendCurrentProviderOrder(lcodeBuiltinProviders: ProviderConfigMap, personalProviders: ProviderConfigMap, currentOrder: readonly ProviderId[] | undefined, addedProviderId: ProviderId): ProviderId[] {
    const current = normalizeProviderOrder(lcodeBuiltinProviders, personalProviders, currentOrder ?? []);
    return normalizeProviderOrder(lcodeBuiltinProviders, personalProviders, [ ...current.filter((providerId) => providerId !== addedProviderId), addedProviderId, ]);
}
function normalizeModelOrder(builtinModelIds: readonly ModelId[], personalModelIds: readonly ModelId[], requested: readonly ModelId[], excludedModelIds: readonly ModelId[] = []): ModelId[] {
    const excluded = new Set(excludedModelIds);
    return resolveOwnedOrder(builtinModelIds, personalModelIds, requested.map((id) => normalizeId("modelId", id))).filter((id) => !excluded.has(id));
}
function nextPersonalProviderId(occupied: ReadonlySet<ProviderId>, templateId?: ProviderTemplateId): ProviderId {
    const base = templateId ? normalizeProviderIdSeed(templateId) : "new-provider";
    if (!occupied.has(base))
        return base;
    for (let suffix = 2;; suffix += 1) {
        const candidate = `${base}-${suffix}`;
        if (!occupied.has(candidate))
            return candidate;
    }
}
function normalizeProviderIdSeed(value: string): string {
    return (value
        .trim()
        .toLocaleLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || "new-provider");
}
function resolvePersonalProviderBaselines(lcodeBuiltin: ProviderConfigLayerSnapshot, personalProviders: ProviderConfigMap): ProviderConfigMap {
    const personal = personalProviders.mapConfigs((config, _id, rule) => {
        const template = rule.templateId
            ? lcodeBuiltin.providerTemplates?.get(rule.templateId)
            : undefined;
        return template ? template.config.overlay(config) : config;
    });
    return lcodeBuiltin.providers.overlay(personal);
}
function resolveTemplateBaseline(builtin: ProviderConfigLayerSnapshot, providers: ProviderConfigMap, providerId: ProviderId): ProviderConfig | undefined {
    const templateId = providers.getRule(providerId)?.templateId;
    return templateId ? builtin.providerTemplates?.get(templateId)?.config : undefined;
}
function resolveProviderBuiltinModelIds(builtin: ProviderConfigLayerSnapshot, personalProviders: ProviderConfigMap, providerId: ProviderId): readonly ModelId[] {
    return (builtin.providers.get(providerId)?.builtinModelIds ??
        resolveTemplateBaseline(builtin, personalProviders, providerId)?.builtinModelIds ??
        []);
}
function nextPersonalProviderLabel(seed: string, providers: ProviderConfigMap): string {
    const base = seed.trim() || "new-provider";
    const labels = new Set(providers
        .rules()
        .map((provider) => provider.providerName?.trim().toLocaleLowerCase())
        .filter((label): label is string => Boolean(label)));
    if (!labels.has(base.toLocaleLowerCase()))
        return base;
    for (let suffix = 2;; suffix += 1) {
        const candidate = `${base} ${suffix}`;
        if (!labels.has(candidate.toLocaleLowerCase()))
            return candidate;
    }
}
