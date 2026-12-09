import { z } from "zod";
import { executionOutputPreviewSchema } from "../execution-output-preview.js";
import { timestampSchema } from "./core.js";
import { backgroundResultOriginMetaSchema, workflowLaunchMetaSchema } from "./workflow-row-meta.js";
const rowBaseFields = {
    rowId: z.number(),
    turnId: z.string(),
    entityId: z.string().min(1).optional(),
    productTurnId: z.string().min(1).optional(),
    visibility: z.literal("visible").optional(),
    createdAt: timestampSchema,
    createdAtSeq: z.number(),
    actions: z
        .object({
        canFork: z.literal(true).optional(),
        canEdit: z.literal(true).optional(),
        canRetry: z.literal(true).optional(),
        canRewindFiles: z.literal(true).optional(),
        editDisposition: z.enum(["rewind", "fork"]).optional(),
    })
        .optional(),
} as const;
export const rowActionsSchema = rowBaseFields.actions;
export type RowActions = NonNullable<z.infer<typeof rowActionsSchema>>;
export { backgroundResultOriginMetaSchema, workflowLaunchMetaSchema, workflowNotificationMetaSchema, workflowSettingsAmendMetaSchema, type BackgroundResultOriginMeta, type WorkflowLaunchMeta, type WorkflowNotificationMeta, type WorkflowSettingsAmendMeta } from "./workflow-row-meta.js";
export const turnWorkSegmentSchema = z.object({
    segmentId: z.string().min(1),
    triggerEntityId: z.string().min(1).optional(),
    startedAt: timestampSchema,
    endedAt: timestampSchema.optional(),
    activeMs: z.number().nonnegative().optional(),
});
export type TurnWorkSegment = z.infer<typeof turnWorkSegmentSchema>;
export const turnHeaderRowSchema = z.object({
    ...rowBaseFields,
    kind: z.literal("turnHeader"),
    origin: z.enum([ "userInput", "backgroundResult", "goalContinuation", "editRerun", "workflowLaunch", ]),
    executionKind: z.enum(["agent", "controlOnly"]).optional(),
    sourceCommandId: z.string().optional(),
    historyRoundCount: z.number().int().nonnegative().optional(),
    state: z.enum(["running", "completedSuccess", "completedInterrupted", "failed"]),
    startedAt: timestampSchema,
    endedAt: timestampSchema.optional(),
    activeMs: z.number().optional(),
    workSegments: z.array(turnWorkSegmentSchema).optional(),
    originMeta: backgroundResultOriginMetaSchema.optional(),
    workflowLaunch: workflowLaunchMetaSchema.optional(),
    fileChanges: z
        .object({ additions: z.number(), deletions: z.number(), files: z.number(), state: z.enum(["active", "reverted"]).optional(), })
        .optional(),
});
export type TurnHeaderRow = z.infer<typeof turnHeaderRowSchema>;
export const userInputRowSchema = z.object({
    ...rowBaseFields,
    kind: z.literal("userInput"),
    text: z.string(),
    epilogueStart: z.number().int().nonnegative().optional(),
    origin: z.enum([ "realUser", "backgroundResult", "goalContinuation", "mailbox", "synthetic", "workflowLaunch", ]),
    originMeta: z
        .object({
        backgroundSource: z.enum(["bash", "subagent", "workflow"]).optional(),
        workId: z.string().optional(),
        senderSessionId: z.string().optional(),
        senderLabel: z.string().optional(),
    })
        .optional(),
    workflowLaunch: workflowLaunchMetaSchema.optional(),
    guided: z.literal(true).optional(),
    sourceCommandId: z.string().optional(),
    rootSourceCommandId: z.string().optional(),
    clientId: z.string().optional(),
    attachments: z
        .array(z.object({ ref: z.string(), fileName: z.string(), mime: z.string(), bytes: z.number(), previewRef: z.string().optional(), }))
        .optional(),
});
export type UserInputRow = z.infer<typeof userInputRowSchema>;
export const assistantTextRowSchema = z.object({
    ...rowBaseFields,
    kind: z.literal("assistantText"),
    assistantResponseId: z.string().min(1).optional(),
    text: z.string(),
    state: z.enum(["streaming", "complete", "interrupted", "failed"]),
    model: z.string().optional(),
    feedback: z.enum(["like", "dislike"]).optional(),
});
export type AssistantTextRow = z.infer<typeof assistantTextRowSchema>;
export const reasoningRowSchema = z.object({
    ...rowBaseFields,
    kind: z.literal("reasoning"),
    assistantResponseId: z.string().min(1).optional(),
    text: z.string(),
    state: z.enum(["streaming", "complete", "interrupted"]),
    durationMs: z.number().optional(),
});
export type ReasoningRow = z.infer<typeof reasoningRowSchema>;
import { toolCallDisplaySchema, toolOutputSchema, toolProgressSchema } from "./toolDisplay.js";
export const cuaAppIdentitySchema = z
    .object({ pid: z.number().int().positive(), name: z.string().trim().min(1).max(256), bundleId: z.string().trim().min(1).max(512).optional(), })
    .strict();
