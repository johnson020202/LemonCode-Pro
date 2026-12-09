import { z } from "zod";
import { ToolCallId, TraceId } from "../interfaces/shared.js";
import { toToolJsonSchema } from "./json-schema.js";
import { ToolExecutionTelemetrySchema } from "./performance.js";
const MAX_BASH_TIMEOUT_MS = 600_000;
const TRUE_BOOLEAN_STRINGS = new Set(["true", "1", "yes", "y", "on"]);
const FALSE_BOOLEAN_STRINGS = new Set(["false", "0", "no", "n", "off"]);
const BASH_DESCRIPTION_FIELD_PROMPT = [
  'Clear, concise description of what this command does in active voice. Never use words like "complex" or "risk" in the description - just describe what it does.',
  "",
  "For simple commands (git, npm, standard CLI tools), keep it brief (5-10 words):",
  '- ls → "List files in current directory"',
  '- git status → "Show working tree status"',
  '- npm install → "Install package dependencies"',
  "",
  "For commands that are harder to parse at a glance (piped commands, obscure flags, etc.), add enough context to clarify what it does:",
  '- find . -name "*.tmp" -exec rm {} \\; → "Find and delete all .tmp files recursively"',
  '- git reset --hard origin/main → "Discard all local changes and match remote main"',
  "- curl -s url | jq '.data[]' → \"Fetch JSON from URL and extract data array elements\"",
].join("\n");
export const BashInputSchema = z
  .object({
    command: z.string().describe("The command to execute"),
    timeout: semanticNumber(z.number())
      .optional()
      .describe(`Optional timeout in milliseconds (max ${MAX_BASH_TIMEOUT_MS})`),
    description: z.string().optional().describe(BASH_DESCRIPTION_FIELD_PROMPT),
    run_in_background: semanticBoolean()
      .optional()
      .describe("Set to true to run this command in the background."),
    background_kind: z
      .enum(["task", "service"])
      .optional()
      .describe(
        "Background purpose: task (default) for finite builds, tests or installs; service for preview/dev servers that should stop when this turn ends. Task results are awaited before the turn completes. Retained servers implicitly use service.",
      ),
    keep_alive_after_task: semanticBoolean()
      .optional()
      .describe(
        "Defaults to false. Only request true with run_in_background when the user explicitly asks to keep a preview server running after task completion; this requires one-time user approval even in full-access mode.",
      ),
    dangerouslyDisableSandbox: semanticBoolean()
      .optional()
      .describe(
        "Set this to true to dangerously override sandbox mode and run commands without sandboxing.",
      ),
  })
  .strict()
  .refine((input) => !input.keep_alive_after_task || input.run_in_background === true, { message: "keep_alive_after_task requires run_in_background=true", path: ["keep_alive_after_task"], })
  .refine((input) => !input.keep_alive_after_task || input.background_kind !== "task", { message: "Only background services may request keep_alive_after_task", path: ["background_kind"], });
