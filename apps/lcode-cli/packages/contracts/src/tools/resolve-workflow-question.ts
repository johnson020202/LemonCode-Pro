import { z } from "zod";
import { toToolJsonSchema } from "./json-schema.js";
export const RESOLVE_WORKFLOW_QUESTION_TOOL_NAME = "ResolveWorkflowQuestion";
export const ResolveWorkflowQuestionInputSchema = z
    .object({
    question_id: z
        .string()
        .min(1)
        .describe("The question ID from the escalation notification, or from GetWorkflowRun's pending questions (looks like `dwfq-...`)"),
    answer: z
        .string()
        .min(1)
        .describe("The answer text, delivered verbatim to the subagent that asked"),
})
    .strict();
export type ResolveWorkflowQuestionInput = z.infer<typeof ResolveWorkflowQuestionInputSchema>;
export const ResolveWorkflowQuestionInputJsonSchema = toToolJsonSchema(ResolveWorkflowQuestionInputSchema);
export const ResolveWorkflowQuestionOutputSchema = z
    .object({ ok: z.literal(true), qid: z.string().min(1), response: z.string(), })
    .strict();
export type ResolveWorkflowQuestionOutput = z.infer<typeof ResolveWorkflowQuestionOutputSchema>;
export const ResolveWorkflowQuestionOutputJsonSchema = toToolJsonSchema(ResolveWorkflowQuestionOutputSchema);
