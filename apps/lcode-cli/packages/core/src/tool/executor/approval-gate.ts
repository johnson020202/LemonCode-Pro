import { traceContextToLogContext, type PermissionOptionsPolicy, type ToolResultDisplayPayload, type TraceContext } from "@lcode/contracts";
import type { ExecutableToolCall, ToolEntry } from "../types.js";
import type { ToolExecutorDeps } from "./types.js";
import { resolveRuntimePermissionCapability, resolveRuntimePermissionContext } from "./permission-capability.js";
interface ResolvedToolApproval { gate: "ask" | "proceed"; display?: ToolResultDisplayPayload; optionsPolicy?: PermissionOptionsPolicy; }
function resolveOptionsPolicy(allowAlways: false | "session" | undefined): PermissionOptionsPolicy | undefined {
    switch (allowAlways) {
        case false:
            return "no-always-allow";
        case "session":
            return "session-always-allow";
        default:
            return undefined;
    }
}
export function resolveToolApproval(deps: ToolExecutorDeps, toolCall: ExecutableToolCall, entry: ToolEntry, executionInput: unknown, traceContext: TraceContext): ResolvedToolApproval {
    const permission = resolveRuntimePermissionCapability(entry, executionInput, resolveRuntimePermissionContext(deps)).permission;
    const optionsPolicy = permission?.approvalSource === "user"
        ? "no-always-allow"
        : resolveOptionsPolicy(permission?.askOptions?.allowAlways);
    if (permission?.approvalSource === "user")
        return { gate: "ask", optionsPolicy };
    if (!entry.prepareApproval) {
        return { gate: "ask", ...(optionsPolicy ? { optionsPolicy } : {}) };
    }
    try {
        const gate = entry.prepareApproval(executionInput);
        if (gate.gate === "proceed")
            return { gate: "proceed" };
        return { gate: "ask", ...(gate.display ? { display: gate.display } : {}), ...(optionsPolicy ? { optionsPolicy } : {}), };
    }
    catch (error) {
        deps.logger?.warn("Tool approval preview failed; asking without a preview", {
            ...traceContextToLogContext(traceContext),
            error: error instanceof Error ? error.message : String(error),
            event: "tool.permission.approval_preview_failed",
            module: "core.tool.executor",
            status: "failed",
            toolCallId: toolCall.id,
            toolName: toolCall.name,
        });
        return { gate: "ask", ...(optionsPolicy ? { optionsPolicy } : {}) };
    }
}
