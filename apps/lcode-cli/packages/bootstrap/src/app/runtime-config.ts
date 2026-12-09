import type { ConfigResult } from "@lcode/adapters/config";
import { resolveInitialModelSelection, type ModelSelectionOptions } from "@lcode/provider";
import { resolveBashTimeoutPolicy, type AgentProfile, type AgentRuntimeConfig } from "@lcode/core";
import { type BuiltInSubagentModelSelectionOverrides } from "@lcode/shared";
import { type CollaborationMode, type HookConfigSource, type HookEventName, type HookMatcherConfig, type HooksRuntimeConfig, type McpServerConfig } from "@lcode/contracts";
import { omitMcpServers, resolveTrustedOfficialCuaServerNames } from "../mcp-config.js";
import { resolveDefaultEmbeddedSearchBackend } from "./embedded-search-backend.js";
import { getProjectMemoryRoot } from "./paths.js";
import type { LCodeAppOptions } from "./types.js";
import { resolveRegistryOwnedModelSelection, type ResolvedRegistrySelection } from "./provider-registry-selection.js";
interface ResolvedAppRuntimeConfig {
    configuredMcpServers: Record<string, McpServerConfig>;
    runtimeConfig: AgentRuntimeConfig;
    untrustedProjectMcpServers: Set<string>;
}
interface ResolvedInitialRegistrySelection extends ResolvedRegistrySelection { readonly selectionOptions?: ModelSelectionOptions; }
export function resolveAppRuntimeConfig(input: {
    cliStorageRoot: string;
    configResult: ConfigResult;
    options: LCodeAppOptions;
    persistedMode?: CollaborationMode;
    builtInMcpServers?: Record<string, McpServerConfig>;
    builtInSubagentModelSelectionOverrides?: BuiltInSubagentModelSelectionOverrides;
    pluginHooks?: Partial<Record<HookEventName, HookMatcherConfig[]>>;
    pluginMcpServers?: Record<string, McpServerConfig>;
    pluginRuntimeFeatures?: AgentRuntimeConfig["runtimeFeatures"];
    subagentOutputRootDir: string;
    subagentProfiles?: readonly AgentProfile[];
    storageRoot?: string;
    workingDirectory: string;
    workspaceIdentity?: string;
}): ResolvedAppRuntimeConfig {
    const { cliStorageRoot, configResult, options, persistedMode, builtInMcpServers, pluginMcpServers, pluginRuntimeFeatures, subagentOutputRootDir, subagentProfiles = [], workingDirectory, workspaceIdentity, } = input;
    const userInstructions = options.runtimeConfig?.userInstructions ?? { workingDirectory };
    const registrySelection = resolveInitialRegistrySelection(options);
    const initialModelSelection = options.resume
        ? registrySelection?.selection
        : (options.runtimeConfig?.modelSelection ?? registrySelection?.selection);
    const requestedTitleGeneration = options.runtimeConfig?.titleGeneration;
    const requestedTitleModelSelection = requestedTitleGeneration?.modelSelection;
    const titleGeneration = requestedTitleGeneration === undefined
        ? undefined
        : {
            ...requestedTitleGeneration,
            timeoutMs: requestedTitleGeneration.timeoutMs ?? 60000,
            ...(requestedTitleModelSelection
                ? { modelSelection: requestedTitleModelSelection, }
                : {}),
        };
    const configuredMcpServers = { ...pluginMcpServers, ...(options.runtimeConfig?.mcp?.servers ?? configResult.config.mcp.servers), ...builtInMcpServers, };
    if (options.runtimeConfig?.workspaceBinding) {
        for (const [name, server] of Object.entries(configuredMcpServers)) {
            if (server.type === "stdio" &&
                (server.args ?? []).some((argument) => argument.includes("@modelcontextprotocol/server-filesystem")) &&
                !options.runtimeConfig.mcp?.servers?.[name]) {
                throw new Error("Worktree filesystem MCP requires explicitly mapped workspace directories");
            }
        }
    }
    const trustedOfficialCuaServerNames = resolveTrustedOfficialCuaServerNames(configuredMcpServers, pluginMcpServers ?? {});
    const cuaBridgeServerNames = new Set(trustedOfficialCuaServerNames);
    if (pluginRuntimeFeatures?.computerUse === true && configuredMcpServers.node_repl) {
        cuaBridgeServerNames.add("node_repl");
    }
    const untrustedProjectMcpServers = new Set<string>();
    const autoConnectMcpServers = omitMcpServers(configuredMcpServers, untrustedProjectMcpServers, cuaBridgeServerNames);
    const runtimeBuiltInModelSelectionOverrides = options.runtimeConfig?.subagents?.builtInModelSelectionOverrides ?? {};
    const runtimeConfig: AgentRuntimeConfig = {
        ...options.runtimeConfig,
        bashTimeoutPolicy: options.runtimeConfig?.bashTimeoutPolicy ??
            resolveBashTimeoutPolicy(options.env ?? process.env),
        mode: options.runtimeConfig?.mode ?? persistedMode ?? configResult.config.permission.mode,
        modelSelection: initialModelSelection,
        toolAllowlist: options.runtimeConfig?.toolAllowlist,
        toolDisallowlist: options.runtimeConfig?.toolDisallowlist,
        embeddedSearchBackend: options.runtimeConfig?.embeddedSearchBackend ??
            resolveDefaultEmbeddedSearchBackend({ env: options.env, }),
        runtimeFeatures: pluginRuntimeFeatures,
        language: options.runtimeConfig?.language,
        titleGeneration,
        workingDirectory,
        userInstructions: { ...userInstructions, workingDirectory: userInstructions.workingDirectory ?? workingDirectory, },
        skillMetadataBudget: options.runtimeConfig?.skillMetadataBudget ?? configResult.config.skills.metadataBudget,
        toolConcurrency: {
            maxConcurrency: options.runtimeConfig?.toolConcurrency?.maxConcurrency ??
                configResult.config.toolConcurrency.maxConcurrency,
        },
        modelAnomalyGuard: { ...configResult.config.modelAnomalyGuard, ...options.runtimeConfig?.modelAnomalyGuard, },
        mcp: {
            enabled: options.runtimeConfig?.mcp?.enabled ?? configResult.config.features.mcp,
            servers: autoConnectMcpServers,
            trustedOfficialCuaServerNames: [...trustedOfficialCuaServerNames],
        },
        hooks: mergeRuntimeHooks(options.runtimeConfig?.hooks
            ? withHookConfigSource(options.runtimeConfig.hooks, { kind: "internal" })
            : configResult.config.hooks, input.pluginHooks),
        subagents: {
            ...options.runtimeConfig?.subagents,
            enabled: options.runtimeConfig?.subagents?.enabled ?? configResult.config.features.subagent,
            outputRootDir: options.runtimeConfig?.subagents?.outputRootDir ?? subagentOutputRootDir,
            builtInModelSelectionOverrides: { ...input.builtInSubagentModelSelectionOverrides, ...runtimeBuiltInModelSelectionOverrides, },
            profiles: [...(options.runtimeConfig?.subagents?.profiles ?? []), ...subagentProfiles],
        },
        memory: {
            cliStorageRoot,
            enabled: options.runtimeConfig?.memory?.enabled ?? configResult.config.features.memory,
            ...(options.runtimeConfig?.memory?.extractionEnabled === undefined
                ? {}
                : { extractionEnabled: options.runtimeConfig.memory.extractionEnabled }),
            ...(input.storageRoot ? { storageRoot: input.storageRoot } : {}),
            use: options.runtimeConfig?.memory?.use ?? configResult.config.memory.use,
            workspaceIdentity: workspaceIdentity?.trim() || undefined,
        },
        sessionRecall: { enabled: options.runtimeConfig?.sessionRecall?.enabled ?? configResult.config.sessionRecall.enabled, },
    };
    return { configuredMcpServers, runtimeConfig, untrustedProjectMcpServers, };
}
function withHookConfigSource(config: HooksRuntimeConfig, source: HookConfigSource): HooksRuntimeConfig {
    return {
        ...config,
        events: Object.fromEntries(Object.entries(config.events).map(([eventName, matchers]) => [
            eventName,
            matchers?.map((matcher) => ({ ...matcher, hooks: matcher.hooks.map((hook) => ({ ...hook, source: hook.source ?? source })), })),
        ])) as HooksRuntimeConfig["events"],
    };
}
function resolveInitialRegistrySelection(options: LCodeAppOptions): ResolvedInitialRegistrySelection | undefined {
    const registry = options.providerRegistry;
    if (!registry)
        return undefined;
    if (options.runtimeConfig?.modelSelection) {
        const selection = options.runtimeConfig.modelSelection;
        if (options.resume && !registry.validateSelection(selection).ok)
            return undefined;
        const resolved = resolveRegistryOwnedModelSelection(registry, selection);
        return resolved
            ? { ...resolved, ...(selection.options ? { selectionOptions: selection.options } : {}), }
            : undefined;
    }
    if (options.resume)
        return undefined;
    const initial = resolveInitialModelSelection({ configuredDefault: options.configuredDefaultModelSelection, registry: registry.getView(), });
    if (initial.source === "none")
        return undefined;
    const resolved = resolveRegistryOwnedModelSelection(registry, initial.selection);
    return resolved
        ? { ...resolved, ...(initial.selection.options ? { selectionOptions: initial.selection.options } : {}), }
        : undefined;
}
function mergeRuntimeHooks(base: HooksRuntimeConfig | undefined, pluginHooks: Partial<Record<HookEventName, HookMatcherConfig[]>> | undefined): HooksRuntimeConfig | undefined {
    if (!pluginHooks || Object.values(pluginHooks).every((matchers) => !matchers?.length)) {
        return base;
    }
    const mergedEvents: HooksRuntimeConfig["events"] = { ...base?.events, };
    for (const [eventName, matchers] of Object.entries(pluginHooks) as Array<[
        HookEventName,
        HookMatcherConfig[]
    ]>) {
        if (matchers.length === 0)
            continue;
        mergedEvents[eventName] = [...(mergedEvents[eventName] ?? []), ...matchers];
    }
    return { enabled: true, events: mergedEvents, maxOutputBytes: base?.maxOutputBytes ?? 32768, timeoutMs: base?.timeoutMs ?? 60000, };
}
export function runtimeConfigLogContext(runtimeConfig: AgentRuntimeConfig, workingDirectory: string) {
    const memoryRoot = runtimeConfig.memory?.cliStorageRoot
        ? getProjectMemoryRoot(runtimeConfig.memory.cliStorageRoot, workingDirectory, runtimeConfig.memory.workspaceIdentity)
        : undefined;
    return {
        mcpEnabled: runtimeConfig.mcp?.enabled !== false,
        memoryEnabled: runtimeConfig.memory?.enabled !== false,
        memoryExtractionEnabled: runtimeConfig.memory?.extractionEnabled !== false,
        memoryRoot,
        memoryUse: runtimeConfig.memory?.use !== false,
        sessionRecallEnabled: runtimeConfig.sessionRecall?.enabled === true,
        mcsMode: runtimeConfig.midConversationSystem?.mode,
        mode: runtimeConfig.mode,
        model: runtimeConfig.modelSelection
            ? `${runtimeConfig.modelSelection.providerId}/${runtimeConfig.modelSelection.modelId}`
            : undefined,
        runtimeFeatureBrowserUse: runtimeConfig.runtimeFeatures?.browserUse === true,
        runtimeFeatureNodeRepl: runtimeConfig.runtimeFeatures?.nodeRepl === true,
        workingDirectory,
    };
}
