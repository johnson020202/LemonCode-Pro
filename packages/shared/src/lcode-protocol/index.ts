import { databaseStartupErrorCodeSchema, databaseStartupErrorDetailsSchema, databaseMigrationFactsSchema } from "../database-startup.js";
import { bashOutputDisplaySchema } from "../bash-output-display.js";
export * from "../background-bash-output.js";
import { executionOutputPreviewSchema } from "../execution-output-preview.js";
import { z } from "zod";
import { executionIntentSchema } from "../worktreeExecution.js";
import { runtimeEnvironmentProtocolCapabilitySchema, runtimeEnvironmentActionSchema, runtimeEnvironmentReferenceSchema, runtimeEnvironmentScopeSchema, runtimeEnvironmentCapabilitiesResultSchema, runtimeEnvironmentPrepareParamsSchema, runtimeEnvironmentPrepareResultSchema, runtimeEnvironmentGetParamsSchema, runtimeEnvironmentGetResultSchema, runtimeEnvironmentListParamsSchema, runtimeEnvironmentListResultSchema, runtimeEnvironmentReleaseParamsSchema, runtimeEnvironmentReleaseResultSchema, runtimeEnvironmentResolveContextParamsSchema, runtimeEnvironmentResolveContextResultSchema, runtimeEnvironmentRetainSessionParamsSchema, runtimeEnvironmentRetainSessionResultSchema, runtimeEnvironmentReleaseConsumerParamsSchema, runtimeEnvironmentReleaseConsumerResultSchema, runtimeEnvironmentSnapshotParamsSchema, runtimeEnvironmentSnapshotSchema, runtimeEnvironmentReconcileParamsSchema, runtimeEnvironmentReconcileResultSchema, runtimeEnvironmentServiceActionParamsSchema, runtimeEnvironmentServiceActionResultSchema, runtimeEnvironmentResourceScanParamsSchema, runtimeEnvironmentResourceScanResultSchema, runtimeEnvironmentGarbageCollectionParamsSchema, runtimeEnvironmentGarbageCollectionResultSchema } from "../runtimeEnvironment.js";
export * from "../worktreeExecution.js";
export * from "../gitReviewWorkspace.js";
export { gitFileMutationJournalSchema } from "../gitCommitReview.js";
export * from "../process-diagnostic.js";
export { workflowNodeActivitySchema, workflowNodeWaitSchema, workflowNodeQueueSchema, workflowNodePhaseSchema, type WorkflowNodeActivity, type WorkflowNodeWait, type WorkflowNodeQueue } from "../lcode-protocol-v4/workflow-activity.js";
import { errorAttributionSchema } from "../lcode-protocol-v4/snapshot.js";
import { modelSelectionSchema } from "../model-selection.js";
import { MODEL_CONNECTIVITY_ERROR_CODES } from "../model-provider-types.js";
import { completeModelPropertiesDataSchema } from "../model-config.js";
import { accountProviderUnavailableReasonSchema } from "../account-provider-state.js";
import { modelExecutionSchema } from "../model-execution.js";
import { APP_USAGE_RANGES, appUsageSnapshotSchema } from "../usage-stats.js";
import { browserClientModeSchema, browserCommandSchema } from "../browser-use/commands.js";
import { browserBackendListResultSchema, browserSessionContextKindSchema } from "../browser-use/backend.js";
import { browserCommandResultSchema } from "../browser-use/result.js";
import { integratedTerminalShellSelectionSchema } from "../validationAppSettings.js";
import { lcodeTaskModeSchema } from "../lcode-task-mode-schema.js";
import { OFFICIAL_MCP_AUTH_PORT_FAILURE_REASONS } from "../official-mcp-auth.js";
import { lcodeDeliveryKindSchema, lcodeMessageVisibilitySchema, lcodeSyntheticUserMessageSourceSchema as legacyLcodeSyntheticUserMessageSourceSchema, lcodeWorkspaceRefSchema, lcodePermissionDecisionSchema, lcodePermissionResponseSchema, lcodePermissionUpdateSchema, lcodeSessionModeSchema, lcodeSessionStatusSchema, lcodeSessionKindSchema, lcodeSessionGoalSchema, lcodeSessionGoalVerificationSchema, lcodeSessionGoalVerificationTimelineSchema, lcodeInteractionRequestOriginSchema, lcodeToolStateSchema, lcodeSessionApiRetryStatusSchema, lcodeSessionContextUsageSchema, lcodeSessionInfoSchema, lcodeSessionRuntimeStateSchema, lcodeMessageWithPartsSchema, lcodeMessagePartSchema } from "../lcode-protocol-legacy-types.js";
export { hookExecutionProjectionSchema, hookInvocationRowSchema, type HookExecutionProjection, type HookInvocationRow } from "../lcode-protocol-v4/rows.js";
export const LCODE_PROTOCOL_NAME = "LCode Protocol" as const;
export const LCODE_PROTOCOL_VERSION = 1 as const;
export const LCODE_PROTOCOL_V4_WIRE_VERSION = 3 as const;
export const lcodeRuntimeCapabilitiesSchema = z
    .object({
    independentPlanState: z.boolean().optional(),
    runtimeEnvironment: runtimeEnvironmentProtocolCapabilitySchema.optional(),
    runtimeEnvironmentActions: z.array(runtimeEnvironmentActionSchema).max(16).optional(),
})
    .strict();
export const lcodeProtocolErrorCodes = { sessionUnavailable: -32004, } as const;
const nonEmptyString = z.string().trim().min(1);
const jsonObjectSchema = z.record(z.string(), z.unknown());
const timestampMsSchema = z.number().int().nonnegative();
const protocolInstantSchema = z.union([timestampMsSchema, nonEmptyString, z.date()]);
export const lcodeBackgroundTaskResultConsumedPayloadSchema = z
    .object({
    workId: nonEmptyString,
    lifecycleId: nonEmptyString,
    messageId: nonEmptyString,
    sourceCommandId: nonEmptyString,
    delivery: z.enum(["activeLoop", "continuation"]),
})
    .strict();
export type LCodeBackgroundTaskResultConsumedPayload = z.infer<typeof lcodeBackgroundTaskResultConsumedPayloadSchema>;
export const lcodeNodeReplImageToolResultDisplaySchema = z
    .object({
    kind: z.literal("node_repl_images"),
    images: z
        .array(z
        .object({ base64: z .string() .min(1) .max(200 * 1024), mimeType: z.string().regex(/^image\/[a-z0-9.+-]+$/iu), })
        .strict())
        .min(1)
        .max(2),
    truncated: z.boolean().optional(),
    source: z.literal("browser_turn_end").optional(),
})
    .strict();
const lcodeWorkflowNamePatternSchema = z
    .object({ head: z.string().min(1).max(128).optional(), tail: z.string().min(1).max(128).optional(), })
    .strict();
const lcodeWorkflowEdgeSchema = z
    .object({ from: z.string().min(1).max(64), to: z.string().min(1).max(64), back: z.literal(true).optional(), })
    .strict();
const lcodeCreateWorkflowCausalityGraphDisplaySchema = z
    .object({
    steps: z
        .array(z
        .object({
        id: z.string().min(1).max(64),
        kind: z.enum(["ask", "world-read"]),
        label: z.string().min(1).max(128),
        labelPattern: lcodeWorkflowNamePatternSchema.optional(),
        line: z.number().int().positive().optional(),
        column: z.number().int().positive().optional(),
        lane: z.string().min(1).max(64),
        lanes: z.array(z.string().min(1).max(64)).max(32).optional(),
        source: z.string().min(1).max(64).optional(),
        phase: z.string().min(1).max(64).optional(),
        repeat: z.enum(["stack", "serial"]).optional(),
    })
        .strict())
        .max(64),
    lanes: z
        .array(z
        .object({
        id: z.string().min(1).max(64),
        name: z.string().min(1).max(128).optional(),
        namePattern: lcodeWorkflowNamePatternSchema.optional(),
        line: z.number().int().positive().optional(),
        column: z.number().int().positive().optional(),
    })
        .strict())
        .max(32),
    participants: z
        .array(z
        .object({
        id: z.string().min(1).max(64),
        phase: z.string().min(1).max(64),
        lane: z.string().min(1).max(64),
        steps: z.array(z.string().min(1).max(64)).min(1).max(64),
        member: z
            .object({ index: z.number().int().nonnegative(), of: z.number().int().positive() })
            .strict()
            .optional(),
        many: z.literal(true).optional(),
    })
        .strict())
        .max(64),
    handoffs: z
        .array(lcodeWorkflowEdgeSchema
        .extend({ types: z.array(z.string().min(1).max(128)).min(1).max(8).optional() })
        .strict())
        .max(256),
    phases: z
        .array(z
        .object({
        id: z.string().min(1).max(64),
        name: z.string().min(1).max(128).optional(),
        line: z.number().int().positive().optional(),
        column: z.number().int().positive().optional(),
        alongside: z.array(z.string().min(1).max(64)).min(1).max(32).optional(),
    })
        .strict())
        .max(32)
        .optional(),
    phaseEdges: z.array(lcodeWorkflowEdgeSchema).max(128).optional(),
    exits: z.array(z.string().min(1).max(64)).max(32).optional(),
    sink: z.array(z.string().min(1).max(64)).max(64).optional(),
    truncated: z.boolean().optional(),
})
    .strict();
export const lcodeCreateWorkflowToolResultDisplaySchema = z
    .object({
    kind: z.literal("create_workflow"),
    ok: z.boolean(),
    errorCount: z.number().int().nonnegative(),
    diagnostics: z
        .array(z
        .object({
        line: z.number().int().nonnegative(),
        column: z.number().int().nonnegative(),
        code: z.number().int().nonnegative(),
        message: z.string().min(1).max(2048),
    })
        .strict())
        .max(100),
    causalityGraph: lcodeCreateWorkflowCausalityGraphDisplaySchema.optional(),
    truncated: z.boolean().optional(),
})
    .strict();
const lcodeToolResultObjectSchema = jsonObjectSchema.superRefine((result, context) => {
    const display = result.display;
    if (typeof display !== "object" || display === null || Array.isArray(display)) {
        return;
    }
    const kind = (display as Record<string, unknown>).kind;
    const schemaByKind: Record<string, z.ZodTypeAny> = {
        node_repl_images: lcodeNodeReplImageToolResultDisplaySchema,
        create_workflow: lcodeCreateWorkflowToolResultDisplaySchema,
        bash_output: bashOutputDisplaySchema,
    };
    const schema = typeof kind === "string" ? schemaByKind[kind] : undefined;
    if (!schema)
        return;
    const parsed = schema.safeParse(display);
    if (parsed.success)
        return;
    for (const issue of parsed.error.issues) {
        context.addIssue({ ...issue, path: ["display", ...issue.path] });
    }
});
export const lcodeProtocolRequestIdSchema = z.union([z.string(), z.number().int()]);
export type LCodeProtocolRequestId = z.infer<typeof lcodeProtocolRequestIdSchema>;
export const lcodeProtocolTraceSchema = z
    .object({
    traceparent: nonEmptyString.optional(),
    traceId: nonEmptyString.optional(),
    parentId: nonEmptyString.optional(),
    spanId: nonEmptyString.optional(),
})
    .strict();
export type LCodeProtocolTrace = z.infer<typeof lcodeProtocolTraceSchema>;
export const lcodeProtocolRequestSchema = z
    .object({ id: lcodeProtocolRequestIdSchema, method: nonEmptyString, params: z.unknown().optional(), trace: lcodeProtocolTraceSchema.optional(), })
    .strict();
export type LCodeProtocolRequest = z.infer<typeof lcodeProtocolRequestSchema>;
export const lcodeProtocolNotificationSchema = z
    .object({ method: nonEmptyString, params: z.unknown().optional(), trace: lcodeProtocolTraceSchema.optional(), })
    .strict();
export type LCodeProtocolNotification = z.infer<typeof lcodeProtocolNotificationSchema>;
export const lcodeProtocolResponseSchema = z
    .object({ id: lcodeProtocolRequestIdSchema, result: z.unknown(), })
    .strict();
export type LCodeProtocolResponse = z.infer<typeof lcodeProtocolResponseSchema>;
export const lcodeProtocolErrorSchema = z
    .object({
    id: lcodeProtocolRequestIdSchema,
    error: z
        .object({ code: z.number().int(), message: nonEmptyString, data: z.unknown().optional(), })
        .strict(),
})
    .strict();
export type LCodeProtocolError = z.infer<typeof lcodeProtocolErrorSchema>;
export const lcodeProtocolMessageSchema = z.union([ lcodeProtocolRequestSchema, lcodeProtocolNotificationSchema, lcodeProtocolResponseSchema, lcodeProtocolErrorSchema, ]);
export type LCodeProtocolMessage = z.infer<typeof lcodeProtocolMessageSchema>;
export const lcodeProtocolNotifications = {
    storageStartup: "startup/storageState",
    providerRuntimeHeadersCancelled: "interaction/providerRuntimeHeadersCancelled",
    mcpTelemetry: "process/mcpTelemetry",
    mcpResourceSamples: "process/mcpResourceSamples",
    toolExecResource: "process/toolExecResource",
    pluginOperationProgress: "plugins/operationProgress",
    processResourceSample: "process/resourceSample",
} as const;
export const lcodeStorageStartupStateSchema = z
    .object({
    schemaVersion: z.literal(1),
    attemptId: z.string().min(1).max(128),
    sequence: z.number().int().positive(),
    databaseId: z.string().min(1).max(128),
    databaseKind: z.enum(["session", "tasks-index"]),
    phase: z.enum(["checking", "waiting_for_lock", "migrating", "committing", "ready", "failed"]),
    migration: databaseMigrationFactsSchema.optional(),
    elapsedMs: z.number().nonnegative().finite(),
    completed: z.number().int().nonnegative().optional(),
    total: z.number().int().nonnegative().optional(),
    errorCode: databaseStartupErrorCodeSchema.optional(),
    ...databaseStartupErrorDetailsSchema.shape,
})
    .strict()
    .superRefine((state, context) => {
    if (state.phase === "failed" && !state.errorCode)
        context.addIssue({ code: "custom", message: "failed requires errorCode" });
});
export type LCodeStorageStartupState = z.infer<typeof lcodeStorageStartupStateSchema>;
const lcodeMcpTelemetryPlatformSchema = z.enum([ "aix", "android", "darwin", "freebsd", "haiku", "linux", "netbsd", "openbsd", "sunos", "win32", "cygwin", ]);
const lcodeMcpTelemetryArchSchema = z.enum([ "arm", "arm64", "ia32", "loong64", "mips", "mipsel", "ppc", "ppc64", "riscv64", "s390", "s390x", "x64", ]);
const lcodeMcpTelemetryBaseSchema = z
    .object({ arch: lcodeMcpTelemetryArchSchema, occurredAt: z.number().int().nonnegative(), platform: lcodeMcpTelemetryPlatformSchema, })
    .strict();
const lcodeMcpProcessTelemetryBaseShape = {
    mcpId: z
        .string()
        .regex(/^(?:builtin:(?:[A-Za-z0-9._~-]|%[0-9A-F]{2})+(?::(?:[A-Za-z0-9._~-]|%[0-9A-F]{2})+)*|(?:plugin|custom):[a-f0-9]{12})$/),
    mcpInstanceId: nonEmptyString,
    mcpIsolation: z.enum(["session", "workspace"]),
    mcpSource: z.enum(["builtin", "plugin", "custom"]),
} as const;
export const lcodeMcpTelemetryEventSchema = z.discriminatedUnion("kind", [
    lcodeMcpTelemetryBaseSchema
        .extend({ kind: z.literal("process_start"), ...lcodeMcpProcessTelemetryBaseShape, })
        .strict(),
    lcodeMcpTelemetryBaseSchema
        .extend({
        kind: z.literal("process_crash"),
        ...lcodeMcpProcessTelemetryBaseShape,
        affectedSessionCount: z.number().int().nonnegative().max(10000),
        exitCode: z.number().int().nullable(),
        signal: nonEmptyString.nullable(),
        uptimeMs: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
    })
        .strict(),
    lcodeMcpTelemetryBaseSchema
        .extend({
        kind: z.literal("session_startup"),
        configuredCount: z.number().int().nonnegative().max(10000),
        connectedCount: z.number().int().nonnegative().max(10000),
        failedCount: z.number().int().nonnegative().max(10000),
        processCount: z.number().int().nonnegative().max(10000),
        sessionId: nonEmptyString,
    })
        .strict(),
    lcodeMcpTelemetryBaseSchema
        .extend({
        kind: z.literal("memory"),
        ...lcodeMcpProcessTelemetryBaseShape,
        memoryKb: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
        memoryScope: z.enum(["process_tree", "direct_process"]),
        orphanSuspected: z.boolean(),
        ownerSessionCount: z.number().int().nonnegative().max(10000),
        unownedSeconds: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
    })
        .strict(),
]);
export type LCodeMcpTelemetryEvent = z.infer<typeof lcodeMcpTelemetryEventSchema>;
export const LCODE_MCP_RESOURCE_SAMPLE_INTERVAL_MS = 5 * 60000;
export const lcodeMcpResourceSampleSchema = z
    .object({
    mcpId: lcodeMcpProcessTelemetryBaseShape.mcpId,
    instanceToken: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    sampledAt: z.number().int().nonnegative(),
    intervalMs: z.number().finite().positive(),
    processCount: z.number().int().positive().max(100000),
    rssKbTotal: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
    rssKbMaxProcess: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
    cpuTimeMsDelta: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
    uptimeMinutes: z.number().int().nonnegative(),
    platform: lcodeMcpTelemetryPlatformSchema,
    arch: lcodeMcpTelemetryArchSchema,
    logicalCpuCount: z.number().int().positive().max(4096),
    totalMemoryGb: z.number().int().nonnegative().max(1048576),
})
    .strict();
