import { AMEND_WORKFLOW_TOOL_NAME, CREATE_WORKFLOW_DISPLAY_MAX_DIAGNOSTICS, CREATE_WORKFLOW_DISPLAY_MAX_MESSAGE_CHARS, CREATE_WORKFLOW_TOOL_NAME, CreateWorkflowOutputSchema, type ToolResultDisplayPayload } from "@lcode/contracts";
export function createCreateWorkflowDisplay(toolName: string, output: unknown): ToolResultDisplayPayload | undefined {
    if (toolName !== CREATE_WORKFLOW_TOOL_NAME && toolName !== AMEND_WORKFLOW_TOOL_NAME) {
        return undefined;
    }
    const parsed = CreateWorkflowOutputSchema.safeParse(output);
    if (!parsed.success)
        return undefined;
    const { causalityGraph, diagnostics, ok } = parsed.data;
    const errorCount = diagnostics.length;
    const bounded = diagnostics
        .slice(0, CREATE_WORKFLOW_DISPLAY_MAX_DIAGNOSTICS)
        .map((diagnostic) => ({
        line: diagnostic.line,
        column: diagnostic.column,
        code: diagnostic.code,
        message: diagnostic.message.slice(0, CREATE_WORKFLOW_DISPLAY_MAX_MESSAGE_CHARS),
    }));
    const truncated = errorCount > bounded.length;
    return {
        kind: "create_workflow",
        ok,
        errorCount,
        diagnostics: bounded,
        ...(causalityGraph === undefined ? {} : { causalityGraph }),
        ...(truncated ? { truncated: true } : {}),
    };
}
