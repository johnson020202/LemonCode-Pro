import type { EnterpriseCodingPlanProductDisplay } from "@/settings/model-provider-section/enterpriseCodingPlanProducts.js";
export type PurchaseAudience = "personal" | "team";
export interface EnterpriseCodingPlanProductGroup { key: string; title: string; products: EnterpriseCodingPlanProductDisplay[]; }
