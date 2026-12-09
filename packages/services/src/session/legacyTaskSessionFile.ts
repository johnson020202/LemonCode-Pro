import type { LCodeSessionFile, LCodeTaskMeta } from "@lcode/shared";
import { lcodeSessionFileSchema, lcodeTaskMetaSchema, lcodeTaskModeSchema } from "@lcode/shared";
export type LegacyTaskSessionFile = Omit<LCodeSessionFile, "meta"> & { meta: Omit<LCodeTaskMeta, "mode"> & { mode?: LCodeTaskMeta["mode"] }; };
const legacyTaskSessionFileSchema = lcodeSessionFileSchema.extend({ meta: lcodeTaskMetaSchema.extend({ mode: lcodeTaskModeSchema.optional(), }), });
export function parseLegacyTaskSessionFile(input: unknown): LegacyTaskSessionFile {
  return legacyTaskSessionFileSchema.parse(input);
}
export function safeParseLegacyTaskSessionFile(input: unknown) {
  return legacyTaskSessionFileSchema.safeParse(input);
}
