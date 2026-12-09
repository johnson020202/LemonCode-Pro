import { lstatSync } from "node:fs";
import { cp } from "node:fs/promises";
import { createHash } from "node:crypto";
import { basename, join, win32 } from "node:path";
import { homedir } from "node:os";
import { DATA_BASE_DIR_FORBIDDEN_WINDOWS_INSTALL_DIR_ERROR_CODE } from "@lcode/shared";
let _dataBaseDir: string | null = null;
export const LCODE_WINDOWS_APP_INSTALL_DIR_ENV = "LCODE_WINDOWS_APP_INSTALL_DIR";
const envDataBaseDir = process.env.LCODE_DATA_BASE_DIR?.trim() || process.env.ZCODE_DATA_BASE_DIR?.trim() || null;
const defaultDataBaseDir = process.env.HOME?.trim() || homedir();
interface DataBaseDirTargetValidationOptions {
    platform?: NodeJS.Platform | string;
    env?: Record<string, string | undefined>;
    appInstallDir?: string | null;
}
type DataBaseDirTargetValidationResult = { ok: true; } | { ok: false; code: typeof DATA_BASE_DIR_FORBIDDEN_WINDOWS_INSTALL_DIR_ERROR_CODE; forbiddenDir: string; };
export function setDataBaseDir(dir: string | null): void {
    _dataBaseDir = dir?.trim() || null;
}
export function getDataBaseDir(): string {
    if (_dataBaseDir)
        return _dataBaseDir;
    if (envDataBaseDir)
        return envDataBaseDir;
    return defaultDataBaseDir;
}
export function getLCodeDataRootDir(): string {
    return join(getDataBaseDir(), ".lcode");
}
export function getConversationWorkspaceDir(): string {
    return join(getLCodeDataRootDir(), "workspace", "default");
}
export function getAppConfigDir(): string {
    return join(getLCodeDataRootDir(), "v2");
}
function readEnvValue(env: Record<string, string | undefined>, key: string): string | undefined {
    const direct = env[key]?.trim();
    if (direct) {
        return direct;
    }
    const lowerKey = key.toLowerCase();
    for (const [candidateKey, value] of Object.entries(env)) {
        if (candidateKey.toLowerCase() !== lowerKey) {
            continue;
        }
        const trimmed = value?.trim();
        if (trimmed) {
            return trimmed;
        }
    }
    return undefined;
}
function normalizeWindowsComparablePath(pathValue: string): string | null {
    const trimmed = pathValue.trim();
    if (!trimmed) {
        return null;
    }
    const normalized = win32.normalize(trimmed).replace(/[\\/]+$/, "");
    if (!normalized) {
        return null;
    }
    return win32
        .resolve(normalized)
        .replace(/[\\/]+$/, "")
        .toLowerCase();
}
function isWindowsPathEqualOrInside(pathValue: string, rootValue: string): boolean {
    const normalizedPath = normalizeWindowsComparablePath(pathValue);
    const normalizedRoot = normalizeWindowsComparablePath(rootValue);
    if (!normalizedPath || !normalizedRoot) {
        return false;
    }
    return normalizedPath === normalizedRoot || normalizedPath.startsWith(`${normalizedRoot}\\`);
}
function collectWindowsForbiddenAppInstallDirs(options: Required<Pick<DataBaseDirTargetValidationOptions, "env">> & Pick<DataBaseDirTargetValidationOptions, "appInstallDir">): string[] {
    const env = options.env;
    const programFiles = readEnvValue(env, "ProgramFiles");
    const programFilesX86 = readEnvValue(env, "ProgramFiles(x86)");
    const programW6432 = readEnvValue(env, "ProgramW6432");
    const localAppData = readEnvValue(env, "LOCALAPPDATA");
    const candidates = [
        options.appInstallDir,
        readEnvValue(env, LCODE_WINDOWS_APP_INSTALL_DIR_ENV),
        programFiles ? win32.join(programFiles, "LCode") : null,
        programFilesX86 ? win32.join(programFilesX86, "LCode") : null,
        programW6432 ? win32.join(programW6432, "LCode") : null,
        localAppData ? win32.join(localAppData, "Programs", "LCode") : null,
    ];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const candidate of candidates) {
        const normalized = typeof candidate === "string" ? normalizeWindowsComparablePath(candidate) : null;
        if (!candidate || !normalized || seen.has(normalized)) {
            continue;
        }
        seen.add(normalized);
        result.push(candidate);
    }
    return result;
}
export function validateDataBaseDirTarget(targetBaseDir: string, options: DataBaseDirTargetValidationOptions = {}): DataBaseDirTargetValidationResult {
    if ((options.platform ?? process.platform) !== "win32") {
        return { ok: true };
    }
    for (const forbiddenDir of collectWindowsForbiddenAppInstallDirs({ env: options.env ?? process.env, appInstallDir: options.appInstallDir ?? null, })) {
        if (isWindowsPathEqualOrInside(targetBaseDir, forbiddenDir)) {
            return { ok: false, code: DATA_BASE_DIR_FORBIDDEN_WINDOWS_INSTALL_DIR_ERROR_CODE, forbiddenDir, };
        }
    }
    return { ok: true };
}
export function getExportLogStageDir(): string {
    return join(getLCodeDataRootDir(), "export-log-stage");
}
export function getExportLogDir(): string {
    return join(getLCodeDataRootDir(), "export-log");
}
export function getFeedbackRootDir(): string {
    return join(getLCodeDataRootDir(), "feedback");
}
export function getFeedbackAttachmentDir(): string {
    return join(getFeedbackRootDir(), "attachments");
}
export function getFeedbackLogArchiveDir(): string {
    return join(getFeedbackRootDir(), "logs");
}
export function getGitCheckpointIndexRootDir(): string {
    return join(getLCodeDataRootDir(), "git-checkpoint-index");
}
export function getTasksIndexDatabasePath(): string {
    return join(getAppConfigDir(), "tasks-index.sqlite");
}
function getWorkspaceKey(workspacePath: string, workspaceIdentity?: string): string {
    return workspaceIdentity?.trim() || workspacePath;
}
export function getWorkspaceHash(workspacePath: string, workspaceIdentity?: string): string {
    return createHash("sha256")
        .update(getWorkspaceKey(workspacePath, workspaceIdentity))
        .digest("hex")
        .slice(0, 12);
}
function getTaskSessionDir(workspacePath: string, workspaceIdentity?: string): string {
    return join(getAppConfigDir(), "sessions", getWorkspaceHash(workspacePath, workspaceIdentity));
}
export function getLegacyTaskSessionSnapshotPath(workspacePath: string, taskId: string, workspaceIdentity?: string): string {
    return join(getTaskSessionDir(workspacePath, workspaceIdentity), `${taskId}.json`);
}
export function getLegacyDeletedTaskSessionSnapshotPath(workspacePath: string, taskId: string, workspaceIdentity?: string): string {
    return join(getTaskSessionDir(workspacePath, workspaceIdentity), `${taskId}.deleted.json`);
}
export async function copyDataDirectory(oldBaseDir: string, newBaseDir: string): Promise<void> {
    const oldDir = join(oldBaseDir, ".lcode", "v2");
    const newDir = join(newBaseDir, ".lcode", "v2");
    await cp(oldDir, newDir, {
        recursive: true,
        force: false,
        filter: (source) => {
            const sourceName = basename(source);
            if (sourceName === "setting.json" || sourceName.startsWith("setting.json.")) {
                return false;
            }
            try {
                if (lstatSync(source).isSymbolicLink())
                    return false;
            }
            catch {
            }
            return true;
        },
    });
}
