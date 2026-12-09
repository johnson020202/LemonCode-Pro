import { LCodeStorageStartupGate } from "#src/lcode-agent/lcodeStorageStartupGate.js";
import { Emitter } from "@lcode/rpc";
import type { IDisposable } from "@lcode/rpc";
import type { LCodeProtocolMethod, LCodeProtocolNotification, LCodeProtocolRequest, LCodeProtocolRequestId, LCodeProtocolTrace } from "@lcode/shared";
import type { V4Method } from "@lcode/shared/lcode-protocol-v4";
import type { z } from "zod";
import type { LCodeProtocolTransport } from "./lcodeProtocolTransport.js";
type LCodeProtocolClientMethod = LCodeProtocolMethod | V4Method;
interface LCodeProtocolClientOptions { requireStorageStartup?: boolean; requestTimeoutMs?: number; }
interface LCodeProtocolRequestTimeoutEvent { method: LCodeProtocolClientMethod; requestId: LCodeProtocolRequestId; timeoutMs: number; }
interface PendingRequest<T> {
    method: string;
    observation: boolean;
    timeout: ReturnType<typeof setTimeout>;
    resumeTimeout: () => void;
    resolve: (value: T) => void;
    reject: (error: Error) => void;
    resultSchema?: z.ZodType<T>;
    cleanupAbort?: () => void;
}
interface LCodeProtocolClientRequestOptions {
    lifecycle?: "operation" | "observation";
    signal?: AbortSignal;
    trace?: LCodeProtocolTrace;
    timeoutMs?: number;
}
const DEFAULT_LCODE_PROTOCOL_REQUEST_TIMEOUT_MS = 3 * 60000;
class LCodeProtocolClientError extends Error {
    constructor(message: string, readonly code?: number, readonly data?: unknown) {
        super(message);
        this.name = "LCodeProtocolClientError";
    }
}
export class LCodeProtocolRequestTimeoutError extends Error {
    constructor(readonly method: LCodeProtocolClientMethod, readonly requestId: LCodeProtocolRequestId, readonly timeoutMs: number) {
        super(`LCode Protocol request timed out: ${method}`);
        this.name = "LCodeProtocolRequestTimeoutError";
    }
}
export class LCodeProtocolClient implements IDisposable {
    readonly storageStartup: LCodeStorageStartupGate;
    private readonly pending = new Map<string, PendingRequest<unknown>>();
    private readonly notificationEmitter = new Emitter<LCodeProtocolNotification>();
    private readonly requestEmitter = new Emitter<LCodeProtocolRequest>();
    private readonly requestTimeoutEmitter = new Emitter<LCodeProtocolRequestTimeoutEvent>();
    private readonly pendingDrainedEmitter = new Emitter<void>();
    private readonly closeEmitter = new Emitter<void>();
    private readonly disposables: IDisposable[] = [];
    private nextRequestId = 1;
    private disposed = false;
    private readonly requestTimeoutMs: number;
    get isDisposed(): boolean {
        return this.disposed;
    }
    readonly onNotification = this.notificationEmitter.event;
    readonly onRequest = this.requestEmitter.event;
    readonly onRequestTimeout = this.requestTimeoutEmitter.event;
    readonly onPendingRequestsDrained = this.pendingDrainedEmitter.event;
    readonly onClose = this.closeEmitter.event;
    get pendingRequestCount(): number {
        return this.pending.size;
    }
    get pendingOperationRequestCount(): number {
        let count = 0;
        for (const pending of this.pending.values())
            if (!pending.observation)
                count += 1;
        return count;
    }
    constructor(private readonly transport: LCodeProtocolTransport, options?: LCodeProtocolClientOptions) {
        this.storageStartup = new LCodeStorageStartupGate(options?.requireStorageStartup ?? false);
        this.requestTimeoutMs = options?.requestTimeoutMs ?? DEFAULT_LCODE_PROTOCOL_REQUEST_TIMEOUT_MS;
        this.disposables.push(transport.onMessage((message) => this.handleMessage(message)), transport.onClose((event) => {
            this.storageStartup.dispose();
            const suffix = event.reason ? `: ${event.reason}` : "";
            this.rejectAll(new Error(`LCode agent transport closed${suffix}`));
            this.closeEmitter.fire();
        }));
    }
    get transportKind() {
        return this.transport.kind;
    }
    async request<T = unknown>(method: LCodeProtocolClientMethod, params?: unknown, resultSchema?: z.ZodType<T>, options?: LCodeProtocolClientRequestOptions): Promise<T> {
        this.assertNotDisposed();
        if (this.storageStartup.isWaiting)
            await this.storageStartup.wait(options?.signal);
        this.assertNotDisposed();
        options?.signal?.throwIfAborted();
        const id = this.nextRequestId++;
        const requestKey = String(id);
        const requestTimeoutMs = options?.timeoutMs ?? this.requestTimeoutMs;
        const observation = options?.lifecycle === "observation";
        const resultPromise = new Promise<T>((resolve, reject) => {
            const expire = () => {
                const pending = this.pending.get(requestKey);
                pending?.cleanupAbort?.();
                this.deletePending(requestKey);
                const error = new LCodeProtocolRequestTimeoutError(method, id, requestTimeoutMs);
                if (!observation) {
                    this.requestTimeoutEmitter.fire({ method, requestId: id, timeoutMs: requestTimeoutMs });
                }
                reject(error);
            };
            const timeout = setTimeout(expire, requestTimeoutMs);
            const abortHandler = () => {
                const pending = this.pending.get(requestKey);
                if (!pending)
                    return;
                clearTimeout(pending.timeout);
                pending.cleanupAbort?.();
                this.deletePending(requestKey);
                const reason = options?.signal?.reason;
                reject(reason instanceof Error ? reason : new DOMException("Request aborted", "AbortError"));
            };
            const pending: PendingRequest<T> = {
                method,
                observation,
                timeout,
                resumeTimeout: () => {
                    pending.timeout = setTimeout(expire, requestTimeoutMs);
                },
                resolve: resolve as (value: unknown) => void,
                reject,
                resultSchema,
                cleanupAbort: () => options?.signal?.removeEventListener("abort", abortHandler),
            };
            this.pending.set(requestKey, pending as PendingRequest<unknown>);
            if (options?.signal?.aborted) {
                abortHandler();
            }
            else {
                options?.signal?.addEventListener("abort", abortHandler, { once: true });
            }
        });
        if (!this.pending.has(requestKey)) {
            return resultPromise;
        }
        try {
            await this.transport.send({ id, method, params, ...(options?.trace ? { trace: options.trace } : {}), });
        }
        catch (error) {
            const pending = this.pending.get(requestKey);
            if (pending) {
                clearTimeout(pending.timeout);
                pending.cleanupAbort?.();
                this.deletePending(requestKey);
            }
            throw error;
        }
        return resultPromise;
    }
    async notify(method: LCodeProtocolClientMethod, params?: unknown): Promise<void> {
        this.assertNotDisposed();
        await this.transport.send({ method, params });
    }
    async respond(id: LCodeProtocolRequestId, result: unknown): Promise<void> {
        this.assertNotDisposed();
        await this.transport.send({ id, result });
    }
    async respondError(id: LCodeProtocolRequestId, error: { code: number; message: string; data?: unknown; }): Promise<void> {
        this.assertNotDisposed();
        await this.transport.send({ id, error });
    }
    dispose(): void {
        if (this.disposed) {
            return;
        }
        this.disposed = true;
        this.disposeLocalResources();
        this.transport.dispose();
    }
    async disposeAndWait(): Promise<void> {
        const wasDisposed = this.disposed;
        if (!wasDisposed) {
            this.disposed = true;
            this.disposeLocalResources();
        }
        if (this.transport.disposeAndWait) {
            await this.transport.disposeAndWait();
            return;
        }
        if (!wasDisposed) {
            this.transport.dispose();
        }
    }
    private handleMessage(message: unknown): void {
        if (!message || typeof message !== "object") {
            return;
        }
        if ("result" in message && "id" in message) {
            this.resolveResponse((message as { id: LCodeProtocolRequestId; result: unknown; }).id, (message as { result: unknown; }).result);
            return;
        }
        if ("error" in message && "id" in message) {
            const errorMessage = message as {
                id: LCodeProtocolRequestId;
                error: { code: number; message: string; data?: unknown; };
            };
            this.rejectResponse(errorMessage.id, new LCodeProtocolClientError(errorMessage.error.message, errorMessage.error.code, errorMessage.error.data));
            return;
        }
        if ("method" in message && "id" in message) {
            this.requestEmitter.fire(message as LCodeProtocolRequest);
            return;
        }
        if ("method" in message) {
            if (message.method === "startup/storageState" &&
                this.storageStartup.accept((message as LCodeProtocolNotification).params)) {
                for (const pending of this.pending.values()) {
                    clearTimeout(pending.timeout);
                    if (this.storageStartup.snapshot?.phase === "ready")
                        pending.resumeTimeout();
                }
                if (this.storageStartup.snapshot?.phase === "failed") {
                    this.rejectAll(new Error(`SQLite startup failed: ${this.storageStartup.snapshot.errorCode}`));
                }
            }
            this.notificationEmitter.fire(message as LCodeProtocolNotification);
        }
    }
    private resolveResponse(id: LCodeProtocolRequestId, result: unknown): void {
        const requestKey = String(id);
        const pending = this.pending.get(requestKey);
        if (!pending) {
            return;
        }
        clearTimeout(pending.timeout);
        pending.cleanupAbort?.();
        this.deletePending(requestKey);
        try {
            const parsed = pending.resultSchema ? pending.resultSchema.parse(result) : result;
            pending.resolve(parsed);
        }
        catch (error) {
            pending.reject(error instanceof Error
                ? error
                : new Error(`LCode Protocol response parse failed: ${pending.method}`));
        }
    }
    private rejectResponse(id: LCodeProtocolRequestId, error: Error): void {
        const requestKey = String(id);
        const pending = this.pending.get(requestKey);
        if (!pending) {
            return;
        }
        clearTimeout(pending.timeout);
        pending.cleanupAbort?.();
        this.deletePending(requestKey);
        pending.reject(error);
    }
    private rejectAll(error: Error): void {
        const hadPending = this.pendingOperationRequestCount > 0;
        for (const pending of this.pending.values()) {
            clearTimeout(pending.timeout);
            pending.cleanupAbort?.();
            pending.reject(error);
        }
        this.pending.clear();
        if (hadPending && !this.disposed) {
            this.pendingDrainedEmitter.fire();
        }
    }
    private deletePending(requestKey: string): void {
        const pending = this.pending.get(requestKey);
        if (!this.pending.delete(requestKey)) {
            return;
        }
        if (!pending?.observation && this.pendingOperationRequestCount === 0 && !this.disposed) {
            this.pendingDrainedEmitter.fire();
        }
    }
    private disposeLocalResources(): void {
        this.rejectAll(new Error("LCode Protocol client disposed"));
        for (const disposable of this.disposables) {
            disposable.dispose();
        }
        this.disposables.length = 0;
        this.storageStartup.dispose();
        this.notificationEmitter.dispose();
        this.requestEmitter.dispose();
        this.requestTimeoutEmitter.dispose();
        this.pendingDrainedEmitter.dispose();
        this.closeEmitter.dispose();
    }
    private assertNotDisposed(): void {
        if (this.disposed) {
            throw new Error("LCode Protocol client is disposed");
        }
    }
}
