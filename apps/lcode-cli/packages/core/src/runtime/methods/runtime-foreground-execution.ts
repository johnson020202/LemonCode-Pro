import { traceContextToLogContext } from "../deps.js";
import type { RuntimeCommand } from "../command-queue.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { retainSessionStoreDependentCloseWork } from "./session-store-dependent-close-work.js";
import type { ActiveForegroundExecutionState, StopActiveForegroundExecutionOptions, StopActiveForegroundExecutionResult } from "../types.js";
export function beginForegroundExecution(this: AgentRuntimeInternal, command: RuntimeCommand): ActiveForegroundExecutionState {
    const controller = new AbortController();
    const parentAbortSignal = runtimeCommandAbortSignal(command);
    const abortFromParent = (): void => {
        controller.abort(parentAbortSignal?.reason);
    };
    if (parentAbortSignal?.aborted) {
        abortFromParent();
    }
    else {
        parentAbortSignal?.addEventListener("abort", abortFromParent, { once: true });
    }
    const state: ActiveForegroundExecutionState = {
        controller,
        disposeParentAbort: () => {
            parentAbortSignal?.removeEventListener("abort", abortFromParent);
        },
        foregroundExecutionId: String(command.id),
        preserveQueueAutoDrainOnCancel: false,
    };
    this.activeForegroundExecution = state;
    return state;
}
const FOREGROUND_EXECUTION_CLEANUP_RETRY_DELAY_MS = 1000;
export async function finishForegroundExecution(this: AgentRuntimeInternal, state: ActiveForegroundExecutionState, traceContext: RuntimeCommand["traceContext"], waitForRetry: (delayMs: number) => Promise<void> = waitForForegroundExecutionCleanupRetry): Promise<void> {
    state.disposeParentAbort();
    if (this.activeForegroundExecution !== state)
        return;
    this.activeForegroundExecution = undefined;
    const cleanup = completeForegroundExecutionFailoverTarget.call(this, state, traceContext, waitForRetry);
    retainSessionStoreDependentCloseWork(this, cleanup);
    await cleanup;
}
async function completeForegroundExecutionFailoverTarget(this: AgentRuntimeInternal, state: ActiveForegroundExecutionState, traceContext: RuntimeCommand["traceContext"], waitForRetry: (delayMs: number) => Promise<void>): Promise<void> {
    let attempt = 0;
    for (;;) {
        attempt += 1;
        try {
            await this.executionFailoverPolicyPort.complete({ foregroundExecutionId: state.foregroundExecutionId }, traceContext);
            return;
        }
        catch (error) {
            this.logger?.warn("Execution failover foreground target cleanup failed; retry scheduled", {
                ...traceContextToLogContext(traceContext),
                attempt,
                errorMessage: error instanceof Error ? error.message : String(error),
                event: "model.failover.foreground_target_cleanup_retry_scheduled",
                foregroundExecutionId: state.foregroundExecutionId,
                module: "core.runtime",
            });
            await waitForRetry(FOREGROUND_EXECUTION_CLEANUP_RETRY_DELAY_MS);
        }
    }
}
function waitForForegroundExecutionCleanupRetry(delayMs: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, delayMs));
}
function runtimeCommandAbortSignal(command: RuntimeCommand): AbortSignal | undefined {
    if (command.mode === "prompt" ||
        command.mode === "target-continuation" ||
        command.mode === "target-continuation-loop") {
        return command.options?.abortSignal;
    }
    return undefined;
}
export function stopActiveForegroundExecution(this: AgentRuntimeInternal, options: StopActiveForegroundExecutionOptions = {}): StopActiveForegroundExecutionResult {
    const active = this.activeForegroundExecution;
    if (!active || active.controller.signal.aborted) {
        return { kind: "idle" };
    }
    if (options.expectedForegroundExecutionId !== undefined &&
        options.expectedForegroundExecutionId !== active.foregroundExecutionId) {
        return { kind: "mismatch", activeForegroundExecutionId: active.foregroundExecutionId, };
    }
    active.preserveQueueAutoDrainOnCancel = options.preserveQueueAutoDrainOnCancel === true;
    active.controller.abort(new Error(options.reason ?? "foreground execution stopped"));
    return { kind: "stopped", foregroundExecutionId: active.foregroundExecutionId, };
}
export function getActiveForegroundExecutionId(this: AgentRuntimeInternal): string | undefined {
    return this.activeForegroundExecution?.foregroundExecutionId;
}
export function isForegroundExecutionIdleForPromotion(this: AgentRuntimeInternal): boolean {
    return (this.activeForegroundExecution === undefined &&
        !this.runtimeCommandDrainActive &&
        this.activeTurn === undefined &&
        this.activeTurnStartReservation === undefined);
}
