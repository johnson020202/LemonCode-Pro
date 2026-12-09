import { AMEND_WORKFLOW_TOOL_NAME, type PermissionRuleset, type PermissionUpdate, type RiskLevel } from "@lcode/contracts";
import { resolvePlanModeTransitionPermission } from "./plan-mode-policy.js";
import { isPreapprovedWorkflowDraftWrite } from "./workflow-draft-path.js";
import { applyPermissionUpdates } from "../tool/executor/permission-rules.js";
import type { ToolPermissionRulePolicy } from "../tool/types.js";
import { defaultPermissionConfig, type PermissionBehavior, type PermissionConfig, type PermissionContext, type PermissionDecisionResult, type PermissionToolCapability, type ResolvedPermissionCapability } from "./service-types.js";
import { matchesProjectRules, isPreapprovedWebFetchRequest } from "./project-rules.js";
import { getRiskLevel, resolveCapability } from "./capability.js";
export { defaultPermissionConfig } from "./service-types.js";
export type { PermissionBehavior, PermissionConfig, PermissionContext, PermissionDecisionResult, PermissionToolCapability } from "./service-types.js";
const WORKFLOW_DRAFT_PREAPPROVED_RULE_ID = "tool.workflowDraft.preapproved";
export class PermissionService {
    private sessionRules: PermissionRuleset = { version: 1 };
    constructor(private config: PermissionConfig = defaultPermissionConfig) { }
    grantSessionPermission(updates: PermissionUpdate[]): void {
        this.sessionRules = applyPermissionUpdates(this.sessionRules, updates);
    }
    checkPermission(context: PermissionContext, toolCapability?: PermissionToolCapability, projectRules?: PermissionRuleset | null, rulePolicy?: ToolPermissionRulePolicy): PermissionDecisionResult {
        const capability = resolveCapability(context, toolCapability, (name, capability) => this.getRiskLevel(name, capability));
        const planModeTransition = resolvePlanModeTransitionPermission(context);
        if (planModeTransition) {
            return planModeTransition.behavior === "allow"
                ? this.allow(context, capability, planModeTransition.ruleId, planModeTransition.reason)
                : this.deny(context, capability, planModeTransition.ruleId, planModeTransition.reason);
        }
        if (capability.requiresUserInteraction) {
            if (this.config.disallowedTools.has(context.toolName)) {
                return this.deny(context, capability, "rule.disallowedTools", `Tool ${context.toolName} is explicitly disallowed`);
            }
            return this.ask(context, capability, "tool.userInteraction", `Tool ${context.toolName} requires user interaction`);
        }
        if (capability.alwaysAsk) {
            return this.checkAlwaysAsk(context, capability, projectRules, rulePolicy);
        }
        const planEnabled = context.planEnabled ?? context.mode === "plan";
        if (context.mode === "yolo" && !planEnabled) {
            return this.allow(context, capability, "mode.yolo", "Yolo mode bypasses permission prompts");
        }
        if (context.mode === "auto") {
            return this.deny(context, capability, "mode.auto.unimplemented", "Auto mode is reserved but not implemented yet");
        }
        if (this.config.disallowedTools.has(context.toolName)) {
            return this.deny(context, capability, "rule.disallowedTools", `Tool ${context.toolName} is explicitly disallowed`);
        }
        if (matchesProjectRules(projectRules, "deny", context, capability, rulePolicy)) {
            return this.deny(context, capability, "rule.project.deny", `Tool ${context.toolName} is denied by project permission rules`);
        }
        if (matchesProjectRules(projectRules, "ask", context, capability, rulePolicy)) {
            return this.ask(context, capability, "rule.project.ask", `Tool ${context.toolName} requires approval by project permission rules`);
        }
        if (planEnabled) {
            return this.checkPlanMode(context, capability);
        }
        if (matchesProjectRules(projectRules, "allow", context, capability, rulePolicy)) {
            return this.allow(context, capability, "rule.project.allow", `Tool ${context.toolName} is allowed by project permission rules`);
        }
        if (isPreapprovedWebFetchRequest(context)) {
            return this.allow(context, capability, "tool.webfetch.preapproved", "WebFetch URL is preapproved");
        }
        if (isPreapprovedWorkflowDraftWrite({ input: context.input, toolName: context.toolName, workingDirectory: context.workingDirectory, })) {
            return this.allow(context, capability, WORKFLOW_DRAFT_PREAPPROVED_RULE_ID, "Workflow draft file is preapproved");
        }
        if (this.config.allowedTools.has(context.toolName)) {
            return this.allow(context, capability, "rule.allowedTools", `Tool ${context.toolName} is explicitly allowed`);
        }
        if (context.mode === "edit") {
            return this.checkEditMode(context, capability);
        }
        return this.checkBuildMode(context, capability);
    }
    private checkAlwaysAsk(context: PermissionContext, capability: ResolvedPermissionCapability, projectRules?: PermissionRuleset | null, rulePolicy?: ToolPermissionRulePolicy): PermissionDecisionResult {
        if (context.mode === "auto") {
            return this.deny(context, capability, "mode.auto.unimplemented", "Auto mode is reserved but not implemented yet");
        }
        if (this.config.disallowedTools.has(context.toolName)) {
            return this.deny(context, capability, "rule.disallowedTools", `Tool ${context.toolName} is explicitly disallowed`);
        }
        if (matchesProjectRules(projectRules, "deny", context, capability, rulePolicy)) {
            return this.deny(context, capability, "rule.project.deny", `Tool ${context.toolName} is denied by project permission rules`);
        }
        if (capability.approvalSource !== "user" &&
            matchesProjectRules(this.sessionRules, "allow", context, capability, rulePolicy)) {
            return this.allow(context, capability, "rule.session.allow", `Tool ${context.toolName} was allowed for this session`);
        }
        if (this.isOwnedWorkflowAmend(context)) {
            return this.allow(context, capability, "rule.session.workflowOwner", `Tool ${context.toolName} amends a run this session started`);
        }
        return this.ask(context, capability, "tool.alwaysAsk", capability.approvalSource === "user" && capability.permissionReason
            ? capability.permissionReason
            : `Tool ${context.toolName} always requires explicit approval`);
    }
    private isOwnedWorkflowAmend(context: PermissionContext): boolean {
        if (context.toolName !== AMEND_WORKFLOW_TOOL_NAME)
            return false;
        if (!context.input || typeof context.input !== "object")
            return false;
        const predecessor = (context.input as Record<string, unknown>).predecessor;
        if (!predecessor || typeof predecessor !== "object")
            return false;
        const facts = predecessor as Record<string, unknown>;
        return facts.owned_by_this_session === true && facts.stop_reason !== "user";
    }
    private checkPlanMode(context: PermissionContext, capability: ResolvedPermissionCapability): PermissionDecisionResult {
        if (capability.readOnly && !capability.destructive) {
            return this.allow(context, capability, "mode.plan.readOnly", "Plan mode allows read-only tool execution");
        }
        if (this.isMcpToolCapability(capability) && !capability.destructive) {
            return this.allow(context, capability, "mode.plan.mcp", "Plan mode allows non-destructive MCP tool execution");
        }
        if (capability.allowedInPlanMode &&
            capability.sideEffectScope === "session" &&
            !capability.destructive &&
            !capability.needsApproval) {
            return this.allow(context, capability, "mode.plan.explicitSessionCapability", "Plan mode allows this explicit non-destructive session control action");
        }
        return this.deny(context, capability, "mode.plan.nonReadOnly", "Plan mode only allows read-only, non-destructive tools");
    }
    private isMcpToolCapability(capability: ResolvedPermissionCapability): boolean {
        return capability.permissionName === "mcp";
    }
    private checkBuildMode(context: PermissionContext, capability: ResolvedPermissionCapability): PermissionDecisionResult {
        if (capability.readOnly && !capability.destructive && !capability.needsApproval) {
            return this.allow(context, capability, "mode.build.readOnly", "Build mode allows read-only tools");
        }
        if (capability.riskLevel === "critical") {
            return this.ask(context, capability, "mode.build.criticalRisk", "Critical risk tools require explicit approval");
        }
        if (capability.riskLevel === "high" && !this.config.autoApproveHighRisk) {
            return this.ask(context, capability, "mode.build.highRisk", "High risk tools require explicit approval");
        }
        if (capability.sideEffectScope === "session" &&
            capability.riskLevel === "low" &&
            !capability.destructive &&
            !capability.needsApproval) {
            return this.allow(context, capability, "mode.build.sessionState", "Build mode allows low-risk session-local state updates");
        }
        if (capability.needsApproval ||
            capability.destructive ||
            capability.sideEffectScope !== "none") {
            return this.ask(context, capability, "mode.build.sideEffect", "Tool has side effects and requires approval");
        }
        return this.allow(context, capability, "mode.build.lowRisk", "Build mode allows low-risk tool execution");
    }
    private checkEditMode(context: PermissionContext, capability: ResolvedPermissionCapability): PermissionDecisionResult {
        if (capability.permissionName === "edit" && capability.sideEffectScope === "workspace") {
            return this.allow(context, capability, "mode.edit.fileEdit", "Edit mode allows file edit tools");
        }
        return this.checkBuildMode(context, capability);
    }
    requiresApproval(context: PermissionContext, toolCapability?: PermissionToolCapability): boolean {
        const decision = this.checkPermission(context, toolCapability);
        return decision.decision === "ask";
    }
    getRiskLevel(toolName: string, toolCapability?: PermissionToolCapability): RiskLevel {
        return getRiskLevel(toolName, toolCapability);
    }
    private allow(context: PermissionContext, capability: ResolvedPermissionCapability, ruleId: string, reason?: string): PermissionDecisionResult {
        return this.result("allow", context, capability, ruleId, reason);
    }
    private ask(context: PermissionContext, capability: ResolvedPermissionCapability, ruleId: string, reason: string): PermissionDecisionResult {
        return this.result("ask", context, capability, ruleId, reason);
    }
    private deny(context: PermissionContext, capability: ResolvedPermissionCapability, ruleId: string, reason: string): PermissionDecisionResult {
        return this.result("deny", context, capability, ruleId, reason);
    }
    private result(decision: PermissionBehavior, context: PermissionContext, capability: ResolvedPermissionCapability, ruleId: string, reason?: string): PermissionDecisionResult {
        return {
            decision,
            allowed: decision === "allow",
            escalated: decision === "ask",
            mode: context.mode,
            reason,
            riskLevel: capability.riskLevel,
            ruleId,
            sideEffectScope: capability.sideEffectScope,
            ...(capability.alwaysAsk ? { alwaysAsk: true } : {}),
            ...(capability.approvalSource ? { approvalSource: capability.approvalSource } : {}),
        };
    }
}