export type LCodeMcpResourceSample = z.infer<typeof lcodeMcpResourceSampleSchema>;
export const lcodeMcpResourceSamplesSchema = z.array(lcodeMcpResourceSampleSchema).max(1024);
export const BASH_RESOURCE_SAMPLE_INTERVAL_MS = 15000;
export const BASH_RESOURCE_MAX_SAMPLES = 20;
export const lcodeToolExecResourceSchema = z
    .object({
    completionToken: z.string().uuid().optional(),
    platform: lcodeMcpTelemetryPlatformSchema,
    toolName: z.literal("bash"),
    durationMs: z.number().finite().min(BASH_RESOURCE_SAMPLE_INTERVAL_MS),
    exitKind: z.enum(["completed", "timeout", "killed", "error"]),
    treeRssKbPeak: z.number().finite().nonnegative().optional(),
    treeCpuTimeMs: z.number().finite().nonnegative().optional(),
    sampleCount: z.number().int().nonnegative().max(BASH_RESOURCE_MAX_SAMPLES),
    cliRssKb: z.number().finite().nonnegative(),
    systemFreeMemoryKb: z.number().finite().nonnegative(),
})
    .strict();
export type LCodeToolExecResource = z.infer<typeof lcodeToolExecResourceSchema>;
export const lcodeProcessResourceSampleSchema = z
    .object({
    platform: z.enum([
        "aix",
        "android",
        "darwin",
        "freebsd",
        "haiku",
        "linux",
        "netbsd",
        "openbsd",
        "sunos",
        "win32",
        "cygwin",
    ]),
    arch: z.enum([
        "arm",
        "arm64",
        "ia32",
        "loong64",
        "mips",
        "mipsel",
        "ppc",
        "ppc64",
        "riscv64",
        "s390",
        "s390x",
        "x64",
    ]),
    logicalCpuCount: z.number().int().positive().max(4096),
    intervalMs: z
        .number()
        .int()
        .positive()
        .max(7 * 24 * 60 * 60 * 1000),
    cpuCores: z.number().finite().nonnegative().max(4096),
    cpuPercent: z.number().finite().nonnegative().max(100000),
    rssKb: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
    heapUsedKb: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
    uptimeMinutes: z
        .number()
        .int()
        .nonnegative()
        .max(10 * 365 * 24 * 60)
        .optional(),
    totalMemoryGb: z.number().int().nonnegative().max(1048576).optional(),
    instanceToken: z
        .string()
        .regex(/^[A-Za-z0-9_-]{8,64}$/)
        .optional(),
})
    .strict();
export type LCodeProcessResourceSample = z.infer<typeof lcodeProcessResourceSampleSchema>;
export const lcodeProcessChildProcessesParamsSchema = z.object({}).strict();
export const lcodeProcessChildProcessSchema = z
    .object({
    pid: z.number().int().positive(),
    serverName: nonEmptyString,
    mcpSource: z.enum(["builtin", "plugin", "custom"]),
    pluginName: nonEmptyString.optional(),
})
    .strict();
export const lcodeProcessChildProcessesResultSchema = z
    .object({ processes: z.array(lcodeProcessChildProcessSchema).max(10000), })
    .strict();
export type LCodeProcessChildProcess = z.infer<typeof lcodeProcessChildProcessSchema>;
export type LCodeProcessChildProcessesResult = z.infer<typeof lcodeProcessChildProcessesResultSchema>;
export type LCodeDeliveryKind = z.infer<typeof lcodeDeliveryKindSchema>;
const lcodeTurnInputSourceSchema = legacyLcodeSyntheticUserMessageSourceSchema;
export const lcodeSessionPersistenceSchema = z.enum(["immediate", "deferred"]);
export type LCodeSessionPersistence = z.infer<typeof lcodeSessionPersistenceSchema>;
export type LCodeWorkspaceRef = z.infer<typeof lcodeWorkspaceRefSchema>;
export const lcodePermissionOptionSchema = z
    .object({
    optionId: nonEmptyString,
    kind: nonEmptyString,
    name: nonEmptyString,
    description: z.string().optional(),
    response: lcodePermissionResponseSchema,
})
    .strict();
const lcodeProtocolMcpEntrySchema = z
    .object({ name: nonEmptyString, value: z.string(), })
    .strict();
const lcodeProtocolMcpOAuthSchema = z.union([
    z
        .object({
        type: z.literal("client_credentials"),
        clientId: nonEmptyString,
        clientSecret: nonEmptyString,
        clientName: nonEmptyString.optional(),
        scope: z.string().optional(),
    })
        .strict(),
    z
        .object({
        type: z.literal("authorization_code"),
        clientId: nonEmptyString.optional(),
        clientSecret: nonEmptyString.optional(),
        clientName: nonEmptyString.optional(),
        redirectPath: nonEmptyString.optional(),
        scope: z.string().optional(),
    })
        .strict(),
]);
export const lcodeProtocolMcpServerSchema = z.union([
    z
        .object({
        name: nonEmptyString,
        command: nonEmptyString,
        args: z.array(z.string()),
        env: z.array(lcodeProtocolMcpEntrySchema),
        isolation: z.enum(["session", "workspace"]).optional(),
        protocolVersion: z.enum(["legacy", "auto", "2026-07-28"]).optional(),
        timeoutMs: z.number().int().positive().optional(),
    })
        .strict(),
    z
        .object({
        name: nonEmptyString,
        type: z.enum(["http", "sse"]),
        url: nonEmptyString,
        headers: z.array(lcodeProtocolMcpEntrySchema),
        oauth: lcodeProtocolMcpOAuthSchema.optional(),
        isolation: z.enum(["session", "workspace"]).optional(),
        protocolVersion: z.enum(["legacy", "auto", "2026-07-28"]).optional(),
        timeoutMs: z.number().int().positive().optional(),
    })
        .strict(),
]);
export type LCodeProtocolMcpServer = z.infer<typeof lcodeProtocolMcpServerSchema>;
export const lcodeMcpServerStatusKindSchema = z.enum([ "connecting", "connected", "disabled", "disconnected", "failed", "untrusted", ]);
export const MCP_SERVER_FAILURE_KINDS = [
    "config_invalid",
    "runtime_unavailable",
    "process_start_failed",
    "network_unreachable",
    "connection_timeout",
    "protocol_negotiation_failed",
    "tool_list_failed",
    "unexpected_disconnect",
    "oauth_authorization_failed",
    "official_origin_untrusted",
    "not_authenticated",
    "coding_plan_required",
    "server_not_found",
    "server_unavailable",
    "rate_limited",
    "server_internal_error",
    "protocol_error",
    "status_unavailable",
    "connection_failed",
] as const;
export const mcpServerFailureKindSchema = z.enum(MCP_SERVER_FAILURE_KINDS);
export type McpServerFailureKind = z.infer<typeof mcpServerFailureKindSchema>;
export const lcodeMcpServerStatusSnapshotSchema = z
    .object({
    status: lcodeMcpServerStatusKindSchema,
    transport: z.enum(["stdio", "http", "sse"]),
    toolCount: z.number().int().nonnegative(),
    updatedAt: nonEmptyString,
    error: z.string().optional(),
    failureKind: mcpServerFailureKindSchema.optional(),
    serverRequestId: nonEmptyString.optional(),
    protocolEra: z.enum(["legacy", "modern"]).optional(),
    authorization: z
        .object({ type: z.literal("oauth_authorization_code"), authorizationUrl: nonEmptyString, startedAt: nonEmptyString, })
        .strict()
        .optional(),
})
    .strict();
export type LCodeMcpServerStatusSnapshot = z.infer<typeof lcodeMcpServerStatusSnapshotSchema>;
export const lcodeMcpListModeSchema = z.enum(["connect", "status"]);
export type LCodeMcpListMode = z.infer<typeof lcodeMcpListModeSchema>;
export const lcodeMcpListParamsSchema = z
    .object({
    workspace: lcodeWorkspaceRefSchema,
    mcpServers: z.array(lcodeProtocolMcpServerSchema).optional(),
    mode: lcodeMcpListModeSchema.default("connect"),
})
    .strict();
export const lcodeMcpListResultSchema = z
    .object({ statuses: z.record(z.string(), lcodeMcpServerStatusSnapshotSchema), })
    .strict();
export type LCodeMcpListResult = z.infer<typeof lcodeMcpListResultSchema>;
export const lcodeSessionImportMessageSchema = z
    .object({ role: z.enum(["user", "assistant"]), content: z.string(), timestamp: timestampMsSchema.optional(), })
    .strict();
export type LCodeSessionImportMessage = z.infer<typeof lcodeSessionImportMessageSchema>;
export const lcodeSessionImportHistorySchema = z.discriminatedUnion("source", [
    z
        .object({
        source: z.literal("claudeCode"),
        title: z.string().optional(),
        createdAt: timestampMsSchema.optional(),
        updatedAt: timestampMsSchema.optional(),
        messages: z.array(lcodeSessionImportMessageSchema).min(1),
    })
        .strict(),
    z
        .object({
        source: z.literal("sharedContext"),
        title: z.string().trim().min(1),
        createdAt: timestampMsSchema.optional(),
        markdown: z.string().min(1),
        provenance: z
            .object({
            shareId: z.string().trim().min(1),
            contextId: z.string().trim().min(1).optional(),
            shareUrl: z.string().url().optional(),
            status: z.enum(["pending", "reserved", "attached", "discarded"]).optional(),
            projectionSha256: z.string().regex(/^[0-9a-f]{64}$/u),
            artifactSetSha256: z.string().regex(/^[0-9a-f]{64}$/u),
            formatterVersion: z.literal(1),
            markdownSha256: z.string().regex(/^[0-9a-f]{64}$/u),
            installedArtifacts: z.array(z
                .object({ artifactId: z.string().trim().min(1), workspaceRelativePath: z.string().trim().min(1), })
                .strict()),
        })
            .strict(),
    })
        .strict(),
]);
export type LCodeSessionImportHistory = z.infer<typeof lcodeSessionImportHistorySchema>;
export const lcodeThoughtLevelOptionSchema = z
    .object({ value: nonEmptyString, label: nonEmptyString, description: z.string().optional(), })
    .strict();
export const lcodeModelReasoningOptionsSchema = z
    .object({ levels: z.array(lcodeThoughtLevelOptionSchema), defaultLevel: nonEmptyString.optional(), })
    .strict();
export type LCodeModelReasoningOptions = z.infer<typeof lcodeModelReasoningOptionsSchema>;
export const lcodeModelFormatPropertiesSchema = completeModelPropertiesDataSchema.pick({ inputFormat: true, outputFormat: true, });
export type LCodeModelFormatProperties = z.infer<typeof lcodeModelFormatPropertiesSchema>;
export const lcodeModelOptionSchema = z
    .object({
    ref: modelSelectionSchema,
    label: nonEmptyString,
    providerLabel: nonEmptyString.optional(),
    description: z.string().optional(),
    contextWindow: z.number().int().positive().optional(),
    maxOutputTokens: z.number().int().positive().optional(),
    reasoning: lcodeModelReasoningOptionsSchema.optional(),
    properties: lcodeModelFormatPropertiesSchema,
    disabledReason: z.string().optional(),
})
    .strict();
export type LCodeModelOption = z.infer<typeof lcodeModelOptionSchema>;
export const lcodeAccountAccessSchema = z.discriminatedUnion("planKind", [
    z
        .object({ type: z.literal("zhipu-account"), family: z.enum(["zai", "bigmodel"]), planKind: z.literal("start-plan"), })
        .strict(),
    z
        .object({ type: z.literal("zhipu-account"), family: z.enum(["zai", "bigmodel"]), planKind: z.literal("individual-coding-plan"), })
        .strict(),
    z
        .object({
        type: z.literal("zhipu-account"),
        family: z.enum(["zai", "bigmodel"]),
        planKind: z.literal("team-coding-plan"),
        productId: nonEmptyString,
        organizationId: nonEmptyString,
        projectId: nonEmptyString,
    })
        .strict(),
]);
export type LCodeAccountAccess = z.infer<typeof lcodeAccountAccessSchema>;
export const lcodeProviderAccountAccessSchema = z
    .object({
    type: z.literal("zhipu-account"),
    accountType: z.enum(["zai", "bigmodel"]),
    mode: z.enum(["start-plan", "individual-coding-plan", "team-coding-plan", "off-peak"]),
    entitled: z.boolean(),
})
    .strict();
export type LCodeProviderAccountAccess = z.infer<typeof lcodeProviderAccountAccessSchema>;
export type LCodeSessionMode = z.infer<typeof lcodeSessionModeSchema>;
export type LCodeSessionKind = z.infer<typeof lcodeSessionKindSchema>;
export type LCodeSessionGoal = z.infer<typeof lcodeSessionGoalSchema>;
export const lcodeSessionTodoItemSchema = z
    .object({ content: nonEmptyString, status: z.enum(["pending", "in_progress", "completed"]), priority: z.enum(["high", "medium", "low"]), })
    .strict();
export const lcodeSessionGoalStatsSchema = z
    .object({
    timeUsedSeconds: z.number().int().nonnegative(),
    tokensUsed: z.number().int().nonnegative(),
    tokenBudget: z.number().int().positive().nullable(),
    contextUsed: z.number().int().nonnegative(),
    contextWindow: z.number().int().nonnegative(),
    toolCallCount: z.number().int().nonnegative(),
    iterationCount: z.number().int().nonnegative(),
})
    .strict();
export type LCodeSessionGoalStats = z.infer<typeof lcodeSessionGoalStatsSchema>;
export type LCodeSessionGoalVerification = z.infer<typeof lcodeSessionGoalVerificationSchema>;
export type LCodeSessionGoalVerificationTimeline = z.infer<typeof lcodeSessionGoalVerificationTimelineSchema>;
export const lcodeSessionTodoGroupSchema = z
    .object({
    id: nonEmptyString,
    source: z.enum(["goal_iteration", "session"]),
    goalIteration: z.number().int().positive().optional(),
    targetId: nonEmptyString.optional(),
    startedAt: timestampMsSchema.optional(),
    updatedAt: timestampMsSchema.optional(),
    todos: z.array(lcodeSessionTodoItemSchema),
})
    .strict();
export type LCodeSessionTodoGroup = z.infer<typeof lcodeSessionTodoGroupSchema>;
export const lcodeSessionSettingsStateSchema = z
    .object({
    model: z
        .object({ current: modelSelectionSchema.optional(), available: z.array(lcodeModelOptionSchema), lastUsed: modelSelectionSchema.optional(), })
        .strict(),
    thoughtLevel: z
        .object({
        enabled: z.boolean(),
        current: nonEmptyString.optional(),
        defaultLevel: nonEmptyString.optional(),
        available: z.array(lcodeThoughtLevelOptionSchema),
    })
        .strict(),
    mode: z
        .object({ current: lcodeSessionModeSchema, })
        .strict(),
    permission: z
        .object({ mode: lcodeSessionModeSchema.optional(), rulesRevision: z.number().int().nonnegative().optional(), })
        .strict()
        .optional(),
})
    .strict();
export type LCodeSessionSettingsState = z.infer<typeof lcodeSessionSettingsStateSchema>;
export const lcodePendingPermissionSchema = z
    .object({
    requestId: nonEmptyString,
    toolCallId: nonEmptyString,
    toolName: nonEmptyString,
    reason: z.string(),
    riskLevel: z.enum(["low", "medium", "high", "critical"]),
    input: z.unknown().optional(),
    origin: lcodeInteractionRequestOriginSchema.optional(),
    options: z.array(lcodePermissionOptionSchema).min(1),
    requestedAt: timestampMsSchema,
})
    .strict();
export type LCodePendingPermission = z.infer<typeof lcodePendingPermissionSchema>;
export const lcodeActiveToolCallSchema = z
    .object({
    toolCallId: nonEmptyString,
    toolName: nonEmptyString,
    status: z.enum(["pending", "running", "completed", "failed", "denied"]),
    startedAt: timestampMsSchema.optional(),
})
    .strict();
export type LCodeActiveToolCall = z.infer<typeof lcodeActiveToolCallSchema>;
export const lcodeSessionProjectionSchema = z
    .object({
    sessionId: nonEmptyString,
    status: lcodeSessionStatusSchema,
    mode: lcodeSessionModeSchema,
    turnCount: z.number().int().nonnegative(),
    totalTokenCount: z.number().int().nonnegative(),
    contextUsed: z.number().int().nonnegative(),
    contextWindow: z.number().int().nonnegative(),
    currentTurnId: nonEmptyString.optional(),
    pendingPermissions: z.array(lcodePendingPermissionSchema),
    activeToolCalls: z.array(lcodeActiveToolCallSchema),
    backgroundJobs: z.array(jsonObjectSchema),
    target: lcodeSessionGoalSchema.nullable().optional(),
    lastError: z
        .object({
        type: nonEmptyString,
        code: nonEmptyString.optional(),
        message: nonEmptyString,
        detail: z.string().optional(),
        attribution: errorAttributionSchema.optional(),
    })
        .strict()
        .optional(),
})
    .strict();
