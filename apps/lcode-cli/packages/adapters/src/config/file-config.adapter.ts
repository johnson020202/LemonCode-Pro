import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import type { RuntimeConfigPatch, UiLocale } from "@lcode/contracts";
import { z } from "zod";
import { canonicalizePluginId, parseConfigFileToRuntimePatchWithDiagnostics, pluginIdAliases, type ConfigDiagnostic } from "./schema.js";
import { isRecord, migratePluginConfigInFile, patchPluginEnabled, patchPluginOptions, patchPluginRemoved, patchUiLocale } from "./file-config-patches.js";
interface FileConfigOptions { baseDir?: string; configFileName?: string; }
export interface LoadedConfig { config: RuntimeConfigPatch; diagnostics: ConfigDiagnostic[]; path: string; loaded: boolean; }
export interface UiLocalePatchResult { locale: UiLocale; path: string; }
export interface PluginEnabledPatchResult { enabled: boolean; path: string; pluginId: string; }
export interface PluginOptionsPatchResult {
    clearedOptionKeys: string[];
    options: Record<string, string | number | boolean>;
    path: string;
    pluginId: string;
}
export interface PluginRemovePatchResult { path: string; pluginId: string; removedEnabled: boolean; removedOptions: boolean; }
const DEFAULT_CONFIG_FILE = "config.json";
const DEFAULT_BASE_DIR = "~/.lcode/cli";
export function resolvePath(path: string): string {
    if (path.startsWith("~/")) {
        return join(homedir(), path.slice(2));
    }
    return resolve(path);
}
export function loadFileConfig(filePath?: string, options: FileConfigOptions = {}): LoadedConfig {
    const resolvedPath = filePath
        ? resolvePath(filePath)
        : join(resolvePath(options.baseDir ?? DEFAULT_BASE_DIR), options.configFileName ?? DEFAULT_CONFIG_FILE);
    if (!existsSync(resolvedPath)) {
        return { config: {}, diagnostics: [], path: resolvedPath, loaded: false, };
    }
    try {
        const content = readFileSync(resolvedPath, "utf-8");
        const parsed = JSON.parse(content);
        const migrated = migratePluginConfigInFile(parsed);
        if (migrated) {
            persistPluginConfigMigration(resolvedPath, migrated);
        }
        const result = parseConfigFileToRuntimePatchWithDiagnostics(parsed);
        return {
            config: result.config,
            diagnostics: attachDiagnosticFilePath(result.diagnostics, resolvedPath),
            path: resolvedPath,
            loaded: true,
        };
    }
    catch (error) {
        return {
            config: {},
            diagnostics: [createConfigFileInvalidDiagnostic(error, resolvedPath)],
            path: resolvedPath,
            loaded: false,
        };
    }
}
function persistPluginConfigMigration(filePath: string, value: Record<string, unknown>): void {
    const tempPath = `${filePath}.migrate.${process.pid}.${Date.now()}.tmp`;
    try {
        writeFileSync(tempPath, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf-8", mode: 384, });
        renameSync(tempPath, filePath);
    }
    catch {
        try {
            unlinkSync(tempPath);
        }
        catch {
        }
    }
}
function createConfigFileInvalidDiagnostic(error: unknown, filePath: string): ConfigDiagnostic {
    return {
        code: "config_file_invalid",
        filePath,
        message: error instanceof z.ZodError
            ? formatZodError(error)
            : error instanceof Error
                ? error.message
                : "Unable to parse config file.",
        severity: "error",
    };
}
function attachDiagnosticFilePath(diagnostics: ConfigDiagnostic[], filePath: string): ConfigDiagnostic[] {
    return diagnostics.map((diagnostic) => ({ ...diagnostic, filePath: diagnostic.filePath ?? filePath, }));
}
function formatZodError(error: z.ZodError): string {
    return error.issues
        .map((issue) => {
        const path = issue.path.length > 0 ? issue.path.join(".") : "<config>";
        return `${path}: ${issue.message}`;
    })
        .join("; ");
}
export async function updateUiLocaleInFileConfig(filePath: string, locale: UiLocale): Promise<UiLocalePatchResult> {
    const resolvedPath = resolvePath(filePath);
    const parsed = await readJsonConfigFileOrEmpty(resolvedPath);
    const next = patchUiLocale(parsed, locale);
    await atomicWriteJson(resolvedPath, next);
    return { locale, path: resolvedPath, };
}
export async function updatePluginEnabledInFileConfig(filePath: string, pluginId: string, enabled: boolean): Promise<PluginEnabledPatchResult> {
    const resolvedPath = resolvePath(filePath);
    const parsed = await readJsonConfigFileOrEmpty(resolvedPath);
    const next = patchPluginEnabled(parsed, pluginId, enabled);
    await atomicWriteJson(resolvedPath, next);
    return { enabled, path: resolvedPath, pluginId, };
}
export async function enablePluginsByDefaultInFileConfig(filePath: string, pluginIds: readonly string[]): Promise<{ enabledIds: string[]; path: string; }> {
    const resolvedPath = resolvePath(filePath);
    if (pluginIds.length === 0) {
        return { enabledIds: [], path: resolvedPath };
    }
    const parsed = await readJsonConfigFileOrEmpty(resolvedPath);
    const plugins = isRecord(parsed.plugins) ? parsed.plugins : {};
    const enabledPlugins = isRecord(plugins.enabledPlugins) ? plugins.enabledPlugins : {};
    const enabledIds = pluginIds.filter((id) => !Object.prototype.hasOwnProperty.call(enabledPlugins, id));
    if (enabledIds.length === 0) {
        return { enabledIds: [], path: resolvedPath };
    }
    const next = {
        ...parsed,
        plugins: {
            ...plugins,
            enabledPlugins: { ...enabledPlugins, ...Object.fromEntries(enabledIds.map((id) => [id, true])), },
        },
    };
    await atomicWriteJson(resolvedPath, next);
    return { enabledIds, path: resolvedPath };
}
export async function updatePluginOptionsInFileConfig(filePath: string, pluginId: string, options: Record<string, string | number | boolean>, clearOptionKeys: string[] = []): Promise<PluginOptionsPatchResult> {
    const resolvedPath = resolvePath(filePath);
    const parsed = await readJsonConfigFileOrEmpty(resolvedPath);
    const next = patchPluginOptions(parsed, pluginId, options, clearOptionKeys);
    await atomicWriteJson(resolvedPath, next);
    return { clearedOptionKeys: clearOptionKeys, options, path: resolvedPath, pluginId, };
}
export async function removePluginFromFileConfig(filePath: string, pluginId: string): Promise<PluginRemovePatchResult> {
    const resolvedPath = resolvePath(filePath);
    const parsed = await readJsonConfigFileOrEmpty(resolvedPath);
    const { next, removedEnabled, removedOptions } = patchPluginRemoved(parsed, pluginId);
    if (removedEnabled || removedOptions) {
        await atomicWriteJson(resolvedPath, next);
    }
    return { path: resolvedPath, pluginId, removedEnabled, removedOptions, };
}
export async function removePluginEnabledFromFileConfig(filePath: string, pluginId: string): Promise<{ path: string; pluginId: string; removedEnabled: boolean; }> {
    const resolvedPath = resolvePath(filePath);
    const parsed = await readJsonConfigFileOrEmpty(resolvedPath);
    const plugins = isRecord(parsed.plugins) ? parsed.plugins : {};
    const enabledPlugins = isRecord(plugins.enabledPlugins) ? plugins.enabledPlugins : {};
    const aliases = pluginIdAliases(pluginId);
    const removedEnabled = aliases.some((id) => Object.prototype.hasOwnProperty.call(enabledPlugins, id));
    if (!removedEnabled) {
        return { path: resolvedPath, pluginId, removedEnabled: false };
    }
    const nextEnabled = { ...enabledPlugins };
    for (const id of aliases)
        delete nextEnabled[id];
    await atomicWriteJson(resolvedPath, { ...parsed, plugins: { ...plugins, enabledPlugins: nextEnabled, }, });
    return { path: resolvedPath, pluginId, removedEnabled: true };
}
export interface SuppressedBuiltinPatchResult { path: string; pluginId: string; suppressed: boolean; }
export async function addSuppressedBuiltinInFileConfig(filePath: string, pluginId: string): Promise<SuppressedBuiltinPatchResult> {
    const resolvedPath = resolvePath(filePath);
    const parsed = await readJsonConfigFileOrEmpty(resolvedPath);
    const plugins = isRecord(parsed.plugins) ? parsed.plugins : {};
    const canonicalPluginId = canonicalizePluginId(pluginId);
    const aliases = pluginIdAliases(canonicalPluginId);
    const current = Array.isArray(plugins.suppressedBuiltins)
        ? (plugins.suppressedBuiltins as unknown[]).filter((v): v is string => typeof v === "string")
        : [];
    const retained = current.filter((id) => !aliases.includes(id));
    if (retained.length === current.length && current.includes(canonicalPluginId)) {
        return { path: resolvedPath, pluginId, suppressed: true };
    }
    const next = { ...parsed, plugins: { ...plugins, suppressedBuiltins: [...retained, canonicalPluginId] }, };
    await atomicWriteJson(resolvedPath, next);
    return { path: resolvedPath, pluginId, suppressed: true };
}
export async function removeSuppressedBuiltinInFileConfig(filePath: string, pluginId: string): Promise<SuppressedBuiltinPatchResult> {
    const resolvedPath = resolvePath(filePath);
    const parsed = await readJsonConfigFileOrEmpty(resolvedPath);
    const plugins = isRecord(parsed.plugins) ? parsed.plugins : {};
    const aliases = pluginIdAliases(pluginId);
    const current = Array.isArray(plugins.suppressedBuiltins)
        ? (plugins.suppressedBuiltins as unknown[]).filter((v): v is string => typeof v === "string")
        : [];
    const nextSuppressedBuiltins = current.filter((id) => !aliases.includes(id));
    if (nextSuppressedBuiltins.length === current.length) {
        return { path: resolvedPath, pluginId, suppressed: false };
    }
    const next = { ...parsed, plugins: { ...plugins, suppressedBuiltins: nextSuppressedBuiltins }, };
    await atomicWriteJson(resolvedPath, next);
    return { path: resolvedPath, pluginId, suppressed: false };
}
export function getDefaultConfigPath(): string {
    return join(resolvePath(DEFAULT_BASE_DIR), DEFAULT_CONFIG_FILE);
}
export function hasDefaultConfigFile(): boolean {
    return existsSync(getDefaultConfigPath());
}
async function readJsonConfigFile(filePath: string): Promise<Record<string, unknown>> {
    let content: string;
    try {
        content = await readFile(filePath, "utf-8");
    }
    catch (error) {
        throw new Error(`Unable to read config file: ${filePath}`, { cause: error });
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(content);
    }
    catch (error) {
        throw new Error(`Unable to parse config file as JSON: ${filePath}`, { cause: error });
    }
    if (!isRecord(parsed)) {
        throw new Error(`Config file must contain a JSON object: ${filePath}`);
    }
    return parsed;
}
async function readJsonConfigFileOrEmpty(filePath: string): Promise<Record<string, unknown>> {
    try {
        return await readJsonConfigFile(filePath);
    }
    catch (error) {
        const cause = error instanceof Error ? error.cause : undefined;
        if (isNodeError(cause) && cause.code === "ENOENT") {
            return {};
        }
        throw error;
    }
}
async function atomicWriteJson(filePath: string, value: Record<string, unknown>): Promise<void> {
    const directory = dirname(filePath);
    await mkdir(directory, { recursive: true });
    const tempPath = join(directory, `.${basename(filePath)}.${process.pid}.${Date.now()}.${Math.random()
        .toString(16)
        .slice(2)}.tmp`);
    const content = `${JSON.stringify(value, null, 2)}\n`;
    try {
        await writeFile(tempPath, content, { mode: 384 });
        await rename(tempPath, filePath);
    }
    catch (error) {
        await unlink(tempPath).catch(() => undefined);
        throw new Error(`Unable to write config file: ${filePath}`, { cause: error });
    }
}
function isNodeError(value: unknown): value is NodeJS.ErrnoException {
    return value instanceof Error && "code" in value;
}
