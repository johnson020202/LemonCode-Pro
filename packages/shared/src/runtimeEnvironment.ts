import { z } from "zod";
import { runtimeEnvironmentReferenceSchema } from "./runtimeConsumer.js";
const text = z.string().trim().min(1);
const environmentId = z.string().regex(/^[a-f0-9]{32}$/, "environmentId must be a 32-char hex id");
const revision = z.number().int().nonnegative();
const scope = { workspacePath: text, workspaceIdentity: text.optional() };
export const runtimeEnvironmentPurposeSchema = z.enum(["worktree", "integration-candidate"]);
export type RuntimeEnvironmentPurpose = z.infer<typeof runtimeEnvironmentPurposeSchema>;
export const runtimeEnvironmentScopeSchema = z
    .object({ workspacePath: text, workspaceIdentity: text.optional(), })
    .strict();
export type RuntimeEnvironmentScope = z.infer<typeof runtimeEnvironmentScopeSchema>;
export const runtimeEnvironmentStatusSchema = z.enum([
    "allocated",
    "resolvingTools",
    "installingTools",
    "preparingDependencies",
    "ready",
    "needsUpdate",
    "failed",
    "cancelling",
    "cancelled",
    "releasing",
    "releaseBlocked",
    "released",
]);
export type RuntimeEnvironmentStatus = z.infer<typeof runtimeEnvironmentStatusSchema>;
export const runtimePreparationOperationStatusSchema = z.enum([ "running", "succeeded", "failed", "cancelled", ]);
export type RuntimePreparationOperationStatus = z.infer<typeof runtimePreparationOperationStatusSchema>;
export const runtimeEnvironmentBlockerSchema = z
    .object({
    kind: z.enum(["consumer", "service", "writer", "path"]),
    label: z.string().trim().min(1).max(256),
    path: z.string().trim().min(1).max(4096).optional(),
})
    .strict();
export type RuntimeEnvironmentBlocker = z.infer<typeof runtimeEnvironmentBlockerSchema>;
export const runtimeEnvironmentDiagnosticSchema = z
    .object({
    purpose: runtimeEnvironmentPurposeSchema.optional(),
    environmentId: environmentId.optional(),
    revision: revision.optional(),
    manifestDigest: z.string().trim().min(1).max(256).optional(),
    toolSource: z
        .enum(["project-declaration", "app-default", "user-override", "partial-host"])
        .optional(),
    paths: z.array(z.string().trim().min(1).max(4096)).max(16).optional(),
    command: z.string().trim().min(1).max(4096).optional(),
    exitCode: z.number().int().nullable().optional(),
    stderrTail: z.string().max(8192).optional(),
    logRef: z.string().trim().min(1).max(256).optional(),
    listeners: z
        .array(z.object({ serviceId: text, urls: z.array(text).max(16) }).strict())
        .max(32)
        .optional(),
    blockers: z.array(runtimeEnvironmentBlockerSchema).max(32).optional(),
    sideEffects: z
        .array(z.enum([
        "environment-created",
        "manifest-written",
        "tool-installed",
        "dependencies-installed",
        "process-started",
        "files-written",
        "files-removed",
        "session-cleanup-started",
        "snapshot-written",
    ]))
        .max(16)
        .optional(),
})
    .strict();
export type RuntimeEnvironmentDiagnostic = z.infer<typeof runtimeEnvironmentDiagnosticSchema>;
export const runtimeEnvironmentErrorCodeSchema = z.enum([
    "configuration-conflict",
    "unsupported-declaration",
    "capability-unavailable",
    "tool-unavailable",
    "download-failed",
    "integrity-failed",
    "dependency-install-failed",
    "stale-reference",
    "scope-mismatch",
    "resource-busy",
    "port-bind-failed",
    "process-unknown",
    "release-blocked",
    "environment-rebuild-failed",
    "validation-stale",
    "gc-incomplete",
    "restore-data-required",
    "cancelled",
]);
export type RuntimeEnvironmentErrorCode = z.infer<typeof runtimeEnvironmentErrorCodeSchema>;
export const runtimeEnvironmentErrorSchema = z
    .object({
    code: runtimeEnvironmentErrorCodeSchema,
    stage: z.enum([
        "resolvingTools",
        "installingTools",
        "preparingDependencies",
        "updating",
        "startingService",
        "stoppingService",
        "validating",
        "restoring",
        "scanning",
        "collectingGarbage",
        "cancelling",
        "releasing",
    ]),
    message: z.string().max(8192),
    retryable: z.boolean(),
    detail: z.record(z.string(), z.string()).optional(),
    diagnostic: runtimeEnvironmentDiagnosticSchema.optional(),
})
    .strict();
