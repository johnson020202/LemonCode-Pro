import { z } from "zod";
import { workflowNodeActivitySchema, workflowNodePhaseSchema, workflowNodeQueueSchema } from "./workflow-activity.js";
export const WORKFLOW_RUN_STOP_REASONS = [ "user", "model", "provider", "interrupted", "superseded", ] as const;
export const WORKFLOW_RUN_OBSERVATION_STATUSES = [ "pending", "running", "completed", "errored", "stopped", ] as const;
const usageSchema = z
    .object({ spentTokens: z.number(), nodesObserved: z.number(), nodesRunning: z.number(), nodesCompleted: z.number(), nodesFailed: z.number(), })
    .strict();
const actorSchema = z
    .object({ siteId: z.string(), ordinal: z.number(), name: z.string().optional(), })
    .strict();
const workflowRunPhaseViewSchema = z
    .object({
    name: z.string().min(1).max(128),
    state: z.enum(["done", "current", "ahead", "unfinished"]),
    rounds: z.number().int().nonnegative(),
    nodesSettled: z.number().int().nonnegative(),
    nodesRunning: z.number().int().nonnegative(),
    enteredAt: z.number().optional(),
    exitedAt: z.number().optional(),
})
    .strict();
const workflowRunLastToolSchema = z
    .object({ name: z.string().min(1).max(64), target: z.string().max(120).optional(), at: z.number().optional(), })
    .strict();
const workflowRunSubagentViewSchema = z
    .object({
    siteId: z.string().min(1),
    ordinal: z.number().int().nonnegative(),
    name: z.string().max(128).optional(),
    state: z.enum(["idle", "executing", "waiting", "parked", "done", "failed", "unfinished"]),
    phaseName: z.string().max(128).optional(),
    instructionsHead: z.string().max(240).optional(),
    startedAt: z.number().optional(),
    turn: z.number().int().nonnegative().optional(),
    toolCalls: z.number().int().nonnegative().optional(),
    lastTool: workflowRunLastToolSchema.optional(),
    activity: workflowNodeActivitySchema.optional(),
    askPhase: workflowNodePhaseSchema.optional(),
    queue: workflowNodeQueueSchema.optional(),
    lastDeliveredAt: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
    retryAttempt: z.number().int().positive().optional(),
    nextRetryAt: z.number().int().nonnegative().optional(),
    waitReason: z.string().min(1).max(64).optional(),
    waitCause: z.enum(["slot", "backoff"]).optional(),
    retryAfterMs: z.number().nonnegative().optional(),
    waitSince: z.number().optional(),
    parkedOn: z.string().optional(),
    stepsSettled: z.number().int().nonnegative(),
    stepsFailed: z.number().int().nonnegative(),
    tokens: z.number().int().nonnegative(),
    lastProgressAt: z.number().optional(),
})
    .strict();
const workflowRunHealthSchema = z
    .object({
    lastProgressAt: z.number().optional(),
    stalledSince: z.number().optional(),
    concurrency: z
        .object({
        effective: z.number().int().nonnegative(),
        cap: z.number().int().positive(),
        reason: z.string().max(240).optional(),
        since: z.number().optional(),
    })
        .strict()
        .optional(),
    consecutiveFailures: z.number().int().nonnegative(),
    cachedSteps: z.number().int().nonnegative(),
    leftoverRunning: z.number().int().positive().optional(),
    pendingQuestionsKnown: z.boolean(),
})
    .strict();
const diagnosticSchema = z
    .object({
    line: z.number().int().nonnegative(),
    column: z.number().int().nonnegative(),
    code: z.number().int().nonnegative(),
    message: z.string().min(1).max(2048),
})
    .strict();
const workflowRunSummaryRowSchema = z
    .object({
    runId: z.string().min(1),
    label: z.string(),
    labelSource: z.enum(["name", "script"]),
    status: z.enum(WORKFLOW_RUN_OBSERVATION_STATUSES),
    stopReason: z.enum(WORKFLOW_RUN_STOP_REASONS).optional(),
    resumedFrom: z.string().min(1).optional(),
    supersededBy: z.string().min(1).optional(),
    ownedByThisSession: z.boolean(),
    possiblyInterrupted: z.boolean().optional(),
    createdAt: z.number(),
    updatedAt: z.number(),
    spentTokens: z.number(),
})
    .strict();
