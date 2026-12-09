import { z } from "zod";
const LCODE_PROVIDERS = ["glm"] as const;
export const lcodeProviderSchema = z.enum(LCODE_PROVIDERS);
export type LCodeProvider = (typeof LCODE_PROVIDERS)[number];