export type CuaAppIdentity = z.infer<typeof cuaAppIdentitySchema>;
export const toolCallRowSchema = z.object({
    ...rowBaseFields,
    kind: z.literal("toolCall"),
    assistantResponseId: z.string().min(1).optional(),
    toolCallId: z.string(),
    toolName: z.string(),
    status: z.enum(["inputStreaming", "pendingApproval", "running", "success", "error", "cancelled"]),
    inputText: z.string(),
    input: z.unknown().optional(),
    cuaApp: cuaAppIdentitySchema.optional(),
    output: toolOutputSchema.optional(),
    display: toolCallDisplaySchema.optional(),
    error: z.object({ code: z.string(), message: z.string() }).optional(),
    progress: toolProgressSchema.optional(),
    outputPreview: executionOutputPreviewSchema.optional(),
    approvalInteractionId: z.string().optional(),
    backgrounded: z.literal(true).optional(),
    workId: z.string().optional(),
    startedAt: timestampSchema.optional(),
    endedAt: timestampSchema.optional(),
});
export type ToolCallRow = z.infer<typeof toolCallRowSchema>;
export const conversationArtifactTypeSchema = z.enum([ "pdf", "pptx", "docx", "xlsx", "image", "html", "md", "text", ]);
export type ConversationArtifactType = z.infer<typeof conversationArtifactTypeSchema>;
export const artifactRowSchema = z.object({
    ...rowBaseFields,
    kind: z.literal("artifact"),
    artifactVersionId: z.string().trim().min(1),
    logicalArtifactKey: z.string().trim().min(1),
    displayName: z.string().trim().min(1),
    artifactType: conversationArtifactTypeSchema,
    mimeType: z.string().trim().min(1),
    sizeBytes: z.number().int().nonnegative(),
    sha256: z.string().regex(/^[0-9a-f]{64}$/u),
    ref: z.string().trim().min(1),
    state: z.literal("current"),
});
export type ArtifactRow = z.infer<typeof artifactRowSchema>;
export const subagentRowSchema = z.object({
    ...rowBaseFields,
    kind: z.literal("subagent"),
    parentToolCallId: z.string().optional(),
    subagentType: z.string(),
    status: z.enum(["running", "success", "failed", "cancelled"]),
    summaryText: z.string(),
    childSessionId: z.string().optional(),
    backgrounded: z.literal(true).optional(),
    workId: z.string().optional(),
    startedAt: timestampSchema.optional(),
    endedAt: timestampSchema.optional(),
});
export type SubagentRow = z.infer<typeof subagentRowSchema>;
export const hookExecutionDescriptorSchema = z
    .object({
    clientVisible: z.literal(true),
    sourceKind: z.enum(["user", "plugin", "project", "internal"]),
    sourcePath: z.string().optional(),
    pluginId: z.string().optional(),
    pluginName: z.string().optional(),
    statusMessage: z.string().optional(),
    executionType: z.enum(["process", "command"]),
    executionMode: z.enum(["foreground", "background"]),
    commandDisplay: z.string(),
    timeoutMs: z.number().int().positive(),
})
    .strict();
