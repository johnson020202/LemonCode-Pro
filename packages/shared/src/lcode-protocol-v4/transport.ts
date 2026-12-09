import { localTtftFactsSchema } from "../localTtft.js";
import { z } from "zod";
import { APP_USAGE_RANGES, appUsageSnapshotSchema } from "../usage-stats.js";
import { lcodeWorkspaceRefSchema } from "../lcode-protocol-legacy-types.js";
import { PROTOCOL_V4_LIMITS, V4_WIRE_PROTOCOL_VERSION, conversationRowTargetSchema, timestampSchema } from "./core.js";
import { conversationDeltaSchema } from "./delta.js";
import { conversationRowSchema, toolCallRowSchema } from "./rows.js";
import { sessionsIndexDeltaSchema, sessionsIndexSnapshotSchema } from "./sessions-index.js";
import { WORKFLOW_RUN_STOP_REASONS } from "./workflow-observation-display.js";
import { conversationSnapshotSchema } from "./snapshot.js";
import { workspaceConfigDeltaSchema, workspaceConfigSnapshotSchema } from "./workspace-config.js";
import { runtimeEnvironmentProtocolCapabilitySchema, type RuntimeEnvironmentAction } from "../runtimeEnvironment.js";
import { createTopicWireFrameSchema, topicWireFrameCandidateSchema } from "./wire.js";
export const hostCapabilitiesSchema = z.object({
    nativeDialogs: z.boolean(),
    localTerminal: z.boolean(),
    binaryFrames: z.boolean(),
    compression: z.enum(["none", "permessage-deflate"]),
    workspaceHookReview: z.boolean().optional(),
    independentPlanState: z.boolean().optional(),
    runtimeEnvironment: runtimeEnvironmentProtocolCapabilitySchema.optional(),
});
export type HostCapabilities = z.infer<typeof hostCapabilitiesSchema>;
export const helloMessageSchema = z
    .object({
    kind: z.literal("hello"),
    protocolVersion: z.literal(V4_WIRE_PROTOCOL_VERSION),
    connectionId: z.string(),
    clientMode: z.enum(["desktop-continuous", "web-remote-replayable"]),
    deliveryProfile: z.enum(["continuous", "replayable"]),
    serverTime: timestampSchema,
    capabilities: hostCapabilitiesSchema,
    auth: z.object({ userId: z.string().optional() }),
})
    .strict()
    .superRefine((hello, context) => {
    const expectedProfile = hello.clientMode === "desktop-continuous" ? "continuous" : "replayable";
    if (hello.deliveryProfile !== expectedProfile) {
        context.addIssue({ code: "custom", message: "trusted clientMode and deliveryProfile must match", path: ["deliveryProfile"], });
    }
});
export type HelloMessage = z.infer<typeof helloMessageSchema>;
export const clientHelloSchema = z
    .object({
    kind: z.literal("clientHello"),
    protocolVersion: z.literal(V4_WIRE_PROTOCOL_VERSION),
    clientId: z.string(),
    clientKind: z.enum(["desktop", "web", "mobileRemote", "mobileApp"]).optional(),
    appVersion: z.string(),
    capabilities: z.object({ workspaceHookReviewUi: z.boolean().optional() }).strict().optional(),
})
    .strict();
export type ClientHello = z.infer<typeof clientHelloSchema>;
export function hostSupportsWorkspaceHookReview(capabilities: HostCapabilities): boolean {
    return capabilities.workspaceHookReview === true;
}
export function hostSupportsRuntimeEnvironment(capabilities: HostCapabilities, action: RuntimeEnvironmentAction): boolean {
    const runtime = capabilities.runtimeEnvironment;
    return (runtime?.managedEnvironments === true &&
        runtime.protocolVersion === 1 &&
        runtime.actions?.includes(action) === true);
}
export const subscribeParamsSchema = z
    .object({
    topic: z.string(),
    base: z.object({ logEpoch: z.string(), seq: z.number() }).optional(),
    visibility: z.enum(["foreground", "background"]).optional(),
})
    .strict();
export type SubscribeParams = z.infer<typeof subscribeParamsSchema>;
export const subscribeAckSchema = z.object({ subscriptionId: z.string(), mode: z.enum(["snapshot", "resume"]), logEpoch: z.string(), });
export type SubscribeAck = z.infer<typeof subscribeAckSchema>;
const openTimingMsSchema = z.number().int().nonnegative().optional();
const openTimingCountSchema = z.number().int().nonnegative().optional();
export const conversationOpenTimingSchema = z
    .object({
    version: z.literal(1),
    hostPrepareMs: openTimingMsSchema,
    providerRegistrySyncMs: openTimingMsSchema,
    taskMetaReadMs: openTimingMsSchema,
    cliRequestMs: openTimingMsSchema,
    cliBootstrapMs: openTimingMsSchema,
    cliSessionRestoreMs: openTimingMsSchema,
    initialFrameEncodeMs: openTimingMsSchema,
    cliProcessState: z.enum(["spawned", "reused"]).optional(),
    sessionRuntimeState: z.enum(["cold", "warm"]).optional(),
    snapshotRowCount: openTimingCountSchema,
})
    .strict();
