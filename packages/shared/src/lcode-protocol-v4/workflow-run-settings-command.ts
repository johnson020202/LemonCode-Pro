import { z } from "zod";
import { modelSelectionSchema } from "../model-selection.js";
import { WORKFLOW_RUNS_LIMITS } from "./workflow-runs.js";
export const amendWorkflowRunSettingsPayloadSchema = z.object({
    workId: z.string(),
    subagentModel: z
        .string()
        .min(1)
        .max(WORKFLOW_RUNS_LIMITS.maxSubagentModelLength)
        .nullable()
        .optional(),
    subagentSelection: modelSelectionSchema.nullable().optional(),
    maxConcurrency: z.number().int().min(1).nullable().optional(),
});
export type AmendWorkflowRunSettingsPayload = z.infer<typeof amendWorkflowRunSettingsPayloadSchema>;
export const amendWorkflowRunSettingsResultSchema = z.object({
    type: z.literal("amendWorkflowRunSettings"),
    runId: z.string().min(1),
    toolCallId: z.string().min(1),
    supersededRunId: z.string().min(1).optional(),
});
export const workflowRunSettingsRejectionReasonSchema = z.enum([
    "not_found",
    "not_configurable",
    "unchanged",
    "script_missing",
    "model_unavailable",
    "compile_failed",
    "missing_boundaries",
    "start_failed",
]);
export type WorkflowRunSettingsRejectionReason = z.infer<typeof workflowRunSettingsRejectionReasonSchema>;
export const WORKFLOW_RUN_SETTINGS_REJECTED_FAULT_PREFIX = "fault.command.workflowRunSettingsRejected." as const;
