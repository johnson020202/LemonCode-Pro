import { availableParallelism as osAvailableParallelism } from "node:os";
const WORKFLOW_CONCURRENCY_CEILING_MAX = 16;
const RESERVED_PARALLELISM = 2;
const WORKFLOW_CONCURRENCY_FLOOR = 1;
export function resolveWorkflowConcurrencyCeiling(availableParallelism: () => number = osAvailableParallelism): number {
    return Math.max(WORKFLOW_CONCURRENCY_FLOOR, Math.min(WORKFLOW_CONCURRENCY_CEILING_MAX, availableParallelism() - RESERVED_PARALLELISM));
}
