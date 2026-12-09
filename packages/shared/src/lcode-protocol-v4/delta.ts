import { z } from "zod";
import { streamablePathSchema } from "./core.js";
import { conversationRowSchema } from "./rows.js";
import { sharedContextImportStateSchema } from "./shared-context-import.js";
import { backgroundWorkSummarySchema, commandStateSummarySchema, goalStateSchema, inputRoutingSchema, pendingInteractionSchema, planStateSchema, queueStateSchema, sessionActionAvailabilitySchema, sessionConfigStateSchema, sessionControlSchema, sessionMetaStateSchema, sessionModelTransitionSchema, sessionUsageStateSchema, subagentProjectionStateSchema, workspaceHookAdmissionStateSchema } from "./snapshot.js";
import { workflowRunsStateSchema } from "./workflow-runs.js";
import { executionFailoverEligibleBackgroundWorkIdsSchema, executionFailoverStateSchema } from "./execution-failover.js";
export const statePatchSchema = z.object({
    revision: z.number().optional(),
    control: sessionControlSchema.optional(),
    sharedContextImport: sharedContextImportStateSchema.optional(),
    availability: sessionActionAvailabilitySchema.optional(),
    inputRouting: inputRoutingSchema.optional(),
    meta: sessionMetaStateSchema.optional(),
    config: sessionConfigStateSchema.optional(),
    modelTransition: sessionModelTransitionSchema.nullable().optional(),
    executionFailover: executionFailoverStateSchema.nullable().optional(),
    executionFailoverEligibleBackgroundWorkIds: executionFailoverEligibleBackgroundWorkIdsSchema.optional(),
    usage: sessionUsageStateSchema.optional(),
    queue: queueStateSchema.optional(),
    pendingInteractions: z.array(pendingInteractionSchema).optional(),
    pendingCommands: z.array(commandStateSummarySchema).optional(),
    backgroundWorks: z.array(backgroundWorkSummarySchema).optional(),
    subagents: subagentProjectionStateSchema.optional(),
    workflowRuns: workflowRunsStateSchema.optional(),
    goal: goalStateSchema.nullable().optional(),
    plan: planStateSchema.nullable().optional(),
    workspaceHookAdmission: workspaceHookAdmissionStateSchema.nullable().optional(),
});
export type StatePatch = z.infer<typeof statePatchSchema>;
export const conversationDeltaSchema = z.discriminatedUnion("op", [
    z.object({ op: z.literal("row.appended"), row: conversationRowSchema }),
    z.object({ op: z.literal("row.upserted"), row: conversationRowSchema }),
    z.object({ op: z.literal("row.removed"), fromRowId: z.number() }),
    z.object({ op: z.literal("row.delta"), rowId: z.number(), path: streamablePathSchema, append: z.string(), }),
    z.object({ op: z.literal("state.updated"), patch: statePatchSchema }),
]);
export type ConversationDelta = z.infer<typeof conversationDeltaSchema>;
