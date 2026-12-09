import { z } from "zod";
import { ToolCallId, TraceId } from "../interfaces/shared.js";
import { toToolJsonSchema } from "./json-schema.js";
import { ToolExecutionTelemetrySchema } from "./performance.js";
const TRUE_BOOLEAN_STRINGS = new Set(["true", "1", "yes", "y", "on"]);
const FALSE_BOOLEAN_STRINGS = new Set(["false", "0", "no", "n", "off"]);
export const EditInputSchema = z.object({
  file_path: z
    .string()
    .describe("The absolute path to the file to modify"),
  old_string: z.string().describe("The text to replace"),
  new_string: z
    .string()
    .describe("The text to replace it with (must be different from old_string)"),
  replace_all: semanticBoolean()
    .optional()
    .default(false)
    .describe("Replace all occurrences of old_string (default false)"),
});
export type EditInput = z.infer<typeof EditInputSchema>;
export const EditInputJsonSchema = toToolJsonSchema(EditInputSchema);
export interface EditOutput {
  filePath: string;
  oldString: string;
  newString: string;
  originalFile: string;
  structuredPatch: DiffHunk[];
  userModified: boolean;
  replaceAll: boolean;
  matchStrategy?: string;
  matchCandidateCount?: number;
  gitDiff?: GitDiff;
}
export interface DiffHunk { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: string[]; }
export interface GitDiff {
  filename: string;
  status: "modified" | "added";
  additions: number;
  deletions: number;
  changes: number;
  patch: string;
  repository?: string | null;
}
export const EditDiffHunkSchema = z
  .object({
    oldStart: z.number().int(),
    oldLines: z.number().int(),
    newStart: z.number().int(),
    newLines: z.number().int(),
    lines: z.array(z.string()),
  })
  .strict();
export const EditGitDiffSchema = z
  .object({
    filename: z.string(),
    status: z.enum(["modified", "added"]),
    additions: z.number().int(),
    deletions: z.number().int(),
    changes: z.number().int(),
    patch: z.string(),
    repository: z.string().nullable().optional(),
  })
  .strict();
export const EditOutputSchema = z
  .object({
    filePath: z.string(),
    oldString: z.string(),
    newString: z.string(),
    originalFile: z.string(),
    structuredPatch: z.array(EditDiffHunkSchema),
    userModified: z.boolean(),
    replaceAll: z.boolean(),
    matchStrategy: z.string().optional(),
    matchCandidateCount: z.number().int().nonnegative().optional(),
    gitDiff: EditGitDiffSchema.optional(),
    perf: ToolExecutionTelemetrySchema.optional(),
  })
  .strict();
export const EditOutputJsonSchema = toToolJsonSchema(EditOutputSchema);
export interface EditToolCall { id: ToolCallId; name: "Edit"; input: EditInput; traceId: TraceId; startedAt: Date; }
export interface EditToolResult { toolCallId: ToolCallId; output: EditOutput; traceId: TraceId; durationMs: number; }
export const EditErrorCode = {
  NO_CHANGE: 1,
  FILE_EXISTS_NO_OLD_STRING: 3,
  FILE_NOT_EXIST: 4,
  NOTEBOOK_FILE: 5,
  FILE_NOT_READ: 6,
  STALE_FILE: 7,
  OLD_STRING_NOT_FOUND: 8,
  AMBIGUOUS_REPLACE: 9,
  FILE_TOO_LARGE: 10,
  INVALID_PATH: 13,
} as const;
export type EditErrorCode = (typeof EditErrorCode)[keyof typeof EditErrorCode];
function semanticBoolean(): z.ZodEffects<z.ZodBoolean, boolean, unknown> {
  return z.preprocess((value) => {
    if (typeof value === "boolean") return value;
    if (typeof value === "number") {
      if (value === 1) return true;
      if (value === 0) return false;
      return value;
    }
    if (typeof value !== "string") return value;
    const normalized = value.trim().toLowerCase();
    if (TRUE_BOOLEAN_STRINGS.has(normalized)) return true;
    if (FALSE_BOOLEAN_STRINGS.has(normalized)) return false;
    return value;
  }, z.boolean());
}
