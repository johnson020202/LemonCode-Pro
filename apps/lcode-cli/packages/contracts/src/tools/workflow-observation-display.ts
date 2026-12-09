import { z } from "zod";
import { WorkflowNodeActivitySchema, WorkflowNodePhaseSchema, WorkflowNodeQueueSchema } from "./workflow-activity.js";
import { CREATE_WORKFLOW_DISPLAY_MAX_DIAGNOSTICS, createWorkflowToolResultDisplayDiagnosticSchema } from "./create-workflow.js";
import { GET_WORKFLOW_RUN_ROSTER_LIMITS, GET_WORKFLOW_RUN_SUMMARY_MAX_CHARS, GetWorkflowRunActorSchema, GetWorkflowRunHealthSchema, GetWorkflowRunPhaseSchema, GetWorkflowRunSubagentLastToolSchema, GetWorkflowRunUsageSchema } from "./get-workflow-run.js";
import { ListWorkflowRunsRunSchema, WORKFLOW_RUN_LIFECYCLE_STATUSES, WORKFLOW_RUN_STOP_REASONS } from "./list-workflow-runs.js";
export const WORKFLOW_OBSERVATION_DISPLAY_MAX_LOG_ENTRIES = 40;
export const WORKFLOW_OBSERVATION_DISPLAY_MAX_LOG_CHARS = 1024;
export const WORKFLOW_OBSERVATION_DISPLAY_MAX_ACTORS = 32;
export const WORKFLOW_OBSERVATION_DISPLAY_MAX_RESULT_CHARS = 4000;
export const WORKFLOW_OBSERVATION_DISPLAY_MAX_META_CHARS = 2048;
export const WORKFLOW_OBSERVATION_DISPLAY_MAX_RUNS = 50;
export const WORKFLOW_OBSERVATION_DISPLAY_MAX_ARGS = 32;
export const WORKFLOW_OBSERVATION_DISPLAY_MAX_MODELS = 100;
export const WORKFLOW_OBSERVATION_DISPLAY_MAX_PHASES = GET_WORKFLOW_RUN_ROSTER_LIMITS.maxPhases;
export const WORKFLOW_OBSERVATION_DISPLAY_MAX_SUBAGENTS = GET_WORKFLOW_RUN_ROSTER_LIMITS.maxSubagents;
export const getWorkflowRunToolResultDisplaySubagentSchema = z
    .object({
    siteId: z.string().min(1),
    ordinal: z.number().int().nonnegative(),
    name: z.string().max(GET_WORKFLOW_RUN_ROSTER_LIMITS.maxActorNameLength).optional(),
    state: z.enum(["idle", "executing", "waiting", "parked", "done", "failed", "unfinished"]),
    phaseName: z.string().max(GET_WORKFLOW_RUN_ROSTER_LIMITS.maxPhaseNameLength).optional(),
    instructionsHead: z
        .string()
        .max(GET_WORKFLOW_RUN_ROSTER_LIMITS.maxInstructionsHeadLength)
        .optional(),
    startedAt: z.number().optional(),
    turn: z.number().int().nonnegative().optional(),
    toolCalls: z.number().int().nonnegative().optional(),
    lastTool: GetWorkflowRunSubagentLastToolSchema.optional(),
    activity: WorkflowNodeActivitySchema.optional(),
    askPhase: WorkflowNodePhaseSchema.optional(),
    queue: WorkflowNodeQueueSchema.optional(),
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
export const getWorkflowRunToolResultDisplayLogEntrySchema = z
    .object({ sequence: z.number(), message: z.string().max(WORKFLOW_OBSERVATION_DISPLAY_MAX_LOG_CHARS), at: z.number().optional(), })
    .strict();
export const getWorkflowRunToolResultDisplayErrorSchema = z
    .object({ code: z.string(), message: z.string(), })
    .strict();
export const getWorkflowRunToolResultDisplayPayloadSchema = z
    .object({
    kind: z.literal("get_workflow_run"),
    runId: z.string().min(1),
    label: z.string(),
    status: z.enum(WORKFLOW_RUN_LIFECYCLE_STATUSES),
    stopReason: z.enum(WORKFLOW_RUN_STOP_REASONS).optional(),
    possiblyInterrupted: z.boolean().optional(),
    summary: z.string().max(GET_WORKFLOW_RUN_SUMMARY_MAX_CHARS).optional(),
    generatedAt: z.number().optional(),
    usage: GetWorkflowRunUsageSchema,
    phases: z
        .array(GetWorkflowRunPhaseSchema)
        .max(WORKFLOW_OBSERVATION_DISPLAY_MAX_PHASES)
        .optional(),
    subagents: z
        .array(getWorkflowRunToolResultDisplaySubagentSchema)
        .max(WORKFLOW_OBSERVATION_DISPLAY_MAX_SUBAGENTS)
        .optional(),
    health: GetWorkflowRunHealthSchema.optional(),
    actors: z.array(GetWorkflowRunActorSchema).max(WORKFLOW_OBSERVATION_DISPLAY_MAX_ACTORS),
    logTail: z
        .array(getWorkflowRunToolResultDisplayLogEntrySchema)
        .max(WORKFLOW_OBSERVATION_DISPLAY_MAX_LOG_ENTRIES),
    result: z.string().max(WORKFLOW_OBSERVATION_DISPLAY_MAX_RESULT_CHARS).optional(),
    error: getWorkflowRunToolResultDisplayErrorSchema.optional(),
    truncated: z.boolean().optional(),
})
    .strict();
export const listWorkflowRunsToolResultDisplayPayloadSchema = z
    .object({
    kind: z.literal("list_workflow_runs"),
    runs: z.array(ListWorkflowRunsRunSchema).max(WORKFLOW_OBSERVATION_DISPLAY_MAX_RUNS),
    truncated: z.boolean().optional(),
})
    .strict();
export const evalWorkflowSnippetToolResultDisplayPayloadSchema = z
    .object({
    kind: z.literal("eval_workflow_snippet"),
    ok: z.boolean(),
    diagnostics: z
        .array(createWorkflowToolResultDisplayDiagnosticSchema)
        .max(CREATE_WORKFLOW_DISPLAY_MAX_DIAGNOSTICS),
    logs: z
        .array(z.string().max(WORKFLOW_OBSERVATION_DISPLAY_MAX_LOG_CHARS))
        .max(WORKFLOW_OBSERVATION_DISPLAY_MAX_LOG_ENTRIES),
    response: z.string().max(WORKFLOW_OBSERVATION_DISPLAY_MAX_RESULT_CHARS),
    durationMs: z.number().int().nonnegative(),
    truncated: z.boolean().optional(),
})
    .strict();
export const savedWorkflowListToolResultDisplayPayloadSchema = z
    .object({
    kind: z.literal("saved_workflow_list"),
    workflows: z
        .array(z
        .object({
        name: z.string().min(1),
        description: z.string().max(WORKFLOW_OBSERVATION_DISPLAY_MAX_META_CHARS).optional(),
        whenToUse: z.string().max(WORKFLOW_OBSERVATION_DISPLAY_MAX_META_CHARS).optional(),
        scope: z.string(),
        path: z.string().min(1),
        argNames: z.array(z.string()).max(WORKFLOW_OBSERVATION_DISPLAY_MAX_ARGS),
    })
        .strict())
        .max(WORKFLOW_OBSERVATION_DISPLAY_MAX_RUNS),
    invalid: z
        .array(z
        .object({ path: z.string().min(1), reason: z.string().max(WORKFLOW_OBSERVATION_DISPLAY_MAX_LOG_CHARS).optional(), })
        .strict())
        .optional(),
    truncated: z.boolean().optional(),
})
    .strict();
export const listModelsToolResultDisplayPayloadSchema = z
    .object({
    kind: z.literal("list_models"),
    current: z.string().optional(),
    models: z
        .array(z
        .object({
        id: z.string().min(1),
        providerId: z.string().min(1),
        modelId: z.string().min(1),
        providerLabel: z.string().max(WORKFLOW_OBSERVATION_DISPLAY_MAX_META_CHARS).optional(),
        reasoningLevels: z.array(z.string()),
        defaultReasoningLevel: z.string().optional(),
        contextWindow: z.number().optional(),
        disabledReason: z.string().max(WORKFLOW_OBSERVATION_DISPLAY_MAX_META_CHARS).optional(),
    })
        .strict())
        .max(WORKFLOW_OBSERVATION_DISPLAY_MAX_MODELS),
    truncated: z.boolean().optional(),
})
    .strict();
export type GetWorkflowRunToolResultDisplayPayload = z.infer<typeof getWorkflowRunToolResultDisplayPayloadSchema>;
export type ListWorkflowRunsToolResultDisplayPayload = z.infer<typeof listWorkflowRunsToolResultDisplayPayloadSchema>;
export type EvalWorkflowSnippetToolResultDisplayPayload = z.infer<typeof evalWorkflowSnippetToolResultDisplayPayloadSchema>;
export type SavedWorkflowListToolResultDisplayPayload = z.infer<typeof savedWorkflowListToolResultDisplayPayloadSchema>;
export type ListModelsToolResultDisplayPayload = z.infer<typeof listModelsToolResultDisplayPayloadSchema>;
export const resumeWorkflowRunToolResultDisplayPayloadSchema = z
    .object({ kind: z.literal("resume_workflow_run"), runId: z.string().min(1), })
    .strict();
export type ResumeWorkflowRunToolResultDisplayPayload = z.infer<typeof resumeWorkflowRunToolResultDisplayPayloadSchema>;
