import type { AgentRuntimeInternal } from "../internal.js";
export function trackResidencyBlockingWork<T>(this: AgentRuntimeInternal, work: Promise<T>): Promise<T> {
    this.residencyBlockingWorkCount += 1;
    return work.finally(() => {
        this.residencyBlockingWorkCount = Math.max(0, this.residencyBlockingWorkCount - 1);
    });
}
export function hasResidencyBlockingWork(this: AgentRuntimeInternal): boolean {
    return (this.hasActiveOrQueuedTurnWork() ||
        this.hasRunningBackgroundTasks() ||
        this.residencyBlockingWorkCount > 0 ||
        (this.memoryExtractionScheduler?.hasPendingWork() ?? false));
}
