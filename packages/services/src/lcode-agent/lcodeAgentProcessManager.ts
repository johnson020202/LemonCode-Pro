import { resolveLCodeAgentSpawnCwd } from "#src/lcode-agent/lcodeAgentSpawnCwd.js";
import type { LCodeAgentStorageStartupSnapshot } from "#src/lcode-agent/lcodeAgent.js";
import { spawn } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { Emitter } from "@lcode/rpc";
import { parseLCodeProcessDiagnostic, LCODE_AGENT_LIFECYCLE_LOG_MARKER, LCODE_PROCESS_DIAGNOSTIC_NAME_MAX_CHARS, LCODE_PROCESS_DIAGNOSTIC_MESSAGE_MAX_CHARS, LCODE_PROCESS_DIAGNOSTIC_STACK_MAX_CHARS } from "@lcode/shared/process-diagnostic";
import { LCODE_AGENT_RUNTIME, LCODE_AGENT_PROVIDER, LCODE_RUNTIME_ENV_KEY, resolveWorkspaceKey, resolveLCodeRuntimeEnv, sanitizeLCodeRuntimeEnv } from "@lcode/shared";
import { findLCodeAgentRuntimeBinary, findLCodeAgentRuntimeNodeBundle } from "../runtime-tools/providerRuntimeResolver.js";
import { isEffectiveDevelopmentNodeEnv } from "#src/runtime-tools/nodeEnv.js";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import { LCodeProtocolClient } from "./lcodeProtocolClient.js";
import { LCodeStdioTransport } from "./lcodeStdioTransport.js";
import { readLCodeStdioTapDevState } from "./lcodeStdioTapDevConfig.js";
import type { LCodeAgentPresentationSurface } from "./lcodeAgentPresentationSurface.js";
import { shouldSpawnInDetachedProcessGroup } from "../process/processTreeTerminator.js";
import type { RuntimeProcessLifecycleReporter } from "../process/runtimeProcessLifecycle.js";
import { buildAgentWorkspaceIdentityEnv } from "../runtime-tools/agentProxyEnv.js";
export interface LCodeAgentCommand {
    storagePreparationEntry?: string;
    supportsStorageStartup?: boolean;
    command: string;
    args?: string[];
    cwd?: string;
    env?: Record<string, string>;
}
export interface LCodeAgentCommandResolverContext {
    presentationSurface?: LCodeAgentPresentationSurface;
    workspacePath: string;
    workspaceIdentity?: string;
    workspaceKey: string;
}
export type LCodeAgentCommandResolver = (context: LCodeAgentCommandResolverContext) => Promise<LCodeAgentCommand | null> | LCodeAgentCommand | null;
export interface LCodeAgentProcessManagerOptions {
    commandResolver?: LCodeAgentCommandResolver;
    presentationSurface?: LCodeAgentPresentationSurface;
    requestTimeoutMs?: number;
    processLifecycleReporter?: RuntimeProcessLifecycleReporter;
    onProcessCleanupCompleted?: (client: LCodeProtocolClient) => Promise<void>;
    lane?: string;
    idleTimeoutMs?: number;
    spawnFallbackCwd?: string;
    resolveSpawnEnv?: (context: { workspacePath: string; workspaceIdentity?: string; workspaceKey: string; }) => Promise<Record<string, string>> | Record<string, string>;
    waitForSpawnAdmission?: (context: { workspacePath: string; workspaceIdentity?: string; workspaceKey: string; signal?: AbortSignal; }) => Promise<void> | void;
}
interface ManagedLCodeAgentProcess {
    client: LCodeProtocolClient;
    child: ChildProcessWithoutNullStreams;
    cleanupPromise?: Promise<void>;
    exited: boolean;
    firstCleanupReason?: AgentProcessCleanupReason;
    idleTimer?: ReturnType<typeof setTimeout>;
    readyAt?: number;
    readyReported: boolean;
    runtimeIdentity: LCodeAgentRuntimeIdentity;
    runtimeInstanceId: string;
    spawned: boolean;
    startedAt: number;
    terminationIntent?: AgentProcessTerminationIntent;
    workspace: { workspacePath: string; workspaceIdentity?: string; };
}
type AgentProcessCleanupReason = "idle-timeout" | "idle-timeout-retry" | "manager-dispose" | "manager-dispose-retry" | "protocol-close" | "request-timeout" | "workspace-dispose" | "workspace-dispose-retry";
interface AgentProcessTerminationIntent {
    kind: "expected" | "watchdog_recycle";
    reason: Exclude<AgentProcessCleanupReason, "protocol-close">;
    requestedAt: number;
}
const E2E_COVERAGE_PRELOAD_SOURCE = `
const { takeCoverage } = require("node:v8");
const { writeFileSync } = require("node:fs");
const { resolve } = require("node:path");
const coverageDirectory = process.env.NODE_V8_COVERAGE;
let coverageFlushStarted = false;
for (const signal of process.platform === "win32"
  ? ["SIGINT", "SIGTERM"]
  : ["SIGINT", "SIGTERM", "SIGHUP"]) {
  const flushCoverage = () => {
    if (coverageFlushStarted) return;
    coverageFlushStarted = true;
    if (coverageDirectory) {
      writeFileSync(
        resolve(coverageDirectory, \`coverage-signal-\${process.pid}.marker\`),
        signal,
      );
    }
    try {
      takeCoverage();
    } catch (error) {
      if (coverageDirectory) {
        writeFileSync(
          resolve(coverageDirectory, \`coverage-signal-error-\${process.pid}.txt\`),
          error instanceof Error ? error.stack || error.message : String(error),
        );
      }
    }
    if (process.listenerCount(signal) !== 1) return;
    setTimeout(() => {
      process.exit(signal === "SIGINT" ? 130 : signal === "SIGTERM" ? 143 : 129);
    }, 1000);
  };
  process.prependListener(signal, flushCoverage);
}
if (coverageDirectory) {
  writeFileSync(resolve(coverageDirectory, \`coverage-ready-\${process.pid}.marker\`), "");
}
`;
function buildE2EAgentCoverageEnv(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
    const artifactDir = env.LCODE_E2E_ARTIFACT_DIR?.trim();
    if (env.LCODE_E2E_COVERAGE !== "1" || !artifactDir) {
        return {};
    }
    const directory = resolve(artifactDir, "coverage", "raw", "cli");
    mkdirSync(directory, { recursive: true });
    const preloadPath = resolve(directory, "lcode-e2e-coverage-preload.cjs");
    writeFileSync(preloadPath, E2E_COVERAGE_PRELOAD_SOURCE, "utf8");
    const requireOption = `--require=${JSON.stringify(preloadPath)}`;
    return { NODE_OPTIONS: [env.NODE_OPTIONS?.trim(), requireOption].filter(Boolean).join(" "), NODE_V8_COVERAGE: directory, };
}
interface LCodeAgentRuntimeRestartedEvent { workspaceKey: string; runtimeIdentity: LCodeAgentRuntimeIdentity; }
export interface LCodeAgentRuntimeLifecycleEvent {
    workspacePath: string;
    workspaceIdentity?: string;
    workspaceKey: string;
    runtimeIdentity: LCodeAgentRuntimeIdentity;
    state: "available" | "unavailable";
}
interface LCodeAgentRuntimeIdentity { generation: number; identity: string; processId?: number; workspaceKey: string; lane?: string; }
interface LCodeAgentSpawnPreflight {
    command: string;
    args: string[];
    requestedCwd: string;
    cwd: string;
    cwdSource: "command" | "workspace" | "workspace-fallback";
    commandPathKind: "absolute" | "path-search";
    commandExists: boolean | null;
    cwdExists: boolean;
}
const serviceLog = createServiceLogger("lcode-agent");
const log = (...args: unknown[]) => serviceLog.info(undefined, ...args);
const warnLog = (...args: unknown[]) => serviceLog.warn(undefined, ...args);
const errorLog = (...args: unknown[]) => serviceLog.error(undefined, ...args);
const AGENT_STDERR_TAIL_MAX_LINES = 20;
const AGENT_STDERR_LINE_MAX_CHARS = 1000;
const AGENT_STDERR_SENSITIVE_ASSIGNMENT_PATTERN = /(["']?(?:api[-_]?key|authorization|cookie|credential|password|secret|token)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi;
const AGENT_STDERR_AUTH_SCHEME_PATTERN = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi;
const AGENT_STDERR_API_KEY_PATTERN = /\b(sk-)[A-Za-z0-9_-]{16,}\b/gi;
function redactAgentDiagnostic(value: string): string {
    return (value
        .replace(AGENT_STDERR_SENSITIVE_ASSIGNMENT_PATTERN, "$1<redacted>")
        .replace(AGENT_STDERR_AUTH_SCHEME_PATTERN, "$1 <redacted>")
        .replace(AGENT_STDERR_API_KEY_PATTERN, "$1<redacted>"));
}
const debugLog = (...args: unknown[]) => {
    if (!isEffectiveDevelopmentNodeEnv()) {
        return;
    }
    serviceLog.debug(undefined, ...args);
};
function createAgentStderrTail(): { append(line: string): void; snapshot(): { lineCount: number; tail: string[]; }; } {
    const tail: string[] = [];
    let lineCount = 0;
    return {
        append(line) {
            lineCount += 1;
            const redacted = redactAgentDiagnostic(line);
            const bounded = redacted.length > AGENT_STDERR_LINE_MAX_CHARS
                ? `${redacted.slice(0, AGENT_STDERR_LINE_MAX_CHARS)}…[truncated]`
                : redacted;
            tail.push(bounded);
            if (tail.length > AGENT_STDERR_TAIL_MAX_LINES) {
                tail.shift();
            }
        },
        snapshot() {
            return { lineCount, tail: [...tail] };
        },
    };
}
function parseArgsJson(raw: string | undefined): string[] | undefined {
    const trimmed = raw?.trim();
    if (!trimmed) {
        return undefined;
    }
    const parsed = JSON.parse(trimmed) as unknown;
    if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== "string")) {
        throw new Error("LCODE_AGENT_SERVER_ARGS_JSON must be a JSON string array");
    }
    return parsed;
}
function findUpward(relativePath: string): string | null {
    let current = process.cwd();
    while (true) {
        const candidate = join(current, relativePath);
        if (existsSync(candidate)) {
            return candidate;
        }
        const parent = dirname(current);
        if (parent === current) {
            return null;
        }
        current = parent;
    }
}
async function buildLCodeAgentSpawnPreflight(command: LCodeAgentCommand, workspacePath: string, spawnFallbackCwd?: string): Promise<LCodeAgentSpawnPreflight> {
    const commandPathKind = isAbsolute(command.command) ? "absolute" : "path-search";
    const requestedCwd = command.cwd ?? workspacePath;
    const { cwd, usedFallback: shouldUseWorkspaceFallback, cwdExists, } = await resolveLCodeAgentSpawnCwd({ requestedCwd, workspacePath, spawnFallbackCwd });
    return {
        command: command.command,
        args: command.args ?? [],
        requestedCwd,
        cwd,
        cwdSource: shouldUseWorkspaceFallback
            ? "workspace-fallback"
            : command.cwd === undefined
                ? "workspace"
                : "command",
        commandPathKind,
        commandExists: commandPathKind === "absolute" ? existsSync(command.command) : null,
        cwdExists,
    };
}
function resolveBundledWorkspaceLCodeAgentCommand(context: LCodeAgentCommandResolverContext): LCodeAgentCommand | null {
    const distEntrypoint = findUpward("apps/lcode-cli/packages/cli/dist/lcode.cjs");
    if (distEntrypoint) {
        const useBytecode = process.versions.electron && process.env.LCODE_DESKTOP_AGENT_BYTECODE === "1";
        const entrypoint = useBytecode
            ? join(dirname(distEntrypoint), "lcode.bytecode.cjs")
            : distEntrypoint;
        if (useBytecode && !existsSync(entrypoint)) {
            throw new Error("\u684C\u9762 Agent \u5B57\u8282\u7801\u5165\u53E3\u7F3A\u5931\uFF0C\u8BF7\u8FD0\u884C pnpm build:desktop-agent:bytecode");
        }
        return {
            command: process.execPath,
            args: [entrypoint, "app-server", "--stdio"],
            storagePreparationEntry: distEntrypoint,
            cwd: context.workspacePath,
            env: { ELECTRON_RUN_AS_NODE: "1" },
        };
    }
    const sourceEntrypoint = findUpward("apps/lcode-cli/packages/cli/src/main.ts");
    const tsxEntrypoint = findUpward("node_modules/.bin/tsx");
    if (!sourceEntrypoint || !tsxEntrypoint) {
        return null;
    }
    return { command: tsxEntrypoint, args: [sourceEntrypoint, "app-server", "--stdio"], cwd: context.workspacePath, };
}
function resolveDeployedLCodeAgentBinaryCommand(context: LCodeAgentCommandResolverContext): LCodeAgentCommand | null {
    const binaryPath = findLCodeAgentRuntimeBinary();
    if (!binaryPath) {
        return null;
    }
    return { command: binaryPath, args: LCODE_AGENT_RUNTIME.spawnArgs, cwd: context.workspacePath, };
}
function resolveElectronRuntimeLCodeAgentCommand(context: LCodeAgentCommandResolverContext): LCodeAgentCommand | null {
    if (!process.versions.electron) {
        return null;
    }
    const bundlePath = findLCodeAgentRuntimeNodeBundle();
    if (!bundlePath) {
        return null;
    }
    return {
        command: process.execPath,
        args: [bundlePath, ...LCODE_AGENT_RUNTIME.spawnArgs],
        storagePreparationEntry: bundlePath,
        cwd: context.workspacePath,
        env: { ELECTRON_RUN_AS_NODE: "1" },
    };
}
export function resolveDefaultLCodeAgentCommand(context: LCodeAgentCommandResolverContext): LCodeAgentCommand | null {
    const command = process.env.LCODE_AGENT_SERVER_COMMAND?.trim() ||
        process.env.ZCODE_AGENT_SERVER_COMMAND?.trim();
    if (command) {
        return applyPresentationSurfaceToCommand({
            command,
            args: parseArgsJson(process.env.LCODE_AGENT_SERVER_ARGS_JSON) ??
                parseArgsJson(process.env.ZCODE_AGENT_SERVER_ARGS_JSON) ?? ["app-server", "--stdio"],
            cwd: process.env.LCODE_AGENT_SERVER_CWD?.trim() ||
                process.env.ZCODE_AGENT_SERVER_CWD?.trim() ||
                context.workspacePath,
        }, context.presentationSurface);
    }
    const bundled = resolveBundledWorkspaceLCodeAgentCommand(context) ??
        resolveElectronRuntimeLCodeAgentCommand(context);
    return applyPresentationSurfaceToCommand(bundled
        ? { ...bundled, supportsStorageStartup: true }
        : resolveDeployedLCodeAgentBinaryCommand(context), context.presentationSurface);
}
function applyPresentationSurfaceToCommand(command: LCodeAgentCommand | null, presentationSurface: LCodeAgentCommandResolverContext["presentationSurface"]): LCodeAgentCommand | null {
    if (!command || presentationSurface !== "desktop") {
        return command;
    }
    const commandArgs = command.args ?? [];
    const args: string[] = [];
    for (let index = 0; index < commandArgs.length; index += 1) {
        const arg = commandArgs[index]!;
        if (arg === "--surface") {
            const nextArg = commandArgs[index + 1];
            if (nextArg !== undefined && !nextArg.startsWith("-")) {
                index += 1;
            }
            continue;
        }
        if (arg.startsWith("--surface=")) {
            continue;
        }
        args.push(arg);
    }
    return { ...command, args: [...args, "--surface", "desktop"], };
}
function wrapLCodeAgentCommandWithStdioTapDevProxy(command: LCodeAgentCommand, workspaceKey: string): LCodeAgentCommand {
    const tapState = readLCodeStdioTapDevState();
    if (!tapState.enabled) {
        return command;
    }
    const tapScript = findUpward("scripts/dev/lcode-stdio-tap.mjs");
    if (!tapScript) {
        debugLog("LCode stdio tap proxy enabled but script not found");
        return command;
    }
    return {
        supportsStorageStartup: command.supportsStorageStartup,
        command: process.execPath,
        args: [
            tapScript,
            "--workspace-key",
            workspaceKey,
            "--log-dir",
            tapState.logDir,
            "--",
            command.command,
            ...(command.args ?? []),
        ],
        cwd: command.cwd,
        env: { ...command.env, ELECTRON_RUN_AS_NODE: "1", },
    };
}
export class LCodeAgentProcessManager {
    private readonly processesByWorkspaceKey = new Map<string, ManagedLCodeAgentProcess>();
    private readonly ownedProcesses = new Set<ManagedLCodeAgentProcess>();
    private readonly startingByWorkspaceKey = new Map<string, Promise<LCodeProtocolClient>>();
    private readonly restartGenerationByWorkspaceKey = new Map<string, number>();
    private readonly runtimeGenerationByWorkspaceKey = new Map<string, number>();
    private readonly availableRuntimeIdentityByWorkspaceKey = new Map<string, string>();
    private readonly startAdmissionAbortControllersByWorkspaceKey = new Map<string, Set<AbortController>>();
    private readonly storageStartupEmitter = new Emitter<{ workspaceKey: string; snapshot: LCodeAgentStorageStartupSnapshot; }>();
    readonly onStorageStartupChanged = this.storageStartupEmitter.event;
    getStorageStartupState(params: { workspacePath: string; workspaceIdentity?: string; }): LCodeAgentStorageStartupSnapshot | null {
        const managed = this.processesByWorkspaceKey.get(resolveWorkspaceKey(params));
        return managed
            ? { generation: managed.runtimeIdentity.generation, state: managed.client.storageStartup.snapshot ?? null, }
            : null;
    }
    private readonly commandResolver: LCodeAgentCommandResolver;
    private readonly presentationSurface: LCodeAgentProcessManagerOptions["presentationSurface"];
    private readonly requestTimeoutMs: number | undefined;
    private readonly processLifecycleReporter: RuntimeProcessLifecycleReporter | undefined;
    private readonly onProcessCleanupCompleted: LCodeAgentProcessManagerOptions["onProcessCleanupCompleted"];
    private readonly resolveSpawnEnv: LCodeAgentProcessManagerOptions["resolveSpawnEnv"];
    private readonly waitForSpawnAdmission: LCodeAgentProcessManagerOptions["waitForSpawnAdmission"];
    private readonly spawnFallbackCwd: string | undefined;
    private readonly lane: string | undefined;
    private readonly idleTimeoutMs: number | undefined;
    private readonly runtimeRestartedEmitter = new Emitter<LCodeAgentRuntimeRestartedEvent>();
    private readonly runtimeLifecycleEmitter = new Emitter<LCodeAgentRuntimeLifecycleEvent>();
    private disposeAllInFlight: Promise<void> | undefined;
    private disposed = false;
    readonly onRuntimeRestarted = this.runtimeRestartedEmitter.event;
    readonly onRuntimeLifecycle = this.runtimeLifecycleEmitter.event;
    constructor(options?: LCodeAgentProcessManagerOptions) {
        this.commandResolver = options?.commandResolver ?? resolveDefaultLCodeAgentCommand;
        this.presentationSurface = options?.presentationSurface;
        this.requestTimeoutMs = options?.requestTimeoutMs;
        this.processLifecycleReporter = options?.processLifecycleReporter;
        this.onProcessCleanupCompleted = options?.onProcessCleanupCompleted;
        this.resolveSpawnEnv = options?.resolveSpawnEnv;
        this.waitForSpawnAdmission = options?.waitForSpawnAdmission;
        this.spawnFallbackCwd = options?.spawnFallbackCwd;
        this.lane = options?.lane?.trim() || undefined;
        this.idleTimeoutMs =
            options?.idleTimeoutMs && options.idleTimeoutMs > 0 ? options.idleTimeoutMs : undefined;
    }
    private reportProcessLifecycle(callback: (reporter: RuntimeProcessLifecycleReporter) => void): void {
        const reporter = this.processLifecycleReporter;
        if (!reporter) {
            return;
        }
        try {
            callback(reporter);
        }
        catch (error) {
            warnLog("LCode agent process lifecycle reporter failed", error);
        }
    }
    private clearIdleTimer(managed: ManagedLCodeAgentProcess): void {
        if (managed.idleTimer) {
            clearTimeout(managed.idleTimer);
            delete managed.idleTimer;
        }
    }
    private scheduleIdleReclaim(workspaceKey: string, managed: ManagedLCodeAgentProcess): void {
        if (!this.idleTimeoutMs || this.disposed || managed.exited) {
            return;
        }
        this.clearIdleTimer(managed);
        const timer = setTimeout(() => {
            delete managed.idleTimer;
            if (this.disposed || managed.exited) {
                return;
            }
            if (this.processesByWorkspaceKey.get(workspaceKey) !== managed) {
                return;
            }
            if (managed.client.pendingOperationRequestCount > 0 ||
                managed.client.storageStartup.isWaiting) {
                return;
            }
            log("LCode agent process idle timeout; reclaiming", {
                workspaceKey,
                pid: managed.child.pid,
                runtimeIdentity: managed.runtimeIdentity.identity,
                idleTimeoutMs: this.idleTimeoutMs,
            });
            this.processesByWorkspaceKey.delete(workspaceKey);
            this.reportRuntimeUnavailable(managed);
            void this.cleanupManagedProcessWithRetry(managed, "idle-timeout", "idle-timeout-retry", "idle timeout").catch(() => undefined);
        }, this.idleTimeoutMs);
        timer.unref?.();
        managed.idleTimer = timer;
    }
    private recordTerminationIntent(managed: ManagedLCodeAgentProcess, reason: AgentProcessCleanupReason): void {
        if (managed.firstCleanupReason) {
            return;
        }
        managed.firstCleanupReason = reason;
        if (reason === "protocol-close") {
            return;
        }
        managed.terminationIntent = { kind: reason === "request-timeout" ? "watchdog_recycle" : "expected", reason, requestedAt: Date.now(), };
    }
    private reportRuntimeUnavailable(managed: ManagedLCodeAgentProcess): void {
        const workspaceKey = managed.runtimeIdentity.workspaceKey;
        if (this.availableRuntimeIdentityByWorkspaceKey.get(workspaceKey) !==
            managed.runtimeIdentity.identity) {
            return;
        }
        this.availableRuntimeIdentityByWorkspaceKey.delete(workspaceKey);
        this.runtimeLifecycleEmitter.fire({
            workspacePath: managed.workspace.workspacePath,
            ...(managed.workspace.workspaceIdentity
                ? { workspaceIdentity: managed.workspace.workspaceIdentity }
                : {}),
            workspaceKey,
            runtimeIdentity: managed.runtimeIdentity,
            state: "unavailable",
        });
    }
    private reportRuntimeReady(managed: ManagedLCodeAgentProcess): void {
        if (!managed.spawned ||
            managed.exited ||
            managed.readyReported ||
            managed.readyAt == null ||
            typeof managed.child.pid !== "number") {
            return;
        }
        managed.readyReported = true;
        this.reportProcessLifecycle((reporter) => reporter.onReady?.({
            pid: managed.child.pid!,
            provider: LCODE_AGENT_PROVIDER,
            ...(this.lane ? { lane: this.lane } : {}),
            workspacePath: managed.workspace.workspacePath,
            readyAt: managed.readyAt!,
            startupDurationMs: Math.max(0, managed.readyAt! - managed.startedAt),
            runtimeGeneration: managed.runtimeIdentity.generation,
            runtimeInstanceId: managed.runtimeInstanceId,
        }));
    }
    private cleanupManagedProcess(managed: ManagedLCodeAgentProcess, reason: AgentProcessCleanupReason, options: { reportError?: boolean; } = {}): Promise<void> {
        this.recordTerminationIntent(managed, reason);
        this.clearIdleTimer(managed);
        if (managed.cleanupPromise) {
            return managed.cleanupPromise;
        }
        let cleanupCompleted = false;
        const cleanupPromise = managed.client
            .disposeAndWait()
            .then(async () => {
            await this.onProcessCleanupCompleted?.(managed.client);
            cleanupCompleted = true;
            log("LCode agent process cleanup completed", {
                workspaceKey: managed.runtimeIdentity.workspaceKey,
                pid: managed.child.pid,
                runtimeIdentity: managed.runtimeIdentity.identity,
                reason,
            });
        })
            .finally(() => {
            if (managed.cleanupPromise === cleanupPromise) {
                delete managed.cleanupPromise;
            }
            if (cleanupCompleted) {
                this.ownedProcesses.delete(managed);
            }
        });
        managed.cleanupPromise = cleanupPromise;
        if (options.reportError !== false) {
            void cleanupPromise.catch((error) => {
                errorLog("LCode agent process cleanup failed", {
                    workspaceKey: managed.runtimeIdentity.workspaceKey,
                    pid: managed.child.pid,
                    runtimeIdentity: managed.runtimeIdentity.identity,
                    reason,
                    error,
                });
            });
        }
        return cleanupPromise;
    }
    private async cleanupManagedProcessForShutdown(managed: ManagedLCodeAgentProcess): Promise<void> {
        await this.cleanupManagedProcessWithRetry(managed, "manager-dispose", "manager-dispose-retry", "manager dispose");
    }
    private async cleanupManagedProcessWithRetry(managed: ManagedLCodeAgentProcess, reason: AgentProcessCleanupReason, retryReason: AgentProcessCleanupReason, retryScope: string): Promise<void> {
        try {
            await this.cleanupManagedProcess(managed, reason, { reportError: false });
        }
        catch (firstError) {
            const cleanupError = firstError as NodeJS.ErrnoException;
            warnLog(`LCode agent process cleanup retrying during ${retryScope}`, {
                workspaceKey: managed.runtimeIdentity.workspaceKey,
                pid: managed.child.pid,
                runtimeIdentity: managed.runtimeIdentity.identity,
                cleanupStage: reason,
                errorName: firstError instanceof Error ? firstError.name || "Error" : "UnknownError",
                ...(typeof cleanupError.code === "string" ? { errorCode: cleanupError.code } : {}),
                error: firstError,
            });
            try {
                await this.cleanupManagedProcess(managed, retryReason, { reportError: false });
            }
            catch (finalError) {
                errorLog("LCode agent process cleanup failed", {
                    workspaceKey: managed.runtimeIdentity.workspaceKey,
                    pid: managed.child.pid,
                    runtimeIdentity: managed.runtimeIdentity.identity,
                    reason: retryReason,
                    retryScope,
                    error: finalError,
                });
                throw finalError;
            }
        }
    }
    async getClient(params: { workspacePath: string; workspaceIdentity?: string; }): Promise<LCodeProtocolClient> {
        if (this.disposed) {
            throw new Error("LCode agent process manager is disposed.");
        }
        const workspaceKey = resolveWorkspaceKey(params);
        const existing = this.processesByWorkspaceKey.get(workspaceKey);
        if (existing && !existing.child.killed) {
            return existing.client;
        }
        const starting = this.startingByWorkspaceKey.get(workspaceKey);
        if (starting) {
            const waitStartedAt = Date.now();
            log("LCode agent process start already in progress", { workspaceKey, });
            const client = await starting;
            log("LCode agent process start wait completed", { workspaceKey, durationMs: Date.now() - waitStartedAt, });
            return client;
        }
        const startGeneration = this.restartGenerationByWorkspaceKey.get(workspaceKey) ?? 0;
        const admissionAbortController = new AbortController();
        let controllers = this.startAdmissionAbortControllersByWorkspaceKey.get(workspaceKey);
        if (!controllers) {
            controllers = new Set<AbortController>();
            this.startAdmissionAbortControllersByWorkspaceKey.set(workspaceKey, controllers);
        }
        controllers.add(admissionAbortController);
        const startPromise = this.startClient(params, workspaceKey, startGeneration, admissionAbortController.signal);
        this.startingByWorkspaceKey.set(workspaceKey, startPromise);
        try {
            return await startPromise;
        }
        finally {
            controllers.delete(admissionAbortController);
            if (controllers.size === 0) {
                this.startAdmissionAbortControllersByWorkspaceKey.delete(workspaceKey);
            }
            if (this.startingByWorkspaceKey.get(workspaceKey) === startPromise) {
                this.startingByWorkspaceKey.delete(workspaceKey);
            }
        }
    }
    getExistingClient(params: { workspacePath: string; workspaceIdentity?: string; }): LCodeProtocolClient | undefined {
        const managed = this.processesByWorkspaceKey.get(resolveWorkspaceKey(params));
        return managed && !managed.child.killed ? managed.client : undefined;
    }
    listManagedProcesses(): Array<{ pid: number; workspacePath: string; workspaceIdentity?: string; lane?: string; client: LCodeProtocolClient; }> {
        const result: Array<{
            pid: number;
            workspacePath: string;
            workspaceIdentity?: string;
            lane?: string;
            client: LCodeProtocolClient;
        }> = [];
        for (const managed of this.processesByWorkspaceKey.values()) {
            if (managed.exited || managed.child.killed || typeof managed.child.pid !== "number")
                continue;
            result.push({
                pid: managed.child.pid,
                workspacePath: managed.workspace.workspacePath,
                ...(managed.workspace.workspaceIdentity
                    ? { workspaceIdentity: managed.workspace.workspaceIdentity }
                    : {}),
                ...(this.lane ? { lane: this.lane } : {}),
                client: managed.client,
            });
        }
        return result;
    }
    markReady(params: { workspacePath: string; workspaceIdentity?: string; }, client: LCodeProtocolClient): void {
        const managed = this.processesByWorkspaceKey.get(resolveWorkspaceKey(params));
        if (!managed || managed.client !== client || managed.readyAt != null || managed.exited) {
            return;
        }
        managed.readyAt = Date.now();
        this.reportRuntimeReady(managed);
    }
    private async startClient(params: { workspacePath: string; workspaceIdentity?: string; }, workspaceKey: string, startGeneration: number, admissionSignal: AbortSignal): Promise<LCodeProtocolClient> {
        const startStartedAt = Date.now();
        const resolveCommandStartedAt = Date.now();
        const command = await this.commandResolver({ ...params, ...(this.presentationSurface ? { presentationSurface: this.presentationSurface } : {}), workspaceKey, });
        const resolveCommandDurationMs = Date.now() - resolveCommandStartedAt;
        if (!command) {
            throw new Error("LCode agent server command is not configured. Set LCODE_AGENT_SERVER_COMMAND before integration.");
        }
        if (admissionSignal.aborted) {
            throw admissionSignal.reason ?? new Error("LCode agent process start was cancelled.");
        }
        const effectiveCommand = wrapLCodeAgentCommandWithStdioTapDevProxy(command, workspaceKey);
        log("LCode agent command resolved", {
            workspaceKey,
            command: command.command,
            effectiveCommand: effectiveCommand.command,
            resolveCommandDurationMs,
        });
        await this.waitForSpawnAdmission?.({ ...params, workspaceKey, signal: admissionSignal });
        const spawnEnv = (await this.resolveSpawnEnv?.({ ...params, workspaceKey })) ?? {};
        if (this.disposed) {
            throw new Error("LCode agent process manager is disposed.");
        }
        if ((this.restartGenerationByWorkspaceKey.get(workspaceKey) ?? 0) !== startGeneration) {
            throw new Error("LCode agent process start was cancelled.");
        }
        const spawnPreflight = await buildLCodeAgentSpawnPreflight(effectiveCommand, params.workspacePath, this.spawnFallbackCwd);
        admissionSignal.throwIfAborted();
        await this.waitForSpawnAdmission?.({ ...params, workspaceKey, signal: admissionSignal });
        if (this.disposed) {
            throw new Error("LCode agent process manager is disposed.");
        }
        if ((this.restartGenerationByWorkspaceKey.get(workspaceKey) ?? 0) !== startGeneration) {
            throw new Error("LCode agent process start was cancelled.");
        }
        const runtimeEnv = resolveLCodeRuntimeEnv(process.env);
        log("LCode agent spawn preflight", { workspaceKey, spawnPreflight, });
        const spawnRequestedAt = Date.now();
        const child = spawn(effectiveCommand.command, spawnPreflight.args, {
            cwd: spawnPreflight.cwd,
            detached: shouldSpawnInDetachedProcessGroup(),
            env: {
                ...sanitizeLCodeRuntimeEnv(process.env),
                [LCODE_RUNTIME_ENV_KEY]: runtimeEnv,
                ...spawnEnv,
                ...effectiveCommand.env,
                ...buildAgentWorkspaceIdentityEnv(params.workspaceIdentity),
                ...buildE2EAgentCoverageEnv(),
            },
            stdio: ["pipe", "pipe", "pipe"],
        });
        const startedAt = Date.now();
        const stderrTail = createAgentStderrTail();
        const transport = new LCodeStdioTransport(child, {
            onStderrLine: (line) => {
                const diagnostic = parseLCodeProcessDiagnostic(line);
                if (diagnostic && typeof child.pid === "number") {
                    this.reportProcessLifecycle((reporter) => reporter.onException?.({
                        pid: child.pid!,
                        provider: LCODE_AGENT_PROVIDER,
                        ...(this.lane ? { lane: this.lane } : {}),
                        workspacePath: params.workspacePath,
                        runtimeGeneration,
                        runtimeInstanceId,
                        diagnostic: {
                            ...diagnostic,
                            name: redactAgentDiagnostic(diagnostic.name).slice(0, LCODE_PROCESS_DIAGNOSTIC_NAME_MAX_CHARS),
                            message: redactAgentDiagnostic(diagnostic.message).slice(0, LCODE_PROCESS_DIAGNOSTIC_MESSAGE_MAX_CHARS),
                            ...(diagnostic.stack !== undefined
                                ? {
                                    stack: redactAgentDiagnostic(diagnostic.stack).slice(0, LCODE_PROCESS_DIAGNOSTIC_STACK_MAX_CHARS),
                                }
                                : {}),
                        },
                    }));
                    return;
                }
                stderrTail.append(line);
                debugLog(line);
            },
            ownedProcessStartedAtMs: spawnRequestedAt,
            ...(process.platform !== "win32" && child.pid ? { ownedProcessGroupId: child.pid } : {}),
        });
        const client = new LCodeProtocolClient(transport, { requireStorageStartup: effectiveCommand.supportsStorageStartup, requestTimeoutMs: this.requestTimeoutMs, });
        const runtimeGeneration = (this.runtimeGenerationByWorkspaceKey.get(workspaceKey) ?? 0) + 1;
        this.runtimeGenerationByWorkspaceKey.set(workspaceKey, runtimeGeneration);
        const runtimeInstanceId = `agent-${randomUUID()}`;
        const runtimeIdentity: LCodeAgentRuntimeIdentity = {
            generation: runtimeGeneration,
            identity: this.lane
                ? `${workspaceKey}:${runtimeGeneration}:${child.pid ?? "unknown"}:${this.lane}`
                : `${workspaceKey}:${runtimeGeneration}:${child.pid ?? "unknown"}`,
            ...(typeof child.pid === "number" ? { processId: child.pid } : {}),
            ...(this.lane ? { lane: this.lane } : {}),
            workspaceKey,
        };
        const managed: ManagedLCodeAgentProcess = {
            child,
            client,
            exited: false,
            readyReported: false,
            runtimeIdentity,
            runtimeInstanceId,
            spawned: false,
            startedAt,
            workspace: {
                workspacePath: params.workspacePath,
                ...(params.workspaceIdentity ? { workspaceIdentity: params.workspaceIdentity } : {}),
            },
        };
        this.processesByWorkspaceKey.set(workspaceKey, managed);
        this.ownedProcesses.add(managed);
        const publishStorage = () => {
            if (this.processesByWorkspaceKey.get(workspaceKey) !== managed)
                return;
            if (client.storageStartup.isWaiting)
                this.clearIdleTimer(managed);
            else if (client.storageStartup.snapshot?.phase === "ready" &&
                client.pendingOperationRequestCount === 0) {
                this.scheduleIdleReclaim(workspaceKey, managed);
            }
            this.storageStartupEmitter.fire({ workspaceKey, snapshot: { generation: runtimeGeneration, state: client.storageStartup.snapshot ?? null }, });
        };
        client.storageStartup.onDidChange(publishStorage);
        publishStorage();
        if (this.idleTimeoutMs) {
            client.onPendingRequestsDrained(() => this.scheduleIdleReclaim(workspaceKey, managed));
        }
        child.once("spawn", () => {
            managed.spawned = true;
            if (runtimeGeneration > 1 && this.processesByWorkspaceKey.get(workspaceKey) === managed) {
                this.runtimeRestartedEmitter.fire({ workspaceKey, runtimeIdentity });
            }
            if (this.processesByWorkspaceKey.get(workspaceKey) === managed) {
                this.availableRuntimeIdentityByWorkspaceKey.set(workspaceKey, runtimeIdentity.identity);
                this.runtimeLifecycleEmitter.fire({
                    workspacePath: params.workspacePath,
                    ...(params.workspaceIdentity ? { workspaceIdentity: params.workspaceIdentity } : {}),
                    workspaceKey,
                    runtimeIdentity,
                    state: "available",
                });
            }
            if (typeof child.pid === "number") {
                this.reportProcessLifecycle((reporter) => reporter.onSpawn({
                    pid: child.pid!,
                    provider: LCODE_AGENT_PROVIDER,
                    ...(this.lane ? { lane: this.lane } : {}),
                    workspacePath: params.workspacePath,
                    command: effectiveCommand.command,
                    args: effectiveCommand.args ?? [],
                    startedAt,
                    runtimeGeneration,
                    runtimeInstanceId,
                }));
            }
            this.reportRuntimeReady(managed);
            log("LCode agent process started", {
                workspaceKey,
                command: effectiveCommand.command,
                cwd: spawnPreflight.cwd,
                pid: child.pid,
                durationMs: Date.now() - startStartedAt,
            });
        });
        child.once("error", (error) => {
            errorLog(`LCode agent process error${this.processLifecycleReporter?.onError ? ` ${LCODE_AGENT_LIFECYCLE_LOG_MARKER}` : ""}`, {
                workspaceKey,
                pid: child.pid,
                runtimeIdentity: runtimeIdentity.identity,
                errorName: error.name,
                errorMessage: error.message,
                errorStack: error.stack,
                spawnPreflight,
            });
            const errno = error as NodeJS.ErrnoException;
            this.reportProcessLifecycle((reporter) => reporter.onError?.({
                pid: typeof child.pid === "number" ? child.pid : null,
                provider: LCODE_AGENT_PROVIDER,
                ...(this.lane ? { lane: this.lane } : {}),
                workspacePath: params.workspacePath,
                command: effectiveCommand.command,
                args: effectiveCommand.args ?? [],
                errorName: error.name || "Error",
                ...(typeof errno.code === "string" ? { errorCode: errno.code } : {}),
                errorMessage: error.message,
                ...(error.stack ? { errorStack: error.stack } : {}),
                runtimeGeneration,
                runtimeInstanceId,
                occurredAt: Date.now(),
            }));
            if (child.pid == null) {
                this.ownedProcesses.delete(managed);
            }
        });
        child.once("exit", async (code, signal) => {
            managed.exited = true;
            this.clearIdleTimer(managed);
            const endedAt = Date.now();
            const terminationKind = managed.terminationIntent?.kind ?? "unexpected";
            const terminationReason = managed.terminationIntent?.reason ?? managed.firstCleanupReason;
            await transport.waitForStderrDrain();
            const stderr = stderrTail.snapshot();
            const exitContext = {
                workspaceKey,
                pid: child.pid,
                runtimeIdentity: runtimeIdentity.identity,
                code,
                signal,
                terminationKind,
                terminationReason,
            };
            log("LCode agent process exited", exitContext);
            if (terminationKind === "unexpected") {
                errorLog(`LCode agent process exited unexpectedly${this.processLifecycleReporter ? ` ${LCODE_AGENT_LIFECYCLE_LOG_MARKER}` : ""}`, { ...exitContext, stderr, });
            }
            if (typeof child.pid === "number") {
                this.reportProcessLifecycle((reporter) => reporter.onExit({
                    pid: child.pid!,
                    provider: LCODE_AGENT_PROVIDER,
                    ...(this.lane ? { lane: this.lane } : {}),
                    workspacePath: params.workspacePath,
                    exitCode: code,
                    signal,
                    endedAt,
                    terminationKind,
                    runtimeReady: managed.readyAt != null,
                    ...(terminationReason ? { terminationReason } : {}),
                    runtimeGeneration,
                    runtimeInstanceId,
                    uptimeMs: Math.max(0, endedAt - startedAt),
                    stderrLineCount: stderr.lineCount,
                    ...(terminationKind === "unexpected" && stderr.tail.length > 0
                        ? { stderrTail: stderr.tail }
                        : {}),
                }));
            }
        });
        client.onRequestTimeout((event) => {
            if (this.processesByWorkspaceKey.get(workspaceKey) !== managed) {
                return;
            }
            if (event.method === "workspace/cancelGenerateText") {
                warnLog("LCode agent cancel notification timed out; keeping client (best-effort control plane)", {
                    workspaceKey,
                    method: event.method,
                    requestId: event.requestId,
                    timeoutMs: event.timeoutMs,
                    pid: child.pid,
                });
                return;
            }
            warnLog("LCode agent request timed out; disposing stale protocol client", {
                workspaceKey,
                method: event.method,
                requestId: event.requestId,
                timeoutMs: event.timeoutMs,
                pid: child.pid,
            });
            this.processesByWorkspaceKey.delete(workspaceKey);
            this.reportRuntimeUnavailable(managed);
            void this.cleanupManagedProcessWithRetry(managed, "request-timeout", "request-timeout", "request timeout").catch(() => undefined);
        });
        client.onClose(() => {
            const wasActiveClient = this.processesByWorkspaceKey.get(workspaceKey) === managed;
            log("LCode agent protocol client closed", {
                workspaceKey,
                pid: child.pid,
                runtimeIdentity: runtimeIdentity.identity,
                wasActiveClient,
            });
            if (wasActiveClient) {
                this.processesByWorkspaceKey.delete(workspaceKey);
            }
            this.reportRuntimeUnavailable(managed);
            if (this.ownedProcesses.has(managed)) {
                void this.cleanupManagedProcessWithRetry(managed, "protocol-close", "protocol-close", "protocol close").catch(() => undefined);
            }
        });
        return client;
    }
    async getRuntimeIdentity(params: { workspacePath: string; workspaceIdentity?: string; }): Promise<LCodeAgentRuntimeIdentity> {
        const workspaceKey = resolveWorkspaceKey(params);
        const managed = this.processesByWorkspaceKey.get(workspaceKey);
        if (!managed || managed.exited || managed.child.killed) {
            throw new Error("LCode agent runtime identity is unavailable.");
        }
        return managed.runtimeIdentity;
    }
    async canStart(params: { workspacePath: string; workspaceIdentity?: string; }): Promise<{ available: boolean; workspaceKey: string; reason?: string; }> {
        const workspaceKey = resolveWorkspaceKey(params);
        try {
            const command = await this.commandResolver({
                ...params,
                ...(this.presentationSurface ? { presentationSurface: this.presentationSurface } : {}),
                workspaceKey,
            });
            return command
                ? { available: true, workspaceKey }
                : {
                    available: false,
                    workspaceKey,
                    reason: "LCODE_AGENT_SERVER_COMMAND is not configured",
                };
        }
        catch (error) {
            return { available: false, workspaceKey, reason: error instanceof Error ? error.message : String(error), };
        }
    }
    async disposeWorkspace(params: { workspacePath: string; workspaceIdentity?: string; }): Promise<void> {
        const workspaceKey = resolveWorkspaceKey(params);
        this.restartGenerationByWorkspaceKey.set(workspaceKey, (this.restartGenerationByWorkspaceKey.get(workspaceKey) ?? 0) + 1);
        this.abortPendingStarts(workspaceKey);
        const managed = this.processesByWorkspaceKey.get(workspaceKey);
        this.processesByWorkspaceKey.delete(workspaceKey);
        if (managed) {
            this.reportRuntimeUnavailable(managed);
            await this.cleanupManagedProcessWithRetry(managed, "workspace-dispose", "workspace-dispose-retry", "workspace dispose");
        }
    }
    private abortPendingStarts(workspaceKey: string, reason = new Error("LCode agent process start was cancelled.")): void {
        const controllers = this.startAdmissionAbortControllersByWorkspaceKey.get(workspaceKey);
        if (!controllers) {
            return;
        }
        for (const controller of controllers) {
            controller.abort(reason);
        }
    }
    private abortAllPendingStarts(reason = new Error("LCode agent process manager is disposed.")): void {
        for (const workspaceKey of this.startAdmissionAbortControllersByWorkspaceKey.keys()) {
            this.abortPendingStarts(workspaceKey, reason);
        }
    }
    disposeAll(): void {
        this.disposed = true;
        this.storageStartupEmitter.dispose();
        this.abortAllPendingStarts();
        for (const managed of this.ownedProcesses) {
            this.recordTerminationIntent(managed, "manager-dispose");
            this.reportRuntimeUnavailable(managed);
            managed.client.dispose();
        }
        this.processesByWorkspaceKey.clear();
        this.startingByWorkspaceKey.clear();
    }
    async disposeAllAndWait(): Promise<void> {
        if (this.disposeAllInFlight) {
            return this.disposeAllInFlight;
        }
        this.disposed = true;
        this.storageStartupEmitter.dispose();
        this.abortAllPendingStarts();
        const managedProcesses = [...this.ownedProcesses];
        for (const managed of managedProcesses) {
            this.reportRuntimeUnavailable(managed);
        }
        this.processesByWorkspaceKey.clear();
        this.startingByWorkspaceKey.clear();
        this.disposeAllInFlight = Promise.all(managedProcesses.map((managed) => this.cleanupManagedProcessForShutdown(managed))).then(() => undefined);
        try {
            await this.disposeAllInFlight;
        }
        finally {
            this.disposeAllInFlight = undefined;
        }
    }
}
