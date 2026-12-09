import { z } from "zod";
export const LCODE_PROCESS_DIAGNOSTIC_PREFIX = "[lcode-process-exception] ";
export const LCODE_PROCESS_DIAGNOSTIC_NAME_MAX_CHARS = 128;
export const LCODE_PROCESS_DIAGNOSTIC_MESSAGE_MAX_CHARS = 4000;
export const LCODE_PROCESS_DIAGNOSTIC_STACK_MAX_CHARS = 16000;
export const LCODE_PROCESS_DIAGNOSTIC_MAX_LINE_CHARS = 128 * 1024;
export const LCODE_AGENT_LIFECYCLE_LOG_MARKER = "[lcode-agent-lifecycle-reported]";
const processErrorKindSchema = z.enum(["uncaughtException", "unhandledRejection"]);
export const lcodeProcessDiagnosticSchema = z
    .object({
    version: z.literal(1),
    errorId: z.uuid(),
    kind: processErrorKindSchema,
    origin: processErrorKindSchema,
    name: z.string().min(1).max(LCODE_PROCESS_DIAGNOSTIC_NAME_MAX_CHARS),
    message: z.string().max(LCODE_PROCESS_DIAGNOSTIC_MESSAGE_MAX_CHARS),
    stack: z.string().max(LCODE_PROCESS_DIAGNOSTIC_STACK_MAX_CHARS).optional(),
    occurredAt: z.number().int().nonnegative(),
})
    .strict();
export type LCodeProcessDiagnostic = z.infer<typeof lcodeProcessDiagnosticSchema>;
export function parseLCodeProcessDiagnostic(line: string): LCodeProcessDiagnostic | undefined {
    if (!line.startsWith(LCODE_PROCESS_DIAGNOSTIC_PREFIX) ||
        line.length > LCODE_PROCESS_DIAGNOSTIC_MAX_LINE_CHARS) {
        return undefined;
    }
    try {
        const result = lcodeProcessDiagnosticSchema.safeParse(JSON.parse(line.slice(LCODE_PROCESS_DIAGNOSTIC_PREFIX.length)));
        return result.success ? result.data : undefined;
    }
    catch {
        return undefined;
    }
}
