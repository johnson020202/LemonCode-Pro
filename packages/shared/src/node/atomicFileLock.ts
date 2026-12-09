import { LCODE_FILE_LOCK_TIMEOUT_ERROR_CODE } from "../errors.js";
import { mkdir, readFile, readdir, rmdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { createLockInstanceObserver, type ObserveLockInstance } from "./lockInstanceObserver.js";
const MAX_LOCK_METADATA_CLOCK_SKEW_MS = 5 * 60000;
function getErrorCode(error: unknown): string | undefined {
    if (typeof error !== "object" || error === null || !("code" in error)) {
        return undefined;
    }
    const code = (error as { code?: unknown; }).code;
    return typeof code === "string" ? code : undefined;
}
function isFileExistsError(error: unknown): boolean {
    return getErrorCode(error) === "EEXIST";
}
async function hasOnlySharedOwners(lockFile: string): Promise<boolean> {
    const entries = await readdir(lockFile);
    if (!entries.length || entries.some((entry) => !/^owner-.+\.json$/.test(entry)))
        return false;
    const owners = await Promise.all(entries.map(async (entry) => {
        try {
            const owner = JSON.parse(await readFile(join(lockFile, entry), "utf-8")) as { mode?: unknown; pid?: unknown; };
            if (typeof owner !== "object" || owner === null)
                return false;
            return owner.mode === "shared" && Number.isSafeInteger(owner.pid) && Number(owner.pid) > 0;
        }
        catch (error) {
            if (getErrorCode(error) === "ENOENT")
                return true;
            if (error instanceof SyntaxError)
                return false;
            throw error;
        }
    }));
    return owners.every(Boolean);
}
async function tryJoinSharedLock(lockFile: string, ownerFile: string, payload: string): Promise<boolean> {
    let joined = false;
    try {
        const before = await stat(lockFile);
        if (!before.isDirectory() || !(await hasOnlySharedOwners(lockFile)))
            return false;
        await writeFile(ownerFile, payload, { encoding: "utf-8", flag: "wx" });
        joined = true;
        const after = await stat(lockFile);
        if (before.dev === after.dev &&
            before.ino === after.ino &&
            (await hasOnlySharedOwners(lockFile)))
            return true;
    }
    catch (error) {
        if (!["ENOENT", "EEXIST", "ENOTDIR"].includes(getErrorCode(error) ?? "")) {
            if (joined)
                await rm(ownerFile, { force: true });
            throw error;
        }
    }
    if (joined) {
        await rm(ownerFile, { force: true });
        await rmdir(lockFile).catch(() => { });
    }
    return false;
}
interface FileLockMetadata { createdAt: number | null; pid: number | null; }
function parseLockTimestamp(value: unknown, observedAt: number): number | null {
    return typeof value === "number" &&
        Number.isFinite(value) &&
        value >= 0 &&
        value <= observedAt + MAX_LOCK_METADATA_CLOCK_SKEW_MS
        ? value
        : null;
}
function parseLockMetadata(raw: string, observedAt: number): FileLockMetadata {
    try {
        const parsed = JSON.parse(raw) as { createdAt?: unknown; pid?: unknown; };
        return {
            createdAt: parseLockTimestamp(parsed.createdAt, observedAt),
            pid: typeof parsed.pid === "number" && Number.isSafeInteger(parsed.pid) && parsed.pid > 0
                ? parsed.pid
                : null,
        };
    }
    catch {
        return { createdAt: null, pid: null };
    }
}
function isProcessAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    }
    catch (error) {
        return getErrorCode(error) !== "ESRCH";
    }
}
interface LockRemovalAttempt { removed: boolean; error?: unknown; }
async function isOwnerFileReclaimable(ownerFile: string, ownerlessGraceMs: number, observeLockInstance: ObserveLockInstance): Promise<boolean> {
    const observedAt = Date.now();
    const raw = await readFile(ownerFile, "utf-8");
    const metadata = parseLockMetadata(raw, observedAt);
    let createdAt = metadata.createdAt;
    if (createdAt === null) {
        const ownerStat = await stat(ownerFile);
        createdAt =
            parseLockTimestamp(ownerStat.mtimeMs, observedAt) ??
                observeLockInstance(ownerFile, ownerStat, observedAt);
    }
    const ownerExited = metadata.pid !== null && !isProcessAlive(metadata.pid);
    const ownerlessLockIsStale = metadata.pid === null && observedAt - createdAt >= ownerlessGraceMs;
    return ownerExited || ownerlessLockIsStale;
}
async function removeAbandonedLock(lockFile: string, ownerlessGraceMs: number, observeLockInstance: ObserveLockInstance): Promise<LockRemovalAttempt> {
    try {
        const lockStat = await stat(lockFile);
        if (lockStat.isDirectory()) {
            const entries = await readdir(lockFile);
            const owners = entries.filter((entry) => entry.startsWith("owner-") && entry.endsWith(".json"));
            if (owners.length === 1) {
                const ownerFile = join(lockFile, owners[0]!);
                if (!(await isOwnerFileReclaimable(ownerFile, ownerlessGraceMs, observeLockInstance))) {
                    return { removed: false };
                }
                await rm(ownerFile, { force: true });
                await rmdir(lockFile);
                return { removed: true };
            }
            const observedAt = Date.now();
            const directoryTimestamp = parseLockTimestamp(lockStat.mtimeMs, observedAt) ??
                observeLockInstance(lockFile, lockStat, observedAt);
            if (observedAt - directoryTimestamp < ownerlessGraceMs) {
                return { removed: false };
            }
            for (const owner of owners) {
                if (!(await isOwnerFileReclaimable(join(lockFile, owner), ownerlessGraceMs, observeLockInstance))) {
                    return { removed: false };
                }
            }
            await Promise.all(entries.map((entry) => rm(join(lockFile, entry), { force: true })));
            await rmdir(lockFile);
            return { removed: true };
        }
        const raw = await readFile(lockFile, "utf-8");
        if (!(await isOwnerFileReclaimable(lockFile, ownerlessGraceMs, observeLockInstance))) {
            return { removed: false };
        }
        if ((await readFile(lockFile, "utf-8")) !== raw) {
            return { removed: false };
        }
        await rm(lockFile, { force: true });
        return { removed: true };
    }
    catch (error) {
        if (getErrorCode(error) === "ENOENT" || getErrorCode(error) === "ENOTEMPTY") {
            return { removed: false };
        }
        return { removed: false, error };
    }
}
function createFileLockTimeoutError(filePath: string, lockFile: string, waitedMs: number, cause?: unknown): NodeJS.ErrnoException {
    const error = new Error(`Timed out after ${waitedMs}ms waiting for the LCode file lock: ${lockFile}`) as NodeJS.ErrnoException & { cause?: unknown; };
    error.code = LCODE_FILE_LOCK_TIMEOUT_ERROR_CODE;
    error.path = filePath;
    error.syscall = "mkdir";
    error.cause = cause;
    return error;
}
export async function acquireFileLock(filePath: string, retryDelaysMs: readonly number[], ownerlessGraceMs: number, maxWaitMs: number, options: { shared?: boolean; } = {}): Promise<() => Promise<void>> {
    const lockFile = `${filePath}.lock`;
    const token = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const ownerFile = join(lockFile, `owner-${token}.json`);
    const payload = `${JSON.stringify({ pid: process.pid, createdAt: Date.now(), token, ...(options.shared ? { mode: "shared" } : {}), })}\n`;
    const startedAt = Date.now();
    const effectiveOwnerlessGraceMs = Math.min(Math.max(ownerlessGraceMs, 0), Math.max(Math.floor(maxWaitMs / 2), 0));
    const observeLockInstance = createLockInstanceObserver();
    let lastRemovalError: unknown;
    const release = async () => {
        await rm(ownerFile, { force: true });
        try {
            await rmdir(lockFile);
        }
        catch (error) {
            if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(getErrorCode(error) ?? ""))
                throw error;
        }
    };
    for (let attempt = 0;; attempt += 1) {
        let createdLock = false;
        try {
            await mkdir(lockFile);
            createdLock = true;
            const createdLockStat = await stat(lockFile);
            await writeFile(ownerFile, payload, { encoding: "utf-8", flag: "wx" });
            const currentLockStat = await stat(lockFile);
            const currentOwners = (await readdir(lockFile)).filter((entry) => entry.startsWith("owner-") && entry.endsWith(".json"));
            if (currentLockStat.dev !== createdLockStat.dev ||
                currentLockStat.ino !== createdLockStat.ino ||
                !currentOwners.includes(`owner-${token}.json`) ||
                (options.shared ? !(await hasOnlySharedOwners(lockFile)) : currentOwners.length !== 1)) {
                throw Object.assign(new Error("LCode file lock ownership changed during acquire"), { code: "EEXIST", });
            }
            return release;
        }
        catch (error) {
            if (createdLock) {
                await rm(ownerFile, { force: true }).catch(() => { });
                await rmdir(lockFile).catch(() => { });
            }
            const lostCreatedLock = createdLock && getErrorCode(error) === "ENOENT";
            if (!isFileExistsError(error) && !lostCreatedLock) {
                throw error;
            }
            if (options.shared && (await tryJoinSharedLock(lockFile, ownerFile, payload)))
                return release;
            const elapsedMs = Date.now() - startedAt;
            if (elapsedMs >= maxWaitMs) {
                const removalErrorCode = getErrorCode(lastRemovalError);
                if (removalErrorCode === "EACCES" || removalErrorCode === "EPERM") {
                    throw lastRemovalError;
                }
                throw createFileLockTimeoutError(filePath, lockFile, elapsedMs, error);
            }
            const removalAttempt = await removeAbandonedLock(lockFile, effectiveOwnerlessGraceMs, observeLockInstance);
            if (removalAttempt.removed) {
                continue;
            }
            if (removalAttempt.error) {
                lastRemovalError = removalAttempt.error;
            }
            const remainingMs = Math.max(maxWaitMs - elapsedMs, 0);
            if (retryDelaysMs.length === 0 || remainingMs === 0) {
                const removalErrorCode = getErrorCode(lastRemovalError);
                if (removalErrorCode === "EACCES" || removalErrorCode === "EPERM") {
                    throw lastRemovalError;
                }
                throw createFileLockTimeoutError(filePath, lockFile, elapsedMs, lastRemovalError ?? error);
            }
            const retryDelayMs = retryDelaysMs[Math.min(attempt, retryDelaysMs.length - 1)] ?? remainingMs;
            await sleep(Math.min(retryDelayMs, remainingMs));
        }
    }
}
