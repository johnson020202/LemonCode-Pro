import { createRootTraceContext, createTraceId, type Logger, type LoggerFactory, type McpPort, type SessionEventStorePort, type SessionId, type SessionTaskType, type SessionStorePort, type TraceContext } from "@lcode/contracts";
import type { McpTelemetryTracker } from "@lcode/adapters";
import type { WorkspaceHookPolicyProvider } from "@lcode/core";
import type { AccountProviderConfigSnapshot } from "@lcode/provider";
import { lcodeProtocolErrorCodes, type LCodeDeliveryKind, type ModelSelection, type LCodeModelContextBudgetStrategy, type LCodeProtocolMessage, type LCodeProtocolMethod, type LCodeProtocolNotification, type LCodeProtocolRequest, type LCodeProtocolRequestId, type LCodeProtocolTrace, type LCodeSessionPersistence, type LCodeWorkspaceRef, type LCodeAgentMcpServer } from "@lcode/shared";
import type { LCodeApp, LCodeAppOptions } from "../app/types.js";
import type { V4InteractionRegistry } from "../lcode-protocol-v4/interaction-registry.js";
import type { ConversationV4Gateway } from "../lcode-protocol-v4/v4-gateway.js";
import type { SessionResidentPool, SessionResidentPoolOptions } from "./session-resident-pool.js";
export interface ParamsSchema<T> { parse(input: unknown): T; }
export interface LCodeProtocolAgentDependencies {
    createLCodeApp(options?: Omit<LCodeAppOptions, "providerRegistry">): LCodeApp | Promise<LCodeApp>;
    createSessionEventStore?(sessionId: string): SessionEventStorePort;
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    loggerFactory?: LoggerFactory;
    mcpPort?: McpPort;
    mcpTelemetry?: Pick<McpTelemetryTracker, "listProcesses">;
    platform?: NodeJS.Platform | string;
    sessionResidentPoolOptions?: SessionResidentPoolOptions;
    sessionResidentTargetCount?: number;
    sessionStore?: SessionStorePort;
    putDraftAttachment?: (draftId: string, input: { fileName: string; mime: string; bytes: Uint8Array; }) => Promise<{ ref: string; }>;
    readWorkspaceCheckpointArtifact?: (uri: string) => Promise<string>;
    version?: string;
    workspaceHookPolicyProvider?: WorkspaceHookPolicyProvider;
    syncAccountProviderConfig?: (snapshot: AccountProviderConfigSnapshot) => Promise<boolean>;
    refreshProviderRegistry?: (reason: string) => Promise<void>;
}
export type LCodeProtocolAgentResolvedDependencies = LCodeProtocolAgentDependencies & { createSessionEventStore(sessionId: string): SessionEventStorePort; workspaceHookPolicyProvider: WorkspaceHookPolicyProvider; };
export interface LCodeProtocolEventSequenceState { lastSeq: number; seqBySourceEventKey: Map<string, number>; }
export interface LCodeProtocolToolInputTransmissionState { streamedToolCallIdsWithInput: Set<string>; }
export interface LCodeProtocolSessionRecord {
    app: LCodeApp;
    memoryEnabled: boolean;
    sessionRecallEnabled: boolean;
    nativeSearchEnhancementsEnabled: boolean;
    modelContextBudgetStrategy: LCodeModelContextBudgetStrategy;
    createdAt: number;
    deliveryKind?: LCodeDeliveryKind;
    legacyStreamSubscribed?: boolean;
    eventStore: SessionEventStorePort;
    parentSessionId?: SessionId;
    persistence: LCodeSessionPersistence;
    protocolEventSequences: Map<string, LCodeProtocolEventSequenceState>;
    protocolToolInputTransmissions: Map<string, LCodeProtocolToolInputTransmissionState>;
    stateRevision: number;
    taskType?: SessionTaskType;
    traceContext: TraceContext;
    unsubscribe?: () => void;
    updatedAt: number;
    workspace: LCodeWorkspaceRef;
    executionMcpServers?: LCodeAgentMcpServer[];
    activeAbortController?: AbortController;
    residencyFinalizationCount?: number;
    activeAutomationId?: string;
    activeOffPeakTaskId?: string;
    restoreWarning?: { message: string; type: string; };
    restoredModelSelection?: ModelSelection;
}
export interface LCodeProtocolClientRequestOptions {
    signal?: AbortSignal;
    timeoutMs?: number;
    trace?: LCodeProtocolTrace;
    reannounceIntervalMs?: number;
}
export interface LCodeProtocolAgentServerContext {
    assertServing?: () => void;
    deps: LCodeProtocolAgentResolvedDependencies;
    logger?: Logger;
    appRuntimePreferences: {
        askUserQuestionAutoResolutionEnabled: boolean;
        modelIoFullRetentionEnabled: boolean;
        offPeakToolEnabled: boolean;
        dynamicWorkflowEnabled: boolean;
    };
    v4Gateway?: ConversationV4Gateway;
    v4Interactions: V4InteractionRegistry;
    sessionResidentPool?: SessionResidentPool;
    sessions: Map<string, LCodeProtocolSessionRecord>;
    notify(notification: LCodeProtocolNotification): void;
    requestClient<T>(method: LCodeProtocolMethod, params: unknown, resultSchema: ParamsSchema<T>, options?: LCodeProtocolClientRequestOptions): Promise<T>;
}
export class ProtocolRequestError extends Error {
    constructor(readonly code: number, message: string, readonly data?: unknown) {
        super(message);
        this.name = "ProtocolRequestError";
    }
}
export function isRequest(message: LCodeProtocolMessage): message is LCodeProtocolRequest {
    return "method" in message && "id" in message;
}
export function isNotification(message: LCodeProtocolMessage): message is LCodeProtocolNotification {
    return "method" in message && !("id" in message);
}
export function isResponse(message: LCodeProtocolMessage): message is { id: LCodeProtocolRequestId; result: unknown; } {
    return "id" in message && "result" in message;
}
export function isErrorResponse(message: LCodeProtocolMessage): message is { id: LCodeProtocolRequestId; error: { code: number; message: string; data?: unknown; }; } {
    return "id" in message && "error" in message;
}
function summarizeParamsError(error: unknown): string | undefined {
    const issues = (error as { issues?: Array<{ path?: unknown[]; message?: string; }>; })?.issues;
    if (!Array.isArray(issues) || issues.length === 0) {
        return undefined;
    }
    const parts = issues.slice(0, 5).map((issue) => {
        const path = Array.isArray(issue.path) && issue.path.length > 0 ? issue.path.join(".") : "(root)";
        return `${path}: ${issue.message ?? "invalid"}`;
    });
    const more = issues.length > 5 ? ` (+${issues.length - 5} more)` : "";
    return parts.join("; ") + more;
}
export function parseParams<T>(schema: ParamsSchema<T>, params: unknown): T {
    try {
        return schema.parse(params);
    }
    catch (error) {
        const detail = summarizeParamsError(error);
        throw new ProtocolRequestError(-32602, detail ? `Invalid params — ${detail}` : "Invalid params", error);
    }
}
export function assertExpectedRevision(record: LCodeProtocolSessionRecord, expectedRevision: number | undefined): void {
    if (expectedRevision !== undefined && expectedRevision !== record.stateRevision) {
        throw new ProtocolRequestError(-32009, "Session state revision mismatch", { actualRevision: record.stateRevision, expectedRevision, });
    }
}
export function toProtocolError(error: unknown): { code: number; data?: unknown; message: string; } {
    if (error instanceof ProtocolRequestError) {
        return { code: error.code, data: error.data, message: error.message };
    }
    if (error instanceof Error) {
        const businessCode = "code" in error && typeof error.code === "string" ? error.code : undefined;
        return {
            code: -32603,
            data: { name: error.name, stack: error.stack, ...(businessCode ? { code: businessCode } : {}), },
            message: error.message,
        };
    }
    return { code: -32603, message: String(error), };
}
function createProtocolTraceId(_sessionId: SessionId): TraceContext["traceId"] {
    return createTraceId();
}
export function createProtocolRootTraceContext(sessionId: SessionId, trace?: LCodeProtocolTrace): TraceContext {
    const context = createRootTraceContext({ sessionId, traceId: (trace?.traceId ?? createProtocolTraceId(sessionId)) as TraceContext["traceId"], });
    if (trace?.spanId) {
        context.spanId = trace.spanId;
    }
    if (trace?.parentId) {
        context.parentId = trace.parentId;
        context.parentSpanId = trace.parentId;
    }
    return context;
}
export function protocolTraceFromTraceContext(context: TraceContext): LCodeProtocolTrace {
    return {
        traceId: context.traceId,
        ...(context.spanId ? { spanId: context.spanId } : {}),
        ...((context.parentId ?? context.parentSpanId)
            ? { parentId: context.parentId ?? context.parentSpanId }
            : {}),
    };
}
export function requireSession(context: LCodeProtocolAgentServerContext, sessionId: string, options: { deliveryKind?: LCodeDeliveryKind; operation?: string; } = {}): LCodeProtocolSessionRecord {
    const record = context.sessions.get(sessionId);
    if (!record) {
        context.logger?.warn("LCode Protocol session runtime missing", {
            activeSessionCount: context.sessions.size,
            event: "lcode_protocol.session.require_missing",
            hasSessionStore: Boolean(context.deps.sessionStore),
            module: "bootstrap.lcode_protocol",
            operation: options.operation ?? "unknown",
            ...(options.deliveryKind ? { deliveryKind: options.deliveryKind } : {}),
            sessionId,
        });
        throw new ProtocolRequestError(lcodeProtocolErrorCodes.sessionUnavailable, `Session is not active: ${sessionId}`);
    }
    return record;
}
export function createProtocolLogger(deps: LCodeProtocolAgentDependencies): Logger | undefined {
    return deps.loggerFactory?.createLogger("lcode").child({ module: "bootstrap.lcode_protocol", });
}
