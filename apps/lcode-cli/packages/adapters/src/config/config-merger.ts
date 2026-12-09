import type { HookEventName, HookMatcherConfig, PluginOptionValues, RuntimeConfigPatch } from "@lcode/contracts";
import { ConfigScope, ConfigScopePriority } from "@lcode/contracts";
type PluginOptions = Record<string, PluginOptionValues>;
interface PrioritizedConfig { config: RuntimeConfigPatch; scope: ConfigScope; priority: number; }
export function mergeConfigs(...configs: PrioritizedConfig[]): RuntimeConfigPatch {
    const sorted = [...configs].sort((a, b) => a.priority - b.priority);
    const result: RuntimeConfigPatch = {};
    for (const { config: inputConfig, scope } of sorted) {
        const config = scope === ConfigScope.Project && inputConfig.plugins
            ? (() => {
                const projectPlugins = { ...inputConfig.plugins };
                delete projectPlugins.extraKnownMarketplaces;
                return { ...inputConfig, plugins: projectPlugins };
            })()
            : inputConfig;
        const previousHooks = result.hooks;
        const previousPlugins = result.plugins;
        Object.assign(result, config);
        if (config.modelStream) {
            result.modelStream = { ...result.modelStream, ...config.modelStream };
        }
        if (config.permission) {
            result.permission = { ...result.permission, ...config.permission };
        }
        if (config.storage) {
            result.storage = { ...result.storage, ...config.storage };
        }
        if (config.network) {
            result.network = { ...result.network, ...config.network };
        }
        if (config.features) {
            result.features = { ...result.features, ...config.features };
        }
        if (config.memory) {
            result.memory = { ...result.memory, ...config.memory };
        }
        if (config.sessionRecall) {
            result.sessionRecall = { ...result.sessionRecall, ...config.sessionRecall };
        }
        if (config.mcp) {
            result.mcp = {
                ...result.mcp,
                ...config.mcp,
                servers: { ...result.mcp?.servers, ...config.mcp.servers, },
            };
        }
        if (config.plugins) {
            result.plugins = {
                ...previousPlugins,
                ...config.plugins,
                ...(config.plugins.dirs
                    ? { dirs: [...new Set([...(previousPlugins?.dirs ?? []), ...config.plugins.dirs])], }
                    : {}),
                ...(config.plugins.enabledPlugins
                    ? {
                        enabledPlugins: { ...previousPlugins?.enabledPlugins, ...config.plugins.enabledPlugins, },
                    }
                    : {}),
                ...(config.plugins.extraKnownMarketplaces
                    ? {
                        extraKnownMarketplaces: {
                            ...previousPlugins?.extraKnownMarketplaces,
                            ...config.plugins.extraKnownMarketplaces,
                        },
                    }
                    : {}),
                ...(config.plugins.options
                    ? { options: mergePluginOptions(previousPlugins?.options, config.plugins.options), }
                    : {}),
            };
        }
        if (config.skills) {
            result.skills = { ...result.skills, ...config.skills, };
        }
        if (config.skillOverrides) {
            result.skillOverrides = { ...result.skillOverrides, ...config.skillOverrides, };
        }
        if (config.commandOverrides) {
            result.commandOverrides = { ...result.commandOverrides, ...config.commandOverrides, };
        }
        if (config.logging) {
            result.logging = { ...result.logging, ...config.logging };
        }
        if (config.toolConcurrency) {
            result.toolConcurrency = { ...result.toolConcurrency, ...config.toolConcurrency };
        }
        if (config.modelAnomalyGuard) {
            result.modelAnomalyGuard = { ...result.modelAnomalyGuard, ...config.modelAnomalyGuard, };
        }
        if (config.hooks) {
            result.hooks = mergeHooksConfig(previousHooks, config.hooks);
        }
        if (config.ui) {
            result.ui = { ...result.ui, ...config.ui };
        }
    }
    return result;
}
function mergePluginOptions(current: PluginOptions | undefined, next: PluginOptions): PluginOptions {
    const merged: PluginOptions = { ...current };
    for (const [pluginId, options] of Object.entries(next)) {
        merged[pluginId] = { ...merged[pluginId], ...options, };
    }
    return merged;
}
function mergeHooksConfig(current: RuntimeConfigPatch["hooks"], next: NonNullable<RuntimeConfigPatch["hooks"]>): NonNullable<RuntimeConfigPatch["hooks"]> {
    const events: Partial<Record<HookEventName, HookMatcherConfig[]>> = { ...current?.events, };
    if (next.enabled !== false) {
        for (const [eventName, matchers] of Object.entries(next.events ?? {}) as Array<[
            HookEventName,
            HookMatcherConfig[]
        ]>) {
            if (!matchers)
                continue;
            events[eventName] = [...(events[eventName] ?? []), ...matchers];
        }
    }
    return { ...current, ...next, enabled: current?.enabled === true || next.enabled === true, events, };
}
export function getScopePriority(scope: ConfigScope): number {
    return ConfigScopePriority[scope];
}
export function createPrioritizedConfig(config: RuntimeConfigPatch, scope: ConfigScope): PrioritizedConfig {
    return { config, scope, priority: getScopePriority(scope), };
}
