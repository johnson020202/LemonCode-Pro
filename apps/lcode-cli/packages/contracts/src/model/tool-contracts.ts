import type { ProviderNativeToolSpec, ToolExecutionMode, ToolPermissionSpec, ToolResultBudget } from "../tools/contract.js";
import type { JsonSchema } from "./protocol-identity.js";
export interface ModelToolExecutionContext {
    toolCallId: string;
    abortSignal?: AbortSignal;
    traceId?: string;
    metadata?: Record<string, unknown>;
}
export type ModelToolSideEffectScope = "none" | "workspace" | "git" | "network" | "system" | "session" | "userInteraction";
export interface ModelToolContract {
    name: string;
    description?: string;
    capability?: string;
    executionMode?: ToolExecutionMode;
    providerNative?: ProviderNativeToolSpec;
    inputSchema: JsonSchema;
    outputSchema?: JsonSchema;
    strict?: boolean;
    readOnly?: boolean;
    destructive?: boolean;
    concurrentSafe?: boolean;
    requiresUserInteraction?: boolean;
    maxOutputBytes?: number;
    timeoutMs?: number;
    needsApproval?: boolean;
    sideEffectScope?: ModelToolSideEffectScope;
    permission?: ToolPermissionSpec;
    resultBudget?: ToolResultBudget;
    execute?: (input: unknown, context: ModelToolExecutionContext) => Promise<unknown> | unknown;
}
export type ModelToolChoice = "auto" | "none" | "required" | { type: "tool"; toolName: string; };
