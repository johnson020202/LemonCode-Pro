import { access, lstat, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { createAgentStateId, createPluginAgentStateId, parsePluginSubagentModelSelectionOverrides, DEFAULT_ENABLED_OFFICIAL_PLUGIN_IDS, LCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID, modelSelectionSchema, type AgentCreateParams, type AgentDeleteParams, type AgentDiagnostic, type AgentScope, type AgentSummary, type AgentUpdateParams, type AgentsCapability, type AgentsListResult, type BuiltInSubagentModelOverrideParams, type BuiltInSubagentModelSelectionOverrides, type PluginSubagentModelOverrideParams, type PluginSubagentModelSelectionOverrides, type SubAgentConfig, type SubagentsListMode, type LCodeProvider } from "@lcode/shared";
import { normalizeSubagentModelSelection } from "./subagentModelSelection.js";
import { serializeSubagentMarkdown, parseSubagentMarkdown } from "./subagentMarkdown.js";
import { resolveSubagentStateFile, resolveUserHomeDir, resolveUserSubagentRoot, resolveWorkspaceSubagentRoot, resolveLCodeStorageRoot, type SubagentStorageOptions } from "./subagentStorage.js";
import type { ISubagentsService } from "./subagents.js";
import { atomicWriteText } from "#src/fs/atomicFileUtils.js";
import { migrateUserSubagentMarkdown, migrateSubagentStateFile, scanOfficialPluginCacheRoots } from "@lcode/shared/node";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
const subagentLogger = createServiceLogger("subagents");
interface AgentsStateFile {
    builtInModelSelectionOverrides: BuiltInSubagentModelSelectionOverrides;
    pluginAgentModelSelectionOverrides: PluginSubagentModelSelectionOverrides;
    disabledAgentIds: string[];
    builtInModelOverrides?: unknown;
    builtInThoughtLevelOverrides?: unknown;
}
interface InstalledPluginsStateFile { plugins?: unknown; }
interface PluginConfigSummary { enabledPlugins: Record<string, boolean>; suppressedBuiltins: string[]; }
interface InstalledPluginRecord { id: string; installPath: string; name: string; scope?: "user" | "workspace"; projectPath?: string; }
interface SubagentsServiceOptions extends SubagentStorageOptions { isDesktopRuntime?: boolean; }
interface PluginAgentDiscovery { profiles: AgentSummary[]; runtimeAgents: AgentSummary[]; }
const BUILT_IN_AGENT_NAMES = new Set(["general-purpose", "Explore"]);
const PLUGIN_MANIFEST_PATHS = [ join(".lcode-plugin", "plugin.json"), join(".claude-plugin", "plugin.json"), join(".codex-plugin", "plugin.json"), ] as const;
function createBuiltInAgents(modelSelectionOverrides: BuiltInSubagentModelSelectionOverrides = {}): AgentSummary[] {
    const generalPurposeOverride = modelSelectionOverrides["general-purpose"];
    const exploreOverride = modelSelectionOverrides.Explore;
    return [
        {
            id: createAgentStateId({ name: "general-purpose", scope: "built-in", source: "built-in", }),
            name: "general-purpose",
            description: "General-purpose agent for researching complex questions, searching for code, and executing multi-step tasks.",
            color: "blue",
            injectAgentsMd: true,
            modelSelection: generalPurposeOverride,
            modelSelectionOverride: generalPurposeOverride,
            systemPrompt: "",
            tools: ["*"],
            path: "built-in:general-purpose",
            scope: "built-in",
            source: "built-in",
            enabled: true,
            readOnly: true,
        },
        {
            id: createAgentStateId({ name: "Explore", scope: "built-in", source: "built-in", }),
            name: "Explore",
            description: "Read-only search agent for broad fan-out searches.",
            color: "cyan",
            injectAgentsMd: false,
            modelSelection: exploreOverride,
            modelSelectionOverride: exploreOverride,
            systemPrompt: "",
            tools: ["Bash", "Glob", "Grep", "Read", "WebFetch", "WebSearch", "TodoWrite"],
            path: "built-in:Explore",
            scope: "built-in",
            source: "built-in",
            enabled: true,
            readOnly: true,
        },
    ];
}
function emptyAgentsState(): AgentsStateFile {
    return { builtInModelSelectionOverrides: {}, pluginAgentModelSelectionOverrides: {}, disabledAgentIds: [], };
}
async function exists(path: string): Promise<boolean> {
    try {
        await access(path);
        return true;
    }
    catch {
        return false;
    }
}
async function readAgentStateFile(options?: SubagentsServiceOptions): Promise<AgentsStateFile> {
    await migrateSubagentStateFile(await resolveSubagentStateFile(options));
    try {
        const raw = await readFile(await resolveSubagentStateFile(options), "utf-8");
        const parsed = JSON.parse(raw) as {
            builtInModelSelectionOverrides?: unknown;
            pluginAgentModelSelectionOverrides?: unknown;
            builtInModelOverrides?: unknown;
            builtInThoughtLevelOverrides?: unknown;
            disabledAgentIds?: unknown;
        };
        const selections = normalizeBuiltInSelectionOverrides(parsed.builtInModelSelectionOverrides);
        return {
            ...parsed,
            builtInModelSelectionOverrides: selections,
            pluginAgentModelSelectionOverrides: parsePluginSubagentModelSelectionOverrides(parsed.pluginAgentModelSelectionOverrides),
            disabledAgentIds: Array.isArray(parsed.disabledAgentIds)
                ? parsed.disabledAgentIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
                : [],
        };
    }
    catch {
        return emptyAgentsState();
    }
}
async function writeAgentStateFile(next: AgentsStateFile, options?: SubagentStorageOptions): Promise<void> {
    const stateFile = await resolveSubagentStateFile(options);
    await mkdir(dirname(stateFile), { recursive: true });
    await atomicWriteText(stateFile, JSON.stringify(next, null, 2));
}
async function discoverFileAgents(params: {
    diagnostics: AgentDiagnostic[];
    includeUserAgents: boolean;
    includeWorkspaceAgents: boolean;
    storageOptions?: SubagentStorageOptions;
    workspacePath: string;
}): Promise<AgentSummary[]> {
    const roots: Array<{ scope: AgentScope; rootPath: string; }> = [];
    if (params.includeUserAgents) {
        roots.push({ scope: "user", rootPath: await resolveUserSubagentRoot(params.storageOptions), });
    }
    if (params.includeWorkspaceAgents) {
        roots.push({ scope: "workspace", rootPath: resolveWorkspaceSubagentRoot(params.workspacePath), });
    }
    const agents: AgentSummary[] = [];
    for (const root of roots) {
        for (const agentPath of await collectAgentMarkdownPaths(root.rootPath)) {
            try {
                const markdown = await readFile(agentPath, "utf-8");
                const parsed = parseSubagentMarkdown({ content: markdown, path: agentPath, scope: root.scope, });
                if (parsed.diagnostic) {
                    params.diagnostics.push(parsed.diagnostic);
                    continue;
                }
                if (parsed.agent) {
                    agents.push({
                        ...parsed.agent,
                        projectPath: root.scope === "workspace" ? params.workspacePath : undefined,
                    });
                }
            }
            catch {
                params.diagnostics.push({
                    code: "agent_read_failed",
                    message: `Failed to read agent Markdown: ${agentPath}`,
                    path: agentPath,
                });
            }
        }
    }
    return agents;
}
async function collectAgentMarkdownPaths(rootPath: string): Promise<string[]> {
    if (!(await exists(rootPath))) {
        return [];
    }
    const rootStat = await lstat(rootPath).catch(() => undefined);
    if (!rootStat?.isDirectory()) {
        return [];
    }
    const result: string[] = [];
    const entries = await readdir(rootPath, { withFileTypes: true });
    for (const entry of entries) {
        const entryPath = join(rootPath, entry.name);
        if (entry.isDirectory()) {
            result.push(...(await collectAgentMarkdownPaths(entryPath)));
            continue;
        }
        if (entry.isFile() && /\.(md|markdown)$/iu.test(entry.name)) {
            result.push(entryPath);
        }
    }
    return result.sort((left, right) => left.localeCompare(right));
}
function resolveCapabilities(options?: SubagentsServiceOptions): AgentsCapability {
    const isDesktopRuntime = options?.isDesktopRuntime ?? Boolean(process.env.LCODE_PROCESS_LABEL);
    if (isDesktopRuntime) {
        return { userScopeAvailable: true };
    }
    return { userScopeAvailable: false, userScopeReason: "desktop_only" };
}
function attachEnabledState(agents: AgentSummary[], state: AgentsStateFile): AgentSummary[] {
    const disabledSet = new Set(state.disabledAgentIds);
    return agents.map((agent) => ({ ...agent, enabled: agent.scope === "user" ? !disabledSet.has(agent.id) : true, }));
}
function applyRuntimePrecedence(agents: AgentSummary[]): AgentSummary[] {
    const byName = new Map<string, AgentSummary>();
    for (const agent of agents) {
        byName.set(agent.name, agent);
    }
    return [...byName.values()];
}
async function discoverPluginAgents(params: { diagnostics: AgentDiagnostic[]; state: AgentsStateFile; reservedNames: Iterable<string>; storageOptions?: SubagentStorageOptions; }): Promise<PluginAgentDiscovery> {
    const storageRoot = await resolveLCodeStorageRoot(params.storageOptions);
    const cliStorageRoot = basename(storageRoot) === "cli" ? storageRoot : join(storageRoot, "cli");
    const pluginConfig = await readPluginConfig(params.storageOptions);
    const records = await readEnabledPluginRecords(join(cliStorageRoot, "plugins"), pluginConfig);
    const parsedAgents: Array<{ agent: AgentSummary; bareName: string; pluginName: string; }> = [];
    for (const record of records) {
        for (const agentPath of await collectPluginAgentMarkdownPaths(record.installPath)) {
            try {
                const markdown = await readFile(agentPath, "utf-8");
                const parsed = parseSubagentMarkdown({
                    content: markdown,
                    path: agentPath,
                    scope: record.scope === "workspace" ? "workspace" : "user",
                });
                if (parsed.diagnostic) {
                    params.diagnostics.push(parsed.diagnostic);
                    continue;
                }
                if (parsed.agent) {
                    const id = createPluginAgentStateId(record.id, parsed.agent.name);
                    parsedAgents.push({
                        agent: applyPluginAgentOverrides({
                            ...parsed.agent,
                            id,
                            name: `${record.name}:${parsed.agent.name}`,
                            readOnly: true,
                            source: "plugin",
                            pluginId: record.id,
                            pluginName: record.name,
                            projectPath: record.scope === "workspace" ? record.projectPath : undefined,
                        }, params.state),
                        bareName: parsed.agent.name,
                        pluginName: record.name,
                    });
                }
            }
            catch {
                params.diagnostics.push({
                    code: "agent_read_failed",
                    message: `Failed to read plugin agent Markdown: ${agentPath}`,
                    path: agentPath,
                });
            }
        }
    }
    const reservedNames = new Set([...BUILT_IN_AGENT_NAMES, ...params.reservedNames]);
    const bareNameCounts = new Map<string, number>();
    for (const parsed of parsedAgents) {
        bareNameCounts.set(parsed.bareName, (bareNameCounts.get(parsed.bareName) ?? 0) + 1);
    }
    const profiles: AgentSummary[] = [];
    const runtimeAgents: AgentSummary[] = [];
    for (const parsed of parsedAgents) {
        profiles.push(parsed.agent);
        runtimeAgents.push(parsed.agent);
        if (bareNameCounts.get(parsed.bareName) === 1 && !reservedNames.has(parsed.bareName)) {
            runtimeAgents.push({
                ...parsed.agent,
                id: createPluginAgentStateId(`${parsed.agent.id}:alias`, parsed.bareName),
                name: parsed.bareName,
            });
        }
        else if (reservedNames.has(parsed.bareName)) {
            params.diagnostics.push({
                code: "agent_ambiguous_name",
                message: `Plugin agent bare name conflicts with an existing profile; use ${parsed.pluginName}:${parsed.bareName}`,
                path: parsed.agent.path,
            });
        }
        else if ((bareNameCounts.get(parsed.bareName) ?? 0) > 1) {
            params.diagnostics.push({
                code: "agent_ambiguous_name",
                message: `Plugin agent bare name is ambiguous; use ${parsed.pluginName}:${parsed.bareName}`,
                path: parsed.agent.path,
            });
        }
    }
    return {
        profiles: profiles.sort((left, right) => left.name.localeCompare(right.name)),
        runtimeAgents: runtimeAgents.sort((left, right) => left.name.localeCompare(right.name)),
    };
}
async function readPluginConfig(options?: SubagentStorageOptions): Promise<PluginConfigSummary> {
    try {
        const configPath = join(resolveUserHomeDir(options), ".lcode", "cli", "config.json");
        const raw = await readFile(configPath, "utf-8");
        const parsed = JSON.parse(raw) as unknown;
        if (!isRecord(parsed))
            return { enabledPlugins: {}, suppressedBuiltins: [] };
        const plugins = isRecord(parsed.plugins) ? parsed.plugins : {};
        const enabledPlugins = isRecord(plugins.enabledPlugins) ? plugins.enabledPlugins : {};
        return {
            enabledPlugins: Object.fromEntries(Object.entries(enabledPlugins).filter((entry): entry is [
                string,
                boolean
            ] => typeof entry[1] === "boolean")),
            suppressedBuiltins: Array.isArray(plugins.suppressedBuiltins)
                ? plugins.suppressedBuiltins.filter((id): id is string => typeof id === "string")
                : [],
        };
    }
    catch {
        return { enabledPlugins: {}, suppressedBuiltins: [] };
    }
}
async function readEnabledPluginRecords(pluginStorageRoot: string, config: PluginConfigSummary): Promise<InstalledPluginRecord[]> {
    const installed = await readInstalledPluginRecords(pluginStorageRoot);
    const records = installed.filter((record) => config.enabledPlugins[record.id] === true &&
        !(record.id.endsWith(`@${LCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID}`) &&
            config.suppressedBuiltins.includes(record.id)));
    const seenIds = new Set(installed.map((record) => record.id));
    for (const cacheRoot of await scanOfficialPluginCacheRoots(pluginStorageRoot)) {
        const id = `${cacheRoot.name}@${LCODE_OFFICIAL_PLUGIN_MARKETPLACE_ID}`;
        if (seenIds.has(id) || config.suppressedBuiltins.includes(id))
            continue;
        const enabled = config.enabledPlugins[id] ?? DEFAULT_ENABLED_OFFICIAL_PLUGIN_IDS.has(id);
        if (!enabled)
            continue;
        for (const versionRoot of cacheRoot.versionRoots) {
            const manifest = await readPluginManifest(versionRoot);
            if (manifest?.name !== cacheRoot.name)
                continue;
            records.push({ id, installPath: versionRoot, name: cacheRoot.name, scope: "user" });
            seenIds.add(id);
            break;
        }
    }
    return records;
}
async function readInstalledPluginRecords(pluginStorageRoot: string): Promise<InstalledPluginRecord[]> {
    try {
        const raw = await readFile(join(pluginStorageRoot, "installed_plugins.json"), "utf-8");
        const parsed = JSON.parse(raw) as InstalledPluginsStateFile;
        if (!Array.isArray(parsed.plugins))
            return [];
        return parsed.plugins.filter(isInstalledPluginRecord);
    }
    catch {
        return [];
    }
}
function isInstalledPluginRecord(value: unknown): value is InstalledPluginRecord {
    return (isRecord(value) &&
        typeof value.id === "string" &&
        typeof value.installPath === "string" &&
        typeof value.name === "string");
}
async function collectPluginAgentMarkdownPaths(rootPath: string): Promise<string[]> {
    const manifest = await readPluginManifest(rootPath);
    const roots = collectPluginAgentRoots(rootPath, manifest?.agents);
    const paths = await Promise.all(roots.map((root) => collectAgentMarkdownPaths(root)));
    return paths.flat().sort((left, right) => left.localeCompare(right));
}
async function readPluginManifest(rootPath: string): Promise<Record<string, unknown> | null> {
    for (const relativePath of PLUGIN_MANIFEST_PATHS) {
        try {
            const raw = await readFile(join(rootPath, relativePath), "utf-8");
            const parsed = JSON.parse(raw) as unknown;
            if (isRecord(parsed))
                return parsed;
        }
        catch {
        }
    }
    return null;
}
function collectPluginAgentRoots(rootPath: string, manifestAgents: unknown): string[] {
    const roots: string[] = [];
    const seen = new Set<string>();
    const root = resolve(rootPath);
    const add = (relativePath: string) => {
        const resolved = resolve(root, relativePath.replace(/^\.\//u, ""));
        const relativeToRoot = relative(root, resolved);
        if (relativeToRoot.startsWith("..") || isAbsolute(relativeToRoot))
            return;
        if (!seen.has(resolved)) {
            seen.add(resolved);
            roots.push(resolved);
        }
    };
    add("agents");
    if (typeof manifestAgents === "string")
        add(manifestAgents);
    if (Array.isArray(manifestAgents)) {
        for (const value of manifestAgents) {
            if (typeof value === "string")
                add(value);
        }
    }
    return roots;
}
function applyPluginAgentOverrides(agent: AgentSummary, state: AgentsStateFile): AgentSummary {
    const override = state.pluginAgentModelSelectionOverrides[agent.id];
    return {
        ...agent,
        defaultModelSelection: agent.modelSelection,
        ...(override ? { modelSelection: override, modelSelectionOverride: override } : {}),
    };
}
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function normalizeBuiltInSelectionOverrides(structured: unknown): BuiltInSubagentModelSelectionOverrides {
    const result: BuiltInSubagentModelSelectionOverrides = {};
    const structuredRecord = isRecord(structured) ? structured : {};
    const generalPurpose = modelSelectionSchema.safeParse(structuredRecord["general-purpose"]).data;
    const explore = modelSelectionSchema.safeParse(structuredRecord.Explore).data;
    if (generalPurpose)
        result["general-purpose"] = generalPurpose;
    if (explore)
        result.Explore = explore;
    return result;
}
export function createSubagentsService(options?: SubagentsServiceOptions): ISubagentsService & { prepareRuntimeState(): Promise<void>; } {
    let writeQueue = Promise.resolve();
    const storageOptions: SubagentsServiceOptions = { homeDir: options?.homeDir, };
    return {
        async prepareRuntimeState() {
            const markdownMigration = await migrateUserSubagentMarkdown(await resolveUserSubagentRoot(storageOptions));
            for (const failure of markdownMigration.failures)
                subagentLogger.warn(undefined, "\u7528\u6237 Subagent Markdown \u8FC1\u79FB\u5931\u8D25\uFF0C\u4FDD\u7559\u539F\u6587\u4EF6", failure);
            const runImport = async () => migrateSubagentStateFile(await resolveSubagentStateFile(storageOptions));
            const queued = writeQueue.then(runImport, runImport);
            writeQueue = queued.catch(() => { });
            await queued;
        },
        async list(params: {
            workspacePath: string;
            workspaceIdentity?: string;
            provider?: LCodeProvider;
            mode?: SubagentsListMode;
        }): Promise<AgentsListResult> {
            const capability = resolveCapabilities(options);
            const mode = params.mode ?? "allRuntimeScopes";
            const diagnostics: AgentDiagnostic[] = [];
            if (capability.userScopeAvailable) {
                const migration = await migrateUserSubagentMarkdown(await resolveUserSubagentRoot(storageOptions));
                for (const failure of migration.failures)
                    diagnostics.push({
                        code: "agent_read_failed",
                        message: "Subagent Markdown migration failed; original file preserved",
                        path: failure.path,
                    });
            }
            const state = await readAgentStateFile(storageOptions);
            const builtInAgents = createBuiltInAgents(state.builtInModelSelectionOverrides);
            const fileAgents = await discoverFileAgents({
                diagnostics,
                includeUserAgents: capability.userScopeAvailable,
                includeWorkspaceAgents: mode === "allRuntimeScopes",
                storageOptions,
                workspacePath: params.workspacePath,
            });
            const sortedUserAgents = fileAgents
                .filter((agent) => agent.scope === "user")
                .sort((left, right) => left.name.localeCompare(right.name));
            const sortedWorkspaceAgents = fileAgents
                .filter((agent) => agent.scope === "workspace")
                .sort((left, right) => left.name.localeCompare(right.name));
            const pluginAgentDiscovery = await discoverPluginAgents({
                diagnostics,
                state,
                reservedNames: [
                    ...builtInAgents.map((agent) => agent.name),
                    ...sortedUserAgents.map((agent) => agent.name),
                    ...sortedWorkspaceAgents.map((agent) => agent.name),
                ],
                storageOptions,
            });
            const discoveredAgents = mode === "settingsUserOnly"
                ? [...builtInAgents, ...sortedUserAgents]
                : applyRuntimePrecedence([
                    ...builtInAgents,
                    ...sortedUserAgents,
                    ...sortedWorkspaceAgents,
                    ...pluginAgentDiscovery.runtimeAgents,
                ]);
            const agents = attachEnabledState(discoveredAgents, state);
            return {
                agents,
                userAgents: agents.filter((agent) => agent.source === "user"),
                pluginAgents: attachEnabledState(pluginAgentDiscovery.profiles, state),
                capability,
                diagnostics,
            };
        },
        async setEnabled(params: { agentId: string; enabled: boolean; }): Promise<void> {
            const runUpdate = async () => {
                const state = await readAgentStateFile(storageOptions);
                const previous = new Set(state.disabledAgentIds);
                if (params.enabled) {
                    previous.delete(params.agentId);
                }
                else {
                    previous.add(params.agentId);
                }
                state.disabledAgentIds = [...previous].sort();
                await writeAgentStateFile(state, storageOptions);
            };
            const queued = writeQueue.then(runUpdate, runUpdate);
            writeQueue = queued.catch(() => { });
            await queued;
        },
        async setBuiltInModelOverride(params: BuiltInSubagentModelOverrideParams): Promise<void> {
            const runUpdate = async () => {
                const state = await readAgentStateFile(storageOptions);
                const builtInModelSelectionOverrides = { ...state.builtInModelSelectionOverrides, };
                const modelSelection = normalizeSubagentModelSelection(params.modelSelection);
                if (modelSelection) {
                    builtInModelSelectionOverrides[params.agentName] = modelSelection;
                }
                else {
                    delete builtInModelSelectionOverrides[params.agentName];
                }
                await writeAgentStateFile({ ...state, builtInModelSelectionOverrides, }, storageOptions);
            };
            const queued = writeQueue.then(runUpdate, runUpdate);
            writeQueue = queued.catch(() => { });
            await queued;
        },
        async setPluginAgentModelOverride(params: PluginSubagentModelOverrideParams): Promise<void> {
            if (!params.agentId.startsWith("plugin:") || params.agentId.trim() !== params.agentId)
                throw new Error("\u65E0\u6548\u63D2\u4EF6 Subagent \u8EAB\u4EFD");
            const runUpdate = async () => {
                const state = await readAgentStateFile(storageOptions);
                const overrides = { ...state.pluginAgentModelSelectionOverrides };
                const selection = normalizeSubagentModelSelection(params.modelSelection);
                if (selection)
                    overrides[params.agentId] = selection;
                else
                    delete overrides[params.agentId];
                await writeAgentStateFile({ ...state, pluginAgentModelSelectionOverrides: overrides }, storageOptions);
            };
            const queued = writeQueue.then(runUpdate, runUpdate);
            writeQueue = queued.catch(() => { });
            await queued;
        },
        async getPrimaryUserAgentsDirectory(_params: { provider: LCodeProvider; }): Promise<{ path: string; }> {
            const path = await resolveUserSubagentRoot(storageOptions);
            await mkdir(path, { recursive: true });
            return { path };
        },
        async createAgent(params: AgentCreateParams): Promise<{ agent: AgentSummary; }> {
            validateUserAgentConfig(params.config);
            assertNotBuiltInName(params.config.name);
            const scope = params.scope ?? "user";
            const agentDir = scope === "workspace"
                ? resolveWorkspaceSubagentRoot(requireWorkspacePath(params.workspacePath))
                : await resolveUserSubagentRoot(storageOptions);
            const filePath = join(agentDir, `${params.config.name.trim().toLowerCase()}.md`);
            await mkdir(agentDir, { recursive: true });
            if (await exists(filePath)) {
                throw new Error(`Agent file "${basename(filePath)}" already exists`);
            }
            const content = serializeSubagentMarkdown(normalizeConfig(params.config));
            const agent = parseSavedAgent(content, filePath, scope, params.workspacePath);
            await writeFile(filePath, content, { encoding: "utf-8", flag: "wx" });
            return { agent };
        },
        async updateAgent(params: AgentUpdateParams): Promise<{ agent: AgentSummary; }> {
            validateUserAgentConfig(params.config);
            assertNotBuiltInName(params.config.name);
            const scope = params.scope ?? "user";
            const agentDir = scope === "workspace"
                ? resolveWorkspaceSubagentRoot(requireWorkspacePath(params.workspacePath))
                : await resolveUserSubagentRoot(storageOptions);
            const filePath = join(agentDir, `${params.config.name.trim().toLowerCase()}.md`);
            await mkdir(agentDir, { recursive: true });
            if (params.oldFilePath && params.oldFilePath !== filePath && (await exists(filePath))) {
                throw new Error(`Agent file "${basename(filePath)}" already exists`);
            }
            const content = serializeSubagentMarkdown(normalizeConfig(params.config));
            const agent = parseSavedAgent(content, filePath, scope, params.workspacePath);
            await writeFile(filePath, content, "utf-8");
            await migrateDisabledAgentId(params.agentId, agent.id, storageOptions);
            if (params.oldFilePath && params.oldFilePath !== filePath) {
                await rm(params.oldFilePath, { force: true });
            }
            return { agent };
        },
        async deleteAgent(params: AgentDeleteParams): Promise<void> {
            await rm(params.filePath, { force: true });
            const state = await readAgentStateFile(storageOptions);
            const disabledSet = new Set(state.disabledAgentIds);
            disabledSet.delete(params.agentId);
            state.disabledAgentIds = [...disabledSet].sort();
            await writeAgentStateFile(state, storageOptions);
        },
    };
}
function validateUserAgentConfig(config: SubAgentConfig): void {
    const trimmedName = config.name.trim();
    const nameRegex = /^[a-zA-Z0-9-]+$/;
    const minNameLength = 3;
    const maxNameLength = 50;
    if (trimmedName.length < minNameLength || trimmedName.length > maxNameLength) {
        throw new Error(`Name must be between ${minNameLength} and ${maxNameLength} characters`);
    }
    if (!nameRegex.test(trimmedName)) {
        throw new Error("Name can only contain letters, numbers, and hyphens");
    }
    if (config.description.trim().length === 0) {
        throw new Error("Description is required");
    }
    if (config.systemPrompt.trim().length === 0) {
        throw new Error("System prompt is required");
    }
}
function assertNotBuiltInName(name: string): void {
    if (BUILT_IN_AGENT_NAMES.has(name.trim())) {
        throw new Error(`Agent name "${name.trim()}" is reserved by a built-in agent`);
    }
}
async function migrateDisabledAgentId(previousAgentId: string, nextAgentId: string, options?: SubagentStorageOptions): Promise<void> {
    if (previousAgentId === nextAgentId) {
        return;
    }
    const state = await readAgentStateFile(options);
    const disabledSet = new Set(state.disabledAgentIds);
    if (!disabledSet.has(previousAgentId)) {
        return;
    }
    disabledSet.delete(previousAgentId);
    disabledSet.add(nextAgentId);
    await writeAgentStateFile({ ...state, disabledAgentIds: [...disabledSet].sort(), }, options);
}
function normalizeConfig(config: SubAgentConfig): SubAgentConfig {
    return {
        ...config,
        name: config.name.trim(),
        description: config.description.trim(),
        systemPrompt: config.systemPrompt.trim(),
        modelSelection: normalizeSubagentModelSelection(config.modelSelection),
    };
}
function requireWorkspacePath(workspacePath: string | undefined): string {
    const value = workspacePath?.trim();
    if (!value)
        throw new Error("Workspace path is required for workspace subagents");
    return value;
}
function parseSavedAgent(content: string, path: string, scope: "user" | "workspace", workspacePath?: string): AgentSummary {
    const parsed = parseSubagentMarkdown({ content, path, scope, });
    if (parsed.diagnostic || !parsed.agent) {
        throw new Error(parsed.diagnostic?.message ?? `Failed to parse saved agent: ${path}`);
    }
    return { ...parsed.agent, projectPath: scope === "workspace" ? workspacePath : undefined, };
}
