import { z } from "zod";
export const ModelToolInputErrorSchema = z
  .object({ code: z.enum(["invalid_json", "null_input"]), inputLength: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(), })
  .strict();
export type ModelToolInputError = z.infer<typeof ModelToolInputErrorSchema>;