export type LCodeSessionProjection = z.infer<typeof lcodeSessionProjectionSchema>;
export type LCodeToolState = z.infer<typeof lcodeToolStateSchema>;
export const lcodeSlashCommandSchema = z
    .object({ name: nonEmptyString, description: z.string(), inputHint: z.string().optional(), source: z.enum(["builtin", "custom"]).optional(), })
    .strict();
export type LCodeSessionApiRetryStatus = z.infer<typeof lcodeSessionApiRetryStatusSchema>;
export type LCodeSessionContextUsage = z.infer<typeof lcodeSessionContextUsageSchema>;
export const lcodeModelStreamingKindSchema = z.enum([
    "start",
    "finish",
    "error",
    "text_start",
    "text_delta",
    "text_end",
    "reasoning_start",
    "reasoning_delta",
    "reasoning_end",
    "tool_input_start",
    "tool_input_delta",
    "tool_input_end",
    "tool_call",
]);
export const lcodeModelStreamingEventPayloadSchema = z
    .object({
    assistantMessageId: z.string().optional(),
    delta: z.string().optional(),
    done: z.boolean().optional(),
    input: z.unknown().optional(),
    kind: lcodeModelStreamingKindSchema,
    partId: z.string().optional(),
    providerExecuted: z.boolean().optional(),
    toolCallId: z.string().optional(),
    toolName: z.string().optional(),
})
    .strict();
export const lcodeSessionStateSnapshotSchema = z
    .object({
    protocol: z
        .object({ name: z.literal(LCODE_PROTOCOL_NAME), version: z.literal(LCODE_PROTOCOL_VERSION), })
        .strict(),
    session: lcodeSessionInfoSchema,
    settings: lcodeSessionSettingsStateSchema,
    projection: lcodeSessionProjectionSchema,
    runtime: lcodeSessionRuntimeStateSchema,
    messages: z.array(lcodeMessageWithPartsSchema),
    goalStats: lcodeSessionGoalStatsSchema.optional(),
    todos: z.array(lcodeSessionTodoItemSchema).optional(),
    todoGroups: z.array(lcodeSessionTodoGroupSchema).optional(),
    slashCommands: z.array(lcodeSlashCommandSchema).optional(),
})
    .strict();
export type LCodeSessionStateSnapshot = z.infer<typeof lcodeSessionStateSnapshotSchema>;
export const lcodeEventEnvelopeSchema = z
    .object({
    eventId: nonEmptyString,
    sessionId: nonEmptyString,
    turnId: nonEmptyString.optional(),
    seq: z.number().int().nonnegative(),
    traceId: nonEmptyString.optional(),
    timestamp: timestampMsSchema,
    deliveryKind: lcodeDeliveryKindSchema.optional(),
})
    .strict();
const lcodeComputerUseOperationEventBaseSchema = z
    .object({ eventId: nonEmptyString, sequenceNumber: z.number().int().nonnegative(), sessionId: nonEmptyString, timestamp: timestampMsSchema, })
    .strict();
const lcodeComputerUseTurnStartedEventSchema = lcodeComputerUseOperationEventBaseSchema.extend({ kind: z.literal("turn-started"), turnId: nonEmptyString, });
const lcodeComputerUseTurnCompletedEventSchema = lcodeComputerUseOperationEventBaseSchema.extend({ kind: z.literal("turn-completed"), turnId: nonEmptyString, });
const lcodeComputerUseTurnFailedEventSchema = lcodeComputerUseOperationEventBaseSchema.extend({ kind: z.literal("turn-failed"), turnId: nonEmptyString, });
const lcodeComputerUseToolScheduledEventSchema = lcodeComputerUseOperationEventBaseSchema.extend({
    kind: z.literal("tool-scheduled"),
    turnId: nonEmptyString,
    toolCallId: nonEmptyString,
    toolName: nonEmptyString,
    computerUse: z.literal(true).optional(),
});
const lcodeComputerUseToolStartedEventSchema = lcodeComputerUseOperationEventBaseSchema.extend({ kind: z.literal("tool-started"), turnId: nonEmptyString.optional(), toolCallId: nonEmptyString, toolName: nonEmptyString.optional(), });
const lcodeComputerUseSessionClosedEventSchema = lcodeComputerUseOperationEventBaseSchema.extend({ kind: z.literal("session-closed"), });
export const lcodeComputerUseOperationEventSchema = z.discriminatedUnion("kind", [
    lcodeComputerUseTurnStartedEventSchema,
    lcodeComputerUseTurnCompletedEventSchema,
    lcodeComputerUseTurnFailedEventSchema,
    lcodeComputerUseToolScheduledEventSchema,
    lcodeComputerUseToolStartedEventSchema,
    lcodeComputerUseSessionClosedEventSchema,
]);
export type LCodeComputerUseOperationEvent = z.infer<typeof lcodeComputerUseOperationEventSchema>;
export const lcodeSessionEventTypeSchema = z.enum([
    "session.created",
    "session.resumed",
    "session.updated",
    "session.titleUpdated",
    "session.closed",
    "turn.started",
    "turn.steerQueued",
    "turn.steerDrained",
    "turn.completed",
    "turn.failed",
    "message.upserted",
    "message.removed",
    "part.started",
    "part.delta",
    "part.upserted",
    "part.removed",
    "model.streaming",
    "tool.updated",
    "permission.requested",
    "permission.resolved",
    "userInput.requested",
    "userInput.resolved",
    "checkpoint.created",
    "rewind.triggered",
    "streamRecovery.updated",
]);
export type LCodeSessionEventType = z.infer<typeof lcodeSessionEventTypeSchema>;
export const lcodeProtocolErrorDetailSchema = z
    .object({
    type: nonEmptyString,
    message: nonEmptyString,
    stack: z.string().optional(),
    code: z.string().optional(),
    detail: z.string().optional(),
    underlyingErrorMessage: z.string().optional(),
    underlyingErrorDetail: z.string().optional(),
    attribution: errorAttributionSchema.optional(),
    retryable: z.boolean().optional(),
    data: z.unknown().optional(),
})
    .strict();
export const lcodeSessionCreatedEventPayloadSchema = z
    .object({ mode: lcodeSessionModeSchema, contextWindow: z.number().int().nonnegative(), })
    .strict();
export const lcodeSessionResumedEventPayloadSchema = z
    .object({
    directory: nonEmptyString,
    interruptedToolCount: z.number().int().nonnegative(),
    messageCount: z.number().int().nonnegative(),
    partCount: z.number().int().nonnegative(),
    recoveredCompactTimelineCount: z.number().int().nonnegative().optional(),
    recoveredSteerInputCount: z.number().int().nonnegative().optional(),
    resumedTodoCount: z.number().int().nonnegative().optional(),
})
    .strict();
export const lcodeSessionTitleUpdatedEventPayloadSchema = z
    .object({
    messageID: nonEmptyString.optional(),
    previousTitle: z.string(),
    source: z.enum(["default", "first_input", "generated", "custom"]),
    title: z.string(),
})
    .strict();
export const lcodeTurnStartedEventPayloadSchema = z
    .object({
    turnNumber: z.number().int().nonnegative(),
    input: z.string(),
    inputId: nonEmptyString.optional(),
    queryId: nonEmptyString.optional(),
    inputSource: lcodeTurnInputSourceSchema.optional(),
    inputVisibility: lcodeMessageVisibilitySchema.optional(),
    executionKind: z.enum(["agent", "controlOnly"]).optional(),
    targetId: nonEmptyString.optional(),
    messageId: nonEmptyString.optional(),
    foregroundExecutionId: nonEmptyString.optional(),
    intent: jsonObjectSchema.optional(),
    originMeta: jsonObjectSchema.optional(),
    backgroundSource: z.enum(["bash", "subagent"]).optional(),
    attachments: z.array(jsonObjectSchema).optional(),
})
    .strict();
const lcodeTurnSteerSourceSchema = z.enum(["plan_approval_feedback", "workflow_refine_feedback"]);
const lcodeTurnSteerCommandKindSchema = z.enum(["sendText", "sendGoalCommand", "compact"]);
const lcodeTurnSteerDeliverySchema = z.enum(["queue", "guide"]);
export const lcodeTurnSteerQueuedEventPayloadSchema = z
    .object({
    pendingInputId: nonEmptyString,
    inputId: nonEmptyString.optional(),
    queryId: nonEmptyString.optional(),
    input: z.string(),
    inputPreview: z.string(),
    inputSize: z.number().int().nonnegative(),
    commandKind: lcodeTurnSteerCommandKindSchema.optional(),
    source: lcodeTurnSteerSourceSchema.optional(),
    toolDisallowlist: z.array(nonEmptyString).optional(),
    delivery: lcodeTurnSteerDeliverySchema.optional(),
    targetTurnId: nonEmptyString,
    queueLength: z.number().int().nonnegative(),
    intent: jsonObjectSchema.optional(),
})
    .strict();
export const lcodeTurnSteerDrainedEventPayloadSchema = z
    .object({
    pendingInputIds: z.array(nonEmptyString),
    queryIds: z.array(nonEmptyString).optional(),
    targetTurnId: nonEmptyString,
    injectedMessageIds: z.array(nonEmptyString),
    drainedInputs: z
        .array(z
        .object({
        pendingInputId: nonEmptyString,
        messageId: nonEmptyString,
        text: z.string(),
        delivery: lcodeTurnSteerDeliverySchema.optional(),
        intent: jsonObjectSchema.optional(),
        toolDisallowlist: z.array(nonEmptyString).optional(),
    })
        .strict())
        .optional(),
})
    .strict();
export const lcodeTurnCompletedEventPayloadSchema = z
    .object({
    response: z.string(),
    tokenCount: z.number().int().nonnegative(),
    usage: z.unknown().optional(),
    toolCallCount: z.number().int().nonnegative(),
    historyRoundCount: z.number().int().nonnegative().optional(),
    duration: z.number().nonnegative(),
    cacheStats: z
        .object({
        totalMessages: z.number().int().nonnegative(),
        cachedMessages: z.number().int().nonnegative(),
        lastCacheHit: z.boolean(),
        cacheReadTokens: z.number().int().nonnegative().optional(),
    })
        .strict()
        .optional(),
    inputId: nonEmptyString.optional(),
    resultType: z.enum([
        "success",
        "cancelled",
        "error_max_turns",
        "error_max_budget",
        "error_during_execution",
        "error_max_tool_calls",
    ]),
    backgroundSubagentResultConsumed: z.boolean().optional(),
})
    .strict();
export const lcodeTurnFailedEventPayloadSchema = z
    .object({
    error: lcodeProtocolErrorDetailSchema,
    turnPhase: z.string(),
    inputId: nonEmptyString.optional(),
    backgroundSubagentResultConsumed: z.boolean().optional(),
})
    .strict();
export const lcodeMessageUpsertedEventPayloadSchema = z
    .object({
    content: z.string(),
    attachments: z.array(z.unknown()).optional(),
    toolCalls: z.array(z.unknown()).optional(),
    type: z.string().optional(),
    compactBoundary: z.unknown().optional(),
})
    .strict();
export const lcodeMessageRemovedEventPayloadSchema = z
    .object({ messageId: nonEmptyString, reason: z.string().optional(), })
    .strict();
export const lcodeMessagePartDeltaEventPayloadSchema = z
    .object({ messageId: nonEmptyString, partId: nonEmptyString, field: z.enum(["text", "reasoning", "input", "output"]).optional(), delta: z.string(), })
    .strict();
export const lcodeMessagePartUpsertedEventPayloadSchema = z
    .object({ part: lcodeMessagePartSchema, })
    .strict();
export const lcodeMessagePartRemovedEventPayloadSchema = z
    .object({ messageId: nonEmptyString, partId: nonEmptyString, reason: z.string().optional(), })
    .strict();
const lcodeToolCallBasePayloadSchema = z
    .object({
    toolCallId: nonEmptyString,
    toolName: z.string().optional(),
    parentToolCallId: nonEmptyString.optional(),
    source: z.enum(["subagent"]).optional(),
    agentId: nonEmptyString.optional(),
    agentType: nonEmptyString.optional(),
    background: z.boolean().optional(),
    childSessionId: nonEmptyString.optional(),
    childToolCallId: nonEmptyString.optional(),
    description: z.string().optional(),
})
    .strict();
export const lcodeToolUpdatedEventPayloadSchema = z.discriminatedUnion("kind", [
    lcodeToolCallBasePayloadSchema
        .extend({
        kind: z.literal("scheduled"),
        assistantMessageId: nonEmptyString.optional(),
        toolName: nonEmptyString,
        input: z.unknown().optional(),
        inputByteLength: z.number().int().nonnegative().optional(),
        inputOmitted: z.boolean().optional(),
        inputRef: z.literal("model_stream").optional(),
        dependencies: z.array(nonEmptyString).optional(),
        parallelGroupIndex: z.number().int().nonnegative().optional(),
        canRunParallel: z.boolean().optional(),
        schedule: jsonObjectSchema.optional(),
    })
        .strict(),
    lcodeToolCallBasePayloadSchema
        .extend({ kind: z.literal("started"), startedAt: protocolInstantSchema, })
        .strict(),
    lcodeToolCallBasePayloadSchema
        .extend({
        kind: z.literal("progress"),
        elapsedMs: z.number().nonnegative().optional(),
        pid: z.number().int().optional(),
        stdoutBytes: z.number().int().nonnegative().optional(),
        stderrBytes: z.number().int().nonnegative().optional(),
        outputBytes: z.number().int().nonnegative().optional(),
        outputPreview: executionOutputPreviewSchema.optional(),
        stdoutTail: z.string().optional(),
        stderrTail: z.string().optional(),
    })
        .strict(),
    lcodeToolCallBasePayloadSchema
        .extend({ kind: z.literal("result"), result: lcodeToolResultObjectSchema, duration: z.number().nonnegative(), })
        .strict(),
    lcodeToolCallBasePayloadSchema
        .extend({ kind: z.literal("error"), error: lcodeProtocolErrorDetailSchema, })
        .strict(),
    z
        .object({
        kind: z.literal("batch"),
        toolCallIds: z.array(nonEmptyString),
        successCount: z.number().int().nonnegative(),
        errorCount: z.number().int().nonnegative(),
    })
        .strict(),
    lcodeToolCallBasePayloadSchema
        .extend({ kind: z.literal("raw"), payload: jsonObjectSchema, })
        .strict(),
]);
export const lcodePermissionRequestedEventPayloadSchema = z
    .object({
    requestId: nonEmptyString.optional(),
    toolCallId: nonEmptyString,
    toolName: nonEmptyString,
    riskLevel: z.enum(["low", "medium", "high", "critical"]),
    reason: z.string(),
    input: z.unknown(),
    suggestedPermissionUpdates: z.array(lcodePermissionUpdateSchema).optional(),
    origin: lcodeInteractionRequestOriginSchema.optional(),
    options: z.array(lcodePermissionOptionSchema).min(1),
    childSessionId: nonEmptyString.optional(),
    background: z.boolean().optional(),
})
    .strict();
export const lcodePermissionResolvedEventPayloadSchema = z
    .object({
    requestId: nonEmptyString.optional(),
    toolCallId: nonEmptyString,
    toolName: nonEmptyString.optional(),
    decision: lcodePermissionDecisionSchema.optional(),
    reason: z.string().optional(),
    modifiedInput: z.unknown().optional(),
    inputSummary: z.unknown().optional(),
    childSessionId: nonEmptyString.optional(),
    background: z.boolean().optional(),
})
    .strict();
export const lcodeUserInputRequestedEventPayloadSchema = z
    .object({
    requestId: nonEmptyString,
    prompt: z.string(),
    inputType: z.enum(["text", "choice", "confirm"]).optional(),
    choices: z.array(z.string()).optional(),
})
    .strict();
export const lcodeUserInputResolvedEventPayloadSchema = z
    .object({ requestId: nonEmptyString, value: z.unknown().optional(), cancelled: z.boolean().optional(), })
    .strict();
export const lcodeSessionClosedEventPayloadSchema = z
    .object({ reason: z.string().optional(), })
    .strict();
