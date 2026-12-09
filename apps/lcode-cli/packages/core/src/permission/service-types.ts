import type { PermissionCapabilityGroup, CollaborationMode, ModelToolSideEffectScope, RiskLevel, ToolPermissionSpec } from "@lcode/contracts";
export interface PermissionContext {
  toolName: string;
  input: unknown;
  riskLevel: RiskLevel;
  mode: CollaborationMode;
  planEnabled?: boolean;
  prePlanMode?: Exclude<CollaborationMode, "plan">;
  workingDirectory?: string;
}
export interface PermissionToolCapability {
  allowedInPlanMode?: boolean;
  alwaysAsk?: boolean;
  approvalSource?: "user";
  readOnly?: boolean;
  destructive?: boolean;
  requiresUserInteraction?: boolean;
  sideEffectScope?: ModelToolSideEffectScope;
  riskLevel?: RiskLevel;
  needsApproval?: boolean;
  permissionCapabilityGroup?: PermissionCapabilityGroup;
  permission?: ToolPermissionSpec;
}
export type PermissionBehavior = "allow" | "ask" | "deny";
export interface PermissionDecisionResult {
  decision: PermissionBehavior;
  allowed: boolean;
  reason?: string;
  modifiedInput?: unknown;
  escalated: boolean;
  mode: CollaborationMode;
  ruleId: string;
  riskLevel: RiskLevel;
  sideEffectScope?: ModelToolSideEffectScope;
  alwaysAsk?: boolean;
  approvalSource?: "user";
}
export interface ResolvedPermissionCapability {
  allowedInPlanMode: boolean;
  alwaysAsk: boolean;
  approvalSource?: "user";
  permissionReason?: string;
  readOnly: boolean;
  destructive: boolean;
  requiresUserInteraction: boolean;
  sideEffectScope: ModelToolSideEffectScope;
  riskLevel: RiskLevel;
  needsApproval: boolean;
  permissionCapabilityGroup?: PermissionCapabilityGroup;
  permissionName?: string;
}
export interface PermissionConfig {
  allowedTools: Set<string>;
  disallowedTools: Set<string>;
  autoApproveHighRisk: boolean;
  allowMediumRiskInAutoMode: boolean;
}
export const defaultPermissionConfig: PermissionConfig = { allowedTools: new Set(), disallowedTools: new Set(), autoApproveHighRisk: false, allowMediumRiskInAutoMode: false, };