export type RuntimeEnvironmentError = z.infer<typeof runtimeEnvironmentErrorSchema>;
export const frozenToolSchema = z
    .object({
    key: text,
    version: text,
    source: z.enum(["project-declaration", "app-default", "user-override"]),
    toolPath: text.optional(),
    installStrategy: z.enum(["managed-tool-store", "system-path"]).optional(),
})
    .strict();
export type FrozenTool = z.infer<typeof frozenToolSchema>;
export const frozenManifestSchema = z
    .object({
    schemaVersion: z.literal(1),
    backendVersion: text,
    os: z.enum(["windows", "macos", "linux"]),
    arch: z.enum(["x64", "arm64"]),
    tools: z.array(frozenToolSchema),
    declarationDigest: text,
    manifestDigest: text.optional(),
    installStrategy: z.enum(["frozen", "non-frozen"]),
    resources: z
        .object({ temp: text, cache: text, data: text, logs: text, packageStore: text })
        .strict()
        .optional(),
    createdAt: text,
})
    .strict();
export type FrozenManifest = z.infer<typeof frozenManifestSchema>;
export const runtimeEnvironmentRecordSchema = z
    .object({
    environmentId,
    scope: runtimeEnvironmentScopeSchema,
    bindingId: text.optional(),
    purpose: runtimeEnvironmentPurposeSchema,
    status: runtimeEnvironmentStatusSchema,
    stateRevision: revision.optional(),
    currentRevision: revision,
    manifestDigest: text.optional(),
    activeOperationId: z
        .string()
        .regex(/^[a-f0-9]{32}$/)
        .optional(),
    lastOperationId: z
        .string()
        .regex(/^[a-f0-9]{32}$/)
        .optional(),
    fenceIntent: z.enum(["upgrade", "archive", "discard", "candidate-cancel"]).optional(),
    resourceSummary: z.lazy(() => runtimeEnvironmentResourceSummarySchema).optional(),
    error: runtimeEnvironmentErrorSchema.optional(),
    createdAt: text,
    updatedAt: text,
})
    .strict();
export type RuntimeEnvironmentRecord = z.infer<typeof runtimeEnvironmentRecordSchema>;
export const runtimePreparationOperationSchema = z
    .object({
    operationId: z.string().regex(/^[a-f0-9]{32}$/),
    requestId: text,
    environmentId,
    status: runtimePreparationOperationStatusSchema,
    stage: runtimeEnvironmentStatusSchema.exclude(["releasing", "releaseBlocked", "released"]),
    cancelRequested: z.boolean(),
    requestFingerprint: text.optional(),
    targetRevision: z.number().int().positive().optional(),
    plan: frozenManifestSchema.optional(),
    commitManifest: frozenManifestSchema.optional(),
    error: runtimeEnvironmentErrorSchema.optional(),
    createdAt: text,
    updatedAt: text,
})
    .strict();
export type RuntimePreparationOperation = z.infer<typeof runtimePreparationOperationSchema>;
export * from "./runtimeConsumer.js";
export const runtimeEnvironmentResourceSummarySchema = z
    .object({
    status: z.enum(["complete", "partial", "unavailable"]),
    scannedAt: text.optional(),
    scanBudget: z
        .object({ maxEntries: z.number().int().positive(), maxDurationMs: z.number().int().positive(), })
        .strict()
        .optional(),
    bytes: z.number().int().nonnegative().optional(),
    fileCount: z.number().int().nonnegative().optional(),
    protectedReferences: z.number().int().nonnegative().optional(),
    reason: z.string().max(2048).optional(),
})
    .strict();
export type RuntimeEnvironmentResourceSummary = z.infer<typeof runtimeEnvironmentResourceSummarySchema>;
export const runtimeEnvironmentOperationKindSchema = z.enum([ "prepare", "upgrade", "release", "restore", "scan", "gc", "service", ]);
export type RuntimeEnvironmentOperationKind = z.infer<typeof runtimeEnvironmentOperationKindSchema>;
export const runtimeEnvironmentOperationSchema = z
    .object({
    operationId: text,
    kind: runtimeEnvironmentOperationKindSchema,
    status: z.enum(["running", "succeeded", "failed", "blocked", "unknown"]),
    stateRevision: revision.optional(),
    updatedAt: text,
    error: runtimeEnvironmentErrorSchema.optional(),
})
    .strict();
