import { CREATE_WORKFLOW_TOOL_NAME, type TraceContext } from "@lcode/contracts";
import type { ExecutableToolCall } from "../../tool/types.js";
import type { AgentRuntimeInternal } from "../internal.js";
export async function trackResumedDynamicWorkflowRun(this: AgentRuntimeInternal, input: { runId: string; toolCallId?: string; name?: string; traceContext?: TraceContext; }): Promise<void> {
    const traceContext = input.traceContext ?? this.rootTraceContext;
    const toolCall: ExecutableToolCall = {
        id: input.toolCallId ?? `resume-${input.runId}`,
        name: CREATE_WORKFLOW_TOOL_NAME,
        input: input.name === undefined ? {} : { name: input.name },
    };
    await this.executor.trackExternalBackgroundTask(toolCall, { backgroundTaskId: input.runId, status: "backgrounded" }, traceContext, undefined);
}
