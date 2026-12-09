import { AMEND_WORKFLOW_TOOL_NAME, BashInputSchema, CREATE_WORKFLOW_TOOL_NAME, RESUME_WORKFLOW_RUN_TOOL_NAME } from "@lcode/contracts";
import type { ExecutionPort, DynamicWorkflowRunSnapshot, SubagentTaskSnapshot, WorkflowTaskSnapshot } from "@lcode/contracts";
import { isTerminalRuntimeTask, type RuntimeTaskSnapshot, type RuntimeTaskType } from "../../runtime-task/registry.js";
import type { ExecutableToolCall } from "../types.js";
import type { ToolExecutorDeps } from "./types.js";
import { isRecord } from "./utils.js";
import { backgroundTaskOutputMetadata } from "./background-task-output.js";
import { serializeWorkflowArtifact } from "./workflow-artifact.js";
type BackgroundTaskSnapshot = NonNullable<Awaited<ReturnType<NonNullable<ExecutionPort["getBackgroundTask"]>>>> | SubagentTaskSnapshot | WorkflowTaskSnapshot | DynamicWorkflowRunSnapshot;
export function isDynamicWorkflowRunDispatchToolName(name: string): boolean {
    return (name === CREATE_WORKFLOW_TOOL_NAME ||
        name === AMEND_WORKFLOW_TOOL_NAME ||
        name === RESUME_WORKFLOW_RUN_TOOL_NAME);
}
export function registerRuntimeBackgroundTask(deps: ToolExecutorDeps, toolCall: ExecutableToolCall, taskId: string, output: Record<string, unknown>, turnId?: RuntimeTaskSnapshot["turnId"]): void {
    const taskType = runtimeTaskTypeForToolCall(toolCall);
    if (!taskType || !deps.runtimeTaskRegistry)
        return;
    const existing = deps.runtimeTaskRegistry.get(taskId);
    const description = runtimeTaskDescription(toolCall, output) ?? defaultRuntimeTaskDescription(taskType);
    const outputFile = backgroundTaskOutputMetadata(output).outputFile;
    const parsedBashInput = taskType === "local_bash" ? BashInputSchema.safeParse(toolCall.input) : undefined;
    const rearm = isDynamicWorkflowRunDispatchToolName(toolCall.name);
    const newLife = rearm && existing !== undefined && isTerminalRuntimeTask(existing);
    const next: RuntimeTaskSnapshot = {
        ...existing,
        agentId: existing?.agentId ?? taskId,
        agentType: existing?.agentType ?? taskType,
        description: existing?.description ?? description,
        isBackgrounded: true,
        backgroundKind: taskType === "local_bash" && parsedBashInput?.success === true
            ? (parsedBashInput.data.background_kind ??
                (parsedBashInput.data.keep_alive_after_task ? "service" : "task"))
            : existing?.backgroundKind,
        keepAliveAfterTask: taskType === "local_bash"
            ? parsedBashInput?.success === true && parsedBashInput.data.keep_alive_after_task === true
            : existing?.keepAliveAfterTask,
        cleanupOnTurnComplete: rearm ? false : existing?.cleanupOnTurnComplete,
        outputFile: outputFile ?? existing?.outputFile,
        parentToolCallId: existing?.parentToolCallId ?? toolCall.id,
        startedAt: existing?.startedAt ?? new Date(),
        status: "running",
        taskId,
        taskType,
        type: taskType,
        turnId: existing?.turnId ?? turnId,
        notified: rearm ? false : (existing?.notified ?? false),
        completedAt: rearm ? undefined : existing?.completedAt,
        error: rearm ? undefined : existing?.error,
        exitCode: rearm ? undefined : existing?.exitCode,
        resultText: rearm ? undefined : existing?.resultText,
        pid: rearm ? undefined : existing?.pid,
        stopInitiator: rearm ? undefined : existing?.stopInitiator,
    };
    if (existing && !newLife) {
        deps.runtimeTaskRegistry.update(taskId, () => next);
        return;
    }
    const { branchGeneration: _previousLife, lifecycleId: _previousLifecycle, ...fresh } = next;
    deps.runtimeTaskRegistry.register(fresh);
}
export function updateRuntimeBackgroundTask(deps: ToolExecutorDeps, toolCall: ExecutableToolCall, taskId: string, status: string, snapshot?: BackgroundTaskSnapshot): void {
    const taskType = runtimeTaskTypeForToolCall(toolCall);
    if (!taskType || !deps.runtimeTaskRegistry)
        return;
    deps.runtimeTaskRegistry.update(taskId, (current) => ({
        ...(isTerminalRuntimeTask(current)
            ? current
            : {
                ...current,
                completedAt: runtimeTaskCompletedAt(status, snapshot) ?? current.completedAt,
                description: runtimeTaskDescription(toolCall, undefined, snapshot) ?? current.description,
                error: runtimeTaskError(snapshot) ?? current.error,
                exitCode: runtimeTaskExitCode(snapshot) ?? current.exitCode,
                isBackgrounded: true,
                outputFile: backgroundTaskOutputMetadata(snapshot).outputFile ?? current.outputFile,
                pid: runtimeTaskPid(snapshot) ?? current.pid,
                resultText: runtimeTaskResultText(toolCall, status, snapshot) ?? current.resultText,
                status: normalizeRuntimeTaskStatus(status),
                taskType,
                type: taskType,
            }),
    }));
}
function runtimeTaskResultText(toolCall: ExecutableToolCall, status: string, snapshot: BackgroundTaskSnapshot | undefined): string | undefined {
    if (!isDynamicWorkflowRunDispatchToolName(toolCall.name))
        return undefined;
    if (status === "running")
        return undefined;
    if (!snapshot || !("output" in snapshot))
        return undefined;
    return serializeWorkflowArtifact(snapshot.output);
}
export function claimRuntimeBackgroundTaskNotification(deps: ToolExecutorDeps, toolCall: ExecutableToolCall, taskId: string): boolean {
    if (!runtimeTaskTypeForToolCall(toolCall) || !deps.runtimeTaskRegistry)
        return true;
    let claimed = false;
    const task = deps.runtimeTaskRegistry.update(taskId, (current) => {
        if (current.notified)
            return current;
        claimed = true;
        return { ...current, notified: true };
    });
    return task === undefined ? true : claimed;
}
export function releaseRuntimeBackgroundTaskNotification(deps: ToolExecutorDeps, toolCall: ExecutableToolCall, taskId: string): void {
    if (!runtimeTaskTypeForToolCall(toolCall) || !deps.runtimeTaskRegistry)
        return;
    deps.runtimeTaskRegistry.update(taskId, (current) => current.notified ? { ...current, notified: false } : current);
}
export function removeRuntimeBackgroundTask(deps: ToolExecutorDeps, toolCall: ExecutableToolCall, taskId: string): void {
    if (!runtimeTaskTypeForToolCall(toolCall) || !deps.runtimeTaskRegistry)
        return;
    deps.runtimeTaskRegistry.remove(taskId);
}
function runtimeTaskTypeForToolCall(toolCall: ExecutableToolCall): RuntimeTaskType | undefined {
    switch (toolCall.name) {
        case "Bash":
            return "local_bash";
        case "Workflow":
            return "local_workflow";
        default:
            return isDynamicWorkflowRunDispatchToolName(toolCall.name)
                ? "local_dynamic_workflow"
                : undefined;
    }
}
function defaultRuntimeTaskDescription(taskType: RuntimeTaskType): string {
    switch (taskType) {
        case "local_bash":
            return "Bash background command";
        case "local_workflow":
            return "Workflow background task";
        case "local_dynamic_workflow":
            return "Dynamic workflow run";
        case "local_agent":
            return "Agent background task";
        case "monitor_mcp":
            return "Monitor background task";
    }
}
function normalizeRuntimeTaskStatus(status: string): RuntimeTaskSnapshot["status"] {
    switch (status) {
        case "running":
            return "running";
        case "completed":
            return "completed";
        case "cancelled":
        case "timed_out":
            return "killed";
        case "lost":
            return "lost";
        default:
            return "failed";
    }
}
function runtimeTaskDescription(toolCall: ExecutableToolCall, output?: Record<string, unknown>, snapshot?: BackgroundTaskSnapshot): string | undefined {
    const input = isRecord(toolCall.input) ? toolCall.input : {};
    if (snapshot && "description" in snapshot && typeof snapshot.description === "string") {
        return snapshot.description;
    }
    if (snapshot && "name" in snapshot && typeof snapshot.name === "string")
        return snapshot.name;
    if (output && typeof output.name === "string")
        return output.name;
    if (typeof input.description === "string")
        return input.description;
    if (typeof input.command === "string")
        return input.command;
    if (typeof input.name === "string")
        return input.name;
    if (typeof input.scriptPath === "string")
        return input.scriptPath;
    return undefined;
}
function runtimeTaskCompletedAt(status: string, snapshot: BackgroundTaskSnapshot | undefined): Date | undefined {
    if (status === "running")
        return undefined;
    return snapshot?.completedAt ?? new Date();
}
function runtimeTaskError(snapshot: BackgroundTaskSnapshot | undefined): string | undefined {
    if (!snapshot || !("error" in snapshot))
        return undefined;
    const error = snapshot.error;
    return typeof error === "string" ? error : error?.message;
}
function runtimeTaskExitCode(snapshot: BackgroundTaskSnapshot | undefined): number | undefined {
    if (!snapshot || !("result" in snapshot))
        return undefined;
    return snapshot.result?.exitCode;
}
function runtimeTaskPid(snapshot: BackgroundTaskSnapshot | undefined): number | undefined {
    if (!snapshot || !("pid" in snapshot))
        return undefined;
    return snapshot.pid;
}
