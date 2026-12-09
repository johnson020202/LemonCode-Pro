import type { ExecutionPort, DynamicWorkflowRunSnapshot, SubagentTaskSnapshot, WorkflowTaskSnapshot } from "@lcode/contracts";
import { isSubagentDispatchToolName } from "../compat.js";
import type { ExecutableToolCall } from "../types.js";
import type { ToolExecutorDeps } from "./types.js";
import { isDynamicWorkflowRunDispatchToolName } from "./background-task-registry.js";
export type BackgroundTaskSnapshot = NonNullable<Awaited<ReturnType<NonNullable<ExecutionPort["getBackgroundTask"]>>>> | SubagentTaskSnapshot | WorkflowTaskSnapshot | DynamicWorkflowRunSnapshot;
type BackgroundTaskWaiter = { waitForBackgroundTask(taskId: string, options?: { signal?: AbortSignal; }): Promise<BackgroundTaskSnapshot | undefined>; };
type WorkflowTaskWaiter = { waitForTask(taskId: string, options?: { signal?: AbortSignal; }): Promise<BackgroundTaskSnapshot | undefined>; };
export interface BackgroundTaskLifecycleProvider {
    getSnapshot?: (taskId: string) => Promise<BackgroundTaskSnapshot | undefined>;
    waitForTerminal?: (taskId: string) => Promise<BackgroundTaskSnapshot | undefined>;
    cancellable?: boolean;
}
export function backgroundTaskLifecycleProvider(deps: ToolExecutorDeps, toolCall: ExecutableToolCall): BackgroundTaskLifecycleProvider {
    if (isSubagentDispatchToolName(toolCall.name)) {
        const getTask = deps.subagentPort?.getTask;
        return {
            ...(getTask
                ? { getSnapshot: (taskId: string) => getTask.call(deps.subagentPort, taskId) }
                : {}),
            cancellable: Boolean(deps.subagentPort?.stopTask),
        };
    }
    if (isDynamicWorkflowRunDispatchToolName(toolCall.name)) {
        const port = deps.dynamicWorkflowRunPort;
        if (port === undefined)
            return {};
        return {
            getSnapshot: (taskId: string) => port.getTask(taskId),
            ...(typeof port.waitForTask === "function"
                ? { waitForTerminal: (taskId: string) => port.waitForTask(taskId) }
                : {}),
            cancellable: typeof port.cancel === "function",
        };
    }
    if (toolCall.name === "Workflow") {
        const getTask = deps.workflowPort?.getTask;
        const waiter = getWorkflowTaskWaiter(deps.workflowPort);
        return {
            ...(getTask
                ? { getSnapshot: (taskId: string) => getTask.call(deps.workflowPort, taskId) }
                : {}),
            ...(waiter ? { waitForTerminal: (taskId: string) => waiter.waitForTask(taskId) } : {}),
            cancellable: false,
        };
    }
    if (toolCall.name === "Bash") {
        const waiter = getBackgroundTaskWaiter(deps.executionPort);
        const getBackgroundTask = deps.executionPort?.getBackgroundTask;
        return {
            ...(getBackgroundTask
                ? { getSnapshot: (taskId: string) => getBackgroundTask.call(deps.executionPort, taskId) }
                : {}),
            ...(waiter
                ? { waitForTerminal: (taskId: string) => waiter.waitForBackgroundTask(taskId) }
                : {}),
            cancellable: Boolean(deps.executionPort?.cancelBackgroundTask),
        };
    }
    const getBackgroundTask = deps.executionPort?.getBackgroundTask;
    return {
        ...(getBackgroundTask
            ? { getSnapshot: (taskId: string) => getBackgroundTask.call(deps.executionPort, taskId) }
            : {}),
        cancellable: Boolean(deps.executionPort?.cancelBackgroundTask),
    };
}
export async function getBackgroundTaskSnapshot(deps: ToolExecutorDeps, toolCall: ExecutableToolCall, taskId: string): Promise<BackgroundTaskSnapshot | undefined> {
    return backgroundTaskLifecycleProvider(deps, toolCall).getSnapshot?.(taskId);
}
export async function waitForBackgroundTaskSnapshot(deps: ToolExecutorDeps, toolCall: ExecutableToolCall, taskId: string): Promise<BackgroundTaskSnapshot | undefined> {
    return backgroundTaskLifecycleProvider(deps, toolCall).waitForTerminal?.(taskId);
}
export function backgroundSnapshotSignature(snapshot: BackgroundTaskSnapshot): string {
    return JSON.stringify({
        pid: snapshot && "pid" in snapshot ? snapshot.pid : undefined,
        stderrBytes: snapshot && "stderrBytes" in snapshot ? snapshot.stderrBytes : undefined,
        stderrTail: snapshot && "stderrTail" in snapshot ? snapshot.stderrTail : undefined,
        stdoutBytes: snapshot && "stdoutBytes" in snapshot ? snapshot.stdoutBytes : undefined,
        stdoutTail: snapshot && "stdoutTail" in snapshot ? snapshot.stdoutTail : undefined,
    });
}
export function isNotifiedLocalAgentSnapshot(toolCall: ExecutableToolCall, snapshot: BackgroundTaskSnapshot): boolean {
    const record = snapshot as unknown as Record<string, unknown>;
    return (isSubagentDispatchToolName(toolCall.name) &&
        record.type === "local_agent" &&
        record.notified === true);
}
export function isBackgroundTaskLaunch(toolCall: ExecutableToolCall, output: Record<string, unknown>): boolean {
    if (output.status === "backgrounded")
        return true;
    return isSubagentDispatchToolName(toolCall.name) && output.status === "async_launched";
}
function getBackgroundTaskWaiter(executionPort: ExecutionPort | undefined): BackgroundTaskWaiter | undefined {
    const candidate = executionPort as Partial<BackgroundTaskWaiter> | undefined;
    return typeof candidate?.waitForBackgroundTask === "function"
        ? (candidate as BackgroundTaskWaiter)
        : undefined;
}
function getWorkflowTaskWaiter(workflowPort: unknown): WorkflowTaskWaiter | undefined {
    const candidate = workflowPort as Partial<WorkflowTaskWaiter> | undefined;
    return typeof candidate?.waitForTask === "function"
        ? (candidate as WorkflowTaskWaiter)
        : undefined;
}
