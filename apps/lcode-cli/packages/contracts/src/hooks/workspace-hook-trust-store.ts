export { WORKSPACE_HOOK_TRUST_STORE_SCHEMA_VERSION, workspaceHookTrustRecordSchema, workspaceHookTrustStoreFileSchema } from "@lcode/shared/workspace-hook-trust-store-file";
export type { WorkspaceHookTrustRecord, WorkspaceHookTrustStoreFile } from "@lcode/shared/workspace-hook-trust-store-file";
import { z } from "zod";
const nonEmptyStringSchema = z.string().trim().min(1);
export const workspaceHookPolicySchema = z.discriminatedUnion("mode", [
  z
    .object({ mode: z.literal("deny"), reason: nonEmptyStringSchema, policyRevision: nonEmptyStringSchema, })
    .strict(),
  z
    .object({ mode: z.literal("user_decides"), policyRevision: nonEmptyStringSchema, })
    .strict(),
  z
    .object({ mode: z.literal("allow_trusted_only"), reason: nonEmptyStringSchema.optional(), policyRevision: nonEmptyStringSchema, })
    .strict(),
]);
export type WorkspaceHookPolicy = z.infer<typeof workspaceHookPolicySchema>;
