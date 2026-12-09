import { SocketProtocol, ChannelClient } from "@lcode/rpc";
import type { IServiceAccessor } from "@lcode/services";
import { RemoteServiceAccess } from "@lcode/client";
import { SERVICE_AUTHORITY_MODE_ENV, LCODE_APP_VERSION_ENV, LCODE_DESKTOP_CONTEXT_PROMPT_ENABLED_ENV, LCODE_DYNAMIC_WORKFLOW_MODE_ENV, formatLogPrefix, LCODE_REMOTE_HTTP_PROXY_ENV_KEY, LCODE_REMOTE_NO_PROXY_ENV_KEY, LCODE_REMOTE_RUNTIME_NETWORK_AUTHORITY_ENV_KEY } from "@lcode/shared";
import type { IRemoteBackend } from "./backend.js";
import { wrapStdioStream } from "./stdio-socket.js";
import { performHandshake } from "./handshake.js";
import { deployServer } from "./deploy.js";
import type { DeployOptions } from "./deploy.js";
import { assertSupportedRemoteEnvironment } from "@lcode/server/remote/remotePlatformSupport.js";
import { quotePosixShellArg } from "./posixShell.js";
import { formatWslProxyForLog } from "./wslProxy.js";
const BACKEND_DISCONNECT_EXIT_CODE = -1;
export interface ConnectOptions extends DeployOptions {
    clientId?: string;
    handshakeTimeout?: number;
    skipDeploy?: boolean;
    appVersion?: string;
    remoteRuntimeEnv?: Record<string, string | undefined>;
    remoteRuntimeNetwork?: RemoteRuntimeNetworkOptions;
    onDidRemoteClose?: (event: { code: number; }) => void;
}
export interface RemoteRuntimeNetworkOptions { httpProxy?: string; noProxy?: string; authoritative?: boolean; }
export interface RemoteConnection {
    services: IServiceAccessor;
    client: ChannelClient;
    dispose(): void;
    disposeAndWait(options?: { timeoutMs?: number; }): Promise<void>;
}
const REMOTE_RUNTIME_ENV_KEYS = [
    "LCODE_ENV",
    "LCODE_BASE_URL",
    "LCODE_ENDPOINT_ORIGIN",
    "ZAI_OAUTH_ORIGIN",
    "ZAI_BUSINESS_BASE_URL",
    "ZAI_OAUTH_CLIENT_ID",
    LCODE_DESKTOP_CONTEXT_PROMPT_ENABLED_ENV,
    LCODE_DYNAMIC_WORKFLOW_MODE_ENV,
] as const;
export type RemoteRuntimeEnvKey = (typeof REMOTE_RUNTIME_ENV_KEYS)[number];
export type RemoteRuntimeEnv = Partial<Record<RemoteRuntimeEnvKey, string>>;
export function pickRemoteRuntimeEnv(env: Record<string, string | undefined>): RemoteRuntimeEnv {
    const picked: RemoteRuntimeEnv = {};
    for (const key of REMOTE_RUNTIME_ENV_KEYS) {
        const value = env[key]?.trim();
        if (value) {
            picked[key] = value;
        }
    }
    return picked;
}
function createRemoteConnectAbortError(signal: AbortSignal): Error {
    if (signal.reason instanceof Error) {
        return signal.reason;
    }
    const error = new Error("Remote connection canceled");
    error.name = "AbortError";
    return error;
}
function throwIfRemoteConnectAborted(signal: AbortSignal | undefined): void {
    if (signal?.aborted) {
        throw createRemoteConnectAbortError(signal);
    }
}
export async function connectRemote(backend: IRemoteBackend, options?: ConnectOptions): Promise<RemoteConnection> {
    const signal = options?.signal;
    let backendDisposed = false;
    const disposeBackendOnce = () => {
        if (backendDisposed) {
            return;
        }
        backendDisposed = true;
        backend.dispose();
    };
    if (signal?.aborted) {
        disposeBackendOnce();
        throw createRemoteConnectAbortError(signal);
    }
    let removeAbortListener: () => void = () => undefined;
    try {
        const connecting = connectRemoteUnchecked(backend, options);
        if (!signal) {
            return await connecting;
        }
        const aborted = new Promise<never>((_resolve, reject) => {
            const onAbort = () => {
                disposeBackendOnce();
                reject(createRemoteConnectAbortError(signal));
            };
            signal.addEventListener("abort", onAbort, { once: true });
            removeAbortListener = () => signal.removeEventListener("abort", onAbort);
        });
        const guardedConnecting = connecting.then((connection) => {
            if (signal.aborted) {
                connection.dispose();
                throw createRemoteConnectAbortError(signal);
            }
            return connection;
        });
        return await Promise.race([guardedConnecting, aborted]);
    }
    catch (error) {
        disposeBackendOnce();
        throw error;
    }
    finally {
        removeAbortListener();
    }
}
async function connectRemoteUnchecked(backend: IRemoteBackend, options?: ConnectOptions): Promise<RemoteConnection> {
    const clientId = options?.clientId ?? `desktop-${Date.now()}`;
    const log = (...args: unknown[]) => console.log(formatLogPrefix("connectRemote", process.pid), ...args);
    log("detecting remote env...");
    const env = await backend.detect();
    throwIfRemoteConnectAborted(options?.signal);
    log("detected:", env);
    assertSupportedRemoteEnvironment(env);
    const remoteRuntimeNetwork = await resolveRemoteRuntimeNetwork(backend, options?.remoteRuntimeNetwork, log);
    if (!options?.skipDeploy) {
        log("deploying server...");
        await deployServer(backend, env, options);
        throwIfRemoteConnectAborted(options?.signal);
        log("deploy complete");
    }
    log("launching remote server...");
    const stream = await backend.exec(buildRemoteServerCommand(options, remoteRuntimeNetwork));
    throwIfRemoteConnectAborted(options?.signal);
    log("remote server exec started");
    stream.stderr.on("data", (chunk: Buffer) => {
        console.log(`[remote] ${chunk.toString().trimEnd()}`);
    });
    log("performing handshake...");
    const { hello, remaining } = await performHandshake(stream, clientId, options?.handshakeTimeout);
    throwIfRemoteConnectAborted(options?.signal);
    log("handshake done, server version:", hello.version);
    if (remaining && remaining.length > 0) {
        (stream.stdout as NodeJS.ReadableStream & { unshift(chunk: Buffer): void; }).unshift(remaining);
    }
    const socket = wrapStdioStream(stream);
    const protocol = new SocketProtocol(socket);
    const client = new ChannelClient(protocol);
    const services = new RemoteServiceAccess(client);
    let hasReportedRemoteClose = false;
    let hasStreamClosed = false;
    let resolveStreamClosed!: () => void;
    const streamClosed = new Promise<void>((resolve) => {
        resolveStreamClosed = resolve;
    });
    const reportRemoteClose = (code: number) => {
        if (hasReportedRemoteClose) {
            return;
        }
        hasReportedRemoteClose = true;
        options?.onDidRemoteClose?.({ code });
    };
    const backendDisconnectDisposable = backend.onDidDisconnect?.((event) => {
        const errorMessage = event.error?.message;
        log(errorMessage
            ? `remote backend disconnected: ${event.reason}: ${errorMessage}`
            : `remote backend disconnected: ${event.reason}`);
        reportRemoteClose(BACKEND_DISCONNECT_EXIT_CODE);
    });
    const streamCloseDisposable = stream.onClose((code) => {
        hasStreamClosed = true;
        resolveStreamClosed();
        reportRemoteClose(code);
    });
    let disposalStarted = false;
    let backendDisposed = false;
    let disposeAndWaitInFlight: Promise<void> | null = null;
    const beginDisposal = () => {
        if (disposalStarted) {
            return;
        }
        disposalStarted = true;
        backendDisconnectDisposable?.dispose();
        client.dispose();
        protocol.dispose();
        socket.dispose();
    };
    const disposeBackend = () => {
        if (backendDisposed) {
            return;
        }
        backendDisposed = true;
        streamCloseDisposable.dispose();
        backend.dispose();
    };
    const disposeBackendAndWait = async () => {
        if (backendDisposed) {
            return;
        }
        backendDisposed = true;
        streamCloseDisposable.dispose();
        if (backend.disposeAndWait) {
            await backend.disposeAndWait();
            return;
        }
        backend.dispose();
    };
    return {
        services,
        client,
        dispose() {
            beginDisposal();
            disposeBackend();
        },
        disposeAndWait(disposeOptions) {
            if (disposeAndWaitInFlight) {
                return disposeAndWaitInFlight;
            }
            beginDisposal();
            if (backendDisposed || hasStreamClosed) {
                disposeBackend();
                return Promise.resolve();
            }
            const timeoutMs = Math.max(disposeOptions?.timeoutMs ?? 5000, 0);
            disposeAndWaitInFlight = (async () => {
                let timeout: ReturnType<typeof setTimeout> | undefined;
                const deadline = new Promise<"timed-out">((resolve) => {
                    timeout = setTimeout(() => resolve("timed-out"), timeoutMs);
                });
                const result = await Promise.race([streamClosed.then(() => "closed" as const), deadline]);
                if (timeout) {
                    clearTimeout(timeout);
                }
                if (result === "timed-out") {
                    log(`remote stdio close timed out after ${timeoutMs}ms`);
                }
                await disposeBackendAndWait();
            })();
            return disposeAndWaitInFlight;
        },
    };
}
async function resolveRemoteRuntimeNetwork(backend: IRemoteBackend, network: RemoteRuntimeNetworkOptions | undefined, log: (...args: unknown[]) => void): Promise<RemoteRuntimeNetworkOptions | undefined> {
    if (!network || !backend.resolveRuntimeProxy) {
        return undefined;
    }
    if (!network.httpProxy?.trim()) {
        return network;
    }
    try {
        const resolvedProxy = await backend.resolveRuntimeProxy(network.httpProxy);
        if (resolvedProxy !== network.httpProxy) {
            log("resolved remote runtime proxy via wsl-host-gateway", formatWslProxyForLog(network.httpProxy), "->", formatWslProxyForLog(resolvedProxy));
        }
        return { ...network, httpProxy: resolvedProxy };
    }
    catch (error) {
        log("remote runtime proxy resolution failed; using configured endpoint", error instanceof Error ? error.message : String(error));
        return network;
    }
}
function buildRemoteServerCommand(options: ConnectOptions | undefined, remoteRuntimeNetwork: RemoteRuntimeNetworkOptions | undefined): string {
    const envParts = [ `${SERVICE_AUTHORITY_MODE_ENV}="desktop-attached-remote"`, "LCODE_SERVER_RUNTIME_ROOT=\"$HOME/.lcode/server\"", ];
    for (const [key, value] of Object.entries(pickRemoteRuntimeEnv(options?.remoteRuntimeEnv ?? {}))) {
        envParts.push(`${key}=${quotePosixShellArg(value)}`);
    }
    const appVersion = options?.appVersion?.trim();
    if (appVersion) {
        envParts.push(`${LCODE_APP_VERSION_ENV}=${quotePosixShellArg(appVersion)}`);
    }
    if (remoteRuntimeNetwork?.authoritative) {
        envParts.push(`${LCODE_REMOTE_RUNTIME_NETWORK_AUTHORITY_ENV_KEY}='1'`);
        if (remoteRuntimeNetwork.httpProxy !== undefined) {
            envParts.push(`${LCODE_REMOTE_HTTP_PROXY_ENV_KEY}=${quotePosixShellArg(remoteRuntimeNetwork.httpProxy)}`);
        }
        if (remoteRuntimeNetwork.noProxy !== undefined) {
            envParts.push(`${LCODE_REMOTE_NO_PROXY_ENV_KEY}=${quotePosixShellArg(remoteRuntimeNetwork.noProxy)}`);
        }
    }
    return `${envParts.join(" ")} ~/.lcode/server/node ~/.lcode/server/lcode-server.cjs`;
}