function lcodeSessionEventEnvelopeFor<T extends LCodeSessionEventType>(type: T, payload: z.ZodTypeAny) {
    return lcodeEventEnvelopeSchema.extend({ type: z.literal(type), payload: payload.optional(), });
}
export const lcodeSessionEventSchema = z.discriminatedUnion("type", [
    lcodeSessionEventEnvelopeFor("session.created", lcodeSessionCreatedEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("session.resumed", lcodeSessionResumedEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("session.updated", jsonObjectSchema),
    lcodeSessionEventEnvelopeFor("session.titleUpdated", lcodeSessionTitleUpdatedEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("session.closed", lcodeSessionClosedEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("turn.started", lcodeTurnStartedEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("turn.steerQueued", lcodeTurnSteerQueuedEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("turn.steerDrained", lcodeTurnSteerDrainedEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("turn.completed", lcodeTurnCompletedEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("turn.failed", lcodeTurnFailedEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("message.upserted", lcodeMessageUpsertedEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("message.removed", lcodeMessageRemovedEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("part.started", lcodeMessagePartUpsertedEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("part.delta", lcodeMessagePartDeltaEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("part.upserted", lcodeMessagePartUpsertedEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("part.removed", lcodeMessagePartRemovedEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("model.streaming", lcodeModelStreamingEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("tool.updated", lcodeToolUpdatedEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("permission.requested", lcodePermissionRequestedEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("permission.resolved", lcodePermissionResolvedEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("userInput.requested", lcodeUserInputRequestedEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("userInput.resolved", lcodeUserInputResolvedEventPayloadSchema),
    lcodeSessionEventEnvelopeFor("checkpoint.created", jsonObjectSchema),
    lcodeSessionEventEnvelopeFor("rewind.triggered", jsonObjectSchema),
    lcodeSessionEventEnvelopeFor("streamRecovery.updated", jsonObjectSchema),
]);
export type LCodeSessionEvent = z.infer<typeof lcodeSessionEventSchema>;
export const lcodeSessionEventsResultSchema = z
    .object({ events: z.array(lcodeSessionEventSchema), })
    .strict();
export const lcodeSessionMessagesResultSchema = z
    .object({ messages: z.array(lcodeMessageWithPartsSchema), })
    .strict();
export const lcodeStateUpdatedNotificationSchema = z
    .object({
    type: z.literal("state.updated"),
    scope: z.enum(["server", "workspace", "session"]),
    workspace: lcodeWorkspaceRefSchema.optional(),
    sessionId: nonEmptyString.optional(),
    revision: z.number().int().nonnegative(),
    reason: z.string().optional(),
    patch: z.unknown(),
})
    .strict();
export type LCodeStateUpdatedNotification = z.infer<typeof lcodeStateUpdatedNotificationSchema>;
export const lcodeSessionSubscribeParamsSchema = z
    .object({
    sessionId: nonEmptyString,
    deliveryKind: lcodeDeliveryKindSchema,
    afterSeq: z.number().int().nonnegative().optional(),
    includeSnapshot: z.boolean().default(false),
})
    .strict();
export type LCodeSessionSubscribeParams = z.infer<typeof lcodeSessionSubscribeParamsSchema>;
export const lcodeSessionSubscribeResultSchema = z
    .object({
    sessionId: nonEmptyString,
    eventSeq: z.number().int().nonnegative(),
    events: z.array(lcodeSessionEventSchema),
    snapshot: lcodeSessionStateSnapshotSchema.optional(),
})
    .strict();
export const lcodeSessionListResultSchema = z
    .object({ sessions: z.array(lcodeSessionInfoSchema), })
    .strict();
const lcodeSessionSubagentBaseSchema = z
    .object({
    childSessionId: nonEmptyString,
    agentId: nonEmptyString.optional(),
    toolCallId: nonEmptyString.optional(),
    subagentType: nonEmptyString,
    title: nonEmptyString,
    summary: z.string().optional(),
    startedAt: z.number().int().nonnegative().optional(),
    endedAt: z.number().int().nonnegative().optional(),
})
    .strict();
export const lcodeSessionRunningSubagentSchema = lcodeSessionSubagentBaseSchema.extend({ status: z.enum(["running", "waiting", "blocked"]), });
export type LCodeSessionRunningSubagent = z.infer<typeof lcodeSessionRunningSubagentSchema>;
export const lcodeSessionEndedSubagentSchema = lcodeSessionSubagentBaseSchema.extend({ status: z.enum(["success", "failed", "cancelled", "lost"]), });
export type LCodeSessionEndedSubagent = z.infer<typeof lcodeSessionEndedSubagentSchema>;
export const lcodeSessionSubagentsResultSchema = z
    .object({
    revision: z.number().int().nonnegative(),
    childSessionIds: z.array(nonEmptyString),
    running: z.array(lcodeSessionRunningSubagentSchema),
    ended: z
        .object({ total: z.number().int().nonnegative(), items: z.array(lcodeSessionEndedSubagentSchema), nextCursor: nonEmptyString.optional(), })
        .strict(),
})
    .strict();
export type LCodeSessionSubagentsResult = z.infer<typeof lcodeSessionSubagentsResultSchema>;
export const lcodeSessionCreateParamsSchema = z
    .object({
    sessionId: nonEmptyString.optional(),
    execution: executionIntentSchema.optional(),
    executionRequestId: nonEmptyString.optional(),
    workspace: lcodeWorkspaceRefSchema,
    parentSessionId: nonEmptyString.optional(),
    mode: lcodeSessionModeSchema.optional(),
    model: modelSelectionSchema.optional(),
    persistence: lcodeSessionPersistenceSchema.optional(),
    thoughtLevel: nonEmptyString.optional(),
    titleGenerationEnabled: z.boolean().optional(),
    mcpServers: z.array(lcodeProtocolMcpServerSchema).optional(),
    toolAllowlist: z.array(nonEmptyString).optional(),
    toolDenylist: z.array(nonEmptyString).optional(),
    importedHistory: lcodeSessionImportHistorySchema.optional(),
    offPeakToolEnabled: z.boolean().optional(),
    dynamicWorkflowEnabled: z.boolean().optional(),
})
    .strict();
export type LCodeSessionCreateParams = z.infer<typeof lcodeSessionCreateParamsSchema>;
export const lcodeSessionResumeParamsSchema = z
    .object({
    sessionId: nonEmptyString,
    workspace: lcodeWorkspaceRefSchema.optional(),
    thoughtLevel: nonEmptyString.optional(),
    mcpServers: z.array(lcodeProtocolMcpServerSchema).optional(),
    toolAllowlist: z.array(nonEmptyString).optional(),
    toolDenylist: z.array(nonEmptyString).optional(),
    offPeakToolEnabled: z.boolean().optional(),
    dynamicWorkflowEnabled: z.boolean().optional(),
})
    .strict();
export type LCodeSessionResumeParams = z.infer<typeof lcodeSessionResumeParamsSchema>;
export const lcodeSessionListParamsSchema = z
    .object({
    workspace: lcodeWorkspaceRefSchema.optional(),
    sessionIds: z.array(nonEmptyString).min(1).max(64).optional(),
    includeArchived: z.boolean().default(false),
    limit: z.number().int().positive().optional(),
})
    .strict();
export type LCodeSessionListParams = z.infer<typeof lcodeSessionListParamsSchema>;
export const lcodeSessionSubagentsParamsSchema = z
    .object({ sessionId: nonEmptyString, endedCursor: nonEmptyString.optional(), endedLimit: z.number().int().positive().max(100).default(20), })
    .strict();
export type LCodeSessionSubagentsParams = z.infer<typeof lcodeSessionSubagentsParamsSchema>;
export const lcodeUsageStatsParamsSchema = z
    .object({ range: z.enum(APP_USAGE_RANGES), timeZone: z.string().optional(), })
    .strict();
export const lcodeUsageStatsResultSchema = appUsageSnapshotSchema;
export const lcodeTaskTokenUsageParamsSchema = z
    .object({ sessionId: nonEmptyString, })
    .strict();
export const lcodeTaskTokenUsageResultSchema = z
    .object({
    sessionId: nonEmptyString,
    totalTokens: z.number().int().nonnegative(),
    inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(),
    reasoningTokens: z.number().int().nonnegative(),
    cacheCreationTokens: z.number().int().nonnegative(),
    cacheReadTokens: z.number().int().nonnegative(),
    modelRequestCount: z.number().int().nonnegative(),
    modelErrorCount: z.number().int().nonnegative(),
    inputBaselineBySource: z.record(z.string(), z.number().int().nonnegative()),
})
    .strict();
export type LCodeTaskTokenUsageResult = z.infer<typeof lcodeTaskTokenUsageResultSchema>;
export const lcodeSessionReadParamsSchema = z
    .object({
    sessionId: nonEmptyString,
    deliveryKind: lcodeDeliveryKindSchema.optional(),
    messageLimit: z.number().int().positive().optional(),
    afterSeq: z.number().int().nonnegative().optional(),
})
    .strict();
export type LCodeSessionReadParams = z.infer<typeof lcodeSessionReadParamsSchema>;
export const lcodeSessionMessagesParamsSchema = z
    .object({ sessionId: nonEmptyString, afterMessageId: nonEmptyString.optional(), limit: z.number().int().positive().optional(), })
    .strict();
export type LCodeSessionMessagesParams = z.infer<typeof lcodeSessionMessagesParamsSchema>;
const lcodeDeviceSyncMessageSchema = z
    .object({
    info: z
        .object({
        id: nonEmptyString,
        sessionID: nonEmptyString,
        role: z.enum(["user", "assistant"]),
        time: z.object({ created: z.number() }).passthrough(),
    })
        .passthrough(),
    parts: z.array(z
        .object({ id: nonEmptyString, messageID: nonEmptyString, sessionID: nonEmptyString, type: z.string(), })
        .passthrough()),
})
    .passthrough();
export const lcodeSessionImportDeviceSyncParamsSchema = z
    .object({
    workspace: lcodeWorkspaceRefSchema,
    snapshot: z
        .object({
        title: z.string(),
        createdAt: z.number().int().nonnegative(),
        updatedAt: z.number().int().nonnegative(),
        messages: z.array(lcodeDeviceSyncMessageSchema),
    })
        .passthrough(),
})
    .strict();
export type LCodeSessionImportDeviceSyncParams = z.infer<typeof lcodeSessionImportDeviceSyncParamsSchema>;
export const lcodeSessionImportDeviceSyncResultSchema = z
    .object({ sessionId: nonEmptyString })
    .strict();
export type LCodeSessionImportDeviceSyncResult = z.infer<typeof lcodeSessionImportDeviceSyncResultSchema>;
export const lcodeSessionSyncStartParamsSchema = z
    .object({ sessionId: nonEmptyString, workspaceKey: nonEmptyString, })
    .strict();
export const lcodeSessionSyncStartResultSchema = z
    .object({ port: z.number().int().positive(), urls: z.array(z.string().url()), token: z.string().min(1), expiresAt: z.number().int().positive(), })
    .strict();
export type LCodeSessionSyncStartResult = z.infer<typeof lcodeSessionSyncStartResultSchema>;
export const lcodeSessionSyncStopResultSchema = z.object({}).strict();
export const lcodeSessionSyncStopParamsSchema = z
    .object({ sessionId: nonEmptyString, })
    .strict();
export const lcodeSessionEventsParamsSchema = z
    .object({ sessionId: nonEmptyString, afterSeq: z.number().int().nonnegative().optional(), limit: z.number().int().positive().optional(), })
    .strict();
export type LCodeSessionEventsParams = z.infer<typeof lcodeSessionEventsParamsSchema>;
export const lcodeSessionRuntimePreferencesScopeSchema = z.enum([ "runtime-materialization", "user-execution", ]);
export type LCodeSessionRuntimePreferencesScope = z.infer<typeof lcodeSessionRuntimePreferencesScopeSchema>;
export const LCODE_SESSION_RUNTIME_PREFERENCES_REQUEST_TIMEOUT_MS = 15000;
export const lcodeSessionRequestRuntimePreferencesParamsSchema = z
    .object({ sessionId: nonEmptyString, scope: lcodeSessionRuntimePreferencesScopeSchema, })
    .strict();
export type LCodeSessionRequestRuntimePreferencesParams = z.infer<typeof lcodeSessionRequestRuntimePreferencesParamsSchema>;
export const DEFAULT_LCODE_MODEL_CONTEXT_BUDGET_STRATEGY = "preflight-v1" as const;
export const lcodeModelContextBudgetStrategySchema = z.enum(["legacy", "preflight-v1"]);
export type LCodeModelContextBudgetStrategy = z.infer<typeof lcodeModelContextBudgetStrategySchema>;
export const lcodeSessionRuntimePreferencesResultSchema = z
    .object({
    nativeSearchEnhancementsEnabled: z.boolean(),
    memoryEnabled: z.boolean().default(false),
    sessionRecallEnabled: z.boolean().default(false),
    askUserQuestionAutoResolutionEnabled: z.boolean().default(true),
    integratedTerminalShell: integratedTerminalShellSelectionSchema.optional(),
    modelContextBudgetStrategy: lcodeModelContextBudgetStrategySchema.default(DEFAULT_LCODE_MODEL_CONTEXT_BUDGET_STRATEGY),
})
    .strict();
export type LCodeSessionRuntimePreferencesResult = z.infer<typeof lcodeSessionRuntimePreferencesResultSchema>;
export const lcodeBrowserAmbientContextSchema = z
    .object({ tabCount: z.number().int().positive().max(100), currentUrl: z.string().trim().min(1).max(4096).optional(), })
    .strict();
export type LCodeBrowserAmbientContext = z.infer<typeof lcodeBrowserAmbientContextSchema>;
export const lcodeSessionSendParamsSchema = z
    .object({
    sessionId: nonEmptyString,
    modelSelection: modelSelectionSchema.optional(),
    modelExecution: modelExecutionSchema.optional(),
    inputId: nonEmptyString.optional(),
    queryId: nonEmptyString.optional(),
    content: z.string(),
    attachments: z.array(jsonObjectSchema).optional(),
    browserAmbientContext: lcodeBrowserAmbientContextSchema.optional(),
    expectedRevision: z.number().int().nonnegative().optional(),
    expectedProviderRevision: nonEmptyString.optional(),
    automationId: nonEmptyString.optional(),
    offPeakTaskId: nonEmptyString.optional(),
    offPeakRunType: z.enum(["init", "resume"]).optional(),
    toolDenylist: z.array(nonEmptyString).optional(),
})
    .strict()
    .superRefine((payload, context) => {
    if (payload.automationId && payload.offPeakTaskId) {
        context.addIssue({ code: z.ZodIssueCode.custom, message: "automationId and offPeakTaskId are mutually exclusive", });
    }
    if (payload.offPeakRunType && !payload.offPeakTaskId) {
        context.addIssue({ code: z.ZodIssueCode.custom, message: "offPeakRunType requires offPeakTaskId", path: ["offPeakRunType"], });
    }
    if (payload.modelExecution && !payload.modelSelection) {
        context.addIssue({ code: z.ZodIssueCode.custom, message: "modelExecution requires modelSelection", path: ["modelExecution"], });
    }
});
export const lcodeSessionSendResultSchema = z
    .object({ sessionId: nonEmptyString, accepted: z.literal(true), stateRevision: z.number().int().nonnegative(), })
    .strict();
export type LCodeSessionSendResult = z.infer<typeof lcodeSessionSendResultSchema>;
export const lcodeSessionHistoryTargetSchema = z.discriminatedUnion("kind", [
    z
        .object({ kind: z.literal("turn"), turnIndex: z.number().int().nonnegative(), })
        .strict(),
    z
        .object({ kind: z.literal("message"), messageId: nonEmptyString, })
        .strict(),
    z
        .object({ kind: z.literal("checkpoint"), checkpointId: nonEmptyString, })
        .strict(),
    z
        .object({ kind: z.literal("latestCheckpoint"), })
        .strict(),
]);
export type LCodeSessionHistoryTarget = z.infer<typeof lcodeSessionHistoryTargetSchema>;
export const lcodeSessionForkParamsSchema = z
    .object({
    sessionId: nonEmptyString,
    target: lcodeSessionHistoryTargetSchema.default({ kind: "latestCheckpoint", }),
    expectedRevision: z.number().int().nonnegative().optional(),
})
    .strict();
export type LCodeSessionForkParams = z.infer<typeof lcodeSessionForkParamsSchema>;
export const lcodeSessionForkResultSchema = z
    .object({
    forkedSessionId: nonEmptyString,
    parentSessionId: nonEmptyString.optional(),
    targetMessageId: nonEmptyString.optional(),
    targetCheckpointId: nonEmptyString.optional(),
    response: z.string(),
    snapshot: lcodeSessionStateSnapshotSchema,
})
    .strict();
export type LCodeSessionForkResult = z.infer<typeof lcodeSessionForkResultSchema>;
export const lcodeSessionCompactParamsSchema = z
    .object({
    sessionId: nonEmptyString,
    inputId: nonEmptyString.optional(),
    instructions: z.string().optional(),
    expectedRevision: z.number().int().nonnegative().optional(),
})
    .strict();
export type LCodeSessionCompactParams = z.infer<typeof lcodeSessionCompactParamsSchema>;
export const lcodeSessionCompactResultSchema = z
    .object({
    response: z.string(),
    snapshot: lcodeSessionStateSnapshotSchema,
    compact: z
        .object({ state: z.enum(["accepted", "already_running"]), inputId: nonEmptyString.optional(), operationId: nonEmptyString.optional(), })
        .strict()
        .optional(),
})
    .strict();
export type LCodeSessionCompactResult = z.infer<typeof lcodeSessionCompactResultSchema>;
export const lcodeSessionGoalActionSchema = z.enum([ "show", "set", "replace", "pause", "resume", "clear", ]);
export type LCodeSessionGoalAction = z.infer<typeof lcodeSessionGoalActionSchema>;
export const lcodeSessionGoalParamsSchema = z
    .object({
    sessionId: nonEmptyString,
    inputId: nonEmptyString.optional(),
    action: lcodeSessionGoalActionSchema,
    objective: z.string().optional(),
    expectedRevision: z.number().int().nonnegative().optional(),
})
    .strict();
export type LCodeSessionGoalParams = z.infer<typeof lcodeSessionGoalParamsSchema>;
export const lcodeSessionGoalResultSchema = z
    .object({ response: z.string(), snapshot: lcodeSessionStateSnapshotSchema, startedTurn: z.boolean().optional(), })
    .strict();
export type LCodeSessionGoalResult = z.infer<typeof lcodeSessionGoalResultSchema>;
export const lcodeSessionStopParamsSchema = z
    .object({ sessionId: nonEmptyString, })
    .strict();
const lcodeBackgroundTaskInfoStatusSchema = z.enum([ "running", "completed", "failed", "timed_out", "cancelled", "spawn_error", "lost", ]);
export const lcodeBackgroundTaskInfoSchema = z
    .object({
    taskId: nonEmptyString,
    toolCallId: nonEmptyString.optional(),
    toolName: nonEmptyString.optional(),
    taskKind: z.enum(["bash", "subagent"]).optional(),
    blocked: z.boolean().optional(),
    blockedReason: z.string().optional(),
    cancellable: z.boolean().optional(),
    cancelRequestedAt: protocolInstantSchema.optional(),
    command: z.string().optional(),
    description: z.string().optional(),
    status: lcodeBackgroundTaskInfoStatusSchema,
    pid: z.number().int().positive().optional(),
    startedAt: protocolInstantSchema.optional(),
    completedAt: protocolInstantSchema.optional(),
    outputPath: z.string().optional(),
    stderrPersistedOutputPath: z.string().optional(),
    stdoutPersistedOutputPath: z.string().optional(),
    outputBytes: z.number().int().nonnegative().optional(),
    outputTruncated: z.boolean().optional(),
    outputTail: z.string().optional(),
    stderrBytes: z.number().int().nonnegative().optional(),
    stderrTail: z.string().optional(),
    stdoutBytes: z.number().int().nonnegative().optional(),
    stdoutTail: z.string().optional(),
    terminalId: nonEmptyString.optional(),
})
    .strict();
export const lcodeSessionCancelBackgroundTaskParamsSchema = z
    .object({ sessionId: nonEmptyString, taskId: nonEmptyString, })
    .strict();
export type LCodeSessionCancelBackgroundTaskParams = z.infer<typeof lcodeSessionCancelBackgroundTaskParamsSchema>;
export const lcodeSessionCancelBackgroundTaskResultSchema = z
    .object({
    cancelled: z.boolean(),
    reason: z.string().optional(),
    snapshot: lcodeBackgroundTaskInfoSchema.optional(),
    status: lcodeBackgroundTaskInfoStatusSchema,
    taskId: nonEmptyString,
})
    .strict();
export type LCodeSessionCancelBackgroundTaskResult = z.infer<typeof lcodeSessionCancelBackgroundTaskResultSchema>;
export const lcodeSessionSetModelParamsSchema = z
    .object({
    sessionId: nonEmptyString,
    model: modelSelectionSchema,
    expectedRevision: z.number().int().nonnegative().optional(),
    persistAsWorkspaceLastUsed: z.boolean().default(true),
})
    .strict();
export type LCodeSessionSetModelParams = z.infer<typeof lcodeSessionSetModelParamsSchema>;
export const lcodeSessionSetThoughtLevelParamsSchema = z
    .object({
    sessionId: nonEmptyString,
    thoughtLevel: nonEmptyString.optional(),
    expectedRevision: z.number().int().nonnegative().optional(),
    persistAsWorkspaceLastUsed: z.boolean().default(true),
})
    .strict();
export type LCodeSessionSetThoughtLevelParams = z.infer<typeof lcodeSessionSetThoughtLevelParamsSchema>;
export const lcodeSessionSetModeParamsSchema = z
    .object({ sessionId: nonEmptyString, mode: lcodeSessionModeSchema, expectedRevision: z.number().int().nonnegative().optional(), })
    .strict();
export type LCodeSessionSetModeParams = z.infer<typeof lcodeSessionSetModeParamsSchema>;
export const lcodeSessionCloseParamsSchema = z
    .object({ sessionId: nonEmptyString, expectedPersistence: lcodeSessionPersistenceSchema.optional(), })
    .strict();
export type LCodeSessionCloseParams = z.infer<typeof lcodeSessionCloseParamsSchema>;
export const lcodeSessionCloseResultSchema = z
    .object({ closed: z.boolean().optional(), })
    .strict();
export type LCodeSessionCloseResult = z.infer<typeof lcodeSessionCloseResultSchema>;
export const lcodeSessionWorktreeCleanupParamsSchema = z
    .object({
    executionBindingId: nonEmptyString,
    originWorkspacePath: nonEmptyString,
    originWorkspaceIdentity: nonEmptyString.optional(),
    workspacePath: nonEmptyString,
    workspaceIdentity: nonEmptyString.optional(),
    sessionIds: z.array(nonEmptyString).optional(),
    closeSessions: z.boolean().optional(),
})
    .strict();
export type LCodeSessionWorktreeCleanupParams = z.infer<typeof lcodeSessionWorktreeCleanupParamsSchema>;
export const lcodeSessionWorktreeCleanupResultSchema = z
    .object({ sessionIds: z.array(nonEmptyString) })
    .strict();
export const lcodeSessionWorktreeRebindParamsSchema = z
    .object({
    executionBindingId: nonEmptyString,
    originWorkspacePath: nonEmptyString,
    originWorkspaceIdentity: nonEmptyString.optional(),
    workspacePath: nonEmptyString,
    workspaceIdentity: nonEmptyString.optional(),
    oldEnvironmentRef: runtimeEnvironmentReferenceSchema,
    newEnvironmentRef: runtimeEnvironmentReferenceSchema,
})
    .strict();
export type LCodeSessionWorktreeRebindParams = z.infer<typeof lcodeSessionWorktreeRebindParamsSchema>;
export const lcodeSessionWorktreeRebindResultSchema = z
    .object({ sessionIds: z.array(nonEmptyString) })
    .strict();
export type LCodeSessionWorktreeRebindResult = z.infer<typeof lcodeSessionWorktreeRebindResultSchema>;
export const lcodeWorkspaceReadPresentationParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema })
    .strict();
export const lcodeWorkspacePresentationSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, mode: lcodeSessionModeSchema, slashCommands: z.array(lcodeSlashCommandSchema), })
    .strict();
export type LCodeWorkspacePresentation = z.infer<typeof lcodeWorkspacePresentationSchema>;
const workspaceHookSha256DigestSchema = z.string().regex(/^[a-f0-9]{64}$/u);
export const lcodeWorkspaceHookTrustGrantParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, bundleDigest: workspaceHookSha256DigestSchema, hookDeclarationDigest: workspaceHookSha256DigestSchema, })
    .strict();
export type LCodeWorkspaceHookTrustGrantParams = z.infer<typeof lcodeWorkspaceHookTrustGrantParamsSchema>;
export const lcodeWorkspaceHookTrustGrantReasonCodeSchema = z.enum([
    "workspace_hooks_blocked_by_policy",
    "workspace_hooks_bundle_changed",
    "workspace_hooks_snapshot_mismatch",
    "workspace_hooks_policy_requires_pretrust",
    "workspace_hooks_trust_store_corrupt",
    "workspace_hooks_config_unreadable",
]);
export type LCodeWorkspaceHookTrustGrantReasonCode = z.infer<typeof lcodeWorkspaceHookTrustGrantReasonCodeSchema>;
export const lcodeWorkspaceHookTrustGrantResultSchema = z
    .object({ accepted: z.boolean(), reasonCode: lcodeWorkspaceHookTrustGrantReasonCodeSchema.optional(), })
    .strict();
export type LCodeWorkspaceHookTrustGrantResult = z.infer<typeof lcodeWorkspaceHookTrustGrantResultSchema>;
const lcodeWorkspaceModelToolCallSchema = z
    .object({ id: nonEmptyString, name: nonEmptyString, input: z.unknown(), })
    .strict();
const lcodeWorkspaceModelMessageSchema = z.discriminatedUnion("role", [
    z.object({ role: z.literal("system"), content: z.string() }).strict(),
    z.object({ role: z.literal("user"), content: z.string() }).strict(),
    z
        .object({ role: z.literal("assistant"), content: z.string(), toolCalls: z.array(lcodeWorkspaceModelToolCallSchema).optional(), })
        .strict(),
    z
        .object({
        role: z.literal("tool"),
        content: z.string(),
        toolCallId: nonEmptyString,
        toolName: nonEmptyString,
        isError: z.boolean().optional(),
    })
        .strict(),
]);
const lcodeWorkspaceModelToolSchema = z
    .object({ name: nonEmptyString, description: z.string().optional(), inputSchema: z.record(z.string(), z.unknown()), })
    .strict();
export const lcodeWorkspaceFileMutationJournalParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, paths: z.array(z.string().min(1)).min(1).max(100), })
    .strict();
export const lcodeWorkspaceGenerateTextParamsSchema = z
    .object({
    workspace: lcodeWorkspaceRefSchema,
    selection: modelSelectionSchema,
    prompt: nonEmptyString.optional(),
    messages: z.array(lcodeWorkspaceModelMessageSchema).min(1).optional(),
    tools: z.array(lcodeWorkspaceModelToolSchema).optional(),
    querySource: nonEmptyString,
    maxOutputTokens: z.number().int().positive().optional(),
    operationId: nonEmptyString.optional(),
})
    .strict()
    .refine((value) => value.prompt !== undefined || value.messages !== undefined, { message: "prompt \u6216 messages \u81F3\u5C11\u9700\u8981\u63D0\u4F9B\u4E00\u4E2A", });
export const lcodeWorkspaceGenerateTextResultSchema = z
    .object({
    text: z.string(),
    selection: modelSelectionSchema,
    toolCalls: z.array(lcodeWorkspaceModelToolCallSchema).optional(),
    finishReason: z.string().optional(),
    usage: z
        .object({
        inputTokens: z.number().nonnegative().optional(),
        outputTokens: z.number().nonnegative().optional(),
        totalTokens: z.number().nonnegative().optional(),
        cacheReadTokens: z.number().nonnegative().optional(),
        cacheWriteTokens: z.number().nonnegative().optional(),
        reasoningTokens: z.number().nonnegative().optional(),
        serverToolUse: z
            .object({ webSearchRequests: z.number().nonnegative().optional(), webFetchRequests: z.number().nonnegative().optional(), })
            .strict()
            .optional(),
    })
        .strict()
        .optional(),
})
    .strict();
export type LCodeWorkspaceGenerateTextParams = z.infer<typeof lcodeWorkspaceGenerateTextParamsSchema>;
export type LCodeWorkspaceModelMessage = z.infer<typeof lcodeWorkspaceModelMessageSchema>;
export type LCodeWorkspaceModelTool = z.infer<typeof lcodeWorkspaceModelToolSchema>;
export type LCodeWorkspaceGenerateTextResult = z.infer<typeof lcodeWorkspaceGenerateTextResultSchema>;
export const lcodeWorkspaceCancelGenerateTextParamsSchema = z
    .object({ operationId: nonEmptyString })
    .strict();
export const lcodeWorkspaceCancelGenerateTextResultSchema = z
    .object({ operationId: nonEmptyString, cancelled: z.boolean() })
    .strict();
export const lcodeProviderTestModelConnectivityParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, selection: modelSelectionSchema, mode: z.literal("temporary").optional(), })
    .strict();
export const lcodeProviderTestModelConnectivityResultSchema = z.discriminatedUnion("success", [
    z.object({ success: z.literal(true) }).strict(),
    z
        .object({
        success: z.literal(false),
        error: z
            .object({ message: z.string(), code: z.enum(MODEL_CONNECTIVITY_ERROR_CODES).optional(), })
            .strict(),
    })
        .strict(),
]);
export type LCodeProviderTestModelConnectivityParams = z.infer<typeof lcodeProviderTestModelConnectivityParamsSchema>;
export type LCodeProviderTestModelConnectivityResult = z.infer<typeof lcodeProviderTestModelConnectivityResultSchema>;
export const lcodeProviderUpdateAccountConfigParamsSchema = z
    .object({
    revision: nonEmptyString,
    basedOnLCodeBuiltinRevision: nonEmptyString,
    providers: z.record(z.string(), z.unknown()),
    states: z.record(z.string(), z
        .object({
        availability: z.enum(["available", "pending", "unavailable", "unknown"]),
        entitled: z.boolean(),
        unavailableReason: accountProviderUnavailableReasonSchema.optional(),
        current: z.boolean().optional(),
        connectionKey: z.string().optional(),
        effectiveAt: z.number().finite().optional(),
    })
        .strict()),
})
    .strict();
export const lcodeProviderUpdateAccountConfigResultSchema = z
    .object({ receivedRevision: nonEmptyString, providerCount: z.number().int().nonnegative(), status: z.enum(["received", "unchanged"]), })
    .strict();
export type LCodeProviderUpdateAccountConfigResult = z.infer<typeof lcodeProviderUpdateAccountConfigResultSchema>;
export const lcodeInteractionPreferencesSchema = z
    .object({ askUserQuestionAutoResolutionEnabled: z.boolean(), })
    .strict();
export type LCodeInteractionPreferences = z.infer<typeof lcodeInteractionPreferencesSchema>;
export const lcodeWorkspaceUpdateInteractionPreferencesParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, preferences: lcodeInteractionPreferencesSchema, })
    .strict();
export type LCodeWorkspaceUpdateInteractionPreferencesParams = z.infer<typeof lcodeWorkspaceUpdateInteractionPreferencesParamsSchema>;
export const lcodeWorkspaceUpdateInteractionPreferencesResultSchema = z
    .object({
    workspace: lcodeWorkspaceRefSchema,
    askUserQuestionAutoResolutionEnabled: z.boolean(),
    snoozedInteractionCount: z.number().int().nonnegative(),
})
    .strict();
export type LCodeWorkspaceUpdateInteractionPreferencesResult = z.infer<typeof lcodeWorkspaceUpdateInteractionPreferencesResultSchema>;
export const lcodeModelIoPreferencesSchema = z
    .object({ fullRetentionEnabled: z.boolean(), })
    .strict();
export type LCodeModelIoPreferences = z.infer<typeof lcodeModelIoPreferencesSchema>;
export const lcodeWorkspaceUpdateModelIoPreferencesParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, preferences: lcodeModelIoPreferencesSchema, })
    .strict();
export type LCodeWorkspaceUpdateModelIoPreferencesParams = z.infer<typeof lcodeWorkspaceUpdateModelIoPreferencesParamsSchema>;
export const lcodeWorkspaceUpdateModelIoPreferencesResultSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, fullRetentionEnabled: z.boolean(), updatedSessionCount: z.number().int().nonnegative(), })
    .strict();
export type LCodeWorkspaceUpdateModelIoPreferencesResult = z.infer<typeof lcodeWorkspaceUpdateModelIoPreferencesResultSchema>;
export const lcodeWorkspaceUpdateOffPeakToolPolicyParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, enabled: z.boolean(), })
    .strict();
export type LCodeWorkspaceUpdateOffPeakToolPolicyParams = z.infer<typeof lcodeWorkspaceUpdateOffPeakToolPolicyParamsSchema>;
export const lcodeWorkspaceUpdateOffPeakToolPolicyResultSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, enabled: z.boolean(), })
    .strict();