export type RuntimeEnvironmentOperation = z.infer<typeof runtimeEnvironmentOperationSchema>;
export const runtimeEnvironmentProjectionSchema = z
    .object({
    environmentId,
    purpose: runtimeEnvironmentPurposeSchema,
    status: runtimeEnvironmentStatusSchema,
    currentRevision: revision,
    stateRevision: revision.optional(),
    tools: z.array(frozenToolSchema),
    manifestDigest: text.optional(),
    installStrategy: frozenManifestSchema.shape.installStrategy.optional(),
    toolSource: z
        .enum(["project-declaration", "app-default", "user-override", "partial-host"])
        .optional(),
    declarationDigest: text.optional(),
    resourceSummary: runtimeEnvironmentResourceSummarySchema.optional(),
    availableServices: z
        .array(z.object({ serviceId: text, portIsolation: z.enum(["managed", "unmanaged"]) }).strict())
        .max(32)
        .optional(),
    services: z
        .array(z
        .object({
        serviceId: text,
        state: z.enum(["starting", "running", "stopping", "stopped", "failed", "unknown"]),
        generation: z.number().int().positive().optional(),
        stateRevision: revision.optional(),
        operationId: text.optional(),
        urls: z.array(text),
    })
        .strict())
        .optional(),
    error: runtimeEnvironmentErrorSchema.optional(),
    updatedAt: text,
    operation: runtimeEnvironmentOperationSchema.optional(),
})
    .strict();
export type RuntimeEnvironmentProjection = z.infer<typeof runtimeEnvironmentProjectionSchema>;
export const runtimeEnvironmentResourceScanResultSchema = z
    .object({ environmentId, stateRevision: revision, summary: runtimeEnvironmentResourceSummarySchema, })
    .strict();
export type RuntimeEnvironmentResourceScanResult = z.infer<typeof runtimeEnvironmentResourceScanResultSchema>;
export const runtimeEnvironmentGarbageCollectionResultSchema = z
    .object({
    operationId: text,
    status: z.enum(["succeeded", "partial", "blocked", "failed"]),
    stateRevision: revision.optional(),
    deletedEntries: z.number().int().nonnegative(),
    protectedEntries: z.number().int().nonnegative(),
    summary: runtimeEnvironmentResourceSummarySchema,
    error: runtimeEnvironmentErrorSchema.optional(),
})
    .strict();
export type RuntimeEnvironmentGarbageCollectionResult = z.infer<typeof runtimeEnvironmentGarbageCollectionResultSchema>;
export const runtimeEnvironmentSnapshotSchema = z
    .object({
    protocolVersion: z.literal(1),
    scope: runtimeEnvironmentScopeSchema,
    stateRevision: revision,
    environment: runtimeEnvironmentProjectionSchema.optional(),
})
    .strict();
export type RuntimeEnvironmentSnapshot = z.infer<typeof runtimeEnvironmentSnapshotSchema>;
export const runtimeEnvironmentSnapshotParamsSchema = z
    .object({ ...scope, environmentId })
    .strict();
export type RuntimeEnvironmentSnapshotParams = z.infer<typeof runtimeEnvironmentSnapshotParamsSchema>;
export const runtimeEnvironmentReconcileParamsSchema = z
    .object({ ...scope, requestId: text })
    .strict();
export type RuntimeEnvironmentReconcileParams = z.infer<typeof runtimeEnvironmentReconcileParamsSchema>;
export const runtimeEnvironmentReconcileResultSchema = z
    .object({ operation: runtimePreparationOperationSchema.nullable(), environment: runtimeEnvironmentProjectionSchema.nullable(), })
    .strict();
export type RuntimeEnvironmentReconcileResult = z.infer<typeof runtimeEnvironmentReconcileResultSchema>;
export const runtimeEnvironmentEventSchema = z
    .object({
    environmentId,
    stateRevision: revision,
    kind: z.enum([ "projection.updated", "operation.updated", "service.updated", "resource.updated", ]),
    operationId: text.optional(),
    projection: runtimeEnvironmentProjectionSchema.optional(),
})
    .strict();
export type RuntimeEnvironmentEvent = z.infer<typeof runtimeEnvironmentEventSchema>;
export const runtimeEnvironmentActionSchema = z.enum([
    "prepare",
    "resolveContext",
    "retainSession",
    "releaseConsumer",
    "startService",
    "stopService",
    "reconcile",
    "resourceSummary",
    "garbageCollect",
]);
export type RuntimeEnvironmentAction = z.infer<typeof runtimeEnvironmentActionSchema>;
export const runtimeEnvironmentProtocolCapabilitySchema = z
    .object({
    protocolVersion: z.number().int().positive().optional(),
    managedEnvironments: z.boolean(),
    actions: z.array(runtimeEnvironmentActionSchema).max(16).optional(),
    platform: z.enum(["windows", "macos", "linux"]).optional(),
    missingReason: z.string().trim().min(1).max(2048).optional(),
})
    .strict()
    .refine((value) => value.managedEnvironments || Boolean(value.missingReason), "managedEnvironments=false requires missingReason")
    .refine((value) => !value.managedEnvironments ||
    value.protocolVersion === undefined ||
    value.actions !== undefined, "managedEnvironments with protocolVersion requires explicit actions");
