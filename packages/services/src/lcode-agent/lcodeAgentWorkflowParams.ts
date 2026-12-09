import type { LCodeSavedWorkflowMeta, LCodeSavedWorkflowScope } from "@lcode/shared";
import type { LCodeAgentWorkspaceTarget } from "./lcodeAgentPluginParams.js";
export type LCodeAgentSavedWorkflowTarget =
  | (LCodeAgentWorkspaceTarget & { scope?: LCodeSavedWorkflowScope })
  | ({ scope: "global" } & Partial<LCodeAgentWorkspaceTarget>);
export type LCodeAgentListSavedWorkflowsParams = LCodeAgentSavedWorkflowTarget;
export type LCodeAgentGetSavedWorkflowParams = LCodeAgentSavedWorkflowTarget & { name: string; };
export type LCodeAgentUpdateSavedWorkflowMetaParams = LCodeAgentSavedWorkflowTarget & { name: string; meta: LCodeSavedWorkflowMeta; };
export type LCodeAgentDeleteSavedWorkflowParams = LCodeAgentSavedWorkflowTarget & { name: string; };
export type LCodeAgentListSavedWorkflowRunsParams = LCodeAgentSavedWorkflowTarget & { name?: string; limit: number; };
export type LCodeAgentMoveSavedWorkflowParams = LCodeAgentWorkspaceTarget & { name: string; };
