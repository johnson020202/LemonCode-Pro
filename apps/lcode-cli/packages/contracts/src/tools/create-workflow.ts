import { z } from "zod";
import { toToolJsonSchema } from "./json-schema.js";
import { SAVED_WORKFLOW_MAX_NAME_CHARS, SavedWorkflowScopeSchema } from "./saved-workflow.js";
import { WorkflowActorModelOverridesSchema } from "./workflow-actor-model-config.js";
import { WorkflowOrchestrationAdviceBundleSchema, WorkflowOrchestrationAdviceListSchema } from "./workflow-orchestration-advice.js";
export const CREATE_WORKFLOW_TOOL_NAME = "CreateWorkflow";
export const CREATE_WORKFLOW_SOURCE_ERROR = "Provide exactly one workflow source: `script` for a one-off script written inline, `saved` to run a workflow saved in this project, or `path` for a script file on disk (the file a previous result named). Passing more than one, or none, is ambiguous.";
export const CREATE_WORKFLOW_ARGS_WITHOUT_PATH_ERROR = "`args` belongs to the `path` source: it carries values for the arguments a script file declares in its `/* lcode-workflow` block. For a saved workflow pass `saved.args`; an inline `script` declares no arguments, so it takes none.";
export const CreateWorkflowSavedSourceSchema = z
    .object({
    name: z
        .string()
        .min(1)
        .max(SAVED_WORKFLOW_MAX_NAME_CHARS)
        .describe("Name of a workflow saved in this project or globally (see ListSavedWorkflows)."),
    args: z
        .record(z.unknown())
        .optional()
        .describe("Values for the arguments the saved workflow declares. Unknown keys and type mismatches are rejected before anything runs."),
    path: z.string().min(1).optional(),
    scope: SavedWorkflowScopeSchema.optional().describe("Which archive to take the workflow from. Omit to use the normal lookup order (a project workflow hides a global one with the same name)."),
})
    .strict();
export type CreateWorkflowSavedSource = z.infer<typeof CreateWorkflowSavedSourceSchema>;
export const CreateWorkflowResolvedSavedSourceSchema = CreateWorkflowSavedSourceSchema.extend({ draft: z.string().min(1).optional(), }).strict();
export type CreateWorkflowResolvedSavedSource = z.infer<typeof CreateWorkflowResolvedSavedSourceSchema>;
const CreateWorkflowModelInputSchema = z
    .object({
    name: z
        .string()
        .min(1)
        .optional()
        .describe("Short display label for this run, in the user's language (\"PR review\", \"\u4EE3\u7801\u8BC4\u5BA1\"). Always pass it for an inline script: it labels the run everywhere and names its draft file under .lcode/workflow-drafts/. Defaults to the saved workflow's name when running a saved workflow."),
    script: z
        .string()
        .optional()
        .describe("Full TypeScript workflow script written against the dynamic-workflow facade, inline. Provide exactly one of `script`, `saved` and `path`. An inline script is saved to a file for you, and the result names it: revise it with `path`, not by pasting the script again."),
    saved: CreateWorkflowSavedSourceSchema.optional().describe("Run a workflow saved in this project or globally instead of an inline script. Provide exactly one of `script`, `saved` and `path`."),
    path: z
        .string()
        .min(1)
        .optional()
        .describe("A script file on disk, relative to the working directory or absolute \u2014 normally the file a previous CreateWorkflow/AmendWorkflow result named. Provide exactly one of `script`, `saved` and `path`. Prefer this over pasting a revised script: edit the file and pass its path."),
    args: z
        .record(z.unknown())
        .optional()
        .describe("Values for the arguments a `path` file declares in its `/* lcode-workflow` block. Only with `path`; with `saved` use `saved.args`. Unknown keys, missing required values and type mismatches are rejected before anything runs."),
    max_concurrency: z
        .number()
        .int()
        .positive()
        .optional()
        .describe("Upper bound on how many subagents work at the same time in this run. Set it ONLY when the user asks to limit parallelism (\"at most 3 at a time\", \"don't run so many at once\"). Never set it on your own initiative and never in response to provider rate limits or errors \u2014 the runtime already adapts to those. A value above what this machine allows is lowered to that maximum. Omit for the default."),
    subagent_model: z
        .string()
        .trim()
        .min(1)
        .optional()
        .describe("Model for the workflow's subagents, as `providerId/modelId` or a bare model id (optionally `$reasoningLevel`). Set it ONLY when the user asks for the subagents to run on a specific model (\"run the subagents on GLM-5.3-Flash\"). Pass the name the user used; if the tool answers that it cannot resolve it, pick from the listed ids or call ListModels. The main agent (you) keeps the session model regardless. Omit to run subagents on the session model."),
})
    .strict();
