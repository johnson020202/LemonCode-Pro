import type { ModelToolSideEffectScope, PermissionBrokerResult } from "@lcode/contracts";
import type { PermissionToolCapability } from "../../permission/service.js";
import type { ToolEntry, ToolRuntimePermissionCapabilityContext } from "../types.js";
import type { ToolExecutorDeps } from "./types.js";
export function scopePermissionApprovalResult(result: PermissionBrokerResult, approvalSource: PermissionToolCapability["approvalSource"]): PermissionBrokerResult {
    return approvalSource === "user"
        ? { ...result, permissionUpdates: undefined, sessionPermissionUpdates: undefined }
        : result;
}
export function resolveRuntimePermissionCapability(entry: ToolEntry, input: unknown, context: ToolRuntimePermissionCapabilityContext): PermissionToolCapability {
    const runtimeCapability = entry.resolvePermissionCapability?.(input, context);
    return {
        ...entry.metadata,
        ...runtimeCapability,
        permissionCapabilityGroup: entry.permissionCapabilityGroup,
        permission: { ...entry.permission, ...runtimeCapability?.permission, },
    };
}
export function resolveToolCallCapabilityFlags(deps: ToolExecutorDeps, entry: ToolEntry, input: unknown): { readOnly?: boolean; sideEffectScope?: ModelToolSideEffectScope; } {
    const capability = resolveRuntimePermissionCapability(entry, input, resolveRuntimePermissionContext(deps));
    return { readOnly: capability.readOnly, sideEffectScope: capability.sideEffectScope };
}
export function resolveRuntimePermissionContext(deps: ToolExecutorDeps): ToolRuntimePermissionCapabilityContext {
    return { runtimeScope: deps.runtimeScope, workingDirectory: deps.getWorkingDirectory(), workspaceRoot: deps.getWorkspaceRoot(), };
}
