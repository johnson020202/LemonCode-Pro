import { classifyStoragePath, getStorageCategoryCleanability, isProtectedStoragePath, type StorageCatalogContext } from "./storageCatalog.js";
import type { StorageCategoryId } from "@lcode/shared";
export interface StorageCleanCandidate { relativePath: string; bytes: number; mtimeMs: number; }
interface StorageCleanPlan { targets: StorageCleanCandidate[]; skippedCount: number; }
const SUBAGENT_ACTIVE_WINDOW_MS = 24 * 60 * 60 * 1000;
export function planStorageClean(params: { categoryId: StorageCategoryId; candidates: StorageCleanCandidate[]; context: StorageCatalogContext; now: number; }): StorageCleanPlan {
    const { categoryId, candidates, context, now } = params;
    if (getStorageCategoryCleanability(categoryId) === "none") {
        return { targets: [], skippedCount: candidates.length };
    }
    const owned = candidates.filter((candidate) => classifyStoragePath(candidate.relativePath, context).categoryId === categoryId &&
        !isProtectedStoragePath(candidate.relativePath));
    let targets = owned;
    if (categoryId === "logs") {
        targets = owned.filter((candidate) => !isSameLocalDay(candidate.mtimeMs, now));
    }
    else if (categoryId === "subagentTranscripts") {
        targets = filterInactiveSessionDirs(owned, candidates, now);
    }
    return { targets, skippedCount: candidates.length - targets.length };
}
function isSameLocalDay(a: number, b: number): boolean {
    const da = new Date(a);
    const db = new Date(b);
    return (da.getFullYear() === db.getFullYear() &&
        da.getMonth() === db.getMonth() &&
        da.getDate() === db.getDate());
}
function filterInactiveSessionDirs(targets: StorageCleanCandidate[], allCandidates: StorageCleanCandidate[], now: number): StorageCleanCandidate[] {
    const latestBySession = new Map<string, number>();
    const sessionKey = (path: string) => path.split("/").slice(0, 3).join("/");
    for (const candidate of allCandidates) {
        const key = sessionKey(candidate.relativePath);
        latestBySession.set(key, Math.max(latestBySession.get(key) ?? 0, candidate.mtimeMs));
    }
    return targets.filter((candidate) => now - (latestBySession.get(sessionKey(candidate.relativePath)) ?? 0) >
        SUBAGENT_ACTIVE_WINDOW_MS);
}