export type ConversationOpenTiming = z.infer<typeof conversationOpenTimingSchema>;
const conversationSubscribeAckSchema = subscribeAckSchema.extend({ openTiming: conversationOpenTimingSchema.optional(), });
export type ConversationSubscribeAck = z.infer<typeof conversationSubscribeAckSchema>;
export function createTopicFrameSchema<S extends z.ZodTypeAny, D extends z.ZodTypeAny>(snapshotSchema: S, deltaSchema: D) {
    return z.object({
        topic: z.string(),
        subscriptionId: z.string(),
        fromSeq: z.number(),
        toSeq: z.number(),
        sentAt: timestampSchema,
        payload: z.discriminatedUnion("kind", [
            z.object({ kind: z.literal("snapshot"), snapshot: snapshotSchema }),
            z.object({ kind: z.literal("deltas"), deltas: z.array(deltaSchema) }),
        ]),
    });
}
export interface TopicFrame<S, D> {
    topic: string;
    subscriptionId: string;
    fromSeq: number;
    toSeq: number;
    sentAt: Timestamp;
    payload: { kind: "snapshot"; snapshot: S; } | { kind: "deltas"; deltas: D[]; };
}
type Timestamp = z.infer<typeof timestampSchema>;
export const conversationTopicFrameSchema = createTopicFrameSchema(conversationSnapshotSchema, conversationDeltaSchema)
    .extend({ ttft: localTtftFactsSchema.optional(), ttftRelated: z.array(localTtftFactsSchema).max(16).optional(), })
    .superRefine((frame, context) => {
    if (!frame.topic.startsWith("conversation/") || frame.topic.length === "conversation/".length) {
        context.addIssue({ code: "custom", message: "invalid conversation topic", path: ["topic"] });
    }
});
export type ConversationTopicFrame = z.infer<typeof conversationTopicFrameSchema>;
export const conversationTopicWireFrameSchema = createTopicWireFrameSchema(conversationTopicFrameSchema).superRefine((wire, context) => {
    if (!wire.topic.startsWith("conversation/") || wire.topic.length === "conversation/".length) {
        context.addIssue({ code: "custom", message: "invalid conversation topic", path: ["topic"] });
    }
});
export type ConversationTopicWireFrame = z.infer<typeof conversationTopicWireFrameSchema>;
export const conversationTopicWireCandidateSchema = topicWireFrameCandidateSchema.superRefine((wire, context) => {
    if (!wire.topic.startsWith("conversation/") || wire.topic.length === "conversation/".length) {
        context.addIssue({ code: "custom", message: "invalid conversation topic", path: ["topic"] });
    }
});
export type ConversationTopicWireCandidate = z.infer<typeof conversationTopicWireCandidateSchema>;
export const sessionsIndexTopicFrameSchema = createTopicFrameSchema(sessionsIndexSnapshotSchema, sessionsIndexDeltaSchema).superRefine((frame, context) => {
    if (!frame.topic.startsWith("sessions-index/") ||
        frame.topic.length === "sessions-index/".length) {
        context.addIssue({ code: "custom", message: "invalid sessions-index topic", path: ["topic"] });
    }
});
export type SessionsIndexTopicFrame = z.infer<typeof sessionsIndexTopicFrameSchema>;
export const sessionsIndexTopicWireFrameSchema = createTopicWireFrameSchema(sessionsIndexTopicFrameSchema).superRefine((wire, context) => {
    if (!wire.topic.startsWith("sessions-index/") || wire.topic.length === "sessions-index/".length) {
        context.addIssue({ code: "custom", message: "invalid sessions-index topic", path: ["topic"] });
    }
});
export type SessionsIndexTopicWireFrame = z.infer<typeof sessionsIndexTopicWireFrameSchema>;
export const sessionsIndexTopicWireCandidateSchema = topicWireFrameCandidateSchema.superRefine((wire, context) => {
    if (!wire.topic.startsWith("sessions-index/") ||
        wire.topic.length === "sessions-index/".length) {
        context.addIssue({ code: "custom", message: "invalid sessions-index topic", path: ["topic"], });
    }
});
export type SessionsIndexTopicWireCandidate = z.infer<typeof sessionsIndexTopicWireCandidateSchema>;
export const workspaceConfigTopicFrameSchema = createTopicFrameSchema(workspaceConfigSnapshotSchema, workspaceConfigDeltaSchema).superRefine((frame, context) => {
    if (!frame.topic.startsWith("workspace-config/") ||
        frame.topic.length === "workspace-config/".length) {
        context.addIssue({ code: "custom", message: "invalid workspace-config topic", path: ["topic"], });
    }
});
export type WorkspaceConfigTopicFrame = z.infer<typeof workspaceConfigTopicFrameSchema>;
export const workspaceConfigTopicWireFrameSchema = createTopicWireFrameSchema(workspaceConfigTopicFrameSchema).superRefine((wire, context) => {
    if (!wire.topic.startsWith("workspace-config/") ||
        wire.topic.length === "workspace-config/".length) {
        context.addIssue({ code: "custom", message: "invalid workspace-config topic", path: ["topic"], });
    }
});
export type WorkspaceConfigTopicWireFrame = z.infer<typeof workspaceConfigTopicWireFrameSchema>;
export const workspaceConfigTopicWireCandidateSchema = topicWireFrameCandidateSchema.superRefine((wire, context) => {
    if (!wire.topic.startsWith("workspace-config/") ||
        wire.topic.length === "workspace-config/".length) {
        context.addIssue({ code: "custom", message: "invalid workspace-config topic", path: ["topic"], });
    }
});
export type WorkspaceConfigTopicWireCandidate = z.infer<typeof workspaceConfigTopicWireCandidateSchema>;
export const routedTopicFrameSchema = z.union([ conversationTopicFrameSchema, sessionsIndexTopicFrameSchema, workspaceConfigTopicFrameSchema, ]);
export type RoutedTopicFrame = z.infer<typeof routedTopicFrameSchema>;
export const routedTopicWireFrameSchema = z.union([ conversationTopicWireFrameSchema, sessionsIndexTopicWireFrameSchema, workspaceConfigTopicWireFrameSchema, ]);
export type RoutedTopicWireFrame = z.infer<typeof routedTopicWireFrameSchema>;
export const routedTopicWireCandidateSchema = z.union([ conversationTopicWireCandidateSchema, sessionsIndexTopicWireCandidateSchema, workspaceConfigTopicWireCandidateSchema, ]);
export type RoutedTopicWireCandidate = z.infer<typeof routedTopicWireCandidateSchema>;
export const V4_METHODS = {
    connectionFlow: "v4/connection/flow",
    controllerSubscribe: "v4/controller/subscribe",
    controllerResync: "v4/controller/resync",
    controllerUnsubscribe: "v4/controller/unsubscribe",
    conversationSubscribe: "v4/conversation/subscribe",
    conversationResync: "v4/conversation/resync",
    conversationUnsubscribe: "v4/conversation/unsubscribe",
    conversationRowsRange: "v4/conversation/rowsRange",
    conversationPlans: "v4/conversation/plans",
    conversationFileChanges: "v4/conversation/fileChanges",
    backgroundBashOutput: "v4/conversation/backgroundBashOutput",
    conversationFileRewindPreview: "v4/conversation/fileRewindPreview",
    conversationWorkflowRunEvents: "v4/conversation/workflowRunEvents",
    conversationWorkflowRuns: "v4/conversation/workflowRuns",
    conversationWorkflowRunArtifacts: "v4/conversation/workflowRunArtifacts",
    conversationWorkflowRunArtifactData: "v4/conversation/workflowRunArtifactData",
    conversationWorkflowRunArtifactRead: "v4/conversation/workflowRunArtifactRead",
    conversationWorkflowRunWorkspace: "v4/conversation/workflowRunWorkspace",
    conversationWorkflowRunNodeResult: "v4/conversation/workflowRunNodeResult",
    usageStats: "v4/usage/stats",
    conversationUsage: "v4/conversation/usage",
    attachmentBegin: "v4/attachment/begin",
    attachmentChunk: "v4/attachment/chunk",
    attachmentCommit: "v4/attachment/commit",
    attachmentAbort: "v4/attachment/abort",
    attachmentRead: "v4/attachment/read",
    conversationAttachmentRead: "v4/conversation/attachmentRead",
    conversationAttachmentStat: "v4/conversation/attachmentStat",
    attachmentPreviewSource: "v4/attachment/previewSource",
    commandsQuery: "v4/commands/query",
    command: "v4/command",
} as const;
export type V4Method = (typeof V4_METHODS)[keyof typeof V4_METHODS];
export const v4BackgroundBashOutputParamsSchema = z.strictObject({ sessionId: z.string().min(1), workId: z.string().min(1), });
export type V4BackgroundBashOutputParams = z.infer<typeof v4BackgroundBashOutputParamsSchema>;
export const v4ConnectionFlowStateSchema = z.enum(["saturated", "drained", "closed"]);
export type V4ConnectionFlowState = z.infer<typeof v4ConnectionFlowStateSchema>;
export const v4ConnectionFlowParamsSchema = z
    .object({ connectionId: z.string().min(1), state: v4ConnectionFlowStateSchema, })
    .strict();
