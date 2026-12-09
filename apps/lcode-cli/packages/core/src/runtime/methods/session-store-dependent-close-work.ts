import type { AgentRuntimeInternal } from "../internal.js";
export function retainSessionStoreDependentCloseWork(runtime: AgentRuntimeInternal, work: Promise<void>): void {
    const tracked = runtime.trackResidencyBlockingWork(work);
    runtime.pendingSessionStoreDependentCloseWork.add(tracked);
    void tracked.then(() => {
        runtime.pendingSessionStoreDependentCloseWork.delete(tracked);
    }, () => undefined);
}
export async function settleSessionStoreDependentCloseWork(runtime: AgentRuntimeInternal): Promise<void> {
    const failures: unknown[] = [];
    while (runtime.pendingSessionStoreDependentCloseWork.size > 0) {
        const pending = [...runtime.pendingSessionStoreDependentCloseWork];
        const outcomes = await Promise.allSettled(pending);
        for (const [index, outcome] of outcomes.entries()) {
            runtime.pendingSessionStoreDependentCloseWork.delete(pending[index]!);
            if (outcome.status === "rejected")
                failures.push(outcome.reason);
        }
    }
    if (failures.length === 1)
        throw failures[0];
    if (failures.length > 1) {
        throw new AggregateError(failures, "Session-store-dependent close work failed");
    }
}