export const CreateWorkflowInputSchema = CreateWorkflowModelInputSchema.extend({
    saved: CreateWorkflowResolvedSavedSourceSchema.optional(),
    script_line_offset: z.number().int().nonnegative().optional(),
    orchestration_advice: WorkflowOrchestrationAdviceBundleSchema.optional(),
    actor_model_overrides: WorkflowActorModelOverridesSchema.optional(),
}).strict();
export type CreateWorkflowInput = z.infer<typeof CreateWorkflowInputSchema>;
export const CreateWorkflowInputJsonSchema = toToolJsonSchema(CreateWorkflowModelInputSchema);
export const CreateWorkflowDiagnosticSchema = z
    .object({ code: z.number(), column: z.number(), line: z.number(), message: z.string(), })
    .strict();
export type CreateWorkflowDiagnostic = z.infer<typeof CreateWorkflowDiagnosticSchema>;
export const CREATE_WORKFLOW_DISPLAY_MAX_DIAGNOSTICS = 100;
export const CREATE_WORKFLOW_DISPLAY_MAX_MESSAGE_CHARS = 2048;
export const createWorkflowToolResultDisplayDiagnosticSchema = z
    .object({
    line: z.number().int().nonnegative(),
    column: z.number().int().nonnegative(),
    code: z.number().int().nonnegative(),
    message: z.string().min(1).max(CREATE_WORKFLOW_DISPLAY_MAX_MESSAGE_CHARS),
})
    .strict();
export const CREATE_WORKFLOW_GRAPH_MAX_STEPS = 64;
export const CREATE_WORKFLOW_GRAPH_MAX_LANES = 32;
export const CREATE_WORKFLOW_GRAPH_MAX_PARTICIPANTS = 64;
export const CREATE_WORKFLOW_GRAPH_MAX_HANDOFFS = 256;
export const CREATE_WORKFLOW_GRAPH_MAX_HANDOFF_TYPES = 8;
export const CREATE_WORKFLOW_GRAPH_MAX_PHASES = 32;
export const CREATE_WORKFLOW_GRAPH_MAX_PHASE_EDGES = 128;
export const CREATE_WORKFLOW_GRAPH_MAX_ID_CHARS = 64;
export const CREATE_WORKFLOW_GRAPH_MAX_NAME_CHARS = 128;
export const CREATE_WORKFLOW_STEP_KINDS = ["ask", "world-read"] as const;
export const CreateWorkflowNamePatternSchema = z
    .object({
    head: z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_NAME_CHARS).optional(),
    tail: z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_NAME_CHARS).optional(),
})
    .strict();
export type CreateWorkflowNamePattern = z.infer<typeof CreateWorkflowNamePatternSchema>;
export const CreateWorkflowStepSchema = z
    .object({
    id: z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_ID_CHARS),
    kind: z.enum(CREATE_WORKFLOW_STEP_KINDS),
    label: z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_NAME_CHARS),
    labelPattern: CreateWorkflowNamePatternSchema.optional(),
    line: z.number().int().positive().optional(),
    column: z.number().int().positive().optional(),
    lane: z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_ID_CHARS),
    lanes: z
        .array(z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_ID_CHARS))
        .max(CREATE_WORKFLOW_GRAPH_MAX_LANES)
        .optional(),
    source: z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_ID_CHARS).optional(),
    phase: z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_ID_CHARS).optional(),
    repeat: z.enum(["stack", "serial"]).optional(),
})
    .strict();
export type CreateWorkflowStep = z.infer<typeof CreateWorkflowStepSchema>;
export const CreateWorkflowLaneSchema = z
    .object({
    id: z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_ID_CHARS),
    name: z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_NAME_CHARS).optional(),
    namePattern: CreateWorkflowNamePatternSchema.optional(),
    line: z.number().int().positive().optional(),
    column: z.number().int().positive().optional(),
})
    .strict();
export type CreateWorkflowLane = z.infer<typeof CreateWorkflowLaneSchema>;
export const CreateWorkflowEdgeSchema = z
    .object({
    from: z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_ID_CHARS),
    to: z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_ID_CHARS),
    back: z.literal(true).optional(),
})
    .strict();
export type CreateWorkflowEdge = z.infer<typeof CreateWorkflowEdgeSchema>;
export const CreateWorkflowParticipantSchema = z
    .object({
    id: z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_ID_CHARS),
    phase: z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_ID_CHARS),
    lane: z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_ID_CHARS),
    steps: z
        .array(z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_ID_CHARS))
        .min(1)
        .max(CREATE_WORKFLOW_GRAPH_MAX_STEPS),
    member: z
        .object({ index: z.number().int().nonnegative(), of: z.number().int().positive(), })
        .strict()
        .optional(),
    many: z.literal(true).optional(),
})
    .strict();
