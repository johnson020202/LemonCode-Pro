export const LCODE_KNOWN_TOOL_NAMES = [
    "Read",
    "Write",
    "Edit",
    "ApplyPatch",
    "Bash",
    "Glob",
    "Grep",
    "WebFetch",
    "WebSearch",
    "web_search",
    "TodoRead",
    "TodoWrite",
    "GoalRead",
    "ReadSessionContext",
    "AskUserQuestion",
    "SendMessage",
    "RespondToCoordinator",
    "TaskOutput",
    "TaskStop",
    "js",
    "js_reset",
    "js_add_node_module_dir",
    "mcp__node_repl__js",
    "mcp__node_repl__js_reset",
    "mcp__node_repl__js_add_node_module_dir",
    "Agent",
    "Task",
    "Skill",
    "CreateWorkflow",
    "AmendWorkflow",
    "submit_result",
] as const;
export type LCodeKnownToolName = (typeof LCODE_KNOWN_TOOL_NAMES)[number];
export type LCodeToolFamily = "file-read" | "file-write" | "shell" | "search" | "todo" | "ask-user-question" | "agent" | "skill" | "goal" | "session-context" | "message" | "task-control" | "node-repl" | "workflow";
const TOOL_FAMILY_BY_NAME: Record<LCodeKnownToolName, LCodeToolFamily> = {
    Read: "file-read",
    Write: "file-write",
    Edit: "file-write",
    ApplyPatch: "file-write",
    Bash: "shell",
    Glob: "search",
    Grep: "search",
    WebFetch: "search",
    WebSearch: "search",
    web_search: "search",
    TodoRead: "todo",
    TodoWrite: "todo",
    GoalRead: "goal",
    ReadSessionContext: "session-context",
    AskUserQuestion: "ask-user-question",
    SendMessage: "message",
    RespondToCoordinator: "message",
    TaskOutput: "task-control",
    TaskStop: "task-control",
    js: "node-repl",
    js_reset: "node-repl",
    js_add_node_module_dir: "node-repl",
    mcp__node_repl__js: "node-repl",
    mcp__node_repl__js_reset: "node-repl",
    mcp__node_repl__js_add_node_module_dir: "node-repl",
    Agent: "agent",
    Task: "agent",
    Skill: "skill",
    CreateWorkflow: "workflow",
    AmendWorkflow: "workflow",
    submit_result: "workflow",
};
const TOOL_NAME_BY_LOWER = new Map<string, LCodeKnownToolName>(LCODE_KNOWN_TOOL_NAMES.map((toolName) => [toolName.toLowerCase(), toolName]));
export function normalizeLCodeToolName(value: string | null | undefined): LCodeKnownToolName | null {
    const normalized = value?.trim();
    if (!normalized) {
        return null;
    }
    return TOOL_NAME_BY_LOWER.get(normalized.toLowerCase()) ?? null;
}
export function getLCodeToolFamilyForName(value: string | null | undefined): LCodeToolFamily | null {
    const toolName = normalizeLCodeToolName(value);
    return toolName ? TOOL_FAMILY_BY_NAME[toolName] : null;
}
export function isLCodeToolFamily(value: string | null | undefined, family: LCodeToolFamily): boolean {
    return getLCodeToolFamilyForName(value) === family;
}
export function isLCodeFileContentWriteToolName(value: string | null | undefined): boolean {
    return normalizeLCodeToolName(value) === "Write";
}