export type RuntimeEnvironmentProtocolCapability = z.infer<typeof runtimeEnvironmentProtocolCapabilitySchema>;
export const runtimeEnvironmentCapabilitiesSchema = z
    .object({
    managedEnvironments: z.boolean(),
    protocolVersion: z.number().int().positive().optional(),
    actions: z.array(runtimeEnvironmentActionSchema).max(16).optional(),
    platform: z.enum(["windows", "macos", "linux"]).optional(),
    backend: z
        .object({ kind: z.literal("mise"), version: text, available: z.boolean() })
        .strict()
        .optional(),
    missingReason: z.string().max(2048).optional(),
})
    .strict()
    .refine((caps) => caps.managedEnvironments || Boolean(caps.missingReason), "managedEnvironments=false requires missingReason");
export type RuntimeEnvironmentCapabilities = z.infer<typeof runtimeEnvironmentCapabilitiesSchema>;
export const runtimeEnvironmentPrepareParamsSchema = z
    .object({
    ...scope,
    requestId: text,
    bindingId: text.optional(),
    environmentId: environmentId.optional(),
    purpose: runtimeEnvironmentPurposeSchema,
    operation: z.enum(["prepare", "upgrade", "restore"]).optional(),
    expectedRevision: revision.optional(),
    expectedManifestDigest: text.optional(),
    cancel: z.boolean().optional(),
})
    .strict();
export type RuntimeEnvironmentPrepareParams = z.infer<typeof runtimeEnvironmentPrepareParamsSchema>;
export const runtimeEnvironmentPrepareResultSchema = z
    .object({ operation: runtimePreparationOperationSchema })
    .strict();
export type RuntimeEnvironmentPrepareResult = z.infer<typeof runtimeEnvironmentPrepareResultSchema>;
export const runtimeEnvironmentGetParamsSchema = z
    .object({ ...scope, environmentId: environmentId.optional(), requestId: text.optional(), })
    .strict()
    .refine((value) => Boolean(value.environmentId || value.requestId), "Environment id or preparation request id is required");
export type RuntimeEnvironmentGetParams = z.infer<typeof runtimeEnvironmentGetParamsSchema>;
export const runtimeEnvironmentGetResultSchema = z
    .object({ environment: runtimeEnvironmentProjectionSchema.nullable() })
    .strict();
export type RuntimeEnvironmentGetResult = z.infer<typeof runtimeEnvironmentGetResultSchema>;
export const runtimeEnvironmentListParamsSchema = z.object(scope).strict();
export type RuntimeEnvironmentListParams = z.infer<typeof runtimeEnvironmentListParamsSchema>;
export const runtimeEnvironmentListResultSchema = z
    .object({ environments: z.array(runtimeEnvironmentProjectionSchema) })
    .strict();
export type RuntimeEnvironmentListResult = z.infer<typeof runtimeEnvironmentListResultSchema>;
export const runtimeEnvironmentReleaseParamsSchema = z
    .object({
    ...scope,
    requestId: text,
    environmentId,
    expectedRevision: revision.optional(),
    expectedManifestDigest: text.optional(),
    reason: z.enum(["worktree-delete", "worktree-archive", "consumer-release"]).optional(),
})
    .strict();
export type RuntimeEnvironmentReleaseParams = z.infer<typeof runtimeEnvironmentReleaseParamsSchema>;
export const runtimeEnvironmentReleaseResultSchema = z
    .object({
    status: z.enum(["released", "releaseBlocked"]),
    operationId: text.optional(),
    stateRevision: revision.optional(),
    reason: z.string().max(2048).optional(),
    diagnostic: runtimeEnvironmentDiagnosticSchema.optional(),
})
    .strict();
export type RuntimeEnvironmentReleaseResult = z.infer<typeof runtimeEnvironmentReleaseResultSchema>;
export const runtimeEnvironmentCapabilitiesResultSchema = z
    .object({ capabilities: runtimeEnvironmentCapabilitiesSchema })
    .strict();
