import { CoreErrorType, SUBMIT_RESULT_TOOL_NAME, SubmitResultInputJsonSchema, SubmitResultInputSchema, SubmitResultOutputJsonSchema, SubmitResultOutputSchema, createCoreError, typedSubmitResultInputSchema, type JsonSchema, type SubmitResultInput, type SubmitResultOutput, type SubmitViolation, type TraceContext } from "@lcode/contracts";
import type { ToolEntry, ToolHandler, ToolHandlerFailure } from "../types.js";
const MAX_SUBMIT_RESULT_MODEL_BYTES = 16000;
const SUBMIT_RESULT_REJECTED_ERROR_CODE = 1;
const submitResultHandler: ToolHandler = async (input, context) => {
    const parsed = SubmitResultInputSchema.parse(input) as SubmitResultInput;
    if (!context.workflowSubmitPort) {
        throw createCoreError(CoreErrorType.ConfigurationError, "Workflow submit port is not configured for submit_result", {
            context: { toolCallId: context.toolCallId, toolName: SUBMIT_RESULT_TOOL_NAME, },
            recoverable: false,
        });
    }
    const verdict = await context.workflowSubmitPort.respond({ toolCallId: context.toolCallId, result: parsed.result, trace: resolveToolTraceContext(context), });
    if (verdict.accept) {
        return { status: "accepted" } satisfies SubmitResultOutput;
    }
    return submitResultRejection(verdict.violations);
};
export function createSubmitResultToolEntry(resultSchema?: JsonSchema): ToolEntry {
    const typed = resultSchema !== undefined;
    const requiredFields = Array.isArray(resultSchema?.required)
        ? resultSchema.required.filter((field): field is string => typeof field === "string")
        : [];
    return {
        capability: "Submit the structured terminal result for a workflow subagent's ask",
        metadata: {
            name: SUBMIT_RESULT_TOOL_NAME,
            description: typed
                ? [
                    "Submit the complete structured result for the current ask. The `result` argument must match this tool's schema; do not submit a partial object or add undeclared fields.",
                    ...(requiredFields.length
                        ? [`Required fields inside result: ${JSON.stringify(requiredFields)}.`]
                        : []),
                    "After a validation rejection, resubmit the entire corrected result, preserving every required field, not just the fields named in the error.",
                ].join(" ")
                : "Submit the structured result for the current ask. The required JSON shape is described in the ask instructions.",
            readOnly: false,
            destructive: false,
            concurrentSafe: false,
            stopTurnOnSuccess: true,
            maxOutputBytes: MAX_SUBMIT_RESULT_MODEL_BYTES,
            sideEffectScope: "session",
            riskLevel: "low",
            needsApproval: false,
        },
        handler: submitResultHandler,
        formatModelContent: formatSubmitResultModelContent,
        inputSchema: typed ? typedSubmitResultInputSchema(resultSchema) : SubmitResultInputJsonSchema,
        ...(typed ? { strict: true } : {}),
        outputSchema: SubmitResultOutputJsonSchema,
        runtimeInputSchema: SubmitResultInputSchema,
        runtimeOutputSchema: SubmitResultOutputSchema,
        permission: {
            permission: "workflow.submitResult",
            reason: "submit_result delivers the subagent's terminal result to the workflow engine",
            riskLevel: "low",
            sideEffectScope: "session",
            needsApproval: false,
            patternSources: ["toolName"],
            alwaysAllowPatternSources: ["toolName"],
            denyPriority: "beforeAsk",
        },
        resultBudget: {
            maxInlineBytes: MAX_SUBMIT_RESULT_MODEL_BYTES,
            maxModelBytes: MAX_SUBMIT_RESULT_MODEL_BYTES,
            strategy: "truncate",
            preview: { maxBytes: MAX_SUBMIT_RESULT_MODEL_BYTES, direction: "head", },
        },
        timeout: { kind: "none", },
        cancellation: {
            supported: true,
            cleanup: "none",
            userVisibleMessage: "submit_result was cancelled before the engine returned a verdict",
        },
        trace: { required: true, propagateToAdapters: true, recordInput: "summary", recordOutput: "summary", },
    };
}
export const submitResultToolEntry: ToolEntry = createSubmitResultToolEntry();
function submitResultRejection(violations: readonly SubmitViolation[]): ToolHandlerFailure {
    return { result: false, errorCode: SUBMIT_RESULT_REJECTED_ERROR_CODE, message: formatSubmitViolations(violations), };
}
function formatSubmitViolations(violations: readonly SubmitViolation[]): string {
    const header = "The submitted result does not match the required schema:";
    if (violations.length === 0) {
        return `${header}\n(no details provided)`;
    }
    const lines = violations.map((violation) => `${violation.path}: expected ${violation.expected}, got ${violation.got}`);
    return [header, ...lines].join("\n");
}
function formatSubmitResultModelContent(output: unknown): string {
    const parsed = SubmitResultOutputSchema.safeParse(output);
    if (!parsed.success)
        return "submit_result returned an invalid result.";
    return "The result was accepted.";
}
function resolveToolTraceContext(context: Parameters<ToolHandler>[1]): TraceContext {
    return (context.traceContext ?? {
        traceId: context.traceId,
        spanId: context.spanId,
        parentSpanId: context.parentSpanId,
        sessionId: context.sessionId,
        turnId: context.turnId,
    });
}
