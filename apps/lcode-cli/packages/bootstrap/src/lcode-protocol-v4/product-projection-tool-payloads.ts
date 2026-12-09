import type { ToolResultDisplayPayload } from "@lcode/contracts";
import type { ToolCallDisplay, UserInputQuestionPayload } from "@lcode/shared/lcode-protocol-v4";
export function isAskUserQuestionToolName(value: string | undefined): boolean {
    return value === "AskUserQuestion";
}
export function toProtocolToolCallDisplay(display: ToolResultDisplayPayload | undefined): ToolCallDisplay | undefined {
    if (!display)
        return undefined;
    switch (display.kind) {
        case "node_repl_images":
        case "task_output":
        case "respond_to_coordinator":
        case "mcp_tool":
        case "create_workflow":
        case "get_workflow_run":
        case "list_workflow_runs":
        case "eval_workflow_snippet":
        case "saved_workflow_list":
        case "list_models":
        case "resume_workflow_run":
            return display;
        default:
            return undefined;
    }
}
export function stringifyToolInput(input: unknown): string {
    try {
        return JSON.stringify(input ?? {}) ?? "{}";
    }
    catch {
        return "{}";
    }
}
export function isExitPlanModeToolName(value: string | undefined): boolean {
    return value === "ExitPlanMode";
}
export function createExitPlanModeApprovalQuestion(reason: string): UserInputQuestionPayload {
    return {
        question: reason,
        header: "Plan",
        options: [
            { value: "approve", label: "Approve", description: "Exit plan mode and start implementation.", },
        ],
    };
}
export function readAskUserQuestionPayloadQuestions(input: unknown): UserInputQuestionPayload[] {
    const rawQuestions = readRawAskUserQuestions(input);
    return rawQuestions
        .map(normalizeAskUserQuestionPayloadQuestion)
        .filter((question): question is UserInputQuestionPayload => question !== null);
}
function readRawAskUserQuestions(input: unknown): unknown[] {
    if (!isPlainRecord(input)) {
        return [];
    }
    if (Array.isArray(input.questions)) {
        return input.questions;
    }
    return typeof input.question === "string" && Array.isArray(input.options) ? [input] : [];
}
function normalizeAskUserQuestionPayloadQuestion(value: unknown): UserInputQuestionPayload | null {
    if (!isPlainRecord(value)) {
        return null;
    }
    const question = nonEmptyString(value.question);
    const header = nonEmptyString(value.header) ?? question;
    const rawOptions = Array.isArray(value.options) ? value.options : [];
    const options = rawOptions
        .map(normalizeAskUserQuestionPayloadOption)
        .filter((option): option is UserInputQuestionPayload["options"][number] => option !== null);
    if (!question || !header || options.length === 0) {
        return null;
    }
    return { question, header, options, ...(value.multiSelect === true ? { multiSelect: true } : {}), };
}
function normalizeAskUserQuestionPayloadOption(value: unknown): UserInputQuestionPayload["options"][number] | null {
    if (!isPlainRecord(value)) {
        return null;
    }
    const label = nonEmptyString(value.label) ?? nonEmptyString(value.value);
    const optionValue = nonEmptyString(value.value) ?? label;
    if (!label || !optionValue) {
        return null;
    }
    return {
        value: optionValue,
        label,
        ...(typeof value.description === "string" ? { description: value.description } : {}),
        ...(typeof value.preview === "string" ? { preview: value.preview } : {}),
    };
}
function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function nonEmptyString(value: unknown): string | undefined {
    return typeof value === "string" && value.length > 0 ? value : undefined;
}