export type LCodeWorkspaceUpdateOffPeakToolPolicyResult = z.infer<typeof lcodeWorkspaceUpdateOffPeakToolPolicyResultSchema>;
export const lcodeWorkspaceUpdateDynamicWorkflowPolicyParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, enabled: z.boolean(), })
    .strict();
export type LCodeWorkspaceUpdateDynamicWorkflowPolicyParams = z.infer<typeof lcodeWorkspaceUpdateDynamicWorkflowPolicyParamsSchema>;
export const lcodeWorkspaceUpdateDynamicWorkflowPolicyResultSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, enabled: z.boolean(), })
    .strict();
export type LCodeWorkspaceUpdateDynamicWorkflowPolicyResult = z.infer<typeof lcodeWorkspaceUpdateDynamicWorkflowPolicyResultSchema>;
export const lcodePermissionRequestParamsSchema = z
    .object({
    requestId: nonEmptyString,
    sessionId: nonEmptyString,
    turnId: nonEmptyString.optional(),
    toolCallId: nonEmptyString,
    toolName: nonEmptyString,
    reason: z.string(),
    riskLevel: z.enum(["low", "medium", "high", "critical"]),
    input: z.unknown(),
    origin: lcodeInteractionRequestOriginSchema.optional(),
    options: z.array(lcodePermissionOptionSchema).min(1),
})
    .strict();
export type LCodePermissionRequestParams = z.infer<typeof lcodePermissionRequestParamsSchema>;
export const lcodeBrowserListParamsSchema = z
    .object({
    requestId: nonEmptyString,
    sessionId: nonEmptyString,
    turnId: nonEmptyString.optional(),
    workspaceKey: nonEmptyString,
    workspacePath: nonEmptyString,
    workspaceIdentity: nonEmptyString.optional(),
    remoteSessionId: nonEmptyString.optional(),
    clientMode: browserClientModeSchema,
    sessionContext: browserSessionContextKindSchema,
})
    .strict();
export type LCodeBrowserListParams = z.infer<typeof lcodeBrowserListParamsSchema>;
export const lcodeBrowserListResultSchema = browserBackendListResultSchema;
export type LCodeBrowserListResult = z.infer<typeof lcodeBrowserListResultSchema>;
export const lcodeBrowserExecuteParamsSchema = z
    .object({
    requestId: nonEmptyString,
    sessionId: nonEmptyString,
    turnId: nonEmptyString.optional(),
    browserId: nonEmptyString.optional(),
    browserGeneration: z.number().int().nonnegative().optional(),
    workspaceKey: nonEmptyString.optional(),
    workspacePath: nonEmptyString.optional(),
    workspaceIdentity: nonEmptyString.optional(),
    remoteSessionId: nonEmptyString.optional(),
    clientMode: browserClientModeSchema.optional(),
    sessionContext: browserSessionContextKindSchema.optional(),
    command: browserCommandSchema,
})
    .strict();
