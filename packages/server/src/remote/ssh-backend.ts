import { Client as SSHClient } from "ssh2";
import type { ConnectConfig } from "ssh2";
import { createReadStream } from "node:fs";
import { posix } from "node:path";
import { Emitter } from "@lcode/rpc";
import { resolveLCodeRuntimeEnv } from "@lcode/shared";
import type { IRemoteBackend, RemoteDisconnectEvent, RemoteDisconnectReason, RemoteEnvironment, RemoteUploadOptions, StdioStream } from "@lcode/server/remote/backend.js";
import { normalizeRemoteArch, normalizeRemotePlatform, resolveRemotePlatform } from "@lcode/server/remote/detectEnv.js";
import { createCloseEventController } from "@lcode/server/remote/closeEvent.js";
import { buildPosixShellExecCommand, quotePosixShellArg, resolvePosixHomePath } from "@lcode/server/remote/posixShell.js";
import { buildSSHConnectConfig, createKeyboardInteractiveResponder, normalizeSSHConnectError } from "@lcode/server/remote/sshAuth.js";
import { createSSHUploadProgressReporter, formatSSHUploadError, formatSSHUploadLabel, readLocalFileSize } from "@lcode/server/remote/sshUploadProgress.js";
export interface SSHBackendOptions {
    host: string;
    port?: number;
    username: string;
    privateKeyPath?: string;
    privateKey?: string | Buffer;
    privateKeyPassphrase?: string;
    password?: string;
    agent?: string;
}
type SSHUploadFailureKind = "sftp-session" | "sftp-write" | "local-read" | "aborted";
type SSHUploadFailure = Error & { uploadFailureKind?: SSHUploadFailureKind; };
function normalizeUnknownError(error: unknown, fallbackMessage: string): Error {
    if (error instanceof Error) {
        return error;
    }
    if (typeof error === "string" && error.length > 0) {
        return new Error(error);
    }
    return new Error(fallbackMessage);
}
function markSSHUploadFailure(error: unknown, kind: SSHUploadFailureKind, fallbackMessage: string): SSHUploadFailure {
    const normalizedError = normalizeUnknownError(error, fallbackMessage) as SSHUploadFailure;
    normalizedError.uploadFailureKind = kind;
    return normalizedError;
}
function shouldLogSSHDebugMessage(message: string): boolean {
    return !/\bCHANNEL_(?:DATA|EXTENDED_DATA|WINDOW_ADJUST)\b/u.test(message);
}
function createUploadAbortError(): Error {
    const error = new Error("Remote upload canceled");
    error.name = "AbortError";
    return error;
}
function throwIfUploadAborted(signal?: AbortSignal): void {
    if (signal?.aborted)
        throw createUploadAbortError();
}
export class SSHBackend implements IRemoteBackend {
    private client: SSHClient;
    private connected = false;
    private readonly config: ConnectConfig;
    private homeDirPromise: Promise<string> | null = null;
    private execUploadOnly = false;
    private disposed = false;
    private hasEverConnected = false;
    private disconnectReported = false;
    private readonly disconnectEmitter = new Emitter<RemoteDisconnectEvent>();
    readonly onDidDisconnect = this.disconnectEmitter.event;
    private readonly onClientError = (error: unknown): void => {
        if (this.disposed) {
            return;
        }
        const normalizedError = normalizeSSHConnectError(error);
        console.error("[ssh] client error:", normalizedError);
        this.reportDisconnect("error", normalizedError);
    };
    private readonly onClientClose = (): void => {
        this.reportDisconnect("close");
    };
    private readonly onClientEnd = (): void => {
        this.reportDisconnect("end");
    };
    constructor(options: SSHBackendOptions) {
        this.client = new SSHClient();
        this.client.on("error", this.onClientError);
        this.client.on("close", this.onClientClose);
        this.client.on("end", this.onClientEnd);
        this.config = buildSSHConnectConfig({
            host: options.host,
            port: options.port,
            username: options.username,
            privateKey: options.privateKey,
            passphrase: options.privateKeyPassphrase,
            password: options.password,
            agent: options.agent,
        });
        if (resolveLCodeRuntimeEnv(process.env) === "development") {
            this.config.debug = (message: string) => {
                if (!shouldLogSSHDebugMessage(message)) {
                    return;
                }
                console.debug(`[ssh2] ${message}`);
            };
        }
        if (typeof options.password === "string" && options.password.length > 0) {
            (this.client as unknown as { on(event: string, listener: (...args: unknown[]) => void): void; }).on("keyboard-interactive", createKeyboardInteractiveResponder(options.password) as unknown as (...args: unknown[]) => void);
        }
    }
    private assertNotDisposed(): void {
        if (this.disposed) {
            throw new Error("SSH backend \u5DF2\u91CA\u653E\uFF0C\u65E0\u6CD5\u91CD\u65B0\u5EFA\u7ACB\u8FDE\u63A5");
        }
    }
    private async ensureConnected(): Promise<void> {
        this.assertNotDisposed();
        if (this.connected)
            return;
        return new Promise((resolve, reject) => {
            const handleReady = () => {
                this.client.off("error", handleConnectError);
                if (this.disposed) {
                    this.client.end();
                    reject(new Error("SSH backend \u5DF2\u91CA\u653E\uFF0C\u65E0\u6CD5\u91CD\u65B0\u5EFA\u7ACB\u8FDE\u63A5"));
                    return;
                }
                this.connected = true;
                this.hasEverConnected = true;
                this.disconnectReported = false;
                resolve();
            };
            const handleConnectError = (error: unknown) => {
                this.client.off("ready", handleReady);
                reject(normalizeSSHConnectError(error));
            };
            this.client.once("ready", handleReady);
            this.client.once("error", handleConnectError);
            this.client.connect(this.config);
        });
    }
    private reportDisconnect(reason: RemoteDisconnectReason, error?: Error): void {
        const shouldReport = !this.disposed && !this.disconnectReported && (this.connected || this.hasEverConnected);
        this.connected = false;
        this.homeDirPromise = null;
        if (!shouldReport) {
            return;
        }
        this.disconnectReported = true;
        this.disconnectEmitter.fire(error ? { reason, error } : { reason });
    }
    async detect(): Promise<RemoteEnvironment> {
        await this.ensureConnected();
        const reportedPlatform = normalizeRemotePlatform(await this.execSimple("uname -s"));
        const arch = normalizeRemoteArch(await this.execSimple("uname -m"));
        const kernelOstype = await this.readKernelOstype();
        const platform = resolveRemotePlatform(reportedPlatform, kernelOstype);
        if (platform !== reportedPlatform) {
            console.warn(`[ssh] detect: uname reported ${reportedPlatform}, but kernel ostype is ${kernelOstype}; fallback to ${platform}`);
        }
        return { platform, arch };
    }
    async upload(localPath: string, remotePath: string, options?: RemoteUploadOptions): Promise<void> {
        throwIfUploadAborted(options?.signal);
        await this.ensureConnected();
        this.assertNotDisposed();
        const resolved = await this.resolveRemotePath(remotePath);
        throwIfUploadAborted(options?.signal);
        this.assertNotDisposed();
        const uploadLabel = formatSSHUploadLabel(resolved);
        console.log(`[ssh] upload: resolved ${uploadLabel} to ${resolved}`);
        const dir = posix.dirname(resolved);
        await this.execSimple(`mkdir -p ${quotePosixShellArg(dir)}`);
        if (this.execUploadOnly) {
            await this.uploadViaExec(localPath, resolved, options);
            return;
        }
        try {
            await this.uploadViaSftp(localPath, resolved, options);
        }
        catch (error) {
            if (!this.shouldFallbackToExecUpload(error)) {
                throw error;
            }
            this.execUploadOnly = true;
            console.warn(`[ssh] upload: switching ${uploadLabel} from sftp to exec pipe after ${this.describeUploadFailure(error)}`);
            await this.uploadViaExec(localPath, resolved, options);
        }
    }
    async exec(command: string): Promise<StdioStream> {
        await this.ensureConnected();
        this.assertNotDisposed();
        return new Promise((resolve, reject) => {
            this.client.exec(buildPosixShellExecCommand(command), (err, channel) => {
                if (err)
                    return reject(err);
                const onClose = createCloseEventController();
                let fired = false;
                const fireOnce = (code: number) => {
                    if (fired)
                        return;
                    fired = true;
                    if (code !== 0) {
                        console.warn(`[ssh] exec channel failed: code=${code}`);
                    }
                    onClose.fire(code ?? 0);
                };
                channel.on("exit", (code: number | null) => {
                    fireOnce(code ?? 0);
                });
                channel.on("close", () => {
                    fireOnce(0);
                });
                resolve({
                    stdin: channel.stdin,
                    stdout: channel,
                    stderr: channel.stderr,
                    onClose: onClose.event,
                });
            });
        });
    }
    async exists(remotePath: string): Promise<boolean> {
        try {
            const resolvedRemotePath = await this.resolveRemotePath(remotePath);
            const result = await this.execSimple(`test -f ${quotePosixShellArg(resolvedRemotePath)} && printf OK`);
            return result.trim() === "OK";
        }
        catch {
            return false;
        }
    }
    async readFile(remotePath: string): Promise<string> {
        const resolvedRemotePath = await this.resolveRemotePath(remotePath);
        return this.execSimple(`cat ${quotePosixShellArg(resolvedRemotePath)}`);
    }
    private execSimple(command: string): Promise<string> {
        this.assertNotDisposed();
        return new Promise((resolve, reject) => {
            this.client.exec(buildPosixShellExecCommand(command), (err, channel) => {
                if (err)
                    return reject(err);
                let stdout = "";
                let stderr = "";
                let done = false;
                let exitCode: number | null = null;
                channel.on("data", (chunk: Buffer) => {
                    stdout += chunk.toString();
                });
                channel.stderr.on("data", (chunk: Buffer) => {
                    stderr += chunk.toString();
                });
                const finish = (code: number) => {
                    if (done)
                        return;
                    done = true;
                    if (code !== 0) {
                        reject(new Error(`Command failed (code ${code}): ${stderr || stdout}`));
                    }
                    else {
                        resolve(stdout);
                    }
                };
                channel.on("exit", (code: number | null) => {
                    exitCode = code ?? 0;
                });
                channel.on("close", (code: number | null) => {
                    const resolvedCode = exitCode ?? code ?? 0;
                    finish(resolvedCode);
                });
            });
        });
    }
    private async resolveHomeDir(): Promise<string> {
        if (this.homeDirPromise) {
            return this.homeDirPromise;
        }
        this.homeDirPromise = this.execSimple("printf %s \"$HOME\"").then((homeDir) => homeDir.trim());
        return this.homeDirPromise;
    }
    private async readKernelOstype(): Promise<string> {
        try {
            return (await this.execSimple("if [ -r /proc/sys/kernel/ostype ]; then cat /proc/sys/kernel/ostype; fi")).trim();
        }
        catch {
            return "";
        }
    }
    private shouldFallbackToExecUpload(error: unknown): boolean {
        const uploadFailureKind = (error as SSHUploadFailure | undefined)?.uploadFailureKind;
        return uploadFailureKind === "sftp-session" || uploadFailureKind === "sftp-write";
    }
    private describeUploadFailure(error: unknown): string {
        const uploadFailureKind = (error as SSHUploadFailure | undefined)?.uploadFailureKind;
        const errorLabel = formatSSHUploadError(error);
        return uploadFailureKind ? `${uploadFailureKind} failure (${errorLabel})` : errorLabel;
    }
    private async uploadViaSftp(localPath: string, resolvedRemotePath: string, options?: RemoteUploadOptions): Promise<void> {
        throwIfUploadAborted(options?.signal);
        this.assertNotDisposed();
        const uploadLabel = formatSSHUploadLabel(resolvedRemotePath);
        const totalBytes = await readLocalFileSize(localPath);
        const progressReporter = createSSHUploadProgressReporter("sftp", uploadLabel, totalBytes);
        const reportProgress = (uploadedBytes: number, force: boolean) => {
            progressReporter(uploadedBytes, force);
            options?.onProgress?.({ uploadedBytes, totalBytes: totalBytes ?? 0 });
        };
        return new Promise((resolve, reject) => {
            this.client.sftp((err, sftp) => {
                if (err) {
                    reject(markSSHUploadFailure(err, "sftp-session", "Failed to open SFTP session"));
                    return;
                }
                console.log(`[ssh] upload: started via sftp for ${uploadLabel} (${localPath} -> ${resolvedRemotePath})`);
                const readStream = createReadStream(localPath);
                const writeStream = sftp.createWriteStream(resolvedRemotePath);
                let transferredBytes = 0;
                let settled = false;
                let suppressFollowupStreamErrors = false;
                const resolveOnce = () => {
                    if (settled) {
                        return;
                    }
                    settled = true;
                    options?.signal?.removeEventListener("abort", abortOnce);
                    reportProgress(transferredBytes, true);
                    console.log(`[ssh] upload: completed via sftp for ${uploadLabel}`);
                    sftp.end();
                    resolve();
                };
                const rejectOnce = (error: unknown, kind: SSHUploadFailureKind, message: string) => {
                    if (settled) {
                        return;
                    }
                    settled = true;
                    options?.signal?.removeEventListener("abort", abortOnce);
                    suppressFollowupStreamErrors = true;
                    readStream.unpipe(writeStream);
                    readStream.destroy();
                    const destroyableWriteStream = writeStream as NodeJS.WritableStream & { destroy?: (error?: Error) => void; };
                    if (typeof destroyableWriteStream.destroy === "function") {
                        destroyableWriteStream.destroy();
                    }
                    sftp.end();
                    reject(markSSHUploadFailure(error, kind, message));
                };
                const abortOnce = () => {
                    rejectOnce(createUploadAbortError(), "aborted", "Remote upload canceled");
                };
                if (options?.signal?.aborted) {
                    abortOnce();
                    return;
                }
                options?.signal?.addEventListener("abort", abortOnce, { once: true });
                readStream.on("data", (chunk: Buffer) => {
                    if (settled) {
                        return;
                    }
                    transferredBytes += chunk.length;
                    reportProgress(transferredBytes, false);
                });
                writeStream.on("close", resolveOnce);
                writeStream.on("error", (error: Error) => {
                    if (settled || suppressFollowupStreamErrors) {
                        return;
                    }
                    rejectOnce(error, "sftp-write", `Failed to write ${resolvedRemotePath} over SFTP`);
                });
                readStream.on("error", (error: Error) => {
                    if (settled || suppressFollowupStreamErrors) {
                        return;
                    }
                    console.error(`[ssh] upload: local read failed for ${uploadLabel}: ${formatSSHUploadError(error)}`);
                    rejectOnce(error, "local-read", `Failed to read local file ${localPath}`);
                });
                readStream.pipe(writeStream);
            });
        });
    }
    private async uploadViaExec(localPath: string, resolvedRemotePath: string, options?: RemoteUploadOptions): Promise<void> {
        const uploadLabel = formatSSHUploadLabel(resolvedRemotePath);
        const totalBytes = await readLocalFileSize(localPath);
        const progressReporter = createSSHUploadProgressReporter("exec", uploadLabel, totalBytes);
        const reportProgress = (uploadedBytes: number, force: boolean) => {
            progressReporter(uploadedBytes, force);
            options?.onProgress?.({ uploadedBytes, totalBytes: totalBytes ?? 0 });
        };
        throwIfUploadAborted(options?.signal);
        const parentDir = posix.dirname(resolvedRemotePath);
        const command = `mkdir -p ${quotePosixShellArg(parentDir)} && cat > ${quotePosixShellArg(resolvedRemotePath)}`;
        console.log(`[ssh] upload: started via exec pipe for ${uploadLabel} (${localPath} -> ${resolvedRemotePath})`);
        const stream = await this.exec(command);
        await new Promise<void>((resolve, reject) => {
            const readStream = createReadStream(localPath);
            const stdin = stream.stdin;
            let transferredBytes = 0;
            let settled = false;
            const finishWithError = (error: Error) => {
                if (settled) {
                    return;
                }
                settled = true;
                options?.signal?.removeEventListener("abort", abortOnce);
                readStream.destroy();
                const destroyableStdin = stdin as NodeJS.WritableStream & { destroy?: (reason?: Error) => void; };
                if (typeof destroyableStdin.destroy === "function") {
                    destroyableStdin.destroy(error);
                }
                else {
                    stdin.end();
                }
                reject(error);
            };
            const abortOnce = () => finishWithError(createUploadAbortError());
            if (options?.signal?.aborted) {
                abortOnce();
                return;
            }
            options?.signal?.addEventListener("abort", abortOnce, { once: true });
            readStream.on("error", (error) => finishWithError(error));
            readStream.on("data", (chunk: Buffer) => {
                transferredBytes += chunk.length;
                reportProgress(transferredBytes, false);
            });
            stdin.on("error", (error: Error) => finishWithError(error));
            readStream.pipe(stdin);
            stream.onClose((code) => {
                if (settled) {
                    return;
                }
                settled = true;
                options?.signal?.removeEventListener("abort", abortOnce);
                reportProgress(transferredBytes, true);
                if (code !== 0) {
                    console.error(`[ssh] upload: exec pipe failed for ${uploadLabel}: exit code ${code}`);
                    reject(new Error(`SSH exec upload failed with exit code ${code}`));
                    return;
                }
                console.log(`[ssh] upload: completed via exec pipe for ${uploadLabel}`);
                resolve();
            });
        });
    }
    private async resolveRemotePath(remotePath: string): Promise<string> {
        const homeDir = await this.resolveHomeDir();
        return resolvePosixHomePath(remotePath, homeDir);
    }
    dispose(): void {
        if (this.disposed) {
            return;
        }
        this.disposed = true;
        this.client.off("close", this.onClientClose);
        this.client.off("end", this.onClientEnd);
        this.client.end();
        this.connected = false;
        this.disconnectEmitter.dispose();
    }
}
