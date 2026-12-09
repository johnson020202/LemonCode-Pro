import type { SessionEvent, TraceContext, TurnId } from "@lcode/contracts";
import { isSubagentDispatchToolName } from "../compat.js";
import type { ExecutableToolCall } from "../types.js";
import type { ToolExecutorDeps } from "./types.js";
import { isRecord } from "./utils.js";
import { backgroundTaskLifecycleProvider, type BackgroundTaskSnapshot } from "./background-task-lifecycle.js";
import { isDynamicWorkflowRunDispatchToolName } from "./background-task-registry.js";
import { backgroundTaskOutputMetadata } from "./background-task-output.js";
import { workflowTaskSubject } from "./workflow-task-snapshot.js";
export async function emitBackgroundTaskEvent(deps: ToolExecutorDeps, type: SessionEvent["type"], payload: Record<string, unknown>, traceContext: TraceContext, turnId: TurnId | undefined): Promise<void> {
    await deps.emitEvent({
        id: crypto.randomUUID() as any,
        sessionId: deps.sessionId,
        turnId,
        type,
        timestamp: new Date(),
        traceId: traceContext.traceId,
        sequenceNumber: 0,
        payload,
    });
}
export function backgroundTaskPayload(deps: ToolExecutorDeps, toolCall: ExecutableToolCall, taskId: string, status: string, snapshot?: BackgroundTaskSnapshot, output?: Record<string, unknown>): Record<string, unknown> {
    const input = isRecord(toolCall.input) ? toolCall.input : {};
    const outputMetadata = backgroundTaskOutputMetadata(snapshot, output);
    return {
        taskId,
        lifecycleId: deps.runtimeTaskRegistry?.get(taskId)?.lifecycleId,
        toolCallId: toolCall.id,
        toolName: toolCall.name,
        taskKind: backgroundTaskKind(toolCall.name),
        childSessionId: outputMetadata.childSessionId,
        cancellable: status === "running" && backgroundTaskLifecycleProvider(deps, toolCall).cancellable === true,
        command: typeof input.command === "string" ? input.command : undefined,
        description: isDynamicWorkflowRunDispatchToolName(toolCall.name)
            ? workflowTaskSubject(toolCall, taskId, snapshot, output)
            : typeof input.description === "string"
                ? input.description
                : snapshot && "description" in snapshot
                    ? snapshot.description
                    : undefined,
        status,
        pid: snapshot && "pid" in snapshot ? snapshot.pid : undefined,
        startedAt: snapshot?.startedAt,
        completedAt: snapshot?.completedAt,
        outputPath: outputMetadata.outputFile,
        stderrPersistedOutputPath: outputMetadata.stderrFile,
        stdoutPersistedOutputPath: outputMetadata.stdoutFile,
        outputBytes: outputMetadata.outputBytes,
        outputTruncated: outputMetadata.outputTruncated,
        outputTail: outputMetadata.outputTail,
        stderrBytes: outputMetadata.stderrBytes,
        stderrTail: outputMetadata.stderrTail,
        stdoutBytes: outputMetadata.stdoutBytes,
        stdoutTail: outputMetadata.stdoutTail,
        terminalId: taskId,
    };
}
function backgroundTaskKind(toolName: string): "bash" | "subagent" | "workflow" {
    if (isSubagentDispatchToolName(toolName))
        return "subagent";
    return isDynamicWorkflowRunDispatchToolName(toolName) ? "workflow" : "bash";
}