export type V4ConnectionFlowParams = z.infer<typeof v4ConnectionFlowParamsSchema>;
export const v4ConnectionFlowResultSchema = z.object({}).strict();
export const V4_NOTIFICATIONS = {
    conversationFrame: "v4/conversation/frame",
    conversationTelemetryFact: "v4/telemetry/event",
    localTtftFacts: "v4/telemetry/local-ttft",
    cuaPermissionObservation: "v4/cua/permission-observation",
} as const;
export const MAX_LEGACY_TASK_IDS_PER_SUBSCRIBE = 200;
export const v4ConversationSubscribeParamsSchema = subscribeParamsSchema.extend({
    connectionId: z.string(),
    clientMode: z.enum(["desktop-continuous", "web-remote-replayable"]),
    workspace: lcodeWorkspaceRefSchema.optional(),
    legacyTaskIds: z.array(z.string().min(1)).max(MAX_LEGACY_TASK_IDS_PER_SUBSCRIBE).optional(),
    resumeThoughtLevel: z.string().trim().min(1).optional(),
});
export type V4ConversationSubscribeParams = z.infer<typeof v4ConversationSubscribeParamsSchema>;
export const v4ConversationSubscribeResultSchema = z
    .object({ ack: conversationSubscribeAckSchema, })
    .strict();