export type CreateWorkflowParticipant = z.infer<typeof CreateWorkflowParticipantSchema>;
export const CreateWorkflowHandoffSchema = CreateWorkflowEdgeSchema.extend({
    types: z
        .array(z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_NAME_CHARS))
        .min(1)
        .max(CREATE_WORKFLOW_GRAPH_MAX_HANDOFF_TYPES)
        .optional(),
}).strict();
export type CreateWorkflowHandoff = z.infer<typeof CreateWorkflowHandoffSchema>;
export const CreateWorkflowPhaseSchema = z
    .object({
    id: z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_ID_CHARS),
    name: z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_NAME_CHARS).optional(),
    line: z.number().int().positive().optional(),
    column: z.number().int().positive().optional(),
    alongside: z
        .array(z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_ID_CHARS))
        .min(1)
        .max(CREATE_WORKFLOW_GRAPH_MAX_PHASES)
        .optional(),
})
    .strict();
export type CreateWorkflowPhase = z.infer<typeof CreateWorkflowPhaseSchema>;
export const CreateWorkflowCausalityGraphSchema = z
    .object({
    steps: z.array(CreateWorkflowStepSchema).max(CREATE_WORKFLOW_GRAPH_MAX_STEPS),
    lanes: z.array(CreateWorkflowLaneSchema).max(CREATE_WORKFLOW_GRAPH_MAX_LANES),
    participants: z
        .array(CreateWorkflowParticipantSchema)
        .max(CREATE_WORKFLOW_GRAPH_MAX_PARTICIPANTS),
    handoffs: z.array(CreateWorkflowHandoffSchema).max(CREATE_WORKFLOW_GRAPH_MAX_HANDOFFS),
    phases: z.array(CreateWorkflowPhaseSchema).max(CREATE_WORKFLOW_GRAPH_MAX_PHASES).optional(),
    phaseEdges: z
        .array(CreateWorkflowEdgeSchema)
        .max(CREATE_WORKFLOW_GRAPH_MAX_PHASE_EDGES)
        .optional(),
    exits: z
        .array(z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_ID_CHARS))
        .max(CREATE_WORKFLOW_GRAPH_MAX_PHASES)
        .optional(),
    sink: z
        .array(z.string().min(1).max(CREATE_WORKFLOW_GRAPH_MAX_ID_CHARS))
        .max(CREATE_WORKFLOW_GRAPH_MAX_STEPS)
        .optional(),
    truncated: z.boolean().optional(),
})
    .strict();
export type CreateWorkflowCausalityGraph = z.infer<typeof CreateWorkflowCausalityGraphSchema>;
export function createWorkflowPhaseNames(graph: Pick<CreateWorkflowCausalityGraph, "phases"> | undefined): string[] | undefined {
    return namedPhases(graph)?.map((phase) => phase.name);
}
export function createWorkflowPhaseAlongside(graph: Pick<CreateWorkflowCausalityGraph, "phases"> | undefined): number[][] | undefined {
    const named = namedPhases(graph);
    if (named === undefined)
        return undefined;
    const indexOf = new Map(named.map((phase, index) => [phase.id, index]));
    let any = false;
    const out = named.map((phase, self) => {
        const indexes: number[] = [];
        for (const id of phase.alongside ?? []) {
            const index = indexOf.get(id);
            if (index === undefined || index === self || indexes.includes(index))
                continue;
            indexes.push(index);
        }
        any = any || indexes.length > 0;
        return indexes;
    });
    return any ? out : undefined;
}
type CreateWorkflowNamedPhase = CreateWorkflowPhase & { name: string; };
function namedPhases(graph: Pick<CreateWorkflowCausalityGraph, "phases"> | undefined): CreateWorkflowNamedPhase[] | undefined {
    if (graph?.phases === undefined)
        return undefined;
    const named: CreateWorkflowNamedPhase[] = [];
    for (const phase of graph.phases) {
        const name = phase.name;
        if (name === undefined)
            continue;
        named.push({ ...phase, name });
        if (named.length >= CREATE_WORKFLOW_GRAPH_MAX_PHASES)
            break;
    }
    return named.length === 0 ? undefined : named;
}
export const CreateWorkflowOutputSchema = z
    .object({
    diagnostics: z.array(CreateWorkflowDiagnosticSchema),
    ok: z.boolean(),
    response: z.string(),
    causalityGraph: CreateWorkflowCausalityGraphSchema.optional(),
    orchestrationAdvice: WorkflowOrchestrationAdviceListSchema.optional(),
    status: z.literal("backgrounded").optional(),
    backgroundTaskId: z.string().min(1).optional(),
})
    .strict();
export type CreateWorkflowOutput = z.infer<typeof CreateWorkflowOutputSchema>;
export const CreateWorkflowOutputJsonSchema = toToolJsonSchema(CreateWorkflowOutputSchema);
