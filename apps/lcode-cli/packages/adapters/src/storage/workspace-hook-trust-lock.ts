import { open, readFile, rm, stat, unlink, type FileHandle } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { uptime } from "node:os";
export const DEFAULT_LOCK_TIMEOUT_MS = 5_000;
export const DEFAULT_STALE_LOCK_MS = 30_000;
const LOCK_RETRY_MS = 10;
const LOCK_START_TIME_TOLERANCE_MS = 2_000;
const PROC_CLOCK_TICKS_PER_SECOND = 100;
const execFileAsync = promisify(execFile);
interface LockOwnerMetadata { pid: number; token: string; startTime?: number; }
export async function defaultWriteLockOwnerMetadata(
  handle: FileHandle,
  content: string,
): Promise<void> {
  await handle.writeFile(content, "utf8");
}
let ownStartTimeMs: number | undefined;
function currentProcessStartTimeMs(): number {
  if (ownStartTimeMs === undefined) {
    ownStartTimeMs = Math.round(Date.now() - uptime() * 1_000);
  }
  return ownStartTimeMs;
}
export async function probeProcessStartTimeDefault(pid: number): Promise<number | null> {
  if (pid === process.pid) return currentProcessStartTimeMs();
  try {
    if (process.platform === "linux") {
      const stat = await readFile(`/proc/${pid}/stat`, "utf8");
      const close = stat.lastIndexOf(")");
      if (close < 0) return null;
      const tokens = stat.slice(close + 2).split(" ");
      const ticks = Number(tokens[19]);
      if (!Number.isFinite(ticks)) return null;
      const bootMs = Date.now() - uptime() * 1_000;
      return Math.round(bootMs + (ticks * 1_000) / PROC_CLOCK_TICKS_PER_SECOND);
    }
    if (process.platform === "darwin") {
      const { stdout } = await execFileAsync("ps", ["-o", "lstart=", "-p", String(pid)]);
      const parsed = Date.parse(stdout.trim());
      return Number.isFinite(parsed) ? parsed : null;
    }
    if (process.platform === "win32") {
      const { stdout } = await execFileAsync("powershell.exe", [ "-NoProfile", "-Command", `[DateTimeOffset]::new((Get-Process -Id ${pid}).StartTime).ToUnixTimeMilliseconds()`, ]);
      const parsed = Number(stdout.trim());
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  } catch {
    return null;
  }
}
export interface WorkspaceHookTrustLockOptions {
  readonly lockPath: string;
  readonly lockTimeoutMs: number;
  readonly staleLockMs: number;
  readonly probeProcessStartTime: (pid: number) => Promise<number | null>;
  readonly writeLockOwnerMetadata: (handle: FileHandle, content: string) => Promise<void>;
}
export async function withWorkspaceHookTrustLock<T>(
  options: WorkspaceHookTrustLockOptions,
  operation: () => Promise<T>,
): Promise<T> {
  const { handle, token } = await acquireLock(options);
  try {
    return await operation();
  } finally {
    await handle.close().catch(() => undefined);
    await releaseLockIfOwned(options, token);
  }
}
async function acquireLock(
  options: WorkspaceHookTrustLockOptions,
): Promise<{ handle: FileHandle; token: string }> {
  const startedAt = Date.now();
  while (true) {
    let handle: FileHandle | undefined;
    try {
      handle = await open(options.lockPath, "wx", 0o600);
      const token = randomUUID();
      const owner = `${JSON.stringify({ pid: process.pid, startTime: currentProcessStartTimeMs(), token, })}\n`;
      await options.writeLockOwnerMetadata(handle, owner);
      return { handle, token };
    } catch (error) {
      if (handle) {
        await handle.close().catch(() => undefined);
        await unlink(options.lockPath).catch(() => undefined);
      }
      if (!isNodeError(error, "EEXIST")) throw error;
      await removeStaleLock(options);
      if (Date.now() - startedAt >= options.lockTimeoutMs) {
        throw new Error(`Timed out acquiring Workspace Hook Trust store lock: ${options.lockPath}`);
      }
      await delay(LOCK_RETRY_MS);
    }
  }
}
async function releaseLockIfOwned(
  options: WorkspaceHookTrustLockOptions,
  token: string,
): Promise<void> {
  const owner = await readLockOwner(options);
  if (!owner || owner.token !== token) return;
  await unlink(options.lockPath).catch(() => undefined);
}
async function readLockOwner(
  options: WorkspaceHookTrustLockOptions,
): Promise<LockOwnerMetadata | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(options.lockPath, "utf8"));
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof (parsed as { pid?: unknown }).pid === "number" &&
      typeof (parsed as { token?: unknown }).token === "string"
    ) {
      return {
        pid: (parsed as { pid: number }).pid,
        token: (parsed as { token: string }).token,
        startTime:
          typeof (parsed as { startTime?: unknown }).startTime === "number"
            ? (parsed as { startTime: number }).startTime
            : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}
function isProcessAlive(pid: number): boolean {
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return isNodeError(error, "EPERM");
  }
}
async function removeStaleLock(options: WorkspaceHookTrustLockOptions): Promise<void> {
  try {
    const lockStats = await stat(options.lockPath);
    if (Date.now() - lockStats.mtimeMs <= options.staleLockMs) return;
    const owner = await readLockOwner(options);
    if (!owner) {
      await rm(options.lockPath, { force: true });
      return;
    }
    if (owner.pid === process.pid) return;
    if (!isProcessAlive(owner.pid)) {
      await rm(options.lockPath, { force: true });
      return;
    }
    const currentStart = await options.probeProcessStartTime(owner.pid);
    if (currentStart === null || owner.startTime === undefined) return;
    if (Math.abs(currentStart - owner.startTime) > LOCK_START_TIME_TOLERANCE_MS) {
      await rm(options.lockPath, { force: true });
    }
  } catch (error) {
    if (!isNodeError(error, "ENOENT")) throw error;
  }
}
function isNodeError(error: unknown, code: string): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error && error.code === code;
}
function delay(ms: number): Promise<void> {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, ms));
}
