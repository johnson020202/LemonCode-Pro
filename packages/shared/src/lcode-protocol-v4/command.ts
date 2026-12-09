import { localTtftContextSchema, localTtftClockSchema } from "../localTtft.js";
import { z } from "zod";
import { executionIntentSchema } from "../worktreeExecution.js";
import { createSessionRequestedConfigSchema } from "./create-session-command.js";
import { resolveWorktreeConflictsPayloadSchema } from "./worktree-command.js";
import { conversationRowTargetSchema, timestampSchema } from "./core.js";
import { attachmentRefSchema, workflowImageAttachmentRefSchema } from "./attachment-ref.js";
import { v4ConversationFileRewindPreviewResultSchema } from "./transport.js";
import { modelSelectionSchema } from "../model-selection.js";
import { modelExecutionSchema } from "../model-execution.js";
import { submissionModeSchema } from "./submission.js";
import { amendWorkflowRunSettingsPayloadSchema, amendWorkflowRunSettingsResultSchema } from "./workflow-run-settings-command.js";
import { workspaceHookReviewCommandTargetSchema, workspaceHookReviewDecisionSchema, workspaceHookTrustRevokeTargetSchema, requestWorkspaceHookReviewTargetSchema } from "./workspace-hook-review.js";
import { lcodeBrowserAmbientContextSchema, lcodeProtocolMcpServerSchema } from "../lcode-protocol/index.js";
import { sharedContextRefSchema } from "./shared-context-ref.js";
import { sidebarForkPayloadSchema, sidebarForkResultSchema, selectionSideSessionPayloadSchema } from "./fork.js";
import { setExecutionFailoverTargetPayloadSchema } from "./execution-failover.js";
export type { SharedContextRef } from "./shared-context-ref.js";
export const commandPayloadSchemas = {
    resolveWorktreeConflicts: resolveWorktreeConflictsPayloadSchema,
    createSession: z.object({
        workspaceId: z.string(),
        execution: executionIntentSchema.optional(),
        firstInput: z
            .object({
            text: z.string(),
            attachments: z.array(attachmentRefSchema).optional(),
            modelSelection: modelSelectionSchema.optional(),
            mode: submissionModeSchema.optional(),
            planEnabled: z.boolean().optional(),
        })
            .optional(),
        config: createSessionRequestedConfigSchema.optional(),
        mcpServers: z.array(lcodeProtocolMcpServerSchema).optional(),
        offPeakToolEnabled: z.boolean().optional(),
        dynamicWorkflowEnabled: z.boolean().optional(),
    }),
    createSelectionSideSession: selectionSideSessionPayloadSchema,
    sendText: z
        .object({
        text: z.string(),
        attachments: z.array(attachmentRefSchema).optional(),
        requestedDelivery: z.enum(["startNow", "queue", "guide"]).optional(),
        browserAmbientContext: lcodeBrowserAmbientContextSchema.optional(),
        context_refs: z.array(sharedContextRefSchema).max(1).optional(),
        heldQueueDisposition: z.enum(["clearQueueAndSend", "keepQueueAndSend"]).optional(),
        expectedHeldQueueItemIds: z.array(z.string().min(1)).optional(),
        modelSelection: modelSelectionSchema.optional(),
        mode: submissionModeSchema.optional(),
        planEnabled: z.boolean().optional(),
        modelExecution: modelExecutionSchema.optional(),
        automationId: z.string().min(1).optional(),
        offPeakTaskId: z.string().min(1).optional(),
        offPeakRunType: z.enum(["init", "resume"]).optional(),
        toolDisallowlist: z.array(z.string().min(1)).optional(),
    })
        .superRefine((payload, context) => {
        if (payload.automationId && payload.offPeakTaskId) {
            context.addIssue({ code: z.ZodIssueCode.custom, message: "automationId and offPeakTaskId are mutually exclusive", });
        }
        if (payload.offPeakRunType && !payload.offPeakTaskId) {
            context.addIssue({
                code: z.ZodIssueCode.custom,
                message: "offPeakRunType requires offPeakTaskId",
                path: ["offPeakRunType"],
            });
        }
        if (payload.modelExecution && !payload.modelSelection) {
            context.addIssue({
                code: z.ZodIssueCode.custom,
                message: "modelExecution requires modelSelection",
                path: ["modelExecution"],
            });
        }
    }),
    setExecutionFailoverTarget: setExecutionFailoverTargetPayloadSchema,
    sendGoalCommand: z.object({
        text: z.string(),
        displayText: z.string().optional(),
        modelSelection: modelSelectionSchema.optional(),
        mode: submissionModeSchema.optional(),
        planEnabled: z.boolean().optional(),
        heldQueueDisposition: z.enum(["clearQueueAndSend", "keepQueueAndSend"]).optional(),
        expectedHeldQueueItemIds: z.array(z.string().min(1)).optional(),
    }),
    stop: z.object({ expectedForegroundExecutionId: z.string().min(1).optional(), }),
    compact: z.object({}),
    forkAssistant: z.object({ target: conversationRowTargetSchema }),
    forkSession: sidebarForkPayloadSchema,
    applyFileRewind: z.object({ target: conversationRowTargetSchema }),
    editUserQuery: z.object({
        target: conversationRowTargetSchema,
        newText: z.string(),
        attachments: z.array(attachmentRefSchema).optional(),
        modelSelection: modelSelectionSchema.optional(),
        workspaceMode: z.enum(["preserve", "rewind"]).optional(),
    }),
    retryTurn: z.object({ target: conversationRowTargetSchema }),
    setAssistantFeedback: z.object({ target: conversationRowTargetSchema, feedback: z.enum(["like", "dislike"]).nullable(), }),
    sendQueuedNow: z.object({ queueItemId: z.string() }),
    editQueueItem: z.object({ queueItemId: z.string(), newText: z.string() }),
    reorderQueueItem: z.object({ queueItemId: z.string(), beforeQueueItemId: z.string().nullable(), }),
    deleteQueueItem: z.object({ queueItemId: z.string() }),
    setAutoDrain: z.object({ autoDrain: z.boolean() }),
    resolveInteraction: z.object({
        interactionId: z.string(),
        answer: z.object({
            optionId: z.string().optional(),
            freeText: z.string().optional(),
            action: z.enum(["accept", "decline", "cancel"]).optional(),
            content: z.record(z.string(), z.unknown()).optional(),
        }),
    }),
    respondWorkspaceHookReview: workspaceHookReviewCommandTargetSchema.extend({ decision: workspaceHookReviewDecisionSchema, }),
    toggleWorkspaceHookReviewItem: workspaceHookReviewCommandTargetSchema.extend({ reviewItemId: z.string().trim().min(1), enabled: z.boolean(), }),
    revokeWorkspaceHookTrust: z.union([
        workspaceHookReviewCommandTargetSchema.extend({ reviewItemIds: z.array(z.string().trim().min(1)).min(1), }),
        workspaceHookTrustRevokeTargetSchema,
    ]),
    requestWorkspaceHookReview: requestWorkspaceHookReviewTargetSchema,
    snoozeInteractionAutoResolution: z.object({ interactionId: z.string(), }),
    switchModelConfig: z.object({ provider: z.string(), model: z.string(), thought: z.string(), }),
    switchCollaborationMode: z.object({ mode: z.enum(["build", "edit", "plan", "yolo"]), }),
    setFollowupMode: z.object({ mode: z.enum(["queue", "guide"]) }),
    pauseGoal: z.object({}),
    resumeGoal: z.object({}),
    cancelBackgroundWork: z.object({ workId: z.string() }),
    resumeWorkflowRun: z.object({ workId: z.string(), name: z.string().optional() }),
    controlWorkflowAsk: z
        .object({
        runId: z.string().min(1),
        siteId: z.string().min(1),
        ordinal: z.number().int().positive(),
        attempt: z.number().int().positive(),
        action: z.enum(["stop", "retry"]),
        supplement: z.string().trim().min(1).max(32768).optional(),
        attachments: z.array(workflowImageAttachmentRefSchema).max(8).optional(),
    })
        .strict(),
    reviseWorkflowAsk: z
        .object({
        runId: z.string().min(1),
        siteId: z.string().min(1),
        ordinal: z.number().int().positive(),
        supplement: z.string().trim().min(1).max(32768).optional(),
        attachments: z.array(workflowImageAttachmentRefSchema).max(8).optional(),
    })
        .strict(),
    startSavedWorkflow: z.object({ name: z.string().min(1), scope: z.enum(["project", "global"]).optional(), args: z.record(z.string(), z.unknown()).optional(), }),
    amendWorkflowRunSettings: amendWorkflowRunSettingsPayloadSchema,
    renameSession: z.object({ title: z.string() }),
    deleteSession: z.object({}),
    discardSharedContext: z.object({ contextId: z.string().trim().min(1) }).strict(),
} as const;
export type CommandType = keyof typeof commandPayloadSchemas;
export type CommandPayloadMap = {
    [T in CommandType]: T extends "sendText" ? z.infer<(typeof commandPayloadSchemas)[T]> & import("../lcode-task-types-core.js").LCodeBackgroundTurnAttribution : z.infer<(typeof commandPayloadSchemas)[T]>;
};
export const commandTypeSchema = z.enum(Object.keys(commandPayloadSchemas) as [
    CommandType,
    ...CommandType[]
]);
export const savedWorkflowStartRejectionReasonSchema = z.enum([ "invalid_name", "not_found", "invalid_args", "compile_failed", "session_busy", "start_failed", ]);
export type SavedWorkflowStartRejectionReason = z.infer<typeof savedWorkflowStartRejectionReasonSchema>;
export const SAVED_WORKFLOW_START_REJECTED_FAULT_PREFIX = "fault.command.savedWorkflowStartRejected." as const;
export const WORKFLOW_RUN_RESUME_REJECTED_FAULT_PREFIX = "fault.command.workflowRunResumeRejected." as const;
export const WORKFLOW_ASK_CONTROL_REJECTED_FAULT_PREFIX = "fault.command.workflowAskControlRejected." as const;
export const WORKFLOW_ASK_REVISION_REJECTED_FAULT_PREFIX = "fault.command.workflowAskRevisionRejected." as const;
export const BACKGROUND_WORK_CANCEL_REJECTED_FAULT_PREFIX = "fault.command.backgroundWorkCancelRejected." as const;
export const COMMANDS_REQUIRING_BASE_REVISION: ReadonlySet<CommandType> = new Set([
    "applyFileRewind",
    "forkAssistant",
    "forkSession",
    "editUserQuery",
    "retryTurn",
    "setAssistantFeedback",
    "sendQueuedNow",
    "editQueueItem",
    "reorderQueueItem",
    "deleteQueueItem",
    "setAutoDrain",
    "switchModelConfig",
    "switchCollaborationMode",
    "setFollowupMode",
    "pauseGoal",
    "resumeGoal",
]);
export const ROW_TARGETING_COMMANDS: ReadonlySet<CommandType> = new Set([ "applyFileRewind", "forkAssistant", "editUserQuery", "retryTurn", "setAssistantFeedback", ]);
export const commandEnvelopeSchema = z.object({
    ttft: localTtftContextSchema.optional(),
    commandId: z.string(),
    clientId: z.string(),
    sessionId: z.string().nullable(),
    baseRevision: z.number().optional(),
    baseLogEpoch: z.string().trim().min(1).optional(),
    type: commandTypeSchema,
    payload: z.unknown(),
    issuedAt: timestampSchema,
});
export type CommandEnvelope = z.infer<typeof commandEnvelopeSchema>;
export function parseCommandEnvelope(value: unknown): { ok: true; envelope: CommandEnvelope; } | { ok: false; error: z.ZodError; } {
    const envelope = commandEnvelopeSchema.safeParse(value);
    if (!envelope.success)
        return { ok: false, error: envelope.error };
    const payload = commandPayloadSchemas[envelope.data.type].safeParse(envelope.data.payload);
    if (!payload.success)
        return { ok: false, error: payload.error };
    if ((COMMANDS_REQUIRING_BASE_REVISION.has(envelope.data.type) &&
        envelope.data.baseRevision === undefined) ||
        (ROW_TARGETING_COMMANDS.has(envelope.data.type) && envelope.data.baseLogEpoch === undefined)) {
        return {
            ok: false,
            error: new z.ZodError([
                {
                    code: "custom",
                    path: [envelope.data.baseRevision === undefined ? "baseRevision" : "baseLogEpoch"],
                    message: "CAS commands require baseRevision and baseLogEpoch",
                },
            ]),
        };
    }
    return { ok: true, envelope: { ...envelope.data, payload: payload.data }, };
}
export const commandResultSchema = z.discriminatedUnion("type", [
    sidebarForkResultSchema,
    z.object({ type: z.literal("resolveWorktreeConflicts"), operationId: z.string(), sessionId: z.string(), }),
    z.object({
        type: z.enum(["createSession", "createSelectionSideSession", "forkAssistant"]),
        sessionId: z.string(),
        input: z
            .object({ delivery: z.enum(["startNow", "queue", "guide"]), inputId: z.string(), messageId: z.string().optional(), })
            .optional(),
    }),
    z.object({
        type: z.literal("resolveInteraction"),
        resolvedBy: z.object({ clientId: z.string(), optionId: z.string().optional(), }),
    }),
    z.object({
        type: z.literal("applyFileRewind"),
        applied: z.boolean(),
        preview: v4ConversationFileRewindPreviewResultSchema,
        response: z.string(),
    }),
    z.object({
        type: z.literal("editUserQuery"),
        disposition: z.enum(["rewind", "fork", "blocked"]),
        sessionId: z.string().min(1),
        reasonCode: z.string().min(1).optional(),
        preview: v4ConversationFileRewindPreviewResultSchema.optional(),
    }),
    z.object({ type: z.literal("startSavedWorkflow"), runId: z.string().min(1), toolCallId: z.string().min(1), }),
    amendWorkflowRunSettingsResultSchema,
    z.object({ type: z.literal("reviseWorkflowAsk"), runId: z.string().min(1), invalidatedSites: z.array(z.string().min(1)), }),
    z.object({
        type: z.literal("inputAccepted"),
        delivery: z.enum(["startNow", "queue", "guide"]),
        inputId: z.string(),
        messageId: z.string().optional(),
    }),
    z.object({ type: z.literal("inputDisposition"), delivery: z.enum(["startNow", "queue", "guide"]), }),
]);
export type CommandResult = z.infer<typeof commandResultSchema>;
export const commandAckSchema = z.object({
    memoryEnabled: z.boolean().optional(),
    ttftExcluded: z.literal("capacity").optional(),
    commandId: z.string(),
    status: z.enum(["accepted", "rejected", "stale", "duplicate", "noop", "failed"]),
    reasonCode: z.string().optional(),
    message: z.string().optional(),
    revisionAtDecision: z.number(),
    result: commandResultSchema.optional(),
});
export type CommandAck = z.infer<typeof commandAckSchema>;
export const commandKeySchema = z
    .object({ sessionId: z.string().nullable(), commandId: z.string().min(1), })
    .strict();
export type CommandKey = z.infer<typeof commandKeySchema>;
export const commandsQueryParamsSchema = z
    .object({ commands: z.array(commandKeySchema).min(1).max(64), clock: z.literal(true).optional(), })
    .strict()
    .refine((params) => !params.clock || params.commands.every((key) => key.sessionId === null), "clock probes cannot query session commands");
export type CommandsQueryParams = z.infer<typeof commandsQueryParamsSchema>;
export const commandQueryItemSchema = z
    .object({ key: commandKeySchema, result: z.union([commandAckSchema, z.literal("unknown")]), })
    .strict();
export type CommandQueryItem = z.infer<typeof commandQueryItemSchema>;
export const commandsQueryResultSchema = z
    .object({ results: z.array(commandQueryItemSchema).min(1).max(64), clock: localTtftClockSchema.optional(), })
    .strict();
export type CommandsQueryResult = z.infer<typeof commandsQueryResultSchema>;
