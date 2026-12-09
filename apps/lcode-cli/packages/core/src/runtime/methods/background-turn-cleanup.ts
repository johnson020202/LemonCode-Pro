import { traceContextToLogContext } from "../deps.js";
import type { TraceContext, TurnId } from "../deps.js";
import type { AgentRuntimeInternal } from "../internal.js";
export async function cleanupTurnBackgroundBash(runtime: AgentRuntimeInternal, turnId: TurnId, traceContext: TraceContext): Promise<void> {
    const tasks = Object.values(runtime.runtimeTaskRegistry.all()).filter((task) => task.type === "local_bash" &&
        task.isBackgrounded === true &&
        task.status === "running" &&
        task.turnId === turnId &&
        task.keepAliveAfterTask !== true);
    await Promise.all(tasks.map(async (task) => {
        runtime.runtimeTaskRegistry.update(task.taskId, (current) => ({ ...current, cleanupOnTurnComplete: true, }));
        try {
            const stopped = await runtime.stopBackgroundTask(task.taskId, { traceContext });
            if (!stopped.ok) {
                runtime.logger?.warn("Turn-bound Bash cleanup could not stop process", {
                    ...traceContextToLogContext(traceContext),
                    event: "runtime.background_task.turn_cleanup_failed",
                    module: "core.runtime",
                    reason: stopped.reason,
                    taskId: task.taskId,
                });
                return;
            }
            const settled = await runtime.executionPort?.waitForBackgroundTask?.(task.taskId);
            if (!settled?.result) {
                runtime.logger?.warn("Turn-bound Bash process settlement unavailable", {
                    ...traceContextToLogContext(traceContext),
                    event: "runtime.background_task.turn_cleanup_unconfirmed",
                    module: "core.runtime",
                    taskId: task.taskId,
                });
                return;
            }
            runtime.logger?.info("Turn-bound Bash process settled", {
                ...traceContextToLogContext(traceContext),
                event: "runtime.background_task.turn_cleanup_settled",
                module: "core.runtime",
                taskId: task.taskId,
            });
        }
        catch (error) {
            runtime.logger?.warn("Turn-bound Bash cleanup failed", {
                ...traceContextToLogContext(traceContext),
                errorMessage: error instanceof Error ? error.message : String(error),
                event: "runtime.background_task.turn_cleanup_failed",
                module: "core.runtime",
                taskId: task.taskId,
            });
        }
    }));
}
