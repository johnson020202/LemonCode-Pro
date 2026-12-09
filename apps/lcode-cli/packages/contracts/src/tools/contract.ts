import type { RiskLevel } from "../interfaces/session.port.js";
export type ToolSideEffectScope = "none" | "workspace" | "git" | "network" | "system" | "session" | "userInteraction";
export const WORKSPACE_MUTATING_SIDE_EFFECT_SCOPES: ReadonlySet<ToolSideEffectScope> = new Set<ToolSideEffectScope>(["workspace", "git", "system"]);
export function isWorkspaceMutatingToolCall(capability: { readOnly?: boolean | undefined; sideEffectScope?: ToolSideEffectScope | undefined; }): boolean {
    if (capability.readOnly === true)
        return false;
    return capability.sideEffectScope === undefined
        ? true
        : WORKSPACE_MUTATING_SIDE_EFFECT_SCOPES.has(capability.sideEffectScope);
}
const PROTOCOL_ONLY_SIDE_EFFECT_SCOPES: ReadonlySet<ToolSideEffectScope> = new Set<ToolSideEffectScope>(["session", "userInteraction"]);
export function isWorldTouchingToolCall(capability: { sideEffectScope?: ToolSideEffectScope | undefined; }): boolean {
    return capability.sideEffectScope === undefined
        ? true
        : !PROTOCOL_ONLY_SIDE_EFFECT_SCOPES.has(capability.sideEffectScope);
}
export type ToolPermissionPatternSource = "none" | "toolName" | "input" | "path" | "command" | "network" | "custom";
export type ToolResultBudgetStrategy = "inline" | "truncate" | "artifact";
export type ToolExecutionMode = "client" | "providerNative";
export interface ProviderNativeToolSpec {
    kind: "provider_native";
    logicalName: string;
    providerToolName: string;
    providerIds?: string[];
    args?: Record<string, unknown>;
    fallback: "disabled";
}
export interface ToolPermissionSpec {
    permission: string;
    reason: string;
    riskLevel: RiskLevel;
    sideEffectScope: ToolSideEffectScope;
    needsApproval: boolean;
    patternSources: ToolPermissionPatternSource[];
    alwaysAllowPatternSources?: ToolPermissionPatternSource[];
    denyPriority: "beforeAsk" | "afterStaticAllow";
    alwaysAsk?: true;
    approvalSource?: "user";
    askOptions?: { allowAlways: false | "session"; };
}
export interface ToolResultBudget {
    maxInlineBytes: number;
    maxModelBytes: number;
    strategy: ToolResultBudgetStrategy;
    preview?: { maxBytes?: number; maxLines?: number; direction?: "head" | "tail"; };
    artifact?: { enabled: boolean; retention?: "session" | "project" | "temporary"; };
}
export interface NoToolTimeoutPolicy { kind: "none"; }
export interface TimedToolTimeoutPolicy {
    kind?: "timed";
    defaultMs: number;
    maxMs?: number;
    allowCallOverride: boolean;
    cleanupGraceMs?: number;
}
export type ToolTimeoutPolicy = NoToolTimeoutPolicy | TimedToolTimeoutPolicy;
export interface ToolCancellationPolicy { supported: boolean; cleanup: "none" | "bestEffort" | "required"; userVisibleMessage: string; }
export interface ToolTracePolicy {
    required: true;
    propagateToAdapters: boolean;
    recordInput: "summary" | "full" | "none";
    recordOutput: "summary" | "full" | "none";
}
export interface ToolContractDeclaration {
    capability: string;
    executionMode?: ToolExecutionMode;
    providerNative?: ProviderNativeToolSpec;
    inputSchema: Record<string, unknown>;
    outputSchema: Record<string, unknown>;
    strict?: boolean;
    requiresUserInteraction?: boolean;
    permission: ToolPermissionSpec;
    resultBudget: ToolResultBudget;
    timeout: ToolTimeoutPolicy;
    cancellation: ToolCancellationPolicy;
    trace: ToolTracePolicy;
}
