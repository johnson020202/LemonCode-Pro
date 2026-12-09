import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import { Emitter } from "@lcode/rpc";
import type { LCodeProtocolMessage } from "@lcode/shared";
import { lcodeProtocolMessageSchema } from "@lcode/shared";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import type { LCodeProtocolTransport, LCodeProtocolTransportClosedEvent } from "./lcodeProtocolTransport.js";
import { captureProcessGroupSnapshot, captureExitedRootDescendantsSnapshotAsync, captureProcessTreeSnapshotAsync, terminateProcessTree, terminateProcessTreeAndWait } from "#src/process/processTreeTerminator.js";
import type { ProcessTreeSnapshot } from "#src/process/processTreeTerminator.js";
import { AgentStderrCollector, EXIT_STDERR_DRAIN_MS } from "./agentStderrCollector.js";
interface LCodeStdioTransportOptions { onStderrLine?: (line: string) => void; ownedProcessGroupId?: number; ownedProcessStartedAtMs?: number; }
const STDIO_EOF_EXIT_WAIT_MS = 1800;
const DISPOSE_STDERR_DRAIN_MS = 3250;
const E2E_COVERAGE_STDIO_EOF_EXIT_WAIT_MS = 5000;
const PROCESS_TREE_FORCE_AFTER_MS = 2000;
const PROCESS_TREE_WINDOWS_TASKKILL_TIMEOUT_MS = 1000;
const PROCESS_TREE_WINDOWS_EXIT_OBSERVATION_GRACE_MS = 250;
const processTreeLogger = createServiceLogger("lcode-agent-process-tree");
export class LCodeStdioTransport implements LCodeProtocolTransport {
    readonly kind = "stdio" as const;
    private readonly messageEmitter = new Emitter<LCodeProtocolMessage>();
    private readonly closeEmitter = new Emitter<LCodeProtocolTransportClosedEvent>();
    private readonly stderrCollector: AgentStderrCollector;
    private readonly stdoutDecoder = new StringDecoder("utf8");
    private stdoutBuffer = "";
    private stdoutFlushed = false;
    private readersDisposed = false;
    private disposed = false;
    private closed = false;
    private disposeAndWaitPromise: Promise<void> | undefined;
    private cleanupProcessTreeSnapshot: ProcessTreeSnapshot | undefined;
    private cleanupAttemptCount = 0;
    private childExitedAtMs: number | undefined;
    readonly onMessage = this.messageEmitter.event;
    readonly onClose = this.closeEmitter.event;
    constructor(private readonly child: ChildProcessWithoutNullStreams, private readonly options?: LCodeStdioTransportOptions) {
        this.stderrCollector = new AgentStderrCollector(child.stderr, options?.onStderrLine);
        child.stdout.on("data", this.handleStdoutData);
        child.stdout.once("end", this.handleStdoutEnd);
        child.stdout.once("close", this.handleStdoutEnd);
        child.stdin.on("error", (error) => this.handleStreamError("stdin", error));
        child.stdout.on("error", (error) => this.handleStreamError("stdout", error));
        child.once("exit", (code, signal) => {
            this.childExitedAtMs = Date.now();
            this.fireClose({ code, signal });
            this.disposeReaders();
            void this.waitForStderrDrain();
        });
        child.once("error", (error) => {
            this.fireClose({ reason: error.message });
            this.disposeReaders();
            void this.waitForStderrDrain();
        });
    }
    async send(message: LCodeProtocolMessage): Promise<void> {
        if (this.disposed || this.closed || this.child.killed || !this.child.stdin.writable) {
            throw new Error("LCode agent stdio transport is closed");
        }
        const frame = `${JSON.stringify(message)}\n`;
        await new Promise<void>((resolve, reject) => {
            this.child.stdin.write(frame, (error) => {
                if (error) {
                    reject(error);
                    return;
                }
                resolve();
            });
        });
    }
    dispose(): void {
        if (this.disposed) {
            return;
        }
        this.disposed = true;
        this.disposeLocalResources();
        void this.stderrCollector.waitForDrain(DISPOSE_STDERR_DRAIN_MS);
        if (!this.hasChildExited()) {
            const ownedProcessGroupId = this.options?.ownedProcessGroupId;
            terminateProcessTree(this.child, ownedProcessGroupId ? { ownedProcessGroupId } : {});
        }
    }
    disposeAndWait(): Promise<void> {
        if (!this.disposeAndWaitPromise) {
            const inFlight = this.disposeAndWaitOnce().finally(() => {
                if (this.disposeAndWaitPromise === inFlight) {
                    this.disposeAndWaitPromise = undefined;
                }
            });
            this.disposeAndWaitPromise = inFlight;
        }
        return this.disposeAndWaitPromise;
    }
    waitForStderrDrain(): Promise<void> {
        return this.stderrCollector.waitForDrain();
    }
    private async disposeAndWaitOnce(): Promise<void> {
        if (!this.disposed) {
            this.disposed = true;
            this.disposeLocalResources();
        }
        this.cleanupAttemptCount += 1;
        const cleanupStartedAtMs = Date.now();
        const forceBudgetMs = this.cleanupAttemptCount > 1 ? 0 : PROCESS_TREE_FORCE_AFTER_MS;
        const windowsCleanupDeadlineAtMs = process.platform === "win32"
            ? cleanupStartedAtMs +
                forceBudgetMs +
                PROCESS_TREE_WINDOWS_TASKKILL_TIMEOUT_MS +
                PROCESS_TREE_WINDOWS_EXIT_OBSERVATION_GRACE_MS
            : undefined;
        this.cleanupProcessTreeSnapshot ??= await this.captureCleanupSnapshot(windowsCleanupDeadlineAtMs);
        const processTreeSnapshot = this.cleanupProcessTreeSnapshot;
        if (!this.hasChildExited()) {
            this.requestStdioClose();
            const configuredEofWaitMs = process.env.LCODE_E2E_COVERAGE === "1"
                ? E2E_COVERAGE_STDIO_EOF_EXIT_WAIT_MS
                : STDIO_EOF_EXIT_WAIT_MS;
            const remainingCleanupMs = windowsCleanupDeadlineAtMs === undefined
                ? configuredEofWaitMs
                : Math.max(windowsCleanupDeadlineAtMs - Date.now(), 0);
            await this.waitForChildExit(Math.min(configuredEofWaitMs, remainingCleanupMs));
        }
        const terminationResult = await terminateProcessTreeAndWait(this.child, {
            ...(this.options?.ownedProcessGroupId
                ? { ownedProcessGroupId: this.options.ownedProcessGroupId }
                : {}),
            ...(this.options?.ownedProcessStartedAtMs
                ? {
                    ownedProcessStartedAtMs: this.options.ownedProcessStartedAtMs,
                    ownedProcessExitedAtMs: this.childExitedAtMs ?? Date.now(),
                }
                : {}),
            ...(processTreeSnapshot ? { snapshot: processTreeSnapshot } : {}),
            log: processTreeLogger,
            windowsTaskkillTimeoutMs: PROCESS_TREE_WINDOWS_TASKKILL_TIMEOUT_MS,
            ...(windowsCleanupDeadlineAtMs === undefined ? {} : { windowsCleanupDeadlineAtMs }),
            forceAfterMs: Math.max(forceBudgetMs - (Date.now() - cleanupStartedAtMs), 0),
        });
        const remainingPids = terminationResult.remainingPids;
        await this.stderrCollector.waitForDrain(windowsCleanupDeadlineAtMs === undefined
            ? undefined
            : Math.max(0, Math.min(EXIT_STDERR_DRAIN_MS, windowsCleanupDeadlineAtMs - Date.now())));
        if (remainingPids.length > 0) {
            throw new Error(`runtime process tree cleanup incomplete; remaining pid=${[...new Set(remainingPids)].join(",")}`);
        }
    }
    private readonly handleStdoutData = (chunk: Buffer | string): void => {
        if (this.closed) {
            return;
        }
        this.stdoutBuffer += typeof chunk === "string" ? chunk : this.stdoutDecoder.write(chunk);
        this.drainStdoutFrames();
    };
    private readonly handleStdoutEnd = (): void => {
        if (this.stdoutFlushed) {
            return;
        }
        this.stdoutFlushed = true;
        this.stdoutBuffer += this.stdoutDecoder.end();
        const trailing = this.stdoutBuffer;
        this.stdoutBuffer = "";
        if (trailing.length > 0 && !this.closed) {
            this.handleStdoutFrame(trailing);
        }
        this.fireClose({ reason: "stdout_closed" });
    };
    private drainStdoutFrames(): void {
        let newlineIndex = this.stdoutBuffer.indexOf("\n");
        while (newlineIndex >= 0) {
            const frame = this.stdoutBuffer.slice(0, newlineIndex);
            this.stdoutBuffer = this.stdoutBuffer.slice(newlineIndex + 1);
            this.handleStdoutFrame(frame);
            if (this.closed) {
                return;
            }
            newlineIndex = this.stdoutBuffer.indexOf("\n");
        }
    }
    private handleStdoutFrame(frame: string): void {
        const line = frame.endsWith("\r") ? frame.slice(0, -1) : frame;
        if (line.trim().length === 0) {
            return;
        }
        try {
            const parsed = lcodeProtocolMessageSchema.parse(JSON.parse(line));
            this.messageEmitter.fire(parsed);
        }
        catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            this.fireClose({ reason: `protocol_parse_error: ${reason}` });
        }
    }
    private handleStreamError(stream: "stdin" | "stdout", error: Error): void {
        this.fireClose({ reason: `${stream}_error: ${error.message}` });
    }
    private fireClose(event: LCodeProtocolTransportClosedEvent): void {
        if (this.closed) {
            return;
        }
        this.closed = true;
        this.closeEmitter.fire(event);
    }
    private disposeReaders(): void {
        if (this.readersDisposed) {
            return;
        }
        this.readersDisposed = true;
        this.child.stdout.off("data", this.handleStdoutData);
        this.child.stdout.off("end", this.handleStdoutEnd);
        this.child.stdout.off("close", this.handleStdoutEnd);
        this.child.stdout.resume();
    }
    private disposeLocalResources(): void {
        this.disposeReaders();
        this.messageEmitter.dispose();
        this.closeEmitter.dispose();
    }
    private requestStdioClose(): void {
        if (this.child.stdin.destroyed || !this.child.stdin.writable) {
            return;
        }
        try {
            this.child.stdin.once("error", () => undefined);
            this.child.stdin.end();
        }
        catch {
        }
    }
    private waitForChildExit(timeoutMs: number): Promise<void> {
        if (this.hasChildExited()) {
            return Promise.resolve();
        }
        return new Promise((resolve) => {
            let settled = false;
            let timer: ReturnType<typeof setTimeout> | undefined;
            const settle = () => {
                if (settled) {
                    return;
                }
                settled = true;
                if (timer) {
                    clearTimeout(timer);
                    timer = undefined;
                }
                this.child.off?.("exit", settle);
                resolve();
            };
            this.child.once("exit", settle);
            timer = setTimeout(settle, timeoutMs);
            timer.unref?.();
        });
    }
    private hasChildExited(): boolean {
        return this.child.exitCode !== null || this.child.signalCode !== null;
    }
    private async captureCleanupSnapshot(windowsCleanupDeadlineAtMs?: number): Promise<ProcessTreeSnapshot | undefined> {
        const childHadExited = this.hasChildExited();
        const liveTree = childHadExited
            ? undefined
            : await captureProcessTreeSnapshotAsync(this.child, {
                log: processTreeLogger,
                ...(windowsCleanupDeadlineAtMs === undefined ? {} : { windowsCleanupDeadlineAtMs }),
                ownedProcessStartedAtMs: this.options?.ownedProcessStartedAtMs,
                resolveOwnedProcessExitedAtMs: () => this.childExitedAtMs,
            });
        if (liveTree) {
            return liveTree;
        }
        if (process.platform === "win32" && !childHadExited && this.child.pid) {
            return {
                rootPid: this.child.pid,
                descendantPids: [],
                identities: [],
                identityVerification: "unavailable",
            };
        }
        const processGroupId = this.options?.ownedProcessGroupId;
        if (processGroupId) {
            return captureProcessGroupSnapshot(processGroupId);
        }
        const exitedTree = await captureExitedRootDescendantsSnapshotAsync(this.child.pid ?? 0, {
            log: processTreeLogger,
            ...(windowsCleanupDeadlineAtMs === undefined ? {} : { windowsCleanupDeadlineAtMs }),
            ownedProcessStartedAtMs: this.options?.ownedProcessStartedAtMs,
            ownedProcessExitedAtMs: this.childExitedAtMs ?? Date.now(),
        });
        if (exitedTree) {
            return exitedTree;
        }
        return process.platform === "win32" && this.child.pid
            ? {
                rootPid: this.child.pid,
                descendantPids: [],
                identities: [],
                identityVerification: "unavailable",
            }
            : undefined;
    }
}