export type V4ConversationSubscribeResult = z.infer<typeof v4ConversationSubscribeResultSchema>;
export const v4SessionsIndexSubscribeResultSchema = z
    .object({ ack: subscribeAckSchema, })
    .strict();
export type V4SessionsIndexSubscribeResult = z.infer<typeof v4SessionsIndexSubscribeResultSchema>;
export const v4WorkspaceConfigSubscribeResultSchema = z
    .object({ ack: subscribeAckSchema, })
    .strict();
export type V4WorkspaceConfigSubscribeResult = z.infer<typeof v4WorkspaceConfigSubscribeResultSchema>;
export const conversationResyncParamsSchema = z
    .object({
    subscriptionId: z.string().trim().min(1).max(1024),
    base: z
        .object({ logEpoch: z.string().trim().min(1).max(1024), seq: z.number().int().nonnegative(), })
        .strict()
        .nullable(),
    forceSnapshot: z.boolean().optional(),
})
    .strict();
export type ConversationResyncParams = z.infer<typeof conversationResyncParamsSchema>;
export const v4ConversationResyncParamsSchema = conversationResyncParamsSchema
    .extend({ topic: z.string().trim().min(1).max(2048), connectionId: z.string().trim().min(1).max(1024), })
    .strict();
export type V4ConversationResyncParams = z.infer<typeof v4ConversationResyncParamsSchema>;
export const v4ConversationResyncResultSchema = z
    .object({ ack: subscribeAckSchema, })
    .strict();
export type V4ConversationResyncResult = z.infer<typeof v4ConversationResyncResultSchema>;
export const v4ConversationUnsubscribeParamsSchema = z
    .object({
    topic: z.string().trim().min(1).max(2048),
    subscriptionId: z.string().trim().min(1).max(1024),
    connectionId: z.string().trim().min(1).max(1024),
})
    .strict();
export type V4ConversationUnsubscribeParams = z.infer<typeof v4ConversationUnsubscribeParamsSchema>;
export const v4ConversationRowsRangeParamsSchema = z.object({
    sessionId: z.string(),
    clientMode: z.enum(["desktop-continuous", "web-remote-replayable"]).optional(),
    beforeRowId: z.number().optional(),
    limit: z.number().min(1).max(PROTOCOL_V4_LIMITS.rowsRangeMaxLimit),
});
export type V4ConversationRowsRangeParams = z.infer<typeof v4ConversationRowsRangeParamsSchema>;
export const v4ConversationRowsRangeResultSchema = z.object({
    rows: z.array(conversationRowSchema),
    atSeq: z.number(),
    atRevision: z.number().int().nonnegative(),
    atLogEpoch: z.string(),
    hasMore: z.boolean(),
});
export type V4ConversationRowsRangeResult = z.infer<typeof v4ConversationRowsRangeResultSchema>;
export const v4ConversationPlansParamsSchema = z
    .object({ sessionId: z.string().min(1), })
    .strict();
export type V4ConversationPlansParams = z.infer<typeof v4ConversationPlansParamsSchema>;
export const v4ConversationPlansResultSchema = z
    .object({ plans: z.array(toolCallRowSchema), atSeq: z.number().int().nonnegative(), atLogEpoch: z.string().min(1), })
    .strict();
export type V4ConversationPlansResult = z.infer<typeof v4ConversationPlansResultSchema>;
const readonlyDiffHunkSchema = z
    .object({ oldStart: z.number(), oldLines: z.number(), newStart: z.number(), newLines: z.number(), lines: z.array(z.string()), })
    .strict();
export const v4ConversationFileChangesParamsSchema = z
    .object({
    sessionId: z.string().min(1),
    target: conversationRowTargetSchema,
    baseRevision: z.number().int().nonnegative(),
    baseLogEpoch: z.string().trim().min(1),
})
    .strict();
