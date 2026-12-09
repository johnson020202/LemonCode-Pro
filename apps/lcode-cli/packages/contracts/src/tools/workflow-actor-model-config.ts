import { z } from "zod";
export const WorkflowModelSelectionSchema = z
  .object({
    providerId: z.string().trim().min(1),
    modelId: z.string().trim().min(1),
    options: z
      .object({ reasoningLevel: z.string().trim().min(1).optional(), speed: z.string().trim().min(1).optional(), })
      .strict()
      .optional(),
  })
  .strict();
export const WorkflowActorModelOverrideSchema = z
  .object({
    siteId: z.string().trim().min(1).optional(),
    name: z.string().trim().min(1).optional(),
    ordinal: z.number().int().positive().optional(),
    selection: WorkflowModelSelectionSchema,
  })
  .strict()
  .refine((value) => value.siteId !== undefined || value.name !== undefined, { message: "An actor model override must identify an actor site or name", });
export const WorkflowActorModelOverridesSchema = z.array(WorkflowActorModelOverrideSchema).max(128);
export type WorkflowActorModelOverrideInput = z.infer<typeof WorkflowActorModelOverrideSchema>;
