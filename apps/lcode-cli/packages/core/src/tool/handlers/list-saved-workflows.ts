import { LIST_SAVED_WORKFLOWS_TOOL_NAME, ListSavedWorkflowsInputJsonSchema, ListSavedWorkflowsInputSchema, ListSavedWorkflowsOutputJsonSchema, ListSavedWorkflowsOutputSchema, SAVED_WORKFLOW_PROJECT_DIR, type ListSavedWorkflowsOutput, type ModelMessageContent } from "@lcode/contracts";
import type { ToolEntry, ToolHandler } from "../types.js";
import { listSavedWorkflows } from "./saved-workflows/index.js";
const LIST_SAVED_WORKFLOWS_TIMEOUT_MS = 10000;
const LIST_SAVED_WORKFLOWS_MODEL_BYTES = 24000;
const LIST_SAVED_WORKFLOWS_DESCRIPTION = [
    `Lists the dynamic workflows saved in this project (\`${SAVED_WORKFLOW_PROJECT_DIR}/\`, keyed on the session's working directory) and the global archive (\`~/.lcode/workflows\`, available from every project). These are workflow DEFINITIONS you can run, not past runs — for the run history use ListWorkflowRuns instead.`,
    "",
    "- Each row gives the name, what the workflow does, when to reach for it, and the arguments it takes.",
    "- Run one by passing its name to CreateWorkflow as `saved: { name, args }`. The user still confirms the run.",
    "- Check here before writing a workflow from scratch: if the project already saved one that fits, running it beats rebuilding it.",
    "- `invalid` lists saved files that could not be read (usually a hand-edited metadata block). They are named so they can be fixed, not silently skipped.",
].join("\n");
const listSavedWorkflowsHandler: ToolHandler = async (input, context) => {
    ListSavedWorkflowsInputSchema.parse(input);
    const { entries, invalid } = listSavedWorkflows({ cwd: context.workingDirectory ?? "." });
    return { workflows: entries, ...(invalid.length > 0 ? { invalid } : {}), } satisfies ListSavedWorkflowsOutput;
};
function formatListSavedWorkflowsModelContent(output: unknown): ModelMessageContent {
    const parsed = ListSavedWorkflowsOutputSchema.safeParse(output);
    if (!parsed.success)
        return "ListSavedWorkflows returned an invalid result.";
    const { workflows, invalid } = parsed.data;
    if (workflows.length === 0 && (invalid?.length ?? 0) === 0) {
        return [
            "<saved_workflows count=\"0\">",
            `No reusable workflow templates were found in the project or global archive (${SAVED_WORKFLOW_PROJECT_DIR}/ and ~/.lcode/workflows/).`,
            "This list excludes drafts and run history. Running a workflow does not automatically save it as a template; use ListWorkflowRuns for run history.",
            "</saved_workflows>",
        ].join("\n");
    }
    const blocks = workflows.map((workflow) => {
        const lines = [ `<workflow name="${escapeAttribute(workflow.name)}" scope="${workflow.scope}">`, `  ${workflow.description}`, ];
        if (workflow.whenToUse !== undefined)
            lines.push(`  When to use: ${workflow.whenToUse}`);
        for (const [key, spec] of Object.entries(workflow.args ?? {})) {
            const notes = [
                spec.type,
                spec.required === true ? "required" : undefined,
                spec.default === undefined ? undefined : `default ${JSON.stringify(spec.default)}`,
            ].filter((note) => note !== undefined);
            const description = spec.description === undefined ? "" : ` — ${spec.description}`;
            lines.push(`  arg ${key} (${notes.join(", ")})${description}`);
        }
        lines.push("</workflow>");
        return lines.join("\n");
    });
    const invalidLines = (invalid ?? []).map((entry) => `<invalid path="${escapeAttribute(entry.path)}">${entry.reason}</invalid>`);
    return [ `<saved_workflows count="${workflows.length}">`, ...blocks, ...invalidLines, "</saved_workflows>", ].join("\n");
}
function escapeAttribute(value: string): string {
    return value.replaceAll("&", "&amp;").replaceAll("\"", "&quot;").replaceAll("<", "&lt;");
}
export const listSavedWorkflowsToolEntry: ToolEntry = {
    capability: "List the reusable dynamic-workflow definitions saved in this project",
    metadata: {
        name: LIST_SAVED_WORKFLOWS_TOOL_NAME,
        description: LIST_SAVED_WORKFLOWS_DESCRIPTION,
        readOnly: true,
        destructive: false,
        concurrentSafe: true,
        timeoutMs: LIST_SAVED_WORKFLOWS_TIMEOUT_MS,
        maxOutputBytes: LIST_SAVED_WORKFLOWS_MODEL_BYTES,
        sideEffectScope: "none",
        riskLevel: "low",
        needsApproval: false,
    },
    handler: listSavedWorkflowsHandler,
    inputSchema: ListSavedWorkflowsInputJsonSchema,
    outputSchema: ListSavedWorkflowsOutputJsonSchema,
    runtimeInputSchema: ListSavedWorkflowsInputSchema,
    runtimeOutputSchema: ListSavedWorkflowsOutputSchema,
    formatModelContent: formatListSavedWorkflowsModelContent,
    permission: {
        permission: "listSavedWorkflows",
        reason: "ListSavedWorkflows reads the saved workflow definitions of the current project",
        riskLevel: "low",
        sideEffectScope: "none",
        needsApproval: false,
        patternSources: ["toolName"],
        alwaysAllowPatternSources: ["toolName"],
        denyPriority: "beforeAsk",
    },
    resultBudget: {
        maxInlineBytes: LIST_SAVED_WORKFLOWS_MODEL_BYTES,
        maxModelBytes: LIST_SAVED_WORKFLOWS_MODEL_BYTES,
        strategy: "truncate",
        preview: { maxBytes: LIST_SAVED_WORKFLOWS_MODEL_BYTES, direction: "head", },
    },
    timeout: {
        kind: "timed",
        defaultMs: LIST_SAVED_WORKFLOWS_TIMEOUT_MS,
        maxMs: LIST_SAVED_WORKFLOWS_TIMEOUT_MS,
        allowCallOverride: false,
    },
    cancellation: {
        supported: false,
        cleanup: "none",
        userVisibleMessage: "ListSavedWorkflows scans the project's workflow directory synchronously and cannot be cancelled",
    },
    trace: { required: true, propagateToAdapters: false, recordInput: "summary", recordOutput: "summary", },
};
