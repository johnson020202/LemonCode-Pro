import { AMEND_WORKFLOW_TOOL_NAME, CREATE_WORKFLOW_TOOL_NAME, EVAL_WORKFLOW_SNIPPET_TOOL_NAME, GET_WORKFLOW_RUN_TOOL_NAME, LIST_MODELS_TOOL_NAME, LIST_SAVED_WORKFLOWS_TOOL_NAME, LIST_WORKFLOW_RUNS_TOOL_NAME, RESOLVE_WORKFLOW_QUESTION_TOOL_NAME, RESUME_WORKFLOW_RUN_TOOL_NAME, SAVE_WORKFLOW_TOOL_NAME, SUBMIT_RESULT_TOOL_NAME, type JsonSchema } from "@lcode/contracts";
import type { ToolEntry } from "../types.js";
import type { AgentProfile } from "../../subagent/profile.js";
import { readToolEntry } from "./read.js";
import { writeToolEntry } from "./write.js";
import { editToolEntry } from "./edit.js";
import { bashToolEntry, createBashToolEntry } from "./bash.js";
import type { BashTimeoutPolicy } from "../bash-timeout-policy.js";
import { createJsToolEntry, jsToolEntry } from "./node-repl.js";
import { globToolEntry } from "./glob.js";
import { grepToolEntry } from "./grep.js";
import { webFetchToolEntry } from "./webfetch.js";
import { webSearchToolEntry } from "./websearch.js";
import { agentToolEntry, createAgentToolEntry, createTaskToolEntry, taskToolEntry } from "./agent.js";
import { isSubagentDispatchToolName } from "../compat.js";
import { skillToolEntry } from "./skill.js";
import { todoReadToolEntry, todoWriteToolEntry } from "./todo.js";
import { cronCreateToolEntry, cronDeleteToolEntry, cronListToolEntry, cronUpdateToolEntry } from "./cron.js";
import { offPeakCreateToolEntry, offPeakListToolEntry } from "./off-peak.js";
import { createEnterPlanModeToolEntry, enterPlanModeToolEntry, exitPlanModeToolEntry } from "./plan-mode.js";
import { askUserQuestionToolEntry } from "./ask-user-question.js";
import { sendMessageToolEntry } from "./send-message.js";
import { respondToCoordinatorToolEntry } from "./respond-to-coordinator.js";
import { createSubmitResultToolEntry, submitResultToolEntry } from "./submit-result.js";
import { escalateToolEntry } from "./escalate.js";
import { resolveWorkflowQuestionToolEntry } from "./resolve-workflow-question.js";
import { taskOutputToolEntry } from "./task-output.js";
import { taskStopToolEntry } from "./task-stop.js";
import { readSessionContextToolEntry } from "./read-session-context.js";
import { sessionHistorySearchToolEntry } from "./session-history-search.js";
import { memorySearchToolEntry, memoryReviewToolEntry } from "./memory.js";
import { memoryHistoryToolEntry } from "./memory-history.js";
import { amendWorkflowToolEntry } from "./amend-workflow.js";
import { createWorkflowToolEntry } from "./create-workflow.js";
import { saveWorkflowToolEntry } from "./save-workflow.js";
import { listSavedWorkflowsToolEntry } from "./list-saved-workflows.js";
import { listModelsToolEntry } from "./list-models.js";
import { evalWorkflowSnippetToolEntry } from "./eval-workflow-snippet.js";
import { listWorkflowRunsToolEntry } from "./list-workflow-runs.js";
import { getWorkflowRunToolEntry } from "./get-workflow-run.js";
import { resumeWorkflowRunToolEntry } from "./resume-workflow-run.js";
import { createToolRuleNameSet } from "../tool-visibility.js";
export const builtInTools: ToolEntry[] = [
    readToolEntry,
    writeToolEntry,
    editToolEntry,
    bashToolEntry,
    globToolEntry,
    grepToolEntry,
    webFetchToolEntry,
    webSearchToolEntry,
    todoReadToolEntry,
    todoWriteToolEntry,
    cronCreateToolEntry,
    cronListToolEntry,
    cronUpdateToolEntry,
    cronDeleteToolEntry,
    offPeakCreateToolEntry,
    offPeakListToolEntry,
    enterPlanModeToolEntry,
    exitPlanModeToolEntry,
    askUserQuestionToolEntry,
    sendMessageToolEntry,
    respondToCoordinatorToolEntry,
    submitResultToolEntry,
    escalateToolEntry,
    taskOutputToolEntry,
    taskStopToolEntry,
    sessionHistorySearchToolEntry,
    readSessionContextToolEntry,
    memorySearchToolEntry,
    memoryReviewToolEntry,
    memoryHistoryToolEntry,
    agentToolEntry,
    taskToolEntry,
    skillToolEntry,
    jsToolEntry,
    createWorkflowToolEntry,
    amendWorkflowToolEntry,
    saveWorkflowToolEntry,
    evalWorkflowSnippetToolEntry,
    listWorkflowRunsToolEntry,
    getWorkflowRunToolEntry,
    resumeWorkflowRunToolEntry,
    resolveWorkflowQuestionToolEntry,
    listSavedWorkflowsToolEntry,
    listModelsToolEntry,
];
const DYNAMIC_WORKFLOW_TOOL_NAMES: ReadonlySet<string> = new Set([
    CREATE_WORKFLOW_TOOL_NAME,
    AMEND_WORKFLOW_TOOL_NAME,
    SAVE_WORKFLOW_TOOL_NAME,
    LIST_SAVED_WORKFLOWS_TOOL_NAME,
    LIST_MODELS_TOOL_NAME,
    EVAL_WORKFLOW_SNIPPET_TOOL_NAME,
    LIST_WORKFLOW_RUNS_TOOL_NAME,
    GET_WORKFLOW_RUN_TOOL_NAME,
    RESUME_WORKFLOW_RUN_TOOL_NAME,
    RESOLVE_WORKFLOW_QUESTION_TOOL_NAME,
]);
interface RegisterBuiltInToolsOptions {
    bashTimeoutPolicy?: BashTimeoutPolicy;
    includeSkill?: boolean;
    includeAgent?: boolean;
    includeSendMessage?: boolean;
    includeRespondToCoordinator?: boolean;
    includeSubmitResult?: boolean;
    submitResultSchema?: JsonSchema;
    includeEscalate?: boolean;
    includeWorkflow?: boolean;
    includeAutomation?: boolean;
    includeOffPeak?: boolean;
    includeDynamicWorkflow?: boolean;
    includeNodeRepl?: boolean;
    includeBrowserUse?: boolean;
    embeddedSearchEnabled?: boolean;
    agentProfiles?: readonly AgentProfile[];
    allowedTools?: readonly string[];
    disallowedTools?: readonly string[];
    silentDuplicateWarnings?: boolean;
}
export function registerBuiltInTools(registry: { register(entry: ToolEntry, options?: { silentDuplicateWarning?: boolean; }): void; }, options: RegisterBuiltInToolsOptions = {}): void {
    const allowedTools = options.allowedTools ? new Set(options.allowedTools) : undefined;
    const disallowedTools = createToolRuleNameSet(options.disallowedTools);
    for (const entry of builtInTools) {
        if (options.embeddedSearchEnabled === true &&
            (entry.metadata.name === "Glob" || entry.metadata.name === "Grep")) {
            continue;
        }
        if (allowedTools && !allowedTools.has(entry.metadata.name)) {
            continue;
        }
        if (disallowedTools?.has(entry.metadata.name)) {
            continue;
        }
        if (isSubagentDispatchToolName(entry.metadata.name) && options.includeAgent !== true) {
            continue;
        }
        if (entry.metadata.name === "Skill" && options.includeSkill === false) {
            continue;
        }
        if (entry.metadata.name === "SendMessage" && options.includeSendMessage !== true) {
            continue;
        }
        if (entry.metadata.name === "RespondToCoordinator" &&
            options.includeRespondToCoordinator !== true) {
            continue;
        }
        if (entry.metadata.name === "submit_result" && options.includeSubmitResult !== true) {
            continue;
        }
        if (entry.metadata.name === "escalate" && options.includeEscalate !== true) {
            continue;
        }
        if (entry.metadata.name === "Workflow" && options.includeWorkflow !== true) {
            continue;
        }
        if ((entry.metadata.name === "CronCreate" ||
            entry.metadata.name === "CronList" ||
            entry.metadata.name === "CronUpdate" ||
            entry.metadata.name === "CronDelete") &&
            options.includeAutomation !== true) {
            continue;
        }
        if ((entry.metadata.name === "OffPeakCreate" || entry.metadata.name === "OffPeakList") &&
            options.includeOffPeak !== true) {
            continue;
        }
        if (options.includeDynamicWorkflow === false &&
            DYNAMIC_WORKFLOW_TOOL_NAMES.has(entry.metadata.name)) {
            continue;
        }
        if (entry.metadata.name === "js" && options.includeNodeRepl !== true) {
            continue;
        }
        registry.register(resolveBuiltInToolEntryForBranch(entry, options), { silentDuplicateWarning: options.silentDuplicateWarnings, });
    }
}
function resolveBuiltInToolEntryForBranch(entry: ToolEntry, options: RegisterBuiltInToolsOptions): ToolEntry {
    if (entry.metadata.name === "Bash") {
        return createBashToolEntry({ bashTimeoutPolicy: options.bashTimeoutPolicy, embeddedSearchEnabled: options.embeddedSearchEnabled, });
    }
    if (entry.metadata.name === SUBMIT_RESULT_TOOL_NAME && options.submitResultSchema !== undefined) {
        return createSubmitResultToolEntry(options.submitResultSchema);
    }
    if (entry.metadata.name === "Agent") {
        return createAgentToolEntry({
            embeddedSearchEnabled: options.embeddedSearchEnabled,
            profiles: options.agentProfiles,
            dynamicWorkflowEnabled: options.includeDynamicWorkflow !== false,
        });
    }
    if (entry.metadata.name === "Task") {
        return createTaskToolEntry({
            embeddedSearchEnabled: options.embeddedSearchEnabled,
            profiles: options.agentProfiles,
            dynamicWorkflowEnabled: options.includeDynamicWorkflow !== false,
        });
    }
    if (entry.metadata.name === "EnterPlanMode") {
        return createEnterPlanModeToolEntry({ embeddedSearchEnabled: options.embeddedSearchEnabled, });
    }
    if (entry.metadata.name === "js") {
        return createJsToolEntry({ browserUseEnabled: options.includeBrowserUse === true, });
    }
    return entry;
}
