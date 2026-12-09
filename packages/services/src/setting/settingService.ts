import { access, readFile, mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { withFileLock } from "@lcode/shared/node";
import type { AppSettings, ProviderFamilyDomain, ProviderFamilyConnectionSelectionSettings } from "@lcode/shared";
import { appSettingsPatchSchema, appSettingsSchema, formatLogPrefix, formatZodError } from "@lcode/shared";
import type { ISettingService } from "./setting.js";
import { normalizeSettingsPatch } from "#src/setting/normalizeSettingsPatch.js";
import { copyDataDirectory, getDataBaseDir, validateDataBaseDirTarget } from "../paths.js";
import { isEffectiveDevelopmentNodeEnv } from "../runtime-tools/nodeEnv.js";
import { maybeThrowInjectedFsFault } from "../fs/fsFaultInjection.js";
import { atomicWriteText } from "../fs/atomicFileUtils.js";
import { withSettingsWriteQueueTimeout } from "./settingsWriteQueue.js";
import { migrateLegacyAccountConnectionSettings, needsLegacyAccountConnectionMigration, readLegacyAccountConnectionSettingsFile, readIncompleteLegacyTeamConnections, retainLegacyAccountConnectionFields, type LegacyTeamConnection } from "#src/setting/legacyAccountConnectionSettings.js";
const MAX_RECENT_PROJECTS = 10;
const DEFAULT_PROJECT_NAME = "LCodeProject";
const SETTINGS_PARSE_RETRY_DELAY_MS = 300;
const SETTINGS_PARSE_RETRY_COUNT = 3;
const log = (...args: unknown[]) => console.log(formatLogPrefix("settingService", process.pid), ...args);
const debugLog = (...args: unknown[]) => {
    if (!isEffectiveDevelopmentNodeEnv()) {
        return;
    }
    console.debug(formatLogPrefix("settingService", process.pid), ...args);
};
function resolveUserHomeDir() {
    const envHome = process.env.LCODE_DESKTOP_HOME_DIR?.trim() ||
        process.env.HOME?.trim() ||
        process.env.USERPROFILE?.trim();
    return envHome && envHome.length > 0 ? envHome : homedir();
}
function getSettingsDir() {
    return join(resolveUserHomeDir(), ".lcode", "v2");
}
function getSettingsFile() {
    return join(getSettingsDir(), "setting.json");
}
function defaultSettings(): AppSettings {
    return appSettingsSchema.parse({});
}
function buildCorruptSettingsBackupPath(settingsFile: string): string {
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    return `${settingsFile}.corrupt-${timestamp}`;
}
async function quarantineCorruptSettingsFile(settingsFile: string, error: unknown): Promise<void> {
    const backupPath = buildCorruptSettingsBackupPath(settingsFile);
    try {
        maybeThrowInjectedFsFault({ operation: "rename", path: settingsFile });
        await rename(settingsFile, backupPath);
        log("invalid settings json backed up:", backupPath, "error:", error);
    }
    catch (renameError) {
        if (renameError &&
            typeof renameError === "object" &&
            "code" in renameError &&
            (renameError as { code?: string; }).code === "ENOENT") {
            log("invalid settings json already quarantined by another reader, returning defaults");
            return;
        }
        log("invalid settings json backup failed, returning defaults. error:", renameError);
    }
}
function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
function shouldPersistSettingsMigrations(rawValue: unknown): boolean {
    if (!rawValue || typeof rawValue !== "object" || Array.isArray(rawValue))
        return false;
    const raw = rawValue as Record<string, unknown>;
    return ((needsLegacyAccountConnectionMigration(rawValue) &&
        readIncompleteLegacyTeamConnections(rawValue).length === 0) ||
        raw.closeToTrayOnWindowsMigrationInitialized !== true ||
        raw.messageStreamShowReasoningMigrationInitialized !== true);
}
interface ReadSettingsResult { settings: AppSettings; needsMigrationPersist: boolean; }
async function readSettingsWithMeta(): Promise<ReadSettingsResult> {
    const settingsFile = getSettingsFile();
    try {
        debugLog("reading settings from:", settingsFile);
        const raw = await readFile(settingsFile, "utf-8");
        let rawValue: unknown;
        try {
            rawValue = JSON.parse(raw);
        }
        catch (parseError) {
            let lastParseError: unknown = parseError;
            for (let retryAttempt = 1; retryAttempt <= SETTINGS_PARSE_RETRY_COUNT; retryAttempt += 1) {
                await delay(SETTINGS_PARSE_RETRY_DELAY_MS);
                try {
                    rawValue = JSON.parse(await readFile(settingsFile, "utf-8"));
                    break;
                }
                catch (retryParseError) {
                    lastParseError = retryParseError;
                }
            }
            if (rawValue === undefined) {
                await quarantineCorruptSettingsFile(settingsFile, lastParseError);
                return { settings: defaultSettings(), needsMigrationPersist: false, };
            }
        }
        const result = appSettingsSchema.safeParse(migrateLegacyAccountConnectionSettings(rawValue));
        if (!result.success) {
            log("read failed schema validation, returning defaults. error:", formatZodError(result.error));
            return { settings: defaultSettings(), needsMigrationPersist: false, };
        }
        debugLog("read result:", JSON.stringify(result.data));
        return { settings: result.data, needsMigrationPersist: shouldPersistSettingsMigrations(rawValue), };
    }
    catch (err) {
        if (err &&
            typeof err === "object" &&
            "code" in err &&
            (err as { code?: string; }).code === "ENOENT") {
            debugLog("settings file missing, using defaults");
            return { settings: defaultSettings(), needsMigrationPersist: false, };
        }
        log("read failed, returning defaults. error:", err);
        return { settings: defaultSettings(), needsMigrationPersist: false, };
    }
}
async function readSettings(): Promise<AppSettings> {
    return (await readSettingsWithMeta()).settings;
}
async function writeSettings(settings: AppSettings, shouldCommit: () => boolean = () => true, runExclusiveCommit: (commit: () => Promise<void>) => Promise<void> = (commit) => commit(), enterCommitPhase: () => void = () => undefined, commitAccountSelection = false): Promise<void> {
    const settingsDir = getSettingsDir();
    const settingsFile = getSettingsFile();
    log("writing settings to:", settingsFile, JSON.stringify(settings));
    maybeThrowInjectedFsFault({ operation: "mkdir", path: settingsDir });
    await mkdir(settingsDir, { recursive: true });
    if (!shouldCommit())
        return;
    maybeThrowInjectedFsFault({ operation: "writeFile", path: settingsFile });
    const raw = await readLegacyAccountConnectionSettingsFile(settingsFile);
    const rollbackFields = retainLegacyAccountConnectionFields(raw);
    const persisted = { ...rollbackFields, ...settings };
    if (!commitAccountSelection && readIncompleteLegacyTeamConnections(raw).length > 0) {
        delete persisted.providerFamilyConnectionSelections;
    }
    await atomicWriteText(settingsFile, JSON.stringify(persisted, null, 2), {
        beforeRename: () => {
            if (!shouldCommit()) {
                throw new Error("stale settings write skipped before atomic rename");
            }
            enterCommitPhase();
        },
        runRename: (renameFile) => runExclusiveCommit(async () => {
            if (!shouldCommit())
                throw new Error("stale settings write skipped before atomic rename");
            await renameFile();
        }),
    });
    log("write done");
}
export function createSettingService(): ISettingService {
    return createSettingServiceWithMigrations().service;
}
export function createSettingServiceWithMigrations(): {
    service: ISettingService;
    prepareLegacyAccountConnections: (resolveOrganization: (connection: LegacyTeamConnection) => Promise<string | null>) => Promise<readonly ProviderFamilyDomain[]>;
} {
    let updateQueue = Promise.resolve();
    let commitQueue = Promise.resolve();
    let writeQueueGeneration = 0;
    const runSettingsCommit = async (commit: () => Promise<void>) => {
        const queued = commitQueue.then(commit, commit);
        commitQueue = queued.catch(() => { });
        await queued;
    };
    const enqueueSettingsWrite = async (runUpdate: (shouldCommit: () => boolean, enterCommitPhase: () => void) => Promise<void>) => {
        const runCurrentUpdate = () => {
            const currentGeneration = ++writeQueueGeneration;
            const shouldCommit = () => currentGeneration === writeQueueGeneration;
            return withFileLock(`${getSettingsFile()}.lock`, () => withSettingsWriteQueueTimeout((enterCommitPhase) => runUpdate(shouldCommit, enterCommitPhase), () => {
                if (writeQueueGeneration === currentGeneration) {
                    writeQueueGeneration += 1;
                }
            }));
        };
        const queued = updateQueue.then(() => runCurrentUpdate(), () => runCurrentUpdate());
        updateQueue = queued.catch(() => { });
        await queued;
    };
    const service: ISettingService = {
        async get(): Promise<AppSettings> {
            await updateQueue;
            const result = await readSettingsWithMeta();
            if (!result.needsMigrationPersist) {
                return result.settings;
            }
            await enqueueSettingsWrite(async (shouldCommit, enterCommitPhase) => {
                const latest = await readSettingsWithMeta();
                if (!latest.needsMigrationPersist) {
                    return;
                }
                await writeSettings(latest.settings, shouldCommit, runSettingsCommit, enterCommitPhase);
            });
            return readSettings();
        },
        async update(patch: Partial<AppSettings>, expectedAccountSettings): Promise<void> {
            const runUpdate = async (shouldCommit: () => boolean, enterCommitPhase: () => void) => {
                const validatedPatch = appSettingsPatchSchema.parse(normalizeSettingsPatch(patch));
                const current = await readSettings();
                if (expectedAccountSettings) {
                    const expected = appSettingsPatchSchema.parse(expectedAccountSettings);
                    if (current.providerFamilyDomain !== expected.providerFamilyDomain ||
                        JSON.stringify(current.providerFamilyConnectionSelections ?? {}) !==
                            JSON.stringify(expected.providerFamilyConnectionSelections ?? {})) {
                        throw new Error("Account connection settings changed");
                    }
                }
                const merged = appSettingsSchema.parse({
                    ...current,
                    ...validatedPatch,
                    projectExecutionPreferences: validatedPatch.projectExecutionPreferences
                        ? Object.fromEntries(Object.entries({
                            ...current.projectExecutionPreferences,
                            ...validatedPatch.projectExecutionPreferences,
                        }).map(([scope, preference]) => [ scope, { ...current.projectExecutionPreferences?.[scope], ...preference }, ]))
                        : current.projectExecutionPreferences,
                });
                if (merged.recentProjects) {
                    merged.recentProjects = [...new Set(merged.recentProjects)].slice(0, MAX_RECENT_PROJECTS);
                }
                await writeSettings(merged, shouldCommit, runSettingsCommit, enterCommitPhase, Object.hasOwn(patch, "providerFamilyConnectionSelections"));
            };
            await enqueueSettingsWrite(runUpdate);
        },
        async updateDataBaseDir(newDir: string | undefined): Promise<void> {
            const currentBaseDir = getDataBaseDir();
            const targetBaseDir = newDir?.trim() || homedir();
            const validation = validateDataBaseDirTarget(targetBaseDir);
            if (!validation.ok) {
                const error = new Error(`${validation.code}: ${validation.forbiddenDir}`);
                (error as Error & { code: string; }).code = validation.code;
                throw error;
            }
            if (currentBaseDir !== targetBaseDir) {
                log("copying data directory from", currentBaseDir, "to", targetBaseDir);
                await copyDataDirectory(currentBaseDir, targetBaseDir);
                log("data directory copy done");
            }
            await this.update({ dataBaseDir: newDir });
        },
        async ensureDefaultProject(userHomeDir: string): Promise<{ path: string; created: boolean; }> {
            const path = join(userHomeDir, DEFAULT_PROJECT_NAME);
            let existedBefore = true;
            try {
                await access(path).catch(() => {
                    existedBefore = false;
                });
                maybeThrowInjectedFsFault({ operation: "mkdir", path });
                await mkdir(path, { recursive: true });
            }
            catch (error) {
                log("ensureDefaultProject failed:", error);
                throw error;
            }
            return { path, created: !existedBefore };
        },
    };
    let inFlight: Promise<readonly ProviderFamilyDomain[]> | null = null;
    let migrationComplete = false;
    return {
        service,
        prepareLegacyAccountConnections(resolveOrganization) {
            if (migrationComplete)
                return Promise.resolve([]);
            if (inFlight)
                return inFlight;
            const run = async (): Promise<readonly ProviderFamilyDomain[]> => {
                await service.get();
                const original = await readLegacyAccountConnectionSettingsFile(getSettingsFile());
                const incomplete = readIncompleteLegacyTeamConnections(original);
                if (incomplete.length === 0)
                    return [];
                const resolved = await Promise.all(incomplete.map(async (connection) => ({ ...connection, organizationId: await resolveOrganization(connection).catch(() => null), })));
                await enqueueSettingsWrite(async (shouldCommit, enterCommitPhase) => {
                    const latest = await readLegacyAccountConnectionSettingsFile(getSettingsFile());
                    if (Object.hasOwn(latest, "providerFamilyConnectionSelections") ||
                        latest.providerFamilyDomain !== original.providerFamilyDomain ||
                        JSON.stringify(retainLegacyAccountConnectionFields(latest)) !==
                            JSON.stringify(retainLegacyAccountConnectionFields(original)))
                        return;
                    if (resolved.some((entry) => !entry.organizationId?.trim()))
                        return;
                    const migrated = appSettingsSchema.parse(migrateLegacyAccountConnectionSettings(latest));
                    const selections: ProviderFamilyConnectionSelectionSettings = { ...migrated.providerFamilyConnectionSelections, };
                    for (const { family, productId, projectId, organizationId } of resolved) {
                        selections[family] = {
                            kind: "team-coding-plan",
                            productId,
                            projectId,
                            organizationId: organizationId!.trim(),
                        };
                    }
                    await writeSettings({ ...migrated, providerFamilyConnectionSelections: selections }, shouldCommit, runSettingsCommit, enterCommitPhase, true);
                });
                return readIncompleteLegacyTeamConnections(await readLegacyAccountConnectionSettingsFile(getSettingsFile())).map((entry) => entry.family);
            };
            const pending = run();
            inFlight = pending;
            void pending.then((unresolved) => {
                migrationComplete = unresolved.length === 0;
                if (inFlight === pending)
                    inFlight = null;
            }, () => {
                if (inFlight === pending)
                    inFlight = null;
            });
            return pending;
        },
    };
}
