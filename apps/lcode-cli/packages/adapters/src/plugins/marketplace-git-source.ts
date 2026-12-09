import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { sanitizeLCodeRuntimeEnv } from "@lcode/shared";
import { applyNetworkEgressEnv } from "../network/subprocess-env.js";
import { appendPluginSourceCleanupError, cleanupPluginSourceBestEffort, directoryExists, isRecord, resolveInside } from "./helpers.js";
import { resolveGitHubArchiveSource, shouldFallbackGitHubArchiveToGit } from "./github-archive-source.js";
import { createArchiveFetchError, createGitUnavailableError, isCommandUnavailableError } from "./source-errors.js";
import { createPluginOperationCancelledError, throwIfPluginOperationAborted } from "./marketplace-files.js";
import type { ResolvedPluginSourceRoot } from "./marketplace-types.js";
export const execFileAsync = promisify(execFile);
export const GIT_CLONE_MAX_ATTEMPTS = 3;
export const GIT_COMMAND_TIMEOUT_MS = 90000;
export const GIT_CLONE_RETRY_DELAY_MS = 1000;
export function buildMarketplaceGitEnv(sourceEnv: NodeJS.ProcessEnv = process.env): Record<string, string> {
    const env = sanitizeLCodeRuntimeEnv(sourceEnv);
    return applyNetworkEgressEnv(env, { sourceEnv });
}
export async function resolveGitPluginSource(input: { path?: string; ref?: string; signal?: AbortSignal; sha?: string; url: string; }): Promise<ResolvedPluginSourceRoot> {
    const dir = await clonePluginSource(input.url, input.ref, input.sha, input.signal);
    const cleanup = async (): Promise<void> => {
        await rm(dir, { force: true, recursive: true });
    };
    if (!input.path)
        return { cleanup, path: dir };
    throwIfPluginOperationAborted(input.signal);
    const subdir = resolveInside(dir, input.path);
    if (!subdir || !directoryExists(subdir)) {
        const primaryError = new Error(`Plugin source subdirectory does not exist: ${input.path}`);
        const cleanupError = await cleanupPluginSourceBestEffort(cleanup);
        throw appendPluginSourceCleanupError(primaryError, cleanupError);
    }
    return { cleanup, path: subdir };
}
export async function resolveRepositoryPluginSource(input: { path?: string; ref?: string; signal?: AbortSignal; sha?: string; url: string; }): Promise<ResolvedPluginSourceRoot> {
    try {
        return await resolveGitHubArchiveSource({ path: input.path, pin: input.sha ?? input.ref, signal: input.signal, url: input.url, });
    }
    catch (error) {
        if (!shouldFallbackGitHubArchiveToGit(error)) {
            throw createArchiveFetchError(input.url, error);
        }
    }
    return resolveGitPluginSource(input);
}
export async function clonePluginSource(url: string, ref: string | undefined, sha?: string, signal?: AbortSignal): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), "lcode-plugin-src-"));
    const args = ["clone"];
    if (!sha)
        args.push("--depth", "1");
    if (ref)
        args.push("--branch", ref);
    args.push(url, dir);
    try {
        await execGitCloneWithRetry(args, dir, signal);
        if (sha)
            await execGitCommand(["-C", dir, "checkout", sha], signal);
        return dir;
    }
    catch (error) {
        const cleanupError = await cleanupPluginSourceBestEffort(async () => {
            await rm(dir, { force: true, recursive: true });
        });
        throw appendPluginSourceCleanupError(error, cleanupError);
    }
}
export async function resolveRepositoryMarketplaceSource(url: string, ref: string | undefined, sparsePaths: string[] | undefined, signal?: AbortSignal): Promise<ResolvedPluginSourceRoot> {
    if (!sparsePaths?.length) {
        try {
            return await resolveGitHubArchiveSource({ pin: ref, signal, url });
        }
        catch (error) {
            if (!shouldFallbackGitHubArchiveToGit(error)) {
                throw createArchiveFetchError(url, error);
            }
        }
    }
    const dir = await cloneMarketplaceSource(url, ref, sparsePaths, signal);
    return { cleanup: async () => { await rm(dir, { force: true, recursive: true }); }, path: dir, };
}
export async function cloneMarketplaceSource(url: string, ref: string | undefined, sparsePaths: string[] | undefined, signal?: AbortSignal): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), "lcode-marketplace-src-"));
    const args = ["clone", "--depth", "1"];
    if (ref)
        args.push("--branch", ref);
    if (sparsePaths?.length)
        args.push("--filter=blob:none", "--sparse");
    args.push(url, dir);
    try {
        await execGitCloneWithRetry(args, dir, signal);
        if (sparsePaths?.length) {
            await execGitCommand(["-C", dir, "sparse-checkout", "set", ...sparsePaths], signal);
        }
        return dir;
    }
    catch (error) {
        await rm(dir, { force: true, recursive: true });
        throw error;
    }
}
export async function execGitCloneWithRetry(args: string[], targetDir: string, signal?: AbortSignal): Promise<void> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= GIT_CLONE_MAX_ATTEMPTS; attempt += 1) {
        try {
            throwIfPluginOperationAborted(signal);
            if (attempt > 1) {
                await rm(targetDir, { force: true, recursive: true });
                await mkdir(targetDir, { recursive: true });
            }
            await execGitCommand(args, signal);
            return;
        }
        catch (error) {
            lastError = error;
            if (attempt >= GIT_CLONE_MAX_ATTEMPTS || !isRetryableGitCloneError(error)) {
                throw error;
            }
            await delay(GIT_CLONE_RETRY_DELAY_MS * attempt, signal);
        }
    }
    throw lastError;
}
export async function execGitCommand(args: string[], signal?: AbortSignal): Promise<void> {
    throwIfPluginOperationAborted(signal);
    try {
        const gitBinary = process.env.LCODE_GIT_BINARY?.trim() || "git";
        await execFileAsync(gitBinary, args, {
            env: buildMarketplaceGitEnv(),
            killSignal: "SIGTERM",
            maxBuffer: 1024 * 1024 * 10,
            signal,
            timeout: GIT_COMMAND_TIMEOUT_MS,
        });
    }
    catch (error) {
        if (isCommandUnavailableError(error)) {
            const source = args.find((arg) => arg.includes("://") || arg.startsWith("git@") || arg.startsWith("git+"));
            throw createGitUnavailableError(source ?? args.at(-1) ?? "Git operation");
        }
        throw error;
    }
    throwIfPluginOperationAborted(signal);
}
export function isRetryableGitCloneError(error: unknown): boolean {
    const output = getErrorOutput(error);
    return /RPC failed|Operation timed out|Recv failure|expected flush|early EOF|remote end hung up|HTTP\/2 stream|Connection reset|ETIMEDOUT|ECONNRESET|network timeout/iu.test(output);
}
export function getErrorOutput(error: unknown): string {
    if (!isRecord(error)) {
        return error instanceof Error ? error.message : String(error);
    }
    const chunks = [
        error instanceof Error ? error.message : "",
        typeof error.stdout === "string" ? error.stdout : "",
        typeof error.stderr === "string" ? error.stderr : "",
    ];
    return chunks.filter(Boolean).join("\n");
}
export function delay(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolveDelay, rejectDelay) => {
        if (signal?.aborted) {
            rejectDelay(createPluginOperationCancelledError());
            return;
        }
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const cleanup = (): void => {
            if (timeout) {
                clearTimeout(timeout);
                timeout = undefined;
            }
            signal?.removeEventListener("abort", handleAbort);
        };
        const handleAbort = (): void => {
            cleanup();
            rejectDelay(createPluginOperationCancelledError());
        };
        timeout = setTimeout(() => {
            cleanup();
            resolveDelay();
        }, ms);
        signal?.addEventListener("abort", handleAbort, { once: true });
    });
}