export type V4ConversationFileChangesParams = z.infer<typeof v4ConversationFileChangesParamsSchema>;
export const v4ConversationFileChangesResultSchema = z
    .object({
    files: z.number().int().nonnegative(),
    additions: z.number().int().nonnegative(),
    deletions: z.number().int().nonnegative(),
    state: z.enum(["active", "reverted"]).optional(),
    items: z.array(z
        .object({
        path: z.string().min(1),
        additions: z.number().int().nonnegative(),
        deletions: z.number().int().nonnegative(),
        writeCount: z.number().int().nonnegative(),
        toolNames: z.array(z.string()),
        patches: z.array(readonlyDiffHunkSchema),
    })
        .strict()),
})
    .strict();
export type V4ConversationFileChangesResult = z.infer<typeof v4ConversationFileChangesResultSchema>;
export const v4ConversationWorkflowRunEventsParamsSchema = z
    .object({
    sessionId: z.string().min(1),
    runId: z.string().min(1),
    afterSequence: z.number().int().nonnegative().optional(),
    limit: z.number().int().positive().max(500).optional(),
})
    .strict();
export type V4ConversationWorkflowRunEventsParams = z.infer<typeof v4ConversationWorkflowRunEventsParamsSchema>;
export const v4ConversationWorkflowRunEventsResultSchema = z
    .object({
    events: z.array(z
        .object({
        sequence: z.number().int().nonnegative(),
        type: z.string().min(1).max(64),
        payload: z.record(z.string(), z.unknown()),
        truncated: z.boolean().optional(),
    })
        .strict()),
    hasMore: z.boolean(),
})
    .strict();
export type V4ConversationWorkflowRunEventsResult = z.infer<typeof v4ConversationWorkflowRunEventsResultSchema>;
export const v4ConversationWorkflowRunsParamsSchema = z
    .object({ sessionId: z.string().min(1), limit: z.number().int().positive().max(64).optional(), })
    .strict();
export type V4ConversationWorkflowRunsParams = z.infer<typeof v4ConversationWorkflowRunsParamsSchema>;
export const v4ConversationWorkflowRunSummarySchema = z
    .object({
    runId: z.string().min(1),
    toolCallId: z.string().min(1).optional(),
    label: z.string().min(1).max(160).optional(),
    updatedAt: z.number().int().nonnegative().optional(),
    status: z.enum(["completed", "errored", "pending", "running", "stopped"]),
    stopReason: z.enum(WORKFLOW_RUN_STOP_REASONS).optional(),
    resumedFrom: z.string().min(1).optional(),
    supersededBy: z.string().min(1).optional(),
    failureCode: z.string().min(1).max(64).optional(),
    failureMessage: z.string().max(2048).optional(),
    resumable: z.boolean(),
})
    .strict();
export type V4ConversationWorkflowRunSummary = z.infer<typeof v4ConversationWorkflowRunSummarySchema>;
export const v4ConversationWorkflowRunsResultSchema = z
    .object({ runs: z.array(v4ConversationWorkflowRunSummarySchema), })
    .strict();
export type V4ConversationWorkflowRunsResult = z.infer<typeof v4ConversationWorkflowRunsResultSchema>;
export const v4ConversationFileRewindPreviewParamsSchema = z
    .object({
    sessionId: z.string().min(1),
    target: conversationRowTargetSchema,
    baseRevision: z.number().int().nonnegative(),
    baseLogEpoch: z.string().trim().min(1),
})
    .strict();
export type V4ConversationFileRewindPreviewParams = z.infer<typeof v4ConversationFileRewindPreviewParamsSchema>;
const v4WorkspaceFileRewindSafeFileSchema = z
    .object({
    action: z.enum(["restore", "delete"]),
    operationCount: z.number().int().nonnegative(),
    path: z.string().min(1),
    toolNames: z.array(z.string()),
})
    .strict();
const v4WorkspaceFileRewindUnsafeFileSchema = z
    .object({
    currentHash: z.string().optional(),
    expectedHash: z.string().optional(),
    message: z.string().optional(),
    operationCount: z.number().int().nonnegative(),
    path: z.string().min(1),
    reason: z.enum([
        "checkpoint_missing",
        "checkpoint_unreadable",
        "external_modified",
        "file_read_failed",
        "unsupported_checkpoint",
    ]),
    toolNames: z.array(z.string()),
})
    .strict();
const v4WorkspaceFileRewindIgnoredFileSchema = z
    .object({ operationCount: z.number().int().nonnegative(), path: z.string().min(1), reason: z.literal("bash_ignored"), toolNames: z.array(z.string()), })
    .strict();
export const v4ConversationFileRewindPreviewResultSchema = z
    .object({
    canApply: z.boolean(),
    ignoredFiles: z.array(v4WorkspaceFileRewindIgnoredFileSchema),
    safeFiles: z.array(v4WorkspaceFileRewindSafeFileSchema),
    unsafeFiles: z.array(v4WorkspaceFileRewindUnsafeFileSchema),
})
    .strict();
