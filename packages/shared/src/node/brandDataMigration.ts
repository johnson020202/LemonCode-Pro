import { join } from "node:path";
import { cpSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
export const LEGACY_HOME_DATA_DIR = ".zcode";
export const HOME_DATA_DIR = ".lcode";
export const LEGACY_WORKSPACE_PLUGIN_DIR = ".zcode-plugin";
export const WORKSPACE_PLUGIN_DIR = ".lcode-plugin";
export type BrandDirMigrationStatus = "migrated" | "skipped" | "missing" | "failed";
export interface BrandDirMigrationOutcome { source: string; target: string; status: BrandDirMigrationStatus; error?: string; }
export interface BrandDataMigrationSummary { outcomes: BrandDirMigrationOutcome[]; }
function describeMismatch(
  source: Map<string, number>,
  copy: Map<string, number>,
): string {
  const missing: string[] = [];
  let checked = 0;
  for (const [path, size] of source) {
    checked += 1;
    if (copy.get(path) !== size) missing.push(path);
    if (missing.length >= 3) break;
  }
  if (checked === 0) return "source tree is empty";
  return missing.length > 0
    ? `copied files differ: ${missing.join(", ")}`
    : "entry sets differ";
}
export function migrateDirCopyStyleSync(
  sourceDir: string,
  targetDir: string,
): BrandDirMigrationOutcome {
  const isDirectory = (path: string): boolean => {
    try {
      return statSync(path).isDirectory();
    } catch {
      return false;
    }
  };
  const collectFileSizes = (root: string): Map<string, number> => {
    const sizes = new Map<string, number>();
    for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const absolute = join(entry.parentPath, entry.name);
      sizes.set(absolute.slice(root.length + 1), statSync(absolute).size);
    }
    return sizes;
  };
  if (isDirectory(targetDir)) {
    return { source: sourceDir, target: targetDir, status: "skipped" };
  }
  if (!isDirectory(sourceDir)) {
    return { source: sourceDir, target: targetDir, status: "missing" };
  }
  const tempDir = `${targetDir}.migrating-${process.pid}-${Date.now()}`;
  try {
    cpSync(sourceDir, tempDir, { recursive: true, preserveTimestamps: true, dereference: false, errorOnExist: true, force: false, });
    const sourceSizes = collectFileSizes(sourceDir);
    const copySizes = collectFileSizes(tempDir);
    if (
      sourceSizes.size !== copySizes.size ||
      [...sourceSizes].some(([path, size]) => copySizes.get(path) !== size)
    ) {
      throw new Error(`copy validation failed: ${describeMismatch(sourceSizes, copySizes)}`);
    }
    try {
      renameSync(tempDir, targetDir);
      return { source: sourceDir, target: targetDir, status: "migrated" };
    } catch (error) {
      if (isDirectory(targetDir)) {
        return { source: sourceDir, target: targetDir, status: "skipped" };
      }
      throw error;
    }
  } catch (error) {
    rmSync(tempDir, { recursive: true, force: true });
    return { source: sourceDir, target: targetDir, status: "failed", error: error instanceof Error ? error.message : String(error), };
  }
}
function aliasJsonKeysInPlace(filePath: string, aliases: readonly (readonly [string, string])[]): void {
  try {
    const parsed: unknown = JSON.parse(readFileSync(filePath, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
    const record = parsed as Record<string, unknown>;
    let changed = false;
    for (const [legacyKey, newKey] of aliases) {
      if (legacyKey in record && !(newKey in record)) {
        record[newKey] = record[legacyKey];
        changed = true;
      }
    }
    if (changed) writeFileSync(filePath, JSON.stringify(record, null, 2));
  } catch {
  }
}
export function migrateHomeBrandDataRootSync(homeDir: string): BrandDirMigrationOutcome {
  const outcome = migrateDirCopyStyleSync(join(homeDir, LEGACY_HOME_DATA_DIR), join(homeDir, HOME_DATA_DIR));
  if (outcome.status === "migrated") {
    aliasJsonKeysInPlace(join(homeDir, HOME_DATA_DIR, "v2", "credentials.json"), [ ["zcodejwttoken", "lcodejwttoken"], ] as const);
    aliasJsonKeysInPlace(join(homeDir, HOME_DATA_DIR, "v2", "setting.json"), [ ["zcodeEndpointOrigin", "lcodeEndpointOrigin"], ] as const);
  }
  return outcome;
}
export function migrateWorkspaceBrandDirsSync(workspacePath: string): BrandDataMigrationSummary {
  return {
    outcomes: [
      migrateDirCopyStyleSync(join(workspacePath, LEGACY_HOME_DATA_DIR), join(workspacePath, HOME_DATA_DIR)),
      migrateDirCopyStyleSync(join(workspacePath, LEGACY_WORKSPACE_PLUGIN_DIR), join(workspacePath, WORKSPACE_PLUGIN_DIR)),
    ],
  };
}
export async function migrateDirCopyStyle(
  sourceDir: string,
  targetDir: string,
): Promise<BrandDirMigrationOutcome> {
  return migrateDirCopyStyleSync(sourceDir, targetDir);
}
export async function migrateHomeBrandDataRoot(homeDir: string): Promise<BrandDirMigrationOutcome> {
  return migrateHomeBrandDataRootSync(homeDir);
}
export async function migrateWorkspaceBrandDirs(workspacePath: string): Promise<BrandDataMigrationSummary> {
  return migrateWorkspaceBrandDirsSync(workspacePath);
}
