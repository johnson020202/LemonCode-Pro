import { z } from "zod";
import { toToolJsonSchema } from "./json-schema.js";
import { WorkflowOrchestrationAdviceBundleSchema } from "./workflow-orchestration-advice.js";
import { WORKFLOW_RUN_LIFECYCLE_STATUSES, WORKFLOW_RUN_STOP_REASONS } from "./list-workflow-runs.js";
import { WorkflowActorModelOverridesSchema, WorkflowModelSelectionSchema } from "./workflow-actor-model-config.js";
export const AMEND_WORKFLOW_TOOL_NAME = "AmendWorkflow";
export const AMEND_WORKFLOW_MAX_SCRIPT_EDITS = 32;
export const AmendWorkflowScriptEditSchema = z
    .object({
    find: z
        .string()
        .min(1)
        .describe("Exact predecessor-script fragment. It must match once at this edit's turn."),
    replace: z.string().describe("Replacement text. Use an empty string to delete the fragment."),
})
    .strict();
export type AmendWorkflowScriptEdit = z.infer<typeof AmendWorkflowScriptEditSchema>;
export const AMEND_WORKFLOW_SOURCE_ERROR = "Provide at most one revised script source: `edits` for compact exact replacements, `path` for an edited script file, or `script` for the whole revised script inline. Passing more than one is ambiguous; omit all three to keep the predecessor's script unchanged.";
const AmendWorkflowModelInputSchema = z.object({
    run_id: z
        .string()
        .min(1)
        .describe("ID of the run to amend \u2014 from CreateWorkflow's or AmendWorkflow's result, a notification, GetWorkflowRun or ListWorkflowRuns. Any run of this project qualifies, settled or still running; a running run is stopped and superseded by the new one."),
    script: z
        .string()
        .min(1)
        .optional()
        .describe("The whole revised workflow script. Use only for a rewrite; otherwise prefer `edits` or `path`. Omit every script source to keep the predecessor script."),
    edits: z
        .array(AmendWorkflowScriptEditSchema)
        .min(1)
        .max(AMEND_WORKFLOW_MAX_SCRIPT_EDITS)
        .optional()
        .describe("Ordered exact replacements applied to the predecessor's stored script. Each `find` must match exactly once. Preferred for small revisions already visible in context; use `path` when the old fragment is unavailable."),
    path: z
        .string()
        .min(1)
        .optional()
        .describe("An edited workflow script file, relative to the working directory or absolute. Use when the exact old fragment is no longer in context. Omit every script source when only settings change."),
    name: z
        .string()
        .min(1)
        .optional()
        .describe("Optional display label for the new run. Defaults to the predecessor's name."),
    max_concurrency: z
        .number()
        .int()
        .positive()
        .nullable()
        .optional()
        .describe("Upper bound on how many subagents work at the same time in the new run. Three states: OMIT the field to keep the predecessor's limit; pass null to remove that limit (run at this machine's default); pass a number to set one. Set a number ONLY when the user asks to limit parallelism \u2014 never on your own initiative and never in response to provider rate limits or errors, which the runtime already adapts to. A value above what this machine allows is lowered to that maximum."),
    subagent_model: z
        .string()
        .trim()
        .min(1)
        .nullable()
        .optional()
        .describe("Model for the workflow's subagents in the new run, as `providerId/modelId` or a bare model id (optionally `$reasoningLevel`). Set it ONLY when the user asks for the subagents to run on a specific model; pass the name the user used, and if the tool answers that it cannot resolve it, pick from the listed ids or call ListModels. The main agent (you) keeps the session model regardless. Three states: OMIT to keep the predecessor's choice; null to return to the session model; a string to set one."),
});
export const AmendWorkflowPredecessorSchema = z
    .object({
    name: z.string().min(1).optional(),
    status: z.enum(WORKFLOW_RUN_LIFECYCLE_STATUSES),
    stop_reason: z.enum(WORKFLOW_RUN_STOP_REASONS).optional(),
    owned_by_this_session: z.boolean(),
    script_inherited: z.literal(true).optional(),
})
    .strict();
export type AmendWorkflowPredecessor = z.infer<typeof AmendWorkflowPredecessorSchema>;
export const AmendWorkflowInputSchema = AmendWorkflowModelInputSchema.extend({
    predecessor: AmendWorkflowPredecessorSchema.optional(),
    script_line_offset: z.number().int().nonnegative().optional(),
    orchestration_advice: WorkflowOrchestrationAdviceBundleSchema.optional(),
    actor_model_overrides: WorkflowActorModelOverridesSchema.optional(),
    subagent_selection: WorkflowModelSelectionSchema.optional(),
}).strict();
export type AmendWorkflowInput = z.infer<typeof AmendWorkflowInputSchema>;
export const AmendWorkflowInputJsonSchema = toToolJsonSchema(AmendWorkflowModelInputSchema.strict());
