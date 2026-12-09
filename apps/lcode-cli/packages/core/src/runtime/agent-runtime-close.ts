import { settleSessionStoreDependentCloseWork } from "./methods/session-store-dependent-close-work.js";
import type { AgentRuntimeInternal } from "./internal.js";
import { isTerminalRuntimeTask } from "../runtime-task/registry.js";
import { disposeNodeReplSession } from "../tool/handlers/node-repl.js";
import { retainSessionStoreDependentCloseWork as retainRuntimeCloseWork } from "./methods/session-store-dependent-close-work.js";
interface AgentRuntimeCloseContext extends AgentRuntimeInternal {
    browserSessionClosed: boolean;
    nodeReplSessionDisposed: boolean;
    browserSessionCloseTimeoutMs: number;
    shutdownStarted: boolean;
    beginShutdown(): void;
}
export async function closeBrowserSession(this: AgentRuntimeCloseContext): Promise<void> {
    this.beginShutdown();
    if (!this.nodeReplSessionDisposed) {
        disposeNodeReplSession(this.sessionId);
        this.nodeReplSessionDisposed = true;
    }
    let failoverReleaseFailure: { error: unknown; } | undefined;
    if (this.executionFailoverScopeLifetime === "runtime" &&
        this.executionFailoverScopeRetained &&
        this.executionFailoverScope) {
        const release = this.executionFailoverPolicyPort.release(this.executionFailoverScope, this.rootTraceContext);
        retainRuntimeCloseWork(this as unknown as AgentRuntimeInternal, release);
        try {
            await release;
            this.executionFailoverScopeRetained = false;
        }
        catch (error) {
            failoverReleaseFailure = { error };
            this.logger?.warn("Execution failover runtime scope release failed", {
                errorMessage: error instanceof Error ? error.message : String(error),
                event: "model.failover.runtime_scope_release_failed",
                module: "core.runtime",
            });
        }
    }
    if (!this.browserSessionClosed) {
        let timer: NodeJS.Timeout | undefined;
        const outcome = await Promise.race([
            Promise.resolve()
                .then(() => this.browserControlPort?.closeSession?.({ sessionId: this.sessionId, traceContext: this.rootTraceContext, }))
                .then(() => ({ type: "completed" as const }), (error: unknown) => ({ error, type: "failed" as const })),
            new Promise<{ type: "timed_out"; }>((resolve) => {
                timer = setTimeout(() => resolve({ type: "timed_out" }), this.browserSessionCloseTimeoutMs);
            }),
        ]);
        if (timer)
            clearTimeout(timer);
        this.browserSessionClosed = true;
        if (outcome.type !== "completed") {
            this.logger?.warn("Browser session cleanup failed", {
                error: outcome.type === "failed"
                    ? outcome.error instanceof Error
                        ? outcome.error.message
                        : String(outcome.error)
                    : "Browser session cleanup timed out",
                event: "browser.session_cleanup.failed",
            });
        }
    }
    await settleSessionStoreDependentCloseWork(this as unknown as AgentRuntimeInternal);
    if (failoverReleaseFailure)
        throw failoverReleaseFailure.error;
}
export function retainSessionStoreDependentCloseWork(this: AgentRuntimeCloseContext, work: Promise<unknown>): void {
    retainRuntimeCloseWork(this as unknown as AgentRuntimeInternal, work.then(() => undefined));
}
export async function drainSessionStoreDependentCloseWork(this: AgentRuntimeCloseContext): Promise<void> {
    await settleSessionStoreDependentCloseWork(this as unknown as AgentRuntimeInternal);
}
export function beginShutdown(this: AgentRuntimeCloseContext): void {
    if (this.shutdownStarted)
        return;
    this.shutdownStarted = true;
    this.shuttingDown = true;
    for (const task of Object.values(this.runtimeTaskRegistry.all())) {
        if (task.type !== "local_agent" || isTerminalRuntimeTask(task))
            continue;
        const stop = this.subagentPort?.stopTask?.(task.taskId);
        if (!stop)
            continue;
        retainRuntimeCloseWork(this as unknown as AgentRuntimeInternal, stop.then(() => undefined));
    }
    this.memoryExtractionScheduler?.shutdown();
}