export type BashInput = z.infer<typeof BashInputSchema>;
export const BashInputJsonSchema = toToolJsonSchema(BashInputSchema);
function semanticNumber(schema: z.ZodNumber): z.ZodEffects<z.ZodNumber, number, unknown> {
  return z.preprocess((value) => {
    if (typeof value !== "string") return value;
    const trimmed = value.trim();
    if (trimmed.length === 0) return value;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : value;
  }, schema);
}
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
export interface BashOutput {
  stdout: string;
  stderr: string;
  status?: "completed" | "failed" | "timed_out" | "cancelled" | "spawn_error" | "backgrounded";
  exitCode?: number;
  signal?: string;
  timedOut?: boolean;
  cancelled?: boolean;
  stdoutTruncated?: boolean;
  stderrTruncated?: boolean;
  stdoutBytes?: number;
  stderrBytes?: number;
  rawOutputPath?: string;
  interrupted: boolean;
  isImage?: boolean;
  backgroundTaskId?: string;
  backgroundedByUser?: boolean;
  assistantAutoBackgrounded?: boolean;
  dangerouslyDisableSandbox?: boolean;
  returnCodeInterpretation?: string;
  noOutputExpected?: boolean;
  structuredContent?: unknown[];
  persistedOutputPath?: string;
  stdoutPersistedOutputPath?: string;
  stderrPersistedOutputPath?: string;
  persistedOutputSize?: number;
  stdoutPersistedOutputSize?: number;
  stderrPersistedOutputSize?: number;
  staleReadFileStateHint?: string;
  ghRateLimitHint?: string;
}
export const BashOutputSchema = z
  .object({
    stdout: z.string(),
    stderr: z.string(),
    status: z
      .enum(["completed", "failed", "timed_out", "cancelled", "spawn_error", "backgrounded"])
      .optional(),
    exitCode: z.number().int().optional(),
    signal: z.string().optional(),
    timedOut: z.boolean().optional(),
    cancelled: z.boolean().optional(),
    stdoutTruncated: z.boolean().optional(),
    stderrTruncated: z.boolean().optional(),
    stdoutBytes: z.number().int().nonnegative().optional(),
    stderrBytes: z.number().int().nonnegative().optional(),
    rawOutputPath: z.string().optional(),
    interrupted: z.boolean(),
    isImage: z.boolean().optional(),
    backgroundTaskId: z.string().optional(),
    backgroundedByUser: z.boolean().optional(),
    assistantAutoBackgrounded: z.boolean().optional(),
    dangerouslyDisableSandbox: z.boolean().optional(),
    returnCodeInterpretation: z.string().optional(),
    noOutputExpected: z.boolean().optional(),
    structuredContent: z.array(z.unknown()).optional(),
    persistedOutputPath: z.string().optional(),
    stdoutPersistedOutputPath: z.string().optional(),
    stderrPersistedOutputPath: z.string().optional(),
    persistedOutputSize: z.number().int().nonnegative().optional(),
    stdoutPersistedOutputSize: z.number().int().nonnegative().optional(),
    stderrPersistedOutputSize: z.number().int().nonnegative().optional(),
    staleReadFileStateHint: z.string().optional(),
    ghRateLimitHint: z.string().optional(),
    perf: ToolExecutionTelemetrySchema.optional(),
  })
  .strict();
export const BashOutputJsonSchema = toToolJsonSchema(BashOutputSchema);
export interface BashToolCall { id: ToolCallId; name: "Bash"; input: BashInput; traceId: TraceId; startedAt: Date; }
export interface BashToolResult { toolCallId: ToolCallId; output: BashOutput; traceId: TraceId; durationMs: number; }
export interface BackgroundTask {
  id: string;
  command: string;
  description?: string;
  startedAt: Date;
  status: "running" | "completed" | "failed" | "cancelled";
  exitCode?: number;
  outputPath?: string;
  stderrPersistedOutputPath?: string;
  stdoutPersistedOutputPath?: string;
  completedAt?: Date;
}
export const BashErrorCode = {
  COMMAND_NOT_PARSABLE: "bash_command_not_parsable",
  COMMAND_TOO_COMPLEX: "bash_command_too_complex",
  COMMAND_INJECTION_RISK: "bash_command_injection_risk",
  READONLY_CHECK_FAILED: "bash_readonly_check_failed",
  UNC_PATH_BLOCKED: "bash_unc_path_blocked",
  HIGH_RISK_COMBINATION: "bash_high_risk_combination",
  SANDBOX_VIOLATION: "bash_sandbox_violation",
  TIMEOUT: "bash_timeout",
  USER_INTERRUPTED: "bash_user_interrupted",
  PROCESS_START_FAILED: "bash_process_start_failed",
  NON_ZERO_EXIT: "bash_non_zero_exit",
  OUTPUT_TOO_LARGE: "bash_output_too_large",
  PERMISSION_DENIED: "bash_permission_denied",
} as const;
export type BashErrorCode = (typeof BashErrorCode)[keyof typeof BashErrorCode];
export type ShellPermissionRule = { type: "allow" | "deny"; pattern: string; description?: string; };
export interface ShellPermissionPolicy {
  rules: ShellPermissionRule[];
  allowReadonly: boolean;
  sandboxEnabled: boolean;
  dangerousDisableSandboxAllowed: boolean;
}
