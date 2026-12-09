import type { PermissionDecision } from "../events/session.events.js";
import type { ModelToolSideEffectScope } from "../model/index.js";
import type { CollaborationMode, RiskLevel } from "./session.port.js";
import type { InteractionRequestOrigin, SessionId, ToolCallId, TraceId, TurnId } from "./shared.js";
export type PermissionRuleBehavior = "allow" | "deny" | "ask";
export const PermissionCapabilityGroup = { OfficialCua: "official_cua", } as const;
export type PermissionCapabilityGroup = (typeof PermissionCapabilityGroup)[keyof typeof PermissionCapabilityGroup];
export interface PermissionRuleValue { toolName: string; ruleContent?: string; }
export interface PermissionRuleset {
    version?: 1;
    allow?: PermissionRuleValue[];
    deny?: PermissionRuleValue[];
    ask?: PermissionRuleValue[];
    mode?: CollaborationMode;
    [key: string]: unknown;
}
export type PermissionUpdate = { type: "addRules"; behavior: PermissionRuleBehavior; rules: PermissionRuleValue[]; };
export type PermissionBrokerReasonSource = "plan_approval_feedback" | "workflow_refine_feedback";
export type PermissionOptionsPolicy = "no-always-allow" | "session-always-allow";
export interface PermissionBrokerRequest {
    requestId: string;
    sessionId: SessionId;
    turnId?: TurnId;
    traceId: TraceId;
    toolCallId: ToolCallId;
    toolName: string;
    input: unknown;
    mode: CollaborationMode;
    ruleId: string;
    reason: string;
    riskLevel: RiskLevel;
    sideEffectScope?: ModelToolSideEffectScope;
    suggestedPermissionUpdates?: PermissionUpdate[];
    optionsPolicy?: PermissionOptionsPolicy;
    requestedAt: Date;
    origin?: InteractionRequestOrigin;
}
export interface PermissionBrokerResult {
    decision: PermissionDecision;
    reason?: string;
    preserveReasonFormatting?: boolean;
    reasonSource?: PermissionBrokerReasonSource;
    modifiedInput?: unknown;
    permissionUpdates?: PermissionUpdate[];
    sessionPermissionUpdates?: PermissionUpdate[];
    resolvedAt?: Date;
}
export interface PermissionBrokerRequestOptions { claimResponse?: () => boolean; signal?: AbortSignal; timeoutMs?: number; }
export interface PermissionBrokerPort {
    requestPermission(request: PermissionBrokerRequest, options?: PermissionBrokerRequestOptions): Promise<PermissionBrokerResult>;
}