export type LCodeBrowserExecuteParams = z.infer<typeof lcodeBrowserExecuteParamsSchema>;
export const lcodeBrowserExecuteResultSchema = browserCommandResultSchema;
export type LCodeBrowserExecuteResult = z.infer<typeof lcodeBrowserExecuteResultSchema>;
export const lcodeUserInputOptionSchema = z
    .object({ value: nonEmptyString, label: nonEmptyString, description: z.string().optional(), preview: z.string().optional(), })
    .strict();
export const lcodeUserInputQuestionSchema = z
    .object({ question: nonEmptyString, header: nonEmptyString, options: z.array(lcodeUserInputOptionSchema).min(1), multiSelect: z.boolean().optional(), })
    .strict();
export type LCodeUserInputQuestion = z.infer<typeof lcodeUserInputQuestionSchema>;
export const lcodeUserInputRequestParamsSchema = z
    .object({
    requestId: nonEmptyString,
    sessionId: nonEmptyString,
    turnId: nonEmptyString.optional(),
    toolCallId: nonEmptyString.optional(),
    toolName: nonEmptyString.optional(),
    prompt: z.string().optional(),
    questions: z.array(lcodeUserInputQuestionSchema).min(1).optional(),
    input: z.unknown().optional(),
    origin: lcodeInteractionRequestOriginSchema.optional(),
    schema: z.unknown().optional(),
})
    .strict();
export type LCodeUserInputRequestParams = z.infer<typeof lcodeUserInputRequestParamsSchema>;
export const lcodeUserInputResponseSchema = z
    .object({ action: z.enum(["accept", "decline", "cancel"]), content: jsonObjectSchema.optional(), reason: z.string().optional(), })
    .strict();
export type LCodeUserInputResponse = z.infer<typeof lcodeUserInputResponseSchema>;
export const lcodeProviderRuntimeHeadersRequestReasonSchema = z.enum(["model-request"]);
export const lcodeProviderRuntimeHeadersRequestParamsSchema = z
    .object({
    requestId: nonEmptyString,
    sessionId: nonEmptyString,
    turnId: nonEmptyString.optional(),
    workspace: lcodeWorkspaceRefSchema,
    modelSelection: modelSelectionSchema,
    providerId: nonEmptyString,
    accountAccess: lcodeProviderAccountAccessSchema.optional(),
    reason: lcodeProviderRuntimeHeadersRequestReasonSchema,
})
    .strict();
export type LCodeProviderRuntimeHeadersRequestParams = z.infer<typeof lcodeProviderRuntimeHeadersRequestParamsSchema>;
export const lcodeProviderRuntimeHeadersCancelledSchema = z
    .object({ requestId: nonEmptyString, sessionId: nonEmptyString, workspace: lcodeWorkspaceRefSchema, })
    .strict();
export type LCodeProviderRuntimeHeadersCancelled = z.infer<typeof lcodeProviderRuntimeHeadersCancelledSchema>;
export const lcodeProviderRuntimeHeadersResponseSchema = z.discriminatedUnion("headersApplied", [
    z
        .object({
        headersApplied: z.literal(true),
        requestAuth: z
            .object({ apiKey: nonEmptyString.optional(), headers: z.record(nonEmptyString, nonEmptyString).optional(), })
            .strict(),
        errorMessage: nonEmptyString.optional(),
    })
        .strict(),
    z
        .object({ headersApplied: z.literal(false), errorMessage: nonEmptyString.optional(), })
        .strict(),
]);
export type LCodeProviderRuntimeHeadersResponse = z.infer<typeof lcodeProviderRuntimeHeadersResponseSchema>;
export const lcodeOfficialMcpAuthHeadersRequestParamsSchema = z
    .object({
    requestId: nonEmptyString,
    workspace: lcodeWorkspaceRefSchema,
    pluginId: nonEmptyString,
    mcpKey: nonEmptyString,
    targetOrigin: nonEmptyString,
})
    .strict();
export type LCodeOfficialMcpAuthHeadersRequestParams = z.infer<typeof lcodeOfficialMcpAuthHeadersRequestParamsSchema>;
export const lcodeOfficialMcpAuthFailureReasonSchema = z.enum(OFFICIAL_MCP_AUTH_PORT_FAILURE_REASONS);
export const lcodeOfficialMcpAuthHeadersResponseSchema = z.discriminatedUnion("ok", [
    z
        .object({ ok: z.literal(true), headers: z.record(z.string(), z.string()), })
        .strict(),
    z
        .object({ ok: z.literal(false), reason: lcodeOfficialMcpAuthFailureReasonSchema, })
        .strict(),
]);
export type LCodeOfficialMcpAuthHeadersResponse = z.infer<typeof lcodeOfficialMcpAuthHeadersResponseSchema>;
export const lcodePluginOptionValueSchema = z.union([z.string(), z.number(), z.boolean()]);
export type LCodePluginOptionValue = z.infer<typeof lcodePluginOptionValueSchema>;
export const lcodePluginScopeSchema = z.enum(["user", "workspace"]);
export type LCodePluginScope = z.infer<typeof lcodePluginScopeSchema>;
export const lcodePluginHookDetailSchema = z
    .object({
    event: nonEmptyString,
    matcher: z.string().optional(),
    type: z.enum(["command", "process"]),
    command: nonEmptyString,
    args: z.array(z.string()).optional(),
    async: z.boolean().optional(),
    shell: z.union([z.literal(true), z.string()]).optional(),
    timeout: z.number().positive().optional(),
    timeoutMs: z.number().int().positive().optional(),
    statusMessage: z.string().optional(),
    sourcePath: z.string(),
    runnable: z.boolean(),
})
    .strict();
export const lcodePluginUserConfigOptionSchema = z
    .object({
    default: lcodePluginOptionValueSchema.optional(),
    description: z.string().optional(),
    required: z.boolean().optional(),
    sensitive: z.boolean().optional(),
    title: z.string().optional(),
    type: z.enum(["string", "number", "boolean", "directory", "file"]).optional(),
})
    .strict();
export type LCodePluginUserConfigOption = z.infer<typeof lcodePluginUserConfigOptionSchema>;
export const lcodePluginComponentKindSchema = z.enum(["agent", "command", "skill", "hook", "mcp"]);
export type LCodePluginComponentKind = z.infer<typeof lcodePluginComponentKindSchema>;
export const lcodePluginComponentItemSchema = z
    .object({ name: nonEmptyString, description: z.string().optional(), })
    .strict();
export const lcodePluginComponentGroupSchema = z
    .object({ kind: lcodePluginComponentKindSchema, items: z.array(lcodePluginComponentItemSchema), })
    .strict();
export type LCodePluginComponentGroup = z.infer<typeof lcodePluginComponentGroupSchema>;
export const lcodePluginInfoSchema = z
    .object({
    id: nonEmptyString,
    name: nonEmptyString,
    description: z.string().optional(),
    version: z.string().optional(),
    enabled: z.boolean(),
    source: nonEmptyString,
    marketplace: nonEmptyString,
    author: z.string().optional(),
    authorUrl: z.string().optional(),
    homepage: z.string().optional(),
    skillCount: z.number().int().nonnegative().optional(),
    skillRootCount: z.number().int().nonnegative(),
    commandRootCount: z.number().int().nonnegative(),
    components: z.array(lcodePluginComponentGroupSchema).optional(),
    declaredMcpServerNames: z.array(z.string()).optional(),
    hostMcpServerNames: z.array(z.string()).optional(),
    mcpServerNames: z.array(z.string()),
    hookDetails: z.array(lcodePluginHookDetailSchema).optional(),
    rootPath: z.string(),
    userConfig: z.record(z.string(), lcodePluginUserConfigOptionSchema).optional(),
    configuredOptions: z.record(z.string(), lcodePluginOptionValueSchema).optional(),
    packageStatus: z.literal("missing").optional(),
    rootSource: lcodePluginScopeSchema.optional(),
    enabledSource: lcodePluginScopeSchema.optional(),
    optionSources: z.record(z.string(), lcodePluginScopeSchema).optional(),
})
    .strict();
export type LCodePluginInfo = z.infer<typeof lcodePluginInfoSchema>;
export const lcodePluginDiagnosticSchema = z
    .object({ code: z.string(), message: z.string(), severity: z.enum(["warning", "error"]).optional(), pluginId: z.string().optional(), })
    .strict();
export type LCodePluginDiagnostic = z.infer<typeof lcodePluginDiagnosticSchema>;
export const lcodePluginsListParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, configScope: lcodePluginScopeSchema.optional(), })
    .strict();
export const lcodePluginsListResultSchema = z
    .object({ plugins: z.array(lcodePluginInfoSchema), diagnostics: z.array(lcodePluginDiagnosticSchema), })
    .strict();
export type LCodePluginsListResult = z.infer<typeof lcodePluginsListResultSchema>;
export const lcodePluginReferenceCatalogEntrySchema = z
    .object({
    category: nonEmptyString.optional(),
    pluginId: nonEmptyString,
    name: nonEmptyString,
    marketplace: nonEmptyString,
    icon: z.string().optional(),
    displayName: z.string().optional(),
    displayNameI18n: z.record(z.string(), z.string()).optional(),
    description: z.string().optional(),
    descriptionI18n: z.record(z.string(), z.string()).optional(),
    enabled: z.boolean(),
    conflictingPluginIds: z.array(nonEmptyString),
    skillQualifiedNames: z.array(nonEmptyString),
    mcpServerNames: z.array(nonEmptyString),
    subagentNames: z.array(nonEmptyString).default([]),
})
    .strict();
export type LCodePluginReferenceCatalogEntry = z.infer<typeof lcodePluginReferenceCatalogEntrySchema>;
export const lcodePluginsReferenceCatalogParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, sessionId: nonEmptyString.optional(), })
    .strict();
export type LCodePluginsReferenceCatalogParams = z.infer<typeof lcodePluginsReferenceCatalogParamsSchema>;
export const lcodePluginsReferenceCatalogResultSchema = z
    .object({ authority: z.enum(["session", "workspace"]), plugins: z.array(lcodePluginReferenceCatalogEntrySchema), })
    .strict();
export type LCodePluginsReferenceCatalogResult = z.infer<typeof lcodePluginsReferenceCatalogResultSchema>;
export const lcodeSkillReferenceCatalogEntrySchema = z
    .object({
    id: nonEmptyString,
    name: nonEmptyString,
    description: z.string(),
    path: nonEmptyString,
    scope: z.enum(["workspace", "user", "plugin"]),
    enabled: z.literal(true),
    pluginName: nonEmptyString.optional(),
})
    .strict();
export type LCodeSkillReferenceCatalogEntry = z.infer<typeof lcodeSkillReferenceCatalogEntrySchema>;
export const lcodeSkillsReferenceCatalogParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, sessionId: nonEmptyString.optional(), })
    .strict();
export type LCodeSkillsReferenceCatalogParams = z.infer<typeof lcodeSkillsReferenceCatalogParamsSchema>;
export const lcodeSkillsReferenceCatalogResultSchema = z
    .object({ authority: z.enum(["session", "workspace"]), skills: z.array(lcodeSkillReferenceCatalogEntrySchema), })
    .strict();
export type LCodeSkillsReferenceCatalogResult = z.infer<typeof lcodeSkillsReferenceCatalogResultSchema>;
export const lcodeSavedWorkflowArgTypeSchema = z.enum(["string", "number", "boolean", "json"]);
export type LCodeSavedWorkflowArgType = z.infer<typeof lcodeSavedWorkflowArgTypeSchema>;
export const lcodeSavedWorkflowArgDeclarationSchema = z
    .object({
    type: lcodeSavedWorkflowArgTypeSchema,
    description: z.string().optional(),
    required: z.boolean().optional(),
    default: z.unknown().optional(),
})
    .strict();
export type LCodeSavedWorkflowArgDeclaration = z.infer<typeof lcodeSavedWorkflowArgDeclarationSchema>;
export const lcodeSavedWorkflowArgsDeclarationSchema = z.record(z.string(), lcodeSavedWorkflowArgDeclarationSchema);
export type LCodeSavedWorkflowArgsDeclaration = z.infer<typeof lcodeSavedWorkflowArgsDeclarationSchema>;
export const lcodeSavedWorkflowMetaSchema = z
    .object({ description: nonEmptyString, whenToUse: nonEmptyString.optional(), args: lcodeSavedWorkflowArgsDeclarationSchema.optional(), })
    .strict();
export type LCodeSavedWorkflowMeta = z.infer<typeof lcodeSavedWorkflowMetaSchema>;
export const lcodeSavedWorkflowScopeSchema = z.enum(["project", "global"]);
export type LCodeSavedWorkflowScope = z.infer<typeof lcodeSavedWorkflowScopeSchema>;
export const lcodeSavedWorkflowEntrySchema = z
    .object({
    name: nonEmptyString,
    description: z.string(),
    whenToUse: z.string().optional(),
    args: lcodeSavedWorkflowArgsDeclarationSchema.optional(),
    scope: lcodeSavedWorkflowScopeSchema,
    path: nonEmptyString,
})
    .strict();
export type LCodeSavedWorkflowEntry = z.infer<typeof lcodeSavedWorkflowEntrySchema>;
export const lcodeSavedWorkflowInvalidEntrySchema = z
    .object({ path: nonEmptyString, reason: nonEmptyString })
    .strict();
export type LCodeSavedWorkflowInvalidEntry = z.infer<typeof lcodeSavedWorkflowInvalidEntrySchema>;
export const lcodeSavedWorkflowFailureReasonSchema = z.enum([ "invalid_name", "not_found", "parse_error", "read_error", ]);
export type LCodeSavedWorkflowFailureReason = z.infer<typeof lcodeSavedWorkflowFailureReasonSchema>;
const lcodeSavedWorkflowFailureSchema = z
    .object({ ok: z.literal(false), reason: lcodeSavedWorkflowFailureReasonSchema, detail: z.string().optional(), })
    .strict();
export const lcodeWorkflowsListParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, scope: lcodeSavedWorkflowScopeSchema.optional(), })
    .strict();
export type LCodeWorkflowsListParams = z.infer<typeof lcodeWorkflowsListParamsSchema>;
export const lcodeWorkflowsListResultSchema = z
    .object({ workflows: z.array(lcodeSavedWorkflowEntrySchema), invalid: z.array(lcodeSavedWorkflowInvalidEntrySchema), dir: nonEmptyString, })
    .strict();
export type LCodeWorkflowsListResult = z.infer<typeof lcodeWorkflowsListResultSchema>;
export const lcodeWorkflowsGetParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, name: nonEmptyString, scope: lcodeSavedWorkflowScopeSchema.optional(), })
    .strict();
export type LCodeWorkflowsGetParams = z.infer<typeof lcodeWorkflowsGetParamsSchema>;
export const lcodeWorkflowsGetResultSchema = z.union([
    z
        .object({
        ok: z.literal(true),
        name: nonEmptyString,
        path: nonEmptyString,
        scope: lcodeSavedWorkflowScopeSchema,
        meta: lcodeSavedWorkflowMetaSchema,
        script: z.string(),
    })
        .strict(),
    lcodeSavedWorkflowFailureSchema,
]);
export type LCodeWorkflowsGetResult = z.infer<typeof lcodeWorkflowsGetResultSchema>;
export const lcodeWorkflowsUpdateMetaParamsSchema = z
    .object({
    workspace: lcodeWorkspaceRefSchema,
    name: nonEmptyString,
    meta: lcodeSavedWorkflowMetaSchema,
    scope: lcodeSavedWorkflowScopeSchema.optional(),
})
    .strict();
export type LCodeWorkflowsUpdateMetaParams = z.infer<typeof lcodeWorkflowsUpdateMetaParamsSchema>;
export const lcodeWorkflowsUpdateMetaResultSchema = z.union([ z.object({ ok: z.literal(true), path: nonEmptyString }).strict(), lcodeSavedWorkflowFailureSchema, ]);
export type LCodeWorkflowsUpdateMetaResult = z.infer<typeof lcodeWorkflowsUpdateMetaResultSchema>;
export const lcodeWorkflowsDeleteParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, name: nonEmptyString, scope: lcodeSavedWorkflowScopeSchema.optional(), })
    .strict();
export type LCodeWorkflowsDeleteParams = z.infer<typeof lcodeWorkflowsDeleteParamsSchema>;
export const lcodeWorkflowsDeleteResultSchema = z.union([ z.object({ ok: z.literal(true), path: nonEmptyString }).strict(), lcodeSavedWorkflowFailureSchema, ]);
export type LCodeWorkflowsDeleteResult = z.infer<typeof lcodeWorkflowsDeleteResultSchema>;
export const LCODE_WORKFLOWS_RUNS_MAX_LIMIT = 50;
export const lcodeWorkflowsRunsParamsSchema = z
    .object({
    workspace: lcodeWorkspaceRefSchema,
    name: nonEmptyString.optional(),
    limit: z.number().int().min(1).max(LCODE_WORKFLOWS_RUNS_MAX_LIMIT),
    scope: lcodeSavedWorkflowScopeSchema.optional(),
})
    .strict();