export const toolCallGetWorkflowRunDisplaySchema = z
    .object({
    kind: z.literal("get_workflow_run"),
    runId: z.string().min(1),
    label: z.string(),
    status: z.enum(WORKFLOW_RUN_OBSERVATION_STATUSES),
    stopReason: z.enum(WORKFLOW_RUN_STOP_REASONS).optional(),
    possiblyInterrupted: z.boolean().optional(),
    summary: z.string().max(400).optional(),
    generatedAt: z.number().optional(),
    usage: usageSchema,
    phases: z.array(workflowRunPhaseViewSchema).max(32).optional(),
    subagents: z.array(workflowRunSubagentViewSchema).max(64).optional(),
    health: workflowRunHealthSchema.optional(),
    actors: z.array(actorSchema).max(32),
    logTail: z
        .array(z
        .object({ sequence: z.number(), message: z.string().max(1024), at: z.number().optional(), })
        .strict())
        .max(40),
    result: z.string().max(4000).optional(),
    error: z
        .object({ code: z.string(), message: z.string(), })
        .strict()
        .optional(),
    truncated: z.boolean().optional(),
})
    .strict();
export type ToolCallGetWorkflowRunDisplay = z.infer<typeof toolCallGetWorkflowRunDisplaySchema>;
export const toolCallListWorkflowRunsDisplaySchema = z
    .object({ kind: z.literal("list_workflow_runs"), runs: z.array(workflowRunSummaryRowSchema).max(50), truncated: z.boolean().optional(), })
    .strict();
export type ToolCallListWorkflowRunsDisplay = z.infer<typeof toolCallListWorkflowRunsDisplaySchema>;
export const toolCallEvalWorkflowSnippetDisplaySchema = z
    .object({
    kind: z.literal("eval_workflow_snippet"),
    ok: z.boolean(),
    diagnostics: z.array(diagnosticSchema).max(100),
    logs: z.array(z.string().max(1024)).max(40),
    response: z.string().max(4000),
    durationMs: z.number().int().nonnegative(),
    truncated: z.boolean().optional(),
})
    .strict();
export type ToolCallEvalWorkflowSnippetDisplay = z.infer<typeof toolCallEvalWorkflowSnippetDisplaySchema>;
export const toolCallSavedWorkflowListDisplaySchema = z
    .object({
    kind: z.literal("saved_workflow_list"),
    workflows: z
        .array(z
        .object({
        name: z.string().min(1),
        description: z.string().max(2048).optional(),
        whenToUse: z.string().max(2048).optional(),
        scope: z.string(),
        path: z.string().min(1),
        argNames: z.array(z.string()).max(32),
    })
        .strict())
        .max(50),
    invalid: z
        .array(z
        .object({ path: z.string().min(1), reason: z.string().max(1024).optional(), })
        .strict())
        .optional(),
    truncated: z.boolean().optional(),
})
    .strict();
export type ToolCallSavedWorkflowListDisplay = z.infer<typeof toolCallSavedWorkflowListDisplaySchema>;
export const toolCallListModelsDisplaySchema = z
    .object({
    kind: z.literal("list_models"),
    current: z.string().optional(),
    models: z
        .array(z
        .object({
        id: z.string().min(1),
        providerId: z.string().min(1),
        modelId: z.string().min(1),
        providerLabel: z.string().max(2048).optional(),
        reasoningLevels: z.array(z.string()),
        defaultReasoningLevel: z.string().optional(),
        contextWindow: z.number().optional(),
        disabledReason: z.string().max(2048).optional(),
    })
        .strict())
        .max(100),
    truncated: z.boolean().optional(),
})
    .strict();
export type ToolCallListModelsDisplay = z.infer<typeof toolCallListModelsDisplaySchema>;
export const toolCallResumeWorkflowRunDisplaySchema = z
    .object({ kind: z.literal("resume_workflow_run"), runId: z.string().min(1), })
    .strict();
export type ToolCallResumeWorkflowRunDisplay = z.infer<typeof toolCallResumeWorkflowRunDisplaySchema>;
