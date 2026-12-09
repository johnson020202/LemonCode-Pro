import { z } from "zod";
import { toToolJsonSchema } from "./json-schema.js";
import { CreateWorkflowDiagnosticSchema } from "./create-workflow.js";
import { SAVED_WORKFLOW_MAX_NAME_CHARS, SavedWorkflowArgsDeclarationSchema, SavedWorkflowScopeSchema, SavedWorkflowShadowingSchema } from "./saved-workflow.js";
export const SAVE_WORKFLOW_TOOL_NAME = "SaveWorkflow";
export const SAVE_WORKFLOW_SOURCE_ERROR = "Provide exactly one script source: `script` for the body inline, or `script_path` for the file holding it (a draft, usually). Passing both, or neither, is ambiguous.";
export const SAVE_WORKFLOW_SENTINEL_IN_SCRIPT_ERROR = "The `script` must be the workflow body only \u2014 it already starts with a `/* lcode-workflow` metadata block. Pass the metadata through the `description` / `whenToUse` / `args` fields instead; the block is written for you.";
export const SaveWorkflowInputSchema = z
    .object({
    name: z
        .string()
        .min(1)
        .max(SAVED_WORKFLOW_MAX_NAME_CHARS)
        .describe("File-safe identifier the workflow will be recalled by. Letters, digits, dot, dash and underscore only."),
    description: z
        .string()
        .min(1)
        .describe("One line saying what the workflow does. Shown wherever the workflow is listed."),
    whenToUse: z
        .string()
        .min(1)
        .optional()
        .describe("Optional guidance on the situations this workflow is the right answer to."),
    args: SavedWorkflowArgsDeclarationSchema.optional().describe("Optional argument declarations. The script reads validated values off the `args` global."),
    script: z
        .string()
        .optional()
        .describe("Full TypeScript workflow script written against the dynamic-workflow facade, exactly as CreateWorkflow takes it. Body only \u2014 do not include a metadata block. Provide this OR `script_path`, never both."),
    script_path: z
        .string()
        .min(1)
        .optional()
        .describe("The file holding the script body, relative to the working directory or absolute \u2014 usually a draft a CreateWorkflow/AmendWorkflow result named. Provide this OR `script`, never both; it saves a working draft without re-emitting it. A `/* lcode-workflow` block in that file is dropped: the metadata comes from this call's `description` / `whenToUse` / `args`."),
    scope: SavedWorkflowScopeSchema.describe("Where the workflow is saved. \"project\" when the script references this repository's files, commands, conventions or directory layout; \"global\" when it depends on nothing in this project and should be available from every project (saved under ~/.lcode/workflows). Decide every time; there is no default."),
    path: z.string().min(1).optional(),
    overwrite: z.boolean().optional(),
    shadowing: SavedWorkflowShadowingSchema.optional(),
})
    .strict();
export type SaveWorkflowInput = z.infer<typeof SaveWorkflowInputSchema>;
export const SaveWorkflowInputJsonSchema = toToolJsonSchema(SaveWorkflowInputSchema);
export const SaveWorkflowOutputSchema = z
    .object({
    diagnostics: z.array(CreateWorkflowDiagnosticSchema),
    ok: z.boolean(),
    response: z.string(),
    name: z.string().min(1),
    scope: SavedWorkflowScopeSchema,
    path: z.string().min(1),
    overwritten: z.boolean().optional(),
})
    .strict();
export type SaveWorkflowOutput = z.infer<typeof SaveWorkflowOutputSchema>;
export const SaveWorkflowOutputJsonSchema = toToolJsonSchema(SaveWorkflowOutputSchema);
