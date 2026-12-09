import { z } from "zod";
export const SAVED_WORKFLOW_FILE_EXTENSION = ".dwf.ts";
export const SAVED_WORKFLOW_PROJECT_DIR = ".lcode/workflows";
export const WORKFLOW_DRAFTS_DIR = ".lcode/workflow-drafts";
export const SAVED_WORKFLOW_GLOBAL_DIR = ".lcode/workflows";
export const SAVED_WORKFLOW_NAME_PATTERN = /^[A-Za-z0-9_.-]+$/u;
export const SAVED_WORKFLOW_MAX_NAME_CHARS = 64;
export const SAVED_WORKFLOW_SCOPES = ["project", "global"] as const;
export const SavedWorkflowScopeSchema = z.enum(SAVED_WORKFLOW_SCOPES);
export type SavedWorkflowScope = z.infer<typeof SavedWorkflowScopeSchema>;
export const SAVED_WORKFLOW_SHADOWING = ["hides_global", "hidden_by_project"] as const;
export const SavedWorkflowShadowingSchema = z.enum(SAVED_WORKFLOW_SHADOWING);
export type SavedWorkflowShadowing = z.infer<typeof SavedWorkflowShadowingSchema>;
export const SAVED_WORKFLOW_ARG_TYPES = ["string", "number", "boolean", "json"] as const;
export const SavedWorkflowArgTypeSchema = z.enum(SAVED_WORKFLOW_ARG_TYPES);
export type SavedWorkflowArgType = z.infer<typeof SavedWorkflowArgTypeSchema>;
export const SavedWorkflowArgDeclarationSchema = z
  .object({
    type: SavedWorkflowArgTypeSchema.describe(
      'Value type. "json" accepts any JSON value without further checking.',
    ),
    description: z
      .string()
      .optional()
      .describe("What this argument means, for whoever calls the workflow later."),
    required: z
      .boolean()
      .optional()
      .describe("When true the workflow cannot run without this argument."),
    default: z.unknown().optional().describe("Value used when the caller omits this argument."),
  })
  .strict();
export type SavedWorkflowArgDeclaration = z.infer<typeof SavedWorkflowArgDeclarationSchema>;
export const SavedWorkflowArgsDeclarationSchema = z.record(SavedWorkflowArgDeclarationSchema);
export type SavedWorkflowArgsDeclaration = z.infer<typeof SavedWorkflowArgsDeclarationSchema>;
export const SavedWorkflowMetaSchema = z
  .object({ description: z.string().min(1), whenToUse: z.string().min(1).optional(), args: SavedWorkflowArgsDeclarationSchema.optional(), })
  .strict();
export type SavedWorkflowMeta = z.infer<typeof SavedWorkflowMetaSchema>;
export const SavedWorkflowEntrySchema = z
  .object({
    name: z.string().min(1),
    description: z.string(),
    whenToUse: z.string().optional(),
    args: SavedWorkflowArgsDeclarationSchema.optional(),
    scope: SavedWorkflowScopeSchema,
    path: z.string().min(1),
  })
  .strict();
export type SavedWorkflowEntry = z.infer<typeof SavedWorkflowEntrySchema>;
export const SavedWorkflowInvalidEntrySchema = z
  .object({ path: z.string().min(1), reason: z.string().min(1), })
  .strict();
export type SavedWorkflowInvalidEntry = z.infer<typeof SavedWorkflowInvalidEntrySchema>;
export function isValidSavedWorkflowName(name: string): boolean {
  if (name.length === 0 || name.length > SAVED_WORKFLOW_MAX_NAME_CHARS) return false;
  if (!SAVED_WORKFLOW_NAME_PATTERN.test(name)) return false;
  return name.replaceAll(".", "").length > 0;
}
