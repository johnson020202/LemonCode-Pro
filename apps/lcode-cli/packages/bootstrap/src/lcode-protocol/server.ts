import { requestClient, resolveClientRequest, rejectClientRequest, cleanupClientRequest, type ProtocolClientRequestState, type LCodeProtocolOutboundMessage } from "./server-client-requests.js";
import { createDeviceSyncControl } from "../device-sync/device-sync-control.js";
import { dispatchRequest, type LCodeProtocolPostResponseBatch } from "./server-dispatch.js";
import type { BrowserControlPort } from "@lcode/contracts";
import { InMemoryWorkspaceHookPolicyProvider } from "@lcode/core";
import { parseConversationTopic } from "@lcode/shared/lcode-protocol-v4";
import type { LCodeProtocolError, LCodeProtocolMessage, LCodeProtocolMethod, LCodeProtocolRequest, LCodeProtocolRequestId, LCodeProtocolResponse } from "@lcode/shared";
import { ProtocolRuntimeResources } from "./runtime-resources.js";
import { V4InteractionRegistry, resolveV4InteractionRegistryOptionsFromEnv } from "../lcode-protocol-v4/interaction-registry.js";
import { createConversationV4Gateway } from "./v4-bridge.js";
import { createSessionResidentPoolHost } from "./session-residency.js";
import { DEFAULT_SESSION_RESIDENT_HIGH_WATER_COUNT, SessionResidentPool } from "./session-resident-pool.js";
import { createProtocolBrowserControlBroker } from "./browser-control-broker.js";
import { createProtocolLogger, isErrorResponse, isNotification, isRequest, isResponse, ProtocolRequestError, type ParamsSchema, toProtocolError, type LCodeProtocolClientRequestOptions, type LCodeProtocolAgentDependencies, type LCodeProtocolAgentServerContext, type LCodeProtocolSessionRecord } from "./server-types.js";
import { createInMemorySessionEventStore } from "@lcode/contracts";
export type { LCodeProtocolAgentDependencies, LCodeProtocolSessionRecord };
function collectResidencySessionIds(params: unknown): string[] {
    if (!params || typeof params !== "object")
        return [];
    const candidate = params as { commands?: unknown; sessionId?: unknown; topic?: unknown; };
    const sessionIds = new Set<string>();
    if (typeof candidate.sessionId === "string" && candidate.sessionId.length > 0) {
        sessionIds.add(candidate.sessionId);
    }
    if (typeof candidate.topic === "string") {
        const topicSessionId = parseConversationTopic(candidate.topic);
        if (topicSessionId)
            sessionIds.add(topicSessionId);
    }
    if (Array.isArray(candidate.commands)) {
        for (const command of candidate.commands) {
            if (!command || typeof command !== "object")
                continue;
            const sessionId = (command as { sessionId?: unknown; }).sessionId;
            if (typeof sessionId === "string" && sessionId.length > 0) {
                sessionIds.add(sessionId);
            }
        }
    }
    return [...sessionIds];
}
export class LCodeProtocolAgentServer {
    private readonly clientRequests: ProtocolClientRequestState = { pendingClientRequests: new Map(), nextClientRequestId: 1, };
    private readonly runtimeResources: ProtocolRuntimeResources;
    private shutdownPromise?: Promise<void>;
    readonly browserControlPort: BrowserControlPort;
    get officialMcpAuthRequestContext(): Pick<LCodeProtocolAgentServerContext, "requestClient"> {
        return this.context;
    }
    private readonly context: LCodeProtocolAgentServerContext;
    private readonly logger;
    private readonly deviceSync = createDeviceSyncControl();
    private readonly pluginOperationControllers = new Map<string, AbortController>();
    private readonly workspaceGenerateTextControllers = new Map<string, AbortController>();
    private readonly postResponseOutbox = new Map<LCodeProtocolRequestId, LCodeProtocolPostResponseBatch>();
    constructor(deps: LCodeProtocolAgentDependencies) {
        this.runtimeResources = new ProtocolRuntimeResources(deps.createLCodeApp);
        const resolvedDeps = {
            ...deps,
            createLCodeApp: this.runtimeResources.create,
            createSessionEventStore: deps.createSessionEventStore ?? (() => createInMemorySessionEventStore()),
            workspaceHookPolicyProvider: deps.workspaceHookPolicyProvider ?? new InMemoryWorkspaceHookPolicyProvider(),
        };
        this.logger = createProtocolLogger(resolvedDeps);
        this.context = {
            assertServing: () => this.runtimeResources.assertServing(),
            deps: resolvedDeps,
            logger: this.logger,
            appRuntimePreferences: {
                askUserQuestionAutoResolutionEnabled: true,
                modelIoFullRetentionEnabled: false,
                offPeakToolEnabled: false,
                dynamicWorkflowEnabled: false,
            },
            notify: (notification) => this.clientRequests.messageSink?.(notification),
            requestClient: (method, params, resultSchema, options) => this.requestClient(method, params, resultSchema, options),
            sessions: new Map<string, LCodeProtocolSessionRecord>(),
            v4Interactions: new V4InteractionRegistry(resolveV4InteractionRegistryOptionsFromEnv(deps.env ?? process.env)),
        };
        this.context.v4Gateway = createConversationV4Gateway(this.context);
        this.browserControlPort = createProtocolBrowserControlBroker(this.context);
        const sessionResidentTargetCount = deps.sessionResidentPoolOptions?.targetCount ?? deps.sessionResidentTargetCount;
        const sessionResidentHighWaterCount = deps.sessionResidentPoolOptions?.highWaterCount ??
            (sessionResidentTargetCount === undefined
                ? undefined
                : Math.max(DEFAULT_SESSION_RESIDENT_HIGH_WATER_COUNT, sessionResidentTargetCount));
        this.context.sessionResidentPool = new SessionResidentPool(createSessionResidentPoolHost(this.context), {
            ...deps.sessionResidentPoolOptions,
            highWaterCount: sessionResidentHighWaterCount,
            targetCount: sessionResidentTargetCount,
        });
    }
    rebalanceResidentSessions(): void {
        this.context.sessionResidentPool?.rebalance();
    }
    pruneSessionEventStores(nowMs: number = Date.now()): number {
        let evicted = 0;
        for (const record of this.context.sessions.values()) {
            evicted += record.eventStore.pruneTransientEvents?.(nowMs) ?? 0;
        }
        return evicted;
    }
    pruneDetachedChildPublishers(nowMs: number = Date.now()): number {
        return this.context.v4Gateway?.pruneDetachedChildPublishers(nowMs) ?? 0;
    }
    collectMemoryDiagnostics(): Record<string, number> {
        let eventRows = 0;
        let eventEvicted = 0;
        let eventTransientRetained = 0;
        for (const record of this.context.sessions.values()) {
            const stats = record.eventStore.getStats?.();
            eventRows += stats?.events ?? 0;
            eventEvicted += stats?.evictedEvents ?? 0;
            eventTransientRetained += stats?.retainedTransient ?? 0;
        }
        const counters: Record<string, number> = { sessions: this.context.sessions.size, eventRows, eventEvicted, eventTransientRetained, };
        const v4 = this.context.v4Gateway?.collectMemoryDiagnostics();
        if (v4) {
            for (const [key, value] of Object.entries(v4)) {
                counters[`v4.${key}`] = value;
            }
        }
        return counters;
    }
    setNotificationSink(sink: (message: LCodeProtocolOutboundMessage) => void): void {
        this.runtimeResources.assertServing();
        this.clientRequests.clientDisconnectError = undefined;
        this.clientRequests.messageSink = sink;
    }
    disconnectClient(error: Error): void {
        this.clientRequests.clientDisconnectError = error;
        const pendingRequests = new Set(this.clientRequests.pendingClientRequests.values());
        for (const pending of pendingRequests) {
            cleanupClientRequest(this.clientRequests, pending);
            pending.reject(error);
        }
    }
    shutdown(): Promise<void> {
        if (this.shutdownPromise)
            return this.shutdownPromise;
        this.shutdownPromise = Promise.all([ this.runtimeResources.close(), this.deviceSync.close(), ]).then(() => undefined);
        const error = new Error("LCode Protocol runtime stopping");
        this.disconnectClient(error);
        this.clientRequests.messageSink = undefined;
        this.clearPostResponseMessages();
        for (const controller of this.pluginOperationControllers.values())
            controller.abort(error);
        for (const controller of this.workspaceGenerateTextControllers.values())
            controller.abort(error);
        for (const record of this.context.sessions.values()) {
            record.activeAbortController?.abort(error);
            try {
                record.unsubscribe?.();
            }
            catch {
                this.logger?.warn("Session unsubscribe failed during protocol shutdown", { event: "lcode_protocol.session.unsubscribe.failed", });
            }
        }
        return this.shutdownPromise;
    }
    disposeProjections(): void {
        this.context.v4Gateway?.dispose();
        this.context.sessions.clear();
    }
    takePostResponseMessages(requestId: LCodeProtocolRequestId): LCodeProtocolOutboundMessage[] {
        const batch = this.takePostResponseBatch(requestId);
        batch?.commit();
        return [...(batch?.messages ?? [])];
    }
    takePostResponseBatch(requestId: LCodeProtocolRequestId): LCodeProtocolPostResponseBatch | null {
        const batch = this.postResponseOutbox.get(requestId) ?? null;
        this.postResponseOutbox.delete(requestId);
        return batch;
    }
    clearPostResponseMessages(): void {
        this.postResponseOutbox.clear();
    }
    async handleMessage(message: LCodeProtocolMessage): Promise<LCodeProtocolError | LCodeProtocolResponse | undefined> {
        this.runtimeResources.assertServing();
        if (isResponse(message)) {
            resolveClientRequest(this.clientRequests, message.id, message.result);
            return undefined;
        }
        if (isErrorResponse(message)) {
            rejectClientRequest(this.clientRequests, message.id, new ProtocolRequestError(message.error.code, message.error.message, message.error.data));
            return undefined;
        }
        if (isRequest(message)) {
            return await this.handleRequest(message);
        }
        if (isNotification(message)) {
            this.logger?.debug("LCode Protocol notification ignored", {
                event: "lcode_protocol.notification.ignored",
                method: message.method,
                module: "bootstrap.lcode_protocol",
            });
        }
        return undefined;
    }
    private async handleRequest(request: LCodeProtocolRequest): Promise<LCodeProtocolError | LCodeProtocolResponse> {
        this.postResponseOutbox.delete(request.id);
        let releaseResidencyOperation: (() => void) | undefined;
        try {
            releaseResidencyOperation = await this.context.sessionResidentPool?.acquireOperation(collectResidencySessionIds(request.params));
            const result = await this.dispatchRequest(request);
            return this.ok(request.id, result);
        }
        catch (error) {
            this.postResponseOutbox.delete(request.id);
            const protocolError = toProtocolError(error);
            return this.fail(request.id, protocolError.code, protocolError.message, protocolError.data);
        }
        finally {
            releaseResidencyOperation?.();
        }
    }
    private dispatchRequest(request: LCodeProtocolRequest) {
        return dispatchRequest({
            context: this.context,
            postResponseOutbox: this.postResponseOutbox,
            deviceSync: this.deviceSync,
            pluginOperationControllers: this.pluginOperationControllers,
            workspaceGenerateTextControllers: this.workspaceGenerateTextControllers,
        }, request);
    }
    private ok(id: LCodeProtocolRequestId, result: unknown): LCodeProtocolResponse {
        return { id, result };
    }
    private fail(id: LCodeProtocolRequestId, code: number, message: string, data?: unknown): LCodeProtocolError {
        return { error: { code, data, message }, id };
    }
    private requestClient<T>(method: LCodeProtocolMethod, params: unknown, resultSchema: ParamsSchema<T>, options?: LCodeProtocolClientRequestOptions): Promise<T> {
        return requestClient(this.clientRequests, method, params, resultSchema, options);
    }
}
