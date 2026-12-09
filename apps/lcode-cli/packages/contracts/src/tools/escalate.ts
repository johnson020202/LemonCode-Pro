import { z } from "zod";
import { toToolJsonSchema } from "./json-schema.js";
export const ESCALATE_TOOL_NAME = "escalate";
export const EscalateInputSchema = z
    .object({
    question: z
        .string()
        .min(1)
        .describe("The single focused question that unblocks you. One question per call, answerable in a sentence."),
    context: z
        .string()
        .optional()
        .describe("What you already tried and where exactly you are stuck \u2014 the evidence the answerer needs."),
})
    .strict();
export type EscalateInput = z.infer<typeof EscalateInputSchema>;
export const EscalateInputJsonSchema = toToolJsonSchema(EscalateInputSchema);
export const EscalateOutputSchema = z
    .object({
    status: z.enum(["answered", "refused"]),
    message: z.string(),
    qid: z.string().optional(),
    reason: z.enum(["budget_exhausted", "no_active_ask"]).optional(),
})
    .strict();
export type EscalateOutput = z.infer<typeof EscalateOutputSchema>;
export const EscalateOutputJsonSchema = toToolJsonSchema(EscalateOutputSchema);