export type LCodeWorkflowsRunsParams = z.infer<typeof lcodeWorkflowsRunsParamsSchema>;
export const lcodeSavedWorkflowRunStatusSchema = z.enum([ "pending", "running", "completed", "errored", "stopped", ]);
export type LCodeSavedWorkflowRunStatus = z.infer<typeof lcodeSavedWorkflowRunStatusSchema>;
export const lcodeSavedWorkflowRunStopReasonSchema = z.enum([ "user", "model", "provider", "interrupted", "superseded", ]);
export const lcodeSavedWorkflowRunSchema = z
    .object({
    runId: nonEmptyString,
    name: z.string().optional(),
    status: lcodeSavedWorkflowRunStatusSchema,
    stopReason: lcodeSavedWorkflowRunStopReasonSchema.optional(),
    createdAt: z.number(),
    updatedAt: z.number(),
    spentTokens: z.number(),
    parentSessionId: z.string().optional(),
    toolCallId: z.string().optional(),
    args: z.record(z.string(), z.unknown()).optional(),
    cwd: z.string().optional(),
    artifacts: z
        .array(z
        .object({
        id: nonEmptyString,
        kind: z.enum(["file", "markdown", "chart", "table", "metrics", "board"]),
        title: z.string().optional(),
        version: z.number(),
        contentType: z.string().optional(),
    })
        .strict())
        .max(8)
        .optional(),
})
    .strict();
export type LCodeSavedWorkflowRun = z.infer<typeof lcodeSavedWorkflowRunSchema>;
export const lcodeWorkflowsRunsResultSchema = z
    .object({ runs: z.array(lcodeSavedWorkflowRunSchema), truncated: z.literal(true).optional(), })
    .strict();
export type LCodeWorkflowsRunsResult = z.infer<typeof lcodeWorkflowsRunsResultSchema>;
export const lcodeWorkflowsMoveParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, name: nonEmptyString, })
    .strict();
export type LCodeWorkflowsMoveParams = z.infer<typeof lcodeWorkflowsMoveParamsSchema>;
export const lcodeWorkflowsMoveResultSchema = z.union([
    z
        .object({ ok: z.literal(true), from: nonEmptyString, to: nonEmptyString, })
        .strict(),
    z
        .object({
        ok: z.literal(false),
        reason: z.enum(["invalid_name", "not_found", "target_exists", "read_error", "write_error"]),
        path: z.string().optional(),
        detail: z.string().optional(),
    })
        .strict(),
]);
export type LCodeWorkflowsMoveResult = z.infer<typeof lcodeWorkflowsMoveResultSchema>;
export const lcodePluginSuggestedReferenceStatusSchema = z.enum([ "ready", "disabled", "missing", "conflict", "unavailable", ]);
export type LCodePluginSuggestedReferenceStatus = z.infer<typeof lcodePluginSuggestedReferenceStatusSchema>;
export const lcodePluginOperationStateSchema = z.enum([ "checking", "refreshing", "installing", "enabling", "cancelling", "cancelled", "complete", "failed", ]);
export type LCodePluginOperationState = z.infer<typeof lcodePluginOperationStateSchema>;
export const lcodePluginOperationProgressNotificationSchema = z
    .object({ operationId: nonEmptyString, state: z.literal("refreshing"), })
    .strict();
export type LCodePluginOperationProgressNotification = z.infer<typeof lcodePluginOperationProgressNotificationSchema>;
export const lcodePluginsResolveSuggestedReferenceParamsSchema = z
    .object({
    workspace: lcodeWorkspaceRefSchema,
    stableId: nonEmptyString,
    operationId: nonEmptyString,
    clientMode: lcodeDeliveryKindSchema,
    deliveryKind: lcodeDeliveryKindSchema,
})
    .strict();
export type LCodePluginsResolveSuggestedReferenceParams = z.infer<typeof lcodePluginsResolveSuggestedReferenceParamsSchema>;
export const lcodePluginsSetEnabledParamsSchema = z
    .object({
    workspace: lcodeWorkspaceRefSchema,
    pluginId: nonEmptyString,
    enabled: z.boolean(),
    operationId: nonEmptyString.optional(),
    scope: lcodePluginScopeSchema.optional(),
})
    .strict();
export const lcodePluginsSetEnabledResultSchema = z
    .object({ plugin: lcodePluginInfoSchema, enabled: z.boolean(), })
    .strict();
export type LCodePluginsSetEnabledResult = z.infer<typeof lcodePluginsSetEnabledResultSchema>;
export const lcodePluginStoreListingSchema = z
    .object({
    displayName: z.string().optional(),
    displayNameI18n: z.record(z.string(), z.string()).optional(),
    descriptionI18n: z.record(z.string(), z.string()).optional(),
    icon: z.string().optional(),
    category: z.string().optional(),
    author: z.string().optional(),
    authorUrl: z.string().optional(),
    homepage: z.string().optional(),
    privacyPolicy: z.string().optional(),
    termsOfService: z.string().optional(),
    heroImage: z.string().optional(),
    examplePrompts: z.array(z.string()).optional(),
    examplePromptsI18n: z.record(z.string(), z.array(z.string())).optional(),
    requiresPaidPlan: z.boolean().optional(),
})
    .strict();
export type LCodePluginStoreListing = z.infer<typeof lcodePluginStoreListingSchema>;
export const lcodePluginsResolveSuggestedReferenceResultSchema = z
    .object({
    stableId: nonEmptyString,
    status: lcodePluginSuggestedReferenceStatusSchema,
    marketplace: nonEmptyString.optional(),
    pluginName: nonEmptyString.optional(),
    sourceTrust: z.literal("official").optional(),
    icon: z.string().optional(),
    listing: lcodePluginStoreListingSchema.optional(),
    diagnostics: z.array(lcodePluginDiagnosticSchema),
})
    .strict()
    .superRefine((value, context) => {
    if (value.status !== "ready" && value.status !== "disabled" && value.status !== "missing") {
        return;
    }
    if (!value.marketplace || !value.pluginName || value.sourceTrust !== "official") {
        context.addIssue({ code: "custom", message: "actionable suggested Plugin results require trusted install identity", });
    }
});
export type LCodePluginsResolveSuggestedReferenceResult = z.infer<typeof lcodePluginsResolveSuggestedReferenceResultSchema>;
export const lcodePluginMarketplaceSummarySchema = z
    .object({
    id: nonEmptyString,
    name: nonEmptyString,
    source: jsonObjectSchema,
    description: z.string().optional(),
    lastUpdated: z.string().optional(),
    pluginCount: z.number().int().nonnegative(),
    isOfficial: z.boolean().optional(),
    featured: z.array(z.string()).optional(),
    refreshFailure: z
        .object({ code: z.string(), failedAt: z.string(), message: z.string(), })
        .strict()
        .optional(),
})
    .strict();
export type LCodePluginMarketplaceSummary = z.infer<typeof lcodePluginMarketplaceSummarySchema>;
export const lcodeAvailablePluginSummarySchema = z
    .object({
    id: nonEmptyString,
    name: nonEmptyString,
    marketplace: nonEmptyString,
    description: z.string().optional(),
    version: z.string().optional(),
    installed: z.boolean(),
    componentTypes: z.array(z.string()).optional(),
    listing: lcodePluginStoreListingSchema.optional(),
})
    .strict();
export type LCodeAvailablePluginSummary = z.infer<typeof lcodeAvailablePluginSummarySchema>;
export const lcodeInstalledPluginSummarySchema = z
    .object({
    id: nonEmptyString,
    name: nonEmptyString,
    marketplace: nonEmptyString,
    description: z.string().optional(),
    version: z.string().optional(),
    enabled: z.boolean(),
    scope: lcodePluginScopeSchema,
    installPath: z.string().optional(),
    installedAt: z.string().optional(),
    componentTypes: z.array(z.string()).optional(),
    hookDetails: z.array(lcodePluginHookDetailSchema).optional(),
    updateStatus: z.enum(["none", "update-available", "version-changed"]).optional(),
    latestVersion: z.string().optional(),
    listing: lcodePluginStoreListingSchema.optional(),
})
    .strict();
export type LCodeInstalledPluginSummary = z.infer<typeof lcodeInstalledPluginSummarySchema>;
export const lcodePluginsOverviewParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, configScope: lcodePluginScopeSchema.optional(), })
    .strict();
export const lcodePluginsOverviewResultSchema = z
    .object({
    marketplaces: z.array(lcodePluginMarketplaceSummarySchema),
    availablePlugins: z.array(lcodeAvailablePluginSummarySchema),
    installedPlugins: z.array(lcodeInstalledPluginSummarySchema),
    restorableBuiltins: z.array(lcodeAvailablePluginSummarySchema),
    diagnostics: z.array(lcodePluginDiagnosticSchema),
    capability: z
        .object({ supported: z.boolean(), reason: z.string().optional(), })
        .strict(),
})
    .strict();
export type LCodePluginsOverviewResult = z.infer<typeof lcodePluginsOverviewResultSchema>;
export const lcodePluginsMarketplaceAddParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, source: nonEmptyString, dryRun: z.boolean().optional(), operationId: nonEmptyString.optional(), })
    .strict();
export const lcodePluginsMarketplaceRemoveParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, marketplace: nonEmptyString, })
    .strict();
export const lcodePluginsMarketplaceUpdateParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, marketplace: nonEmptyString.optional(), operationId: nonEmptyString.optional(), })
    .strict();
export const lcodePluginsMarketplaceMutationResultSchema = z
    .object({
    marketplace: lcodePluginMarketplaceSummarySchema.optional(),
    marketplaces: z.array(lcodePluginMarketplaceSummarySchema).optional(),
    diagnostics: z.array(lcodePluginDiagnosticSchema).optional(),
})
    .strict();
export type LCodePluginsMarketplaceMutationResult = z.infer<typeof lcodePluginsMarketplaceMutationResultSchema>;
export const lcodePluginsInstallParamsSchema = z
    .object({
    workspace: lcodeWorkspaceRefSchema,
    pluginName: nonEmptyString,
    marketplace: nonEmptyString,
    scope: lcodePluginScopeSchema.optional(),
    dryRun: z.boolean().optional(),
    operationId: nonEmptyString.optional(),
})
    .strict();
export const lcodePluginsCancelOperationParamsSchema = z
    .object({ operationId: nonEmptyString, })
    .strict();
export type LCodePluginsCancelOperationParams = z.infer<typeof lcodePluginsCancelOperationParamsSchema>;
export const lcodePluginsCancelOperationResultSchema = z
    .object({ operationId: nonEmptyString, cancelled: z.boolean(), })
    .strict();
export type LCodePluginsCancelOperationResult = z.infer<typeof lcodePluginsCancelOperationResultSchema>;
export const lcodePluginsUninstallParamsSchema = z
    .object({
    workspace: lcodeWorkspaceRefSchema,
    pluginId: nonEmptyString.optional(),
    pluginName: nonEmptyString.optional(),
    marketplace: nonEmptyString.optional(),
    removeCache: z.boolean().optional(),
})
    .strict();
export const lcodePluginsInstallResultSchema = z
    .object({
    installedPlugins: z.array(lcodeInstalledPluginSummarySchema),
    dependencyClosure: z.array(z.string()),
    diagnostics: z.array(lcodePluginDiagnosticSchema),
})
    .strict();
export type LCodePluginsInstallResult = z.infer<typeof lcodePluginsInstallResultSchema>;
export const lcodePluginsUninstallResultSchema = z
    .object({ removedPlugin: lcodeInstalledPluginSummarySchema.optional(), diagnostics: z.array(lcodePluginDiagnosticSchema), })
    .strict();
export type LCodePluginsUninstallResult = z.infer<typeof lcodePluginsUninstallResultSchema>;
export const lcodePluginsUpdateParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, pluginId: nonEmptyString.optional(), marketplace: nonEmptyString.optional(), })
    .strict();
export const lcodePluginsRestoreBuiltinParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, pluginId: nonEmptyString, })
    .strict();
export const lcodePluginsRestoreBuiltinResultSchema = z
    .object({ pluginId: nonEmptyString, diagnostics: z.array(lcodePluginDiagnosticSchema), })
    .strict();
export type LCodePluginsRestoreBuiltinResult = z.infer<typeof lcodePluginsRestoreBuiltinResultSchema>;
export const lcodePluginsConfigureParamsSchema = z
    .object({
    workspace: lcodeWorkspaceRefSchema,
    pluginId: nonEmptyString,
    options: jsonObjectSchema,
    clearOptionKeys: z.array(nonEmptyString).optional(),
    scope: lcodePluginScopeSchema.optional(),
    dryRun: z.boolean().optional(),
})
    .strict();
export const lcodePluginsConfigureResultSchema = z
    .object({ pluginId: nonEmptyString, diagnostics: z.array(lcodePluginDiagnosticSchema), })
    .strict();
export type LCodePluginsConfigureResult = z.infer<typeof lcodePluginsConfigureResultSchema>;
export const lcodePluginsResetConfigParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, pluginId: nonEmptyString, scope: lcodePluginScopeSchema.optional(), })
    .strict();
export type LCodePluginsResetConfigParams = z.infer<typeof lcodePluginsResetConfigParamsSchema>;
export const lcodePluginsValidateParamsSchema = z
    .object({
    workspace: lcodeWorkspaceRefSchema,
    pluginName: nonEmptyString.optional(),
    marketplace: nonEmptyString.optional(),
    source: nonEmptyString.optional(),
})
    .strict();
export const lcodePluginsValidateResultSchema = z
    .object({
    ok: z.boolean(),
    diagnostics: z.array(lcodePluginDiagnosticSchema),
    compatibility: z
        .object({ runnable: z.array(z.string()), diagnosticOnly: z.array(z.string()), unsupported: z.array(z.string()), })
        .strict(),
})
    .strict();
export type LCodePluginsValidateResult = z.infer<typeof lcodePluginsValidateResultSchema>;
export const lcodePluginsDescribeParamsSchema = z
    .object({ workspace: lcodeWorkspaceRefSchema, pluginName: nonEmptyString, marketplace: nonEmptyString, })
    .strict();
export const lcodePluginsDescribeResultSchema = z
    .object({
    components: z.array(lcodePluginComponentGroupSchema),
    diagnostics: z.array(lcodePluginDiagnosticSchema).optional(),
    metadata: z
        .object({
        author: z.string().optional(),
        authorUrl: z.string().optional(),
        homepage: z.string().optional(),
        version: z.string().optional(),
    })
        .strict()
        .optional(),
})
    .strict();
export type LCodePluginsDescribeResult = z.infer<typeof lcodePluginsDescribeResultSchema>;
export const lcodeAutomationScheduleRuleSchema = z
    .object({
    unit: z.enum(["minute", "hourly", "daily", "weekly", "monthly", "yearly"]),
    interval: z.number().int().positive(),
    hour: z.number().int().min(0).max(23),
    minute: z.number().int().min(0).max(59),
    anchorAt: z.number().int(),
    weekdays: z.array(z.number().int().min(0).max(6)).optional(),
    monthDays: z.array(z.number().int().min(1).max(31)).optional(),
    months: z.array(z.number().int().min(1).max(12)).optional(),
    monthlyMode: z.enum(["date", "weekday"]).optional(),
})
    .strict();
export type LCodeAutomationScheduleRuleProtocol = z.infer<typeof lcodeAutomationScheduleRuleSchema>;
export const lcodeAutomationIntervalUnitSchema = z.enum([ "minute", "hourly", "daily", "weekly", "monthly", "yearly", ]);
export const lcodeAutomationProtocolSchema = z
    .object({
    automationId: nonEmptyString,
    title: z.string(),
    cronExpr: nonEmptyString,
    prompt: nonEmptyString,
    modelSelection: modelSelectionSchema.optional(),
    mode: lcodeTaskModeSchema.optional(),
    targetTaskId: nonEmptyString.optional(),
    enabled: z.boolean(),
    lifecycleStatus: z.enum(["active", "completed", "failed", "paused"]),
    nextRunAt: timestampMsSchema.optional(),
    lastRunAt: timestampMsSchema.optional(),
    runCount: z.number().int().nonnegative(),
    recurring: z.boolean(),
    maxRuns: z.number().int().positive().optional(),
    scheduleRule: lcodeAutomationScheduleRuleSchema.optional(),
})
    .strict();
export type LCodeAutomationProtocol = z.infer<typeof lcodeAutomationProtocolSchema>;
export const lcodeAutomationCreateParamsSchema = z
    .object({
    title: z.string().optional(),
    cronExpr: nonEmptyString,
    relativeDelayMinutes: z.number().int().positive().max(525600).optional(),
    prompt: nonEmptyString,
    modelSelection: modelSelectionSchema.optional(),
    mode: lcodeTaskModeSchema.optional(),
    targetTaskId: nonEmptyString.optional(),
    recurring: z.boolean().optional(),
    maxRuns: z.number().int().positive().optional(),
    intervalUnit: lcodeAutomationIntervalUnitSchema.optional(),
    interval: z.number().int().min(1).max(200).optional(),
})
    .strict()
    .refine((input) => (input.intervalUnit === undefined) === (input.interval === undefined), { message: "intervalUnit and interval must be set together", path: ["interval"], })
    .refine((input) => input.intervalUnit === undefined || input.relativeDelayMinutes === undefined, { message: "intervalUnit cannot combine with a relative delayMinutes", path: ["intervalUnit"], })
    .refine((input) => input.intervalUnit === undefined || input.recurring !== false, { message: "intervalUnit is a recurring carrier and cannot combine with recurring=false", path: ["recurring"], })
    .refine((input) => input.intervalUnit === undefined || input.maxRuns === undefined, { message: "intervalUnit is a recurring carrier and cannot combine with maxRuns", path: ["maxRuns"], });