export type V4ConversationFileRewindPreviewResult = z.infer<typeof v4ConversationFileRewindPreviewResultSchema>;
export const v4UsageStatsParamsSchema = z
    .object({ range: z.enum(APP_USAGE_RANGES), timeZone: z.string().optional(), })
    .strict();
export type V4UsageStatsParams = z.infer<typeof v4UsageStatsParamsSchema>;
export const v4UsageStatsResultSchema = appUsageSnapshotSchema;
export type V4UsageStatsResult = z.infer<typeof v4UsageStatsResultSchema>;
export const v4ConversationUsageParamsSchema = z
    .object({ sessionId: z.string().min(1), })
    .strict();
export type V4ConversationUsageParams = z.infer<typeof v4ConversationUsageParamsSchema>;
export const v4ConversationUsageResultSchema = z
    .object({
    sessionId: z.string().min(1),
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
export type V4ConversationUsageResult = z.infer<typeof v4ConversationUsageResultSchema>;
function validateAttachmentUploadTarget(value: { sessionId?: string; draftId?: string; }, context: z.RefinementCtx): void {
    if (Boolean(value.sessionId) === Boolean(value.draftId)) {
        context.addIssue({ code: "custom", message: "exactly one attachment upload target is required", path: ["draftId"], });
    }
}
export const v4AttachmentPutParamsSchema = z
    .object({
    sessionId: z.string().min(1).optional(),
    draftId: z
        .string()
        .min(1)
        .max(128)
        .regex(/^[A-Za-z0-9_-]+$/)
        .optional(),
    fileName: z.string().min(1),
    mime: z.string().min(1),
    dataBase64: z.string().min(1),
})
    .strict()
    .superRefine(validateAttachmentUploadTarget);
export type V4AttachmentPutParams = z.infer<typeof v4AttachmentPutParamsSchema>;
export const v4AttachmentPutResultSchema = z.object({ ref: z.string().min(1), });
export type V4AttachmentPutResult = z.infer<typeof v4AttachmentPutResultSchema>;
const v4AttachmentUploadIdSchema = z
    .string()
    .min(1)
    .max(128)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/);
const v4AttachmentChecksumSchema = z.string().regex(/^sha256:[0-9a-f]{64}$/);
export const v4AttachmentBeginParamsSchema = z
    .object({
    connectionId: z.string().min(1),
    uploadId: v4AttachmentUploadIdSchema,
    sessionId: z.string().min(1).optional(),
    draftId: z
        .string()
        .min(1)
        .max(128)
        .regex(/^[A-Za-z0-9_-]+$/)
        .optional(),
    fileName: z
        .string()
        .min(1)
        .max(255)
        .refine((fileName) => !fileName.includes("\0") && !fileName.includes("\r") && !fileName.includes("\n"), "file name must not contain NUL, CR or LF"),
    mime: z
        .string()
        .min(3)
        .max(255)
        .regex(/^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*\/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*$/),
    totalBytes: z.number().int().min(0).max(PROTOCOL_V4_LIMITS.attachmentMaxBytes),
    totalChunks: z.number().int().min(0).max(PROTOCOL_V4_LIMITS.attachmentUploadMaxChunks),
    checksum: v4AttachmentChecksumSchema,
})
    .strict()
    .superRefine((value, context) => {
    validateAttachmentUploadTarget(value, context);
    if ((value.totalBytes === 0) !== (value.totalChunks === 0)) {
        context.addIssue({ code: "custom", message: "zero-byte upload must declare zero chunks", path: ["totalChunks"], });
    }
});
export type V4AttachmentBeginParams = z.infer<typeof v4AttachmentBeginParamsSchema>;
export const v4AttachmentBeginResultSchema = z.discriminatedUnion("state", [
    z
        .object({ uploadId: v4AttachmentUploadIdSchema, state: z.literal("staging"), nextChunkIndex: z.number().int().nonnegative(), })
        .strict(),
    z
        .object({
        uploadId: v4AttachmentUploadIdSchema,
        state: z.literal("committed"),
        nextChunkIndex: z.number().int().nonnegative(),
        ref: z.string().min(1),
    })
        .strict(),
]);
export type V4AttachmentBeginResult = z.infer<typeof v4AttachmentBeginResultSchema>;
function decodedBase64ByteLength(value: string): number | null {
    if (value.length === 0)
        return 0;
    if (value.length % 4 !== 0)
        return null;
    const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
    const contentLength = value.length - padding;
    for (let index = 0; index < contentLength; index += 1) {
        const code = value.charCodeAt(index);
        const valid = (code >= 65 && code <= 90) ||
            (code >= 97 && code <= 122) ||
            (code >= 48 && code <= 57) ||
            code === 43 ||
            code === 47;
        if (!valid)
            return null;
    }
    for (let index = contentLength; index < value.length; index += 1) {
        if (value.charCodeAt(index) !== 61)
            return null;
    }
    return (value.length / 4) * 3 - padding;
}
export const v4AttachmentChunkParamsSchema = z
    .object({
    connectionId: z.string().min(1),
    uploadId: v4AttachmentUploadIdSchema,
    sessionId: z.string().min(1).optional(),
    draftId: z
        .string()
        .min(1)
        .max(128)
        .regex(/^[A-Za-z0-9_-]+$/)
        .optional(),
    chunkIndex: z.number().int().nonnegative(),
    dataBase64: z.string(),
})
    .strict()
    .superRefine((value, context) => {
    validateAttachmentUploadTarget(value, context);
    const decodedBytes = decodedBase64ByteLength(value.dataBase64);
    if (decodedBytes === null) {
        context.addIssue({ code: "custom", message: "invalid base64", path: ["dataBase64"] });
        return;
    }
    if (decodedBytes > PROTOCOL_V4_LIMITS.attachmentChunkMaxBytes) {
        context.addIssue({
            code: "too_big",
            maximum: PROTOCOL_V4_LIMITS.attachmentChunkMaxBytes,
            origin: "string",
            inclusive: true,
            message: "attachment chunk exceeds decoded byte limit",
            path: ["dataBase64"],
        });
    }
});
export type V4AttachmentChunkParams = z.infer<typeof v4AttachmentChunkParamsSchema>;
export const v4AttachmentChunkResultSchema = z
    .object({ uploadId: v4AttachmentUploadIdSchema, nextChunkIndex: z.number().int().nonnegative(), })
    .strict();
export type V4AttachmentChunkResult = z.infer<typeof v4AttachmentChunkResultSchema>;
const v4AttachmentTerminalParamsSchema = z
    .object({
    connectionId: z.string().min(1),
    uploadId: v4AttachmentUploadIdSchema,
    sessionId: z.string().min(1).optional(),
    draftId: z
        .string()
        .min(1)
        .max(128)
        .regex(/^[A-Za-z0-9_-]+$/)
        .optional(),
})
    .strict()
    .superRefine(validateAttachmentUploadTarget);
export const v4AttachmentCommitParamsSchema = v4AttachmentTerminalParamsSchema;
export type V4AttachmentCommitParams = z.infer<typeof v4AttachmentCommitParamsSchema>;
export const v4AttachmentCommitResultSchema = v4AttachmentPutResultSchema.strict();
export type V4AttachmentCommitResult = z.infer<typeof v4AttachmentCommitResultSchema>;
export const v4AttachmentAbortParamsSchema = v4AttachmentTerminalParamsSchema;
export type V4AttachmentAbortParams = z.infer<typeof v4AttachmentAbortParamsSchema>;
export const v4AttachmentAbortResultSchema = z.object({}).strict();
export const v4AttachmentReadParamsSchema = z
    .object({
    sessionId: z.string().min(1),
    ref: z.string().min(1),
    target: conversationRowTargetSchema.optional(),
    attachmentIndex: z.number().int().nonnegative().optional(),
    offset: z.number().int().nonnegative(),
    limit: z.number().int().positive().max(PROTOCOL_V4_LIMITS.attachmentChunkMaxBytes),
})
    .strict()
    .superRefine((value, context) => {
    if ((value.target === undefined) === (value.attachmentIndex === undefined))
        return;
    context.addIssue({
        code: "custom",
        message: "target and attachmentIndex must be provided together",
        path: value.target === undefined ? ["target"] : ["attachmentIndex"],
    });
});
export type V4AttachmentReadParams = z.infer<typeof v4AttachmentReadParamsSchema>;
export const v4AttachmentPreviewSourceParamsSchema = z
    .object({
    sessionId: z.string().min(1),
    ref: z.string().min(1),
    target: conversationRowTargetSchema.optional(),
    attachmentIndex: z.number().int().nonnegative().optional(),
    clientMode: z.enum(["desktop-continuous", "web-remote-replayable"]),
})
    .strict()
    .superRefine((value, context) => {
    if ((value.target === undefined) === (value.attachmentIndex === undefined))
        return;
    context.addIssue({
        code: "custom",
        message: "target and attachmentIndex must be provided together",
        path: value.target === undefined ? ["target"] : ["attachmentIndex"],
    });
});
export type V4AttachmentPreviewSourceParams = z.infer<typeof v4AttachmentPreviewSourceParamsSchema>;
export const v4AttachmentPreviewSourceResultSchema = z.union([
    z
        .object({
        kind: z.literal("local_path"),
        path: z.string().min(1),
        mediaType: z.string().refine((value) => value.startsWith("video/"), { message: "local attachment preview only supports video media types", }),
    })
        .strict(),
    z.object({ kind: z.literal("chunked") }).strict(),
]);
export type V4AttachmentPreviewSourceResult = z.infer<typeof v4AttachmentPreviewSourceResultSchema>;
export const v4AttachmentReadResultSchema = z
    .object({
    dataBase64: z.string(),
    mediaType: z
        .string()
        .refine((value) => value.startsWith("image/") ||
        value.startsWith("video/") ||
        value.split(";", 1)[0]?.trim().toLowerCase() === "application/pdf", "attachment preview only supports image/video/pdf media types"),
    totalBytes: z.number().int().nonnegative().max(PROTOCOL_V4_LIMITS.attachmentPreviewMaxBytes),
    nextOffset: z.number().int().positive().nullable(),
})
    .strict()
    .superRefine((value, context) => {
    if (value.mediaType.startsWith("image/") &&
        value.totalBytes > PROTOCOL_V4_LIMITS.attachmentMaxBytes) {
        context.addIssue({
            code: "too_big",
            maximum: PROTOCOL_V4_LIMITS.attachmentMaxBytes,
            origin: "number",
            inclusive: true,
            message: "image preview exceeds total byte limit",
            path: ["totalBytes"],
        });
    }
    const decodedBytes = decodedBase64ByteLength(value.dataBase64);
    if (decodedBytes === null) {
        context.addIssue({ code: "custom", message: "invalid base64", path: ["dataBase64"] });
        return;
    }
    if (decodedBytes > PROTOCOL_V4_LIMITS.attachmentChunkMaxBytes) {
        context.addIssue({
            code: "too_big",
            maximum: PROTOCOL_V4_LIMITS.attachmentChunkMaxBytes,
            origin: "string",
            inclusive: true,
            message: "attachment read chunk exceeds decoded byte limit",
            path: ["dataBase64"],
        });
    }
    if (value.nextOffset !== null && value.nextOffset > value.totalBytes) {
        context.addIssue({ code: "custom", message: "nextOffset exceeds totalBytes", path: ["nextOffset"], });
    }
});
export type V4AttachmentReadResult = z.infer<typeof v4AttachmentReadResultSchema>;
export const v4ConversationAttachmentReadParamsSchema = z
    .object({
    sessionId: z.string().min(1),
    ref: z.string().min(1),
    target: conversationRowTargetSchema,
    attachmentIndex: z.number().int().nonnegative(),
    offset: z.number().int().nonnegative(),
    limit: z.number().int().positive().max(PROTOCOL_V4_LIMITS.attachmentChunkMaxBytes),
})
    .strict();
export type V4ConversationAttachmentReadParams = z.infer<typeof v4ConversationAttachmentReadParamsSchema>;
export const v4ConversationAttachmentReadResultSchema = z
    .object({
    dataBase64: z.string(),
    mediaType: z.string().min(1),
    totalBytes: z.number().int().nonnegative().max(PROTOCOL_V4_LIMITS.attachmentPreviewMaxBytes),
    nextOffset: z.number().int().positive().nullable(),
})
    .strict()
    .superRefine((value, context) => {
    const decodedBytes = decodedBase64ByteLength(value.dataBase64);
    if (decodedBytes === null) {
        context.addIssue({ code: "custom", message: "invalid base64", path: ["dataBase64"] });
        return;
    }
    if (decodedBytes > PROTOCOL_V4_LIMITS.attachmentChunkMaxBytes) {
        context.addIssue({
            code: "too_big",
            maximum: PROTOCOL_V4_LIMITS.attachmentChunkMaxBytes,
            origin: "string",
            inclusive: true,
            message: "attachment read chunk exceeds decoded byte limit",
            path: ["dataBase64"],
        });
    }
    if (value.nextOffset !== null && value.nextOffset > value.totalBytes) {
        context.addIssue({ code: "custom", message: "nextOffset exceeds totalBytes", path: ["nextOffset"], });
    }
});
export type V4ConversationAttachmentReadResult = z.infer<typeof v4ConversationAttachmentReadResultSchema>;
export const v4ConversationAttachmentStatParamsSchema = z
    .object({ sessionId: z.string().min(1), ref: z.string().min(1), target: conversationRowTargetSchema, attachmentIndex: z.number().int().nonnegative(), })
    .strict();
export type V4ConversationAttachmentStatParams = z.infer<typeof v4ConversationAttachmentStatParamsSchema>;
export const v4ConversationAttachmentStatResultSchema = z
    .object({
    mediaType: z.string().min(1),
    totalBytes: z.number().int().nonnegative().max(PROTOCOL_V4_LIMITS.attachmentStatMaxBytes),
    mtimeMs: z.number().finite().optional(),
})
    .strict();
export type V4ConversationAttachmentStatResult = z.infer<typeof v4ConversationAttachmentStatResultSchema>;
export function conversationTopic(sessionId: string): string {
    return `conversation/${sessionId}`;
}
export function parseConversationTopic(topic: string): string | null {
    if (!topic.startsWith("conversation/"))
        return null;
    const sessionId = topic.slice("conversation/".length);
    return sessionId.length > 0 ? sessionId : null;
}
