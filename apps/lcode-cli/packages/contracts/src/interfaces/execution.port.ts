import type { BackgroundBashOutputResult } from "@lcode/shared";
import type { ExecutionContext, TraceContext } from "../tracing/tracer.js";
export type ExecutionCommand = { mode: "argv"; file: string; args?: string[]; } | { mode: "shell"; command: string; shell?: true | string; shellProfile?: "posix-bash"; shellOverride?: ExecutionShellSelection; };
export type ExecutionShellDialect = "cmd" | "posix" | "git-bash";
export type ExecutionShellSource = "auto-detected" | "user-config" | "legacy-fallback";
export interface ExecutionShellDisplay { name: string; }
export interface ExecutionShellSelection {
    id?: string;
    label?: string;
    path?: string;
    dialect: ExecutionShellDialect | "legacy-shell";
    source: ExecutionShellSource;
    display: ExecutionShellDisplay;
}
export type ExecutionShellOverride = ExecutionShellSelection;
export type ExecutionEnvBase = "inherit" | "empty";
export interface ExecutionEnvOverlay { base?: ExecutionEnvBase; set?: Record<string, string>; unset?: string[]; }
interface EmbeddedSearchCommandBackend { command: string; args?: string[]; env?: Record<string, string>; }
export interface EmbeddedSearchInternalCliBackend extends EmbeddedSearchCommandBackend { kind: "internal-cli"; }
export interface EmbeddedSearchArgv0DispatchBackend extends EmbeddedSearchCommandBackend { kind: "argv0-dispatch"; }
export interface EmbeddedSearchNativeBinariesBackend { kind: "native-binaries"; findCommand: string; grepCommand: string; rgCommand: string; }
export type EmbeddedSearchBackend = EmbeddedSearchInternalCliBackend | EmbeddedSearchArgv0DispatchBackend | EmbeddedSearchNativeBinariesBackend;
export interface ExecutionEmbeddedSearchPrelude { kind: "embedded-search"; backend: EmbeddedSearchBackend; findAndGrepEnabled?: boolean; }
export interface ExecutionSandboxPolicy {
    enabled: boolean;
    profile?: string;
    dangerouslyDisableSandbox?: boolean;
    metadata?: Record<string, unknown>;
}
export interface ExecutionOutputLimit {
    maxInlineBytes?: number;
    maxBufferBytes?: number;
    persistOutput?: "none" | "on_truncate" | "always";
    maxPersistedBytes?: number;
    maxArtifactBytes?: number;
    killProcessOnPersistedLimit?: boolean;
}
export interface ExecutionRequest {
    command: ExecutionCommand;
    cwd?: string;
    bashPrelude?: ExecutionEmbeddedSearchPrelude;
    captureCwdAfterSuccess?: boolean;
    env?: ExecutionEnvOverlay;
    stdin?: string | Uint8Array;
    timeoutMs?: number;
    outputLimit?: ExecutionOutputLimit;
    sandbox?: ExecutionSandboxPolicy;
    trace?: TraceContext;
}
export type ExecutionStatus = "completed" | "failed" | "timed_out" | "cancelled" | "spawn_error";
export type ExecutionFailureType = "spawn_error" | "timeout" | "cancelled" | "sandbox_violation" | "output_limit" | "unknown";
export interface ExecutionFailure { type: ExecutionFailureType; message: string; cause?: unknown; }
export interface ExecutionStreamResult {
    text: string;
    bytes: number;
    truncated: boolean;
    artifactPath?: string;
    artifactBytes?: number;
    artifactTruncated?: boolean;
}
export interface ExecutionResult {
    status: ExecutionStatus;
    exitCode?: number;
    signal?: string;
    stdout: ExecutionStreamResult;
    stderr: ExecutionStreamResult;
    durationMs: number;
    timedOut: boolean;
    cancelled: boolean;
    startedAt: Date;
    completedAt: Date;
    pid?: number;
    error?: ExecutionFailure;
    resolvedCwd?: string;
}
export interface ExecutionOutputPreview { text: string; fullText: string; totalLines: number; totalBytes: number; linesEstimated: boolean; }
export type ExecutionEvent = { type: "started"; pid?: number; timestamp: Date; } | { type: "stdout" | "stderr"; chunk: Uint8Array; text: string; timestamp: Date; } | {
    type: "progress";
    elapsedMs: number;
    pid?: number;
    stdoutBytes: number;
    stderrBytes: number;
    outputPreview?: ExecutionOutputPreview;
    stdoutTail?: string;
    stderrTail?: string;
    timestamp: Date;
} | { type: "completed"; result: ExecutionResult; timestamp: Date; } | { type: "failed"; error: ExecutionFailure; timestamp: Date; };
export interface ExecutionRunOptions {
    signal?: AbortSignal;
    onEvent?: (event: ExecutionEvent) => void | Promise<void>;
    context?: ExecutionContext;
}
export type BackgroundExecutionStatus = "running" | ExecutionStatus;
export interface BackgroundExecutionStartResult {
    taskId: string;
    status: "running";
    startedAt: Date;
    pid?: number;
    outputPath?: string;
    stderrPersistedOutputPath?: string;
    stdoutPersistedOutputPath?: string;
}
export interface BackgroundExecutionSnapshot {
    taskId: string;
    status: BackgroundExecutionStatus;
    startedAt: Date;
    completedAt?: Date;
    pid?: number;
    stderrBytes?: number;
    stderrTail?: string;
    stdoutBytes?: number;
    stdoutTail?: string;
    outputPath?: string;
    stderrPersistedOutputPath?: string;
    stdoutPersistedOutputPath?: string;
    result?: ExecutionResult;
    error?: ExecutionFailure;
}
export interface ExecutionPort {
    run(request: ExecutionRequest, options?: ExecutionRunOptions): Promise<ExecutionResult>;
    start?(request: ExecutionRequest, options?: ExecutionRunOptions): Promise<BackgroundExecutionStartResult>;
    getBackgroundTask?(taskId: string): Promise<BackgroundExecutionSnapshot | undefined>;
    waitForBackgroundTask?(taskId: string, options?: { signal?: AbortSignal; }): Promise<BackgroundExecutionSnapshot | undefined>;
    readBackgroundBashOutput?(taskId: string, sessionId: string): Promise<BackgroundBashOutputResult>;
    cancelBackgroundTask?(taskId: string): Promise<BackgroundExecutionSnapshot | undefined>;
    close?(): Promise<void>;
}
export interface ProjectExecutionContext {
    environmentId: string;
    revision: number;
    manifestDigest: string;
    executionScope: { workspacePath: string; workspaceIdentity?: string; };
    cwd: string;
    toolPaths: Readonly<Record<string, string>>;
    envOverlay: ExecutionEnvOverlay;
    resourceLeaseToken: string;
}
export interface ProjectEnvironmentResolverPort {
    resolveContext(params: { workspacePath: string; workspaceIdentity?: string; environmentId: string; consumer: string; }): Promise<ProjectExecutionContext>;
}