export type LCodeAutomationCreateProtocolParams = z.infer<typeof lcodeAutomationCreateParamsSchema>;
export const lcodeAutomationCreateResultSchema = z
    .object({ automation: lcodeAutomationProtocolSchema })
    .strict();
export type LCodeAutomationCreateProtocolResult = z.infer<typeof lcodeAutomationCreateResultSchema>;
export const lcodeAutomationUpdateParamsSchema = z
    .object({
    automationId: nonEmptyString,
    title: nonEmptyString.optional(),
    cronExpr: nonEmptyString.optional(),
    prompt: nonEmptyString.optional(),
    recurring: z.boolean().optional(),
    maxRuns: z.number().int().positive().nullable().optional(),
    intervalUnit: lcodeAutomationIntervalUnitSchema.optional(),
    interval: z.number().int().min(1).max(200).optional(),
})
    .strict()
    .refine((input) => input.title !== undefined ||
    input.cronExpr !== undefined ||
    input.prompt !== undefined ||
    input.recurring !== undefined ||
    input.maxRuns !== undefined ||
    input.intervalUnit !== undefined, { message: "automation update requires at least one field" })
    .refine((input) => input.maxRuns !== null || input.recurring === true, { message: "clearing maxRuns requires recurring=true", path: ["maxRuns"], })
    .refine((input) => input.recurring !== true || typeof input.maxRuns !== "number", { message: "recurring=true cannot be combined with a numeric maxRuns", path: ["maxRuns"], })
    .refine((input) => (input.intervalUnit === undefined) === (input.interval === undefined), { message: "intervalUnit and interval must be set together", path: ["interval"], })
    .refine((input) => input.intervalUnit === undefined || input.recurring !== false, { message: "intervalUnit is a recurring carrier and cannot combine with recurring=false", path: ["recurring"], })
    .refine((input) => input.intervalUnit === undefined ||
    input.maxRuns === undefined ||
    (input.maxRuns === null && input.recurring === true), { message: "intervalUnit is a recurring carrier and only allows maxRuns=null with recurring=true", path: ["maxRuns"], });
export type LCodeAutomationUpdateProtocolParams = z.infer<typeof lcodeAutomationUpdateParamsSchema>;
export const lcodeAutomationUpdateResultSchema = z
    .object({ automation: lcodeAutomationProtocolSchema })
    .strict();
export type LCodeAutomationUpdateProtocolResult = z.infer<typeof lcodeAutomationUpdateResultSchema>;
export const lcodeAutomationListParamsSchema = z.object({}).strict();
export type LCodeAutomationListProtocolParams = z.infer<typeof lcodeAutomationListParamsSchema>;
export const lcodeAutomationListResultSchema = z
    .object({ automations: z.array(lcodeAutomationProtocolSchema) })
    .strict();
export type LCodeAutomationListProtocolResult = z.infer<typeof lcodeAutomationListResultSchema>;
export const lcodeAutomationCheckTaskBindingParamsSchema = z
    .object({ targetTaskId: nonEmptyString })
    .strict();
export type LCodeAutomationCheckTaskBindingProtocolParams = z.infer<typeof lcodeAutomationCheckTaskBindingParamsSchema>;
export const lcodeAutomationCheckTaskBindingResultSchema = z
    .object({ bound: z.boolean() })
    .strict();
export type LCodeAutomationCheckTaskBindingProtocolResult = z.infer<typeof lcodeAutomationCheckTaskBindingResultSchema>;
export const lcodeAutomationDeleteParamsSchema = z
    .object({ automationId: nonEmptyString })
    .strict();
export type LCodeAutomationDeleteProtocolParams = z.infer<typeof lcodeAutomationDeleteParamsSchema>;
export const lcodeAutomationDeleteResultSchema = z.object({ deleted: z.boolean() }).strict();
export type LCodeAutomationDeleteProtocolResult = z.infer<typeof lcodeAutomationDeleteResultSchema>;
export const lcodeOffPeakPermissionModeSchema = z.enum(["build", "edit", "plan", "yolo"]);
export type LCodeOffPeakProtocolPermissionMode = z.infer<typeof lcodeOffPeakPermissionModeSchema>;
export const lcodeOffPeakCreateParamsSchema = z
    .object({
    title: nonEmptyString,
    prompt: nonEmptyString,
    permissionMode: lcodeOffPeakPermissionModeSchema.optional(),
    model: nonEmptyString.optional(),
    thoughtLevel: nonEmptyString.optional(),
    boundSessionId: nonEmptyString.optional(),
})
    .strict();
export type LCodeOffPeakCreateProtocolParams = z.infer<typeof lcodeOffPeakCreateParamsSchema>;
export const lcodeOffPeakTaskSnapshotSchema = z
    .object({
    offPeakTaskId: nonEmptyString,
    title: z.string(),
    status: z.enum(["queued", "paused", "running", "completed", "failed", "cancelled"]),
    queuePosition: z.number().int().positive().optional(),
    sessionId: nonEmptyString.optional(),
    createdAt: z.number().int().nonnegative(),
})
    .strict();
export type LCodeOffPeakTaskProtocolSnapshot = z.infer<typeof lcodeOffPeakTaskSnapshotSchema>;
export const lcodeOffPeakCreateResultSchema = z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), task: lcodeOffPeakTaskSnapshotSchema }).strict(),
    z
        .object({
        ok: z.literal(false),
        failureStage: z.enum(["client_validation", "ticket_request", "local_persist"]),
        errorCategory: z.enum([
            "client_validation",
            "eligibility_3101",
            "quota_3103",
            "network",
            "invalid_response",
            "local_persist",
            "unknown",
        ]),
        errorCode: z.string(),
    })
        .strict(),
]);
export type LCodeOffPeakCreateProtocolResult = z.infer<typeof lcodeOffPeakCreateResultSchema>;
export const lcodeOffPeakListParamsSchema = z.object({}).strict();
export type LCodeOffPeakListProtocolParams = z.infer<typeof lcodeOffPeakListParamsSchema>;
export const lcodeOffPeakListResultSchema = z
    .object({ tasks: z.array(lcodeOffPeakTaskSnapshotSchema) })
    .strict();
export type LCodeOffPeakListProtocolResult = z.infer<typeof lcodeOffPeakListResultSchema>;
export const lcodeProtocolMethods = {
    runtimeCapabilities: "runtime/capabilities",
    computerUseOperationEvent: "computer-use/operation-event",
    sessionCreate: "session/create",
    worktreePrepareExecution: "worktree/prepareExecution",
    worktreePrepareRepair: "worktree/prepareRepair",
    worktreeCompleteRepair: "worktree/completeRepair",
    worktreeGetBinding: "worktree/getBinding",
    checkoutAcquireWriter: "checkout/acquireWriter",
    checkoutReleaseWriter: "checkout/releaseWriter",
    sessionResume: "session/resume",
    sessionList: "session/list",
    sessionSubagents: "session/subagents",
    sessionRequestRuntimePreferences: "session/requestRuntimePreferences",
    sessionRead: "session/read",
    sessionMessages: "session/messages",
    sessionSyncStart: "session/syncStart",
    sessionSyncStop: "session/syncStop",
    sessionImportDeviceSync: "session/importDeviceSync",
    sessionEvents: "session/events",
    sessionDebug: "session/debug",
    sessionSubscribe: "session/subscribe",
    sessionSend: "session/send",
    sessionStop: "session/stop",
    sessionCancelBackgroundTask: "session/cancelBackgroundTask",
    sessionFork: "session/fork",
    sessionCompact: "session/compact",
    sessionGoal: "session/goal",
    sessionClose: "session/close",
    sessionWorktreeCleanup: "session/worktreeCleanup",
    sessionWorktreeRebind: "session/worktreeRebind",
    sessionSetModel: "session/setModel",
    sessionSetThoughtLevel: "session/setThoughtLevel",
    sessionSetMode: "session/setMode",
    workspaceReadPresentation: "workspace/readPresentation",
    workspaceHookTrustGrant: "workspace/hooks/trustGrant",
    providerUpdateAccountConfig: "provider/updateAccountConfig",
    workspaceUpdateInteractionPreferences: "workspace/updateInteractionPreferences",
    workspaceUpdateModelIoPreferences: "workspace/updateModelIoPreferences",
    workspaceUpdateOffPeakToolPolicy: "workspace/updateOffPeakToolPolicy",
    workspaceUpdateDynamicWorkflowPolicy: "workspace/updateDynamicWorkflowPolicy",
    workspaceGenerateText: "workspace/generateText",
    workspaceFileMutationJournal: "workspace/fileMutationJournal",
    workspaceCancelGenerateText: "workspace/cancelGenerateText",
    providerTestModelConnectivity: "provider/testModelConnectivity",
    mcpList: "mcp/list",
    pluginsList: "plugins/list",
    pluginsReferenceCatalog: "plugins/referenceCatalog",
    pluginsReferenceCatalogWithCategory: "plugins/referenceCatalogWithCategory",
    skillsReferenceCatalog: "skills/referenceCatalog",
    workflowsList: "workflows/list",
    workflowsGet: "workflows/get",
    workflowsUpdateMeta: "workflows/updateMeta",
    workflowsDelete: "workflows/delete",
    workflowsRuns: "workflows/runs",
    workflowsMove: "workflows/move",
    pluginsResolveSuggestedReference: "plugins/resolveSuggestedReference",
    pluginsSetEnabled: "plugins/setEnabled",
    pluginsOverview: "plugins/overview",
    pluginsMarketplaceAdd: "plugins/marketplace/add",
    pluginsMarketplaceRemove: "plugins/marketplace/remove",
    pluginsMarketplaceUpdate: "plugins/marketplace/update",
    pluginsInstall: "plugins/install",
    pluginsCancelOperation: "plugins/cancelOperation",
    pluginsUninstall: "plugins/uninstall",
    pluginsUpdate: "plugins/update",
    pluginsRestoreBuiltin: "plugins/restoreBuiltin",
    pluginsConfigure: "plugins/configure",
    pluginsResetConfig: "plugins/resetConfig",
    pluginsValidate: "plugins/validate",
    pluginsDescribe: "plugins/describe",
    automationCreate: "automation/create",
    automationUpdate: "automation/update",
    automationCheckTaskBinding: "automation/checkTaskBinding",
    automationList: "automation/list",
    automationDelete: "automation/delete",
    offPeakCreate: "offPeak/create",
    offPeakList: "offPeak/list",
    usageStats: "usage/stats",
    sessionUsage: "session/usage",
    processChildProcesses: "process/childProcesses",
    interactionRequestPermission: "interaction/requestPermission",
    interactionRequestUserInput: "interaction/requestUserInput",
    interactionRequestProviderRuntimeHeaders: "interaction/requestProviderRuntimeHeaders",
    interactionRequestOfficialMcpAuthHeaders: "interaction/requestOfficialMcpAuthHeaders",
    interactionBrowserList: "interaction/browserList",
    interactionBrowserExecute: "interaction/browserExecute",
    runtimeEnvironmentCapabilities: "runtimeEnvironment/capabilities",
    runtimeEnvironmentPrepare: "runtimeEnvironment/prepare",
    runtimeEnvironmentGet: "runtimeEnvironment/get",
    runtimeEnvironmentList: "runtimeEnvironment/list",
    runtimeEnvironmentSnapshot: "runtimeEnvironment/snapshot",
    runtimeEnvironmentReconcile: "runtimeEnvironment/reconcile",
    runtimeEnvironmentRelease: "runtimeEnvironment/release",
    runtimeEnvironmentResolveContext: "runtimeEnvironment/resolveContext",
    runtimeEnvironmentReleaseConsumer: "runtimeEnvironment/releaseConsumer",
    runtimeEnvironmentRetainSession: "runtimeEnvironment/retainSession",
    runtimeEnvironmentStartService: "runtimeEnvironment/startService",
    runtimeEnvironmentStopService: "runtimeEnvironment/stopService",
    runtimeEnvironmentResourceSummary: "runtimeEnvironment/resourceSummary",
    runtimeEnvironmentGarbageCollect: "runtimeEnvironment/garbageCollect",
} as const;
export type LCodeProtocolMethod = (typeof lcodeProtocolMethods)[keyof typeof lcodeProtocolMethods];
export const lcodeProtocolEmptyResultSchema = z.object({}).strict();
export const lcodeProtocolSessionMethodContracts = {
    [lcodeProtocolMethods.sessionWorktreeRebind]: { params: lcodeSessionWorktreeRebindParamsSchema, result: lcodeSessionWorktreeRebindResultSchema, },
    [lcodeProtocolMethods.runtimeEnvironmentCapabilities]: { params: runtimeEnvironmentScopeSchema, result: runtimeEnvironmentCapabilitiesResultSchema, },
    [lcodeProtocolMethods.runtimeEnvironmentPrepare]: { params: runtimeEnvironmentPrepareParamsSchema, result: runtimeEnvironmentPrepareResultSchema, },
    [lcodeProtocolMethods.runtimeEnvironmentGet]: { params: runtimeEnvironmentGetParamsSchema, result: runtimeEnvironmentGetResultSchema, },
    [lcodeProtocolMethods.runtimeEnvironmentList]: { params: runtimeEnvironmentListParamsSchema, result: runtimeEnvironmentListResultSchema, },
    [lcodeProtocolMethods.runtimeEnvironmentSnapshot]: { params: runtimeEnvironmentSnapshotParamsSchema, result: runtimeEnvironmentSnapshotSchema, },
    [lcodeProtocolMethods.runtimeEnvironmentReconcile]: { params: runtimeEnvironmentReconcileParamsSchema, result: runtimeEnvironmentReconcileResultSchema, },
    [lcodeProtocolMethods.runtimeEnvironmentRelease]: { params: runtimeEnvironmentReleaseParamsSchema, result: runtimeEnvironmentReleaseResultSchema, },
    [lcodeProtocolMethods.runtimeEnvironmentResolveContext]: { params: runtimeEnvironmentResolveContextParamsSchema, result: runtimeEnvironmentResolveContextResultSchema, },
    [lcodeProtocolMethods.runtimeEnvironmentRetainSession]: { params: runtimeEnvironmentRetainSessionParamsSchema, result: runtimeEnvironmentRetainSessionResultSchema, },
    [lcodeProtocolMethods.runtimeEnvironmentReleaseConsumer]: { params: runtimeEnvironmentReleaseConsumerParamsSchema, result: runtimeEnvironmentReleaseConsumerResultSchema, },
    [lcodeProtocolMethods.runtimeEnvironmentStartService]: { params: runtimeEnvironmentServiceActionParamsSchema, result: runtimeEnvironmentServiceActionResultSchema, },
    [lcodeProtocolMethods.runtimeEnvironmentStopService]: { params: runtimeEnvironmentServiceActionParamsSchema, result: runtimeEnvironmentServiceActionResultSchema, },
    [lcodeProtocolMethods.runtimeEnvironmentResourceSummary]: { params: runtimeEnvironmentResourceScanParamsSchema, result: runtimeEnvironmentResourceScanResultSchema, },
    [lcodeProtocolMethods.runtimeEnvironmentGarbageCollect]: { params: runtimeEnvironmentGarbageCollectionParamsSchema, result: runtimeEnvironmentGarbageCollectionResultSchema, },
    [lcodeProtocolMethods.workspaceHookTrustGrant]: { params: lcodeWorkspaceHookTrustGrantParamsSchema, result: lcodeWorkspaceHookTrustGrantResultSchema, },
    [lcodeProtocolMethods.mcpList]: { params: lcodeMcpListParamsSchema, result: lcodeMcpListResultSchema, },
    [lcodeProtocolMethods.interactionBrowserList]: { params: lcodeBrowserListParamsSchema, result: lcodeBrowserListResultSchema, },
    [lcodeProtocolMethods.interactionBrowserExecute]: { params: lcodeBrowserExecuteParamsSchema, result: lcodeBrowserExecuteResultSchema, },
} as const satisfies Partial<Record<LCodeProtocolMethod, { params: z.ZodTypeAny; result: z.ZodTypeAny; }>>;
export type LCodeProtocolSessionMethodContract = (typeof lcodeProtocolSessionMethodContracts)[keyof typeof lcodeProtocolSessionMethodContracts];
export const lcodeStoragePreparationFrameSchema = z.discriminatedUnion("method", [
    z
        .object({ method: z.literal("startup/storagePath"), params: z.object({ path: z.string().min(1).max(32768) }).strict(), })
        .strict(),
    z
        .object({ method: z.literal("startup/storagePrepared"), params: z.object({}).strict() })
        .strict(),
    z
        .object({ method: z.literal("startup/storageState"), params: lcodeStorageStartupStateSchema })
        .strict(),
]);
export const lcodeStoragePathReadySchema = z
    .object({ method: z.literal("startup/storagePathReady"), reuse: z.boolean().optional() })
    .strict();
export * from "../localTtft.js";
export * from "../runtimeEnvironment.js";
export { localTtftFactsSchema } from "../localTtft.js";