export type HookExecutionDescriptor = z.infer<typeof hookExecutionDescriptorSchema>;
export const hookExecutionProjectionSchema = z
    .object({
    hookRunId: z.string().min(1),
    hookIndex: z.number().int().nonnegative(),
    didExecute: z.boolean(),
    state: z.enum(["running", "completed", "failed"]),
    outcome: z.enum(["success", "blocked", "failed", "cancelled", "timed_out"]).optional(),
    blockReason: z.string().trim().min(1).optional(),
    startedAt: timestampSchema,
    endedAt: timestampSchema.optional(),
    durationMs: z.number().nonnegative().optional(),
    displayName: z.string().trim().min(1),
    sourceKind: z.enum(["user", "plugin", "project"]),
    pluginName: z.string().optional(),
    toolName: z.string().optional(),
})
    .strict();
export type HookExecutionProjection = z.infer<typeof hookExecutionProjectionSchema>;
export const hookInvocationRowSchema = z.object({
    ...rowBaseFields,
    kind: z.literal("hookInvocation"),
    hookInvocationId: z.string().min(1),
    hookEventName: z.enum([
        "SessionStart",
        "UserPromptSubmit",
        "PreToolUse",
        "PermissionRequest",
        "PostToolUse",
        "PostToolUseFailure",
        "Stop",
    ]),
    hookCount: z.number().int().positive(),
    state: z.enum(["running", "completed", "failed"]),
    startedAt: timestampSchema,
    endedAt: timestampSchema.optional(),
    durationMs: z.number().nonnegative().optional(),
    lane: z.enum(["assistantWork", "toolBefore", "toolAfter"]),
    anchorToolCallId: z.string().optional(),
    executions: z.array(hookExecutionProjectionSchema),
});
export type HookInvocationRow = z.infer<typeof hookInvocationRowSchema>;
export const timelineMarkerPayloadSchema = z.union([
    z.object({
        type: z.literal("compact"),
        origin: z.enum(["manual", "auto"]),
        status: z.enum(["running", "success", "failed", "noop", "cancelled"]),
        tokensBefore: z.number().optional(),
        tokensAfter: z.number().optional(),
        summaryRef: z.string().optional(),
    }),
    z.object({ type: z.literal("forkNotice"), parentSessionId: z.string(), parentRowId: z.number(), }),
    z.object({ type: z.literal("forkCreated"), childSessionId: z.string(), atRowId: z.number(), }),
    z.object({
        type: z.literal("modelChange"),
        fromProvider: z.string(),
        fromModel: z.string(),
        toProvider: z.string(),
        toModel: z.string(),
        toThought: z.string(),
    }),
    z.object({
        type: z.literal("modelChange"),
        fromProvider: z.never().optional(),
        fromModel: z.never().optional(),
        toProvider: z.string(),
        toModel: z.string(),
        toThought: z.string(),
    }),
    z.object({ type: z.literal("goalSet"), objective: z.string(), previousObjective: z.string().optional(), }),
    z.object({
        type: z.literal("goalVerify"),
        iteration: z.number(),
        outcome: z.enum(["running", "pass", "notSatisfied", "failed"]),
        detail: z.string().optional(),
    }),
    z.object({ type: z.literal("retryNotice"), attempt: z.number(), reasonCode: z.string(), }),
    z.object({ type: z.literal("checkpointRestored"), checkpointId: z.string(), }),
]);
export type TimelineMarkerPayload = z.infer<typeof timelineMarkerPayloadSchema>;
export const timelineMarkerLaneSchema = z.enum([ "assistantWork", "turnTailBoundary", "lightBoundary", ]);
export type TimelineMarkerLane = z.infer<typeof timelineMarkerLaneSchema>;
export const timelineMarkerRowSchema = z.object({
    ...rowBaseFields,
    kind: z.literal("timelineMarker"),
    sourceCommandId: z.string().optional(),
    lane: timelineMarkerLaneSchema.optional(),
    marker: timelineMarkerPayloadSchema,
});
export type TimelineMarkerRow = z.infer<typeof timelineMarkerRowSchema>;
export const conversationRowSchema = z.discriminatedUnion("kind", [
    turnHeaderRowSchema,
    userInputRowSchema,
    assistantTextRowSchema,
    reasoningRowSchema,
    toolCallRowSchema,
    artifactRowSchema,
    subagentRowSchema,
    hookInvocationRowSchema,
    timelineMarkerRowSchema,
]);
export type ConversationRow = z.infer<typeof conversationRowSchema>;
export type ConversationRowKind = ConversationRow["kind"];