export type RuntimeEnvironmentCapabilitiesResult = z.infer<typeof runtimeEnvironmentCapabilitiesResultSchema>;
export const runtimeEnvironmentGarbageCollectionParamsSchema = z
    .object({
    ...scope,
    requestId: text,
    budget: z
        .object({ maxEntries: z.number().int().positive(), maxDurationMs: z.number().int().positive(), })
        .strict(),
    dryRun: z.boolean().optional(),
})
    .strict();
export type RuntimeEnvironmentGarbageCollectionParams = z.infer<typeof runtimeEnvironmentGarbageCollectionParamsSchema>;
export const runtimeEnvironmentResourceScanParamsSchema = z
    .object({
    ...scope,
    requestId: text,
    environmentId: environmentId.optional(),
    budget: z
        .object({ maxEntries: z.number().int().positive(), maxDurationMs: z.number().int().positive(), })
        .strict(),
})
    .strict();
export type RuntimeEnvironmentResourceScanParams = z.infer<typeof runtimeEnvironmentResourceScanParamsSchema>;
export const runtimeEnvironmentServiceActionParamsSchema = z
    .object({
    ...scope,
    requestId: text,
    environmentId,
    serviceId: text,
    expectedRevision: revision,
    expectedGeneration: z.number().int().positive().optional(),
})
    .strict();
export type RuntimeEnvironmentServiceActionParams = z.infer<typeof runtimeEnvironmentServiceActionParamsSchema>;
export const runtimeEnvironmentServiceActionResultSchema = z
    .object({
    status: z.enum([ "started", "reused", "stopped", "notRunning", "needsRestart", "blocked", "failed", ]),
    receipt: z.lazy(() => managedServiceReceiptSchema).optional(),
    operation: runtimeEnvironmentOperationSchema.optional(),
    reason: z.string().max(2048).optional(),
})
    .strict();
export type RuntimeEnvironmentServiceActionResult = z.infer<typeof runtimeEnvironmentServiceActionResultSchema>;
export const runtimeEnvironmentServiceActionSchema = z.enum(["start", "stop"]);
export type RuntimeEnvironmentServiceAction = z.infer<typeof runtimeEnvironmentServiceActionSchema>;
export const runtimeEnvironmentResolveContextParamsSchema = z
    .object({
    cwd: text,
    consumer: text,
    sessionId: text,
    executionBindingId: text,
    workspaceIdentity: text.optional(),
    remoteSessionId: text.optional(),
    environmentRef: runtimeEnvironmentReferenceSchema,
})
    .strict();
export type RuntimeEnvironmentResolveContextParams = z.infer<typeof runtimeEnvironmentResolveContextParamsSchema>;
export const resolvedProjectContextWireSchema = z
    .object({
    environmentId,
    revision,
    manifestDigest: text,
    cwd: text,
    workspaceIdentity: text.optional(),
    toolPaths: z.record(z.string(), text),
    envOverlay: z
        .object({
        base: z.enum(["inherit", "empty"]).optional(),
        set: z.record(z.string(), z.string()).optional(),
        unset: z.array(text).optional(),
    })
        .strict(),
})
    .strict();
export type ResolvedProjectContextWire = z.infer<typeof resolvedProjectContextWireSchema>;
export const runtimeEnvironmentResolveContextResultSchema = z
    .object({ context: resolvedProjectContextWireSchema })
    .strict();
export type RuntimeEnvironmentResolveContextResult = z.infer<typeof runtimeEnvironmentResolveContextResultSchema>;
export const dependencyReceiptSchema = z
    .object({
    environmentId,
    manager: z.enum(["pnpm", "npm", "yarn", "bun"]),
    command: text,
    strategy: z.enum(["frozen", "non-frozen"]),
    lockDigest: text,
    declarationDigest: text,
    nodeVersion: text,
    managerVersion: text.optional(),
    manifestDigest: text.optional(),
    platform: z.enum(["windows", "macos", "linux"]),
    arch: z.enum(["x64", "arm64"]),
    exitCode: z.number().int(),
    finishedAt: text,
})
    .strict();
export type DependencyReceipt = z.infer<typeof dependencyReceiptSchema>;
export const managedServiceReceiptSchema = z
    .object({
    environmentId,
    revision,
    serviceId: text,
    generation: z.number().int().positive(),
    state: z.enum(["starting", "running", "stopping", "stopped", "failed", "unknown"]),
    urls: z.array(text),
    pid: z.number().int().positive().optional(),
    startedAt: text,
    healthCheckedAt: text.optional(),
    stoppedAt: text.optional(),
    exitCode: z.number().int().optional(),
    stateRevision: revision.optional(),
    operationId: text.optional(),
    error: z.string().max(8192).optional(),
})
    .strict();
export type ManagedServiceReceipt = z.infer<typeof managedServiceReceiptSchema>;
