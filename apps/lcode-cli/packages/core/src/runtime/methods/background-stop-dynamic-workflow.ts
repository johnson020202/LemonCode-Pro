import type { AgentRuntimeInternal } from "../internal.js";
import type { RuntimeBackgroundStopInitiator, RuntimeBackgroundStopResult, TypedRuntimeBackgroundStopTarget } from "./background-stop-types.js";
export async function stopDynamicWorkflowBackgroundTask(this: AgentRuntimeInternal, target: TypedRuntimeBackgroundStopTarget, unsupported: (target: TypedRuntimeBackgroundStopTarget) => RuntimeBackgroundStopResult, initiator?: RuntimeBackgroundStopInitiator): Promise<RuntimeBackgroundStopResult> {
    const port = this.dynamicWorkflowRunPort;
    if (!port) {
        return unsupported(target);
    }
    if (initiator !== undefined && target.registryTask !== undefined) {
        this.runtimeTaskRegistry.update(target.taskId, (current) => ({ ...current, stopInitiator: initiator, }));
    }
    const cancelled = await port.cancel(target.taskId, initiator);
    if (!cancelled) {
        return {
            ok: false,
            reason: "background_task_not_found",
            status: "lost",
            taskId: target.taskId,
            type: "local_dynamic_workflow",
        };
    }
    return { ok: true, status: "cancelled", taskId: target.taskId, type: "local_dynamic_workflow", };
}
