import { CoreErrorType, createChildTraceContext, createCoreError, createRootTraceContext, getCurrentTraceContext, traceContextToLogContext, type ToolExecutionSpanWriter } from "@lcode/contracts";
import { normalizeToolExecutionInput, prepareInitialToolExecutionInput } from "../input-normalization.js";
import type { ExecutableToolCall, ToolExecutionResult } from "../types.js";
import type { BackgroundTaskTracker } from "./background-tasks.js";
import { createErrorResult, createPermissionErrorResult, createToolHandlerFailureError, isToolHandlerFailure } from "./errors.js";
import { emitToolCallError } from "./events.js";
import { runPreToolUseHooks } from "./hook-flow.js";
import { resolveToolPermission } from "./permission-flow.js";
import { runToolCallWithTelemetry } from "./telemetry.js";
import { withPlanExitDeniedTurnStop, withWorkflowRefineDeniedFollowUp } from "./turn-control.js";
import type { ToolExecuteOptions, ToolExecutorDeps } from "./types.js";
import { validateInitialModelToolInput, validateInput } from "./validation.js";
import { resolveToolEntryModelContract } from "../model-contract.js";
import { appendPreToolAdditionalContextsToErrorResult, errorCategoryForToolError } from "./call-result-policy.js";
import { executeAdmittedToolHandler } from "./call-handler-execution.js";
export async function executeToolCall(deps: ToolExecutorDeps, backgroundTasks: BackgroundTaskTracker, toolCall: ExecutableToolCall, options?: ToolExecuteOptions): Promise<ToolExecutionResult> {
    const totalStartedAt = Date.now();
    const entry = isEmptyToolName(toolCall.name) ? undefined : deps.registry.get(toolCall.name);
    const canonicalToolCall = entry && toolCall.name !== entry.metadata.name
        ? { ...toolCall, name: entry.metadata.name }
        : toolCall;
    const telemetryToolCall = entry ? canonicalToolCall : { ...toolCall, name: "unknown" };
    return runToolCallWithTelemetry(deps, telemetryToolCall, options, (telemetry) => executeToolCallImpl(deps, backgroundTasks, toolCall, totalStartedAt, options, telemetry));
}
async function executeToolCallImpl(deps: ToolExecutorDeps, backgroundTasks: BackgroundTaskTracker, toolCall: ExecutableToolCall, totalStartedAt: number, options?: ToolExecuteOptions, telemetry?: ToolExecutionSpanWriter): Promise<ToolExecutionResult> {
    const parentTraceContext = options?.traceContext ??
        getCurrentTraceContext() ??
        deps.traceContext ??
        createRootTraceContext({ sessionId: deps.sessionId, turnId: deps.turnId });
    const emptyToolName = isEmptyToolName(toolCall.name);
    const registeredEntry = emptyToolName ? undefined : deps.registry.get(toolCall.name);
    const model = options?.model ?? deps.model;
    const entry = registeredEntry
        ? resolveToolEntryModelContract(registeredEntry, { model, })
        : undefined;
    const canonicalToolCall = entry && toolCall.name !== entry.metadata.name
        ? { ...toolCall, name: entry.metadata.name }
        : toolCall;
    const traceContext = createChildTraceContext(parentTraceContext, {
        sessionId: deps.sessionId,
        turnId: deps.turnId,
        attributes: { toolCallId: canonicalToolCall.id, toolName: canonicalToolCall.name, },
    });
    const traceId = traceContext.traceId;
    const turnId = traceContext.turnId ?? deps.turnId;
    if (!entry) {
        const result = createErrorResult(toolCall, createCoreError(CoreErrorType.ToolNotFound, emptyToolName
            ? "Model returned an invalid tool call: tool name is empty."
            : `Tool not found: ${toolCall.name}`, { context: { toolCallId: toolCall.id, toolName: toolCall.name }, recoverable: false, }));
        if (emptyToolName) {
            result.modelContent = `<tool_use_error>Error: No such tool available: ${toolCall.name}</tool_use_error>`;
        }
        await emitToolCallError(deps, toolCall.id, traceContext, turnId, result.error);
        deps.logger?.warn("Tool call rejected because the tool is not registered", {
            ...traceContextToLogContext(traceContext),
            event: "tool.call.not_found",
            module: "core.tool.executor",
            status: "failed",
            toolCallId: toolCall.id,
            toolName: toolCall.name,
        });
        telemetry?.finishFailed("lookup", "configuration", result.error);
        return result;
    }
    const mode = deps.getMode();
    if (options?.signal?.aborted) {
        const result = createErrorResult(canonicalToolCall, createCoreError(CoreErrorType.ToolCancelled, "Tool execution cancelled"));
        telemetry?.finishCancelled("abort_signal");
        return result;
    }
    const preparedInitialInput = canonicalToolCall.inputError === undefined
        ? prepareInitialToolExecutionInput({ entry, input: canonicalToolCall.input, logger: deps.logger, })
        : { input: canonicalToolCall.input };
    let executionInput = preparedInitialInput.input;
    const initialInputValidation = validateInitialModelToolInput(executionInput, entry, preparedInitialInput.runtimeValidationIssues, canonicalToolCall.inputError);
    if (initialInputValidation) {
        const result = createErrorResult(canonicalToolCall, initialInputValidation);
        await emitToolCallError(deps, canonicalToolCall.id, traceContext, turnId, result.error);
        telemetry?.finishFailed("validation", "parse", result.error);
        return result;
    }
    const toolInputValidation = entry.validateInput?.(executionInput, { runtimeTaskRegistry: deps.runtimeTaskRegistry, });
    if (toolInputValidation && isToolHandlerFailure(toolInputValidation)) {
        const result = createErrorResult(canonicalToolCall, createToolHandlerFailureError(canonicalToolCall, toolInputValidation));
        await emitToolCallError(deps, canonicalToolCall.id, traceContext, turnId, result.error);
        telemetry?.finishFailed("validation", "parse", result.error);
        return result;
    }
    if (entry.resolveInput) {
        const workingDirectory = deps.getWorkingDirectory?.();
        const resolution = await entry.resolveInput(executionInput, {
            ...(workingDirectory === undefined ? {} : { workingDirectory }),
            runtimeTaskRegistry: deps.runtimeTaskRegistry,
            ...(deps.dynamicWorkflowRunPort === undefined
                ? {}
                : { dynamicWorkflowRunPort: deps.dynamicWorkflowRunPort }),
            ...(deps.modelCatalogPort === undefined ? {} : { modelCatalogPort: deps.modelCatalogPort }),
            sessionId: deps.sessionId,
        });
        if (isToolHandlerFailure(resolution)) {
            const result = createErrorResult(canonicalToolCall, createToolHandlerFailureError(canonicalToolCall, resolution));
            await emitToolCallError(deps, canonicalToolCall.id, traceContext, turnId, result.error);
            telemetry?.finishFailed("validation", "parse", result.error);
            return result;
        }
        executionInput = resolution.input;
    }
    const preToolHookResult = await runPreToolUseHooks(deps, canonicalToolCall, executionInput, entry, mode, traceContext, options?.signal);
    if (preToolHookResult.permissionBehavior === "deny" || preToolHookResult.preventContinuation) {
        const result = appendPreToolAdditionalContextsToErrorResult(withPlanExitDeniedTurnStop(createPermissionErrorResult(canonicalToolCall, preToolHookResult.hookPermissionDecisionReason ??
            preToolHookResult.stopReason ??
            "Blocked by PreToolUse hook", {
            decision: "deny",
            mode,
            reason: preToolHookResult.hookPermissionDecisionReason ?? preToolHookResult.stopReason,
            source: "hook.PreToolUse",
        }), { mode, planEnabled: deps.sessionModePort?.isPlanEnabled?.(), toolName: canonicalToolCall.name, }), preToolHookResult.additionalContexts);
        telemetry?.setPermissionDecision("denied");
        telemetry?.finishDenied("policy_denied");
        return result;
    }
    if (preToolHookResult.updatedInput !== undefined) {
        executionInput = normalizeToolExecutionInput({ entry, input: preToolHookResult.updatedInput, logger: deps.logger, source: "hook", });
        const hookInputValidation = validateInput(executionInput, entry);
        if (hookInputValidation) {
            const result = appendPreToolAdditionalContextsToErrorResult(createErrorResult(canonicalToolCall, hookInputValidation), preToolHookResult.additionalContexts);
            telemetry?.finishFailed("validation", "parse", result.error);
            return result;
        }
    }
    const permissionResult = await resolveToolPermission(deps, canonicalToolCall, entry, executionInput, preToolHookResult, mode, traceContext, options?.signal, telemetry);
    if (!permissionResult.allowed) {
        const result = appendPreToolAdditionalContextsToErrorResult(withWorkflowRefineDeniedFollowUp(withPlanExitDeniedTurnStop(permissionResult.result, { mode, planEnabled: deps.sessionModePort?.isPlanEnabled?.(), toolName: canonicalToolCall.name, }), { toolName: canonicalToolCall.name }), preToolHookResult.additionalContexts);
        if (result.error?.type === CoreErrorType.PermissionDenied) {
            telemetry?.finishDenied("user_denied");
        }
        else {
            telemetry?.finishFailed("permission", errorCategoryForToolError(result.error?.type), result.error);
        }
        return result;
    }
    executionInput = permissionResult.executionInput;
    const permissionWaitMs = permissionResult.permissionWaitMs;
    return executeAdmittedToolHandler({
        deps,
        backgroundTasks,
        canonicalToolCall,
        totalStartedAt,
        options,
        telemetry,
        entry,
        model,
        traceContext,
        traceId,
        turnId,
        executionInput,
        preToolHookResult,
        permissionWaitMs,
    });
}
function isEmptyToolName(toolName: string): boolean {
    return toolName.trim().length === 0;
}
