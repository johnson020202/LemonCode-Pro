import { Buffer } from "node:buffer";
import type { WorkflowRunState, WorkflowRunsState } from "@lcode/shared/lcode-protocol-v4";
const projectedWorkflows = new WeakSet<object>();
const workflowBytes = new WeakMap<WorkflowRunsState, number>();
const branchBytes = new WeakMap<object, number>();
export function trackWorkflowProjectionBytes(state: WorkflowRunsState, previous: WorkflowRunsState | undefined): void {
    if (previous === undefined || projectedWorkflows.has(previous))
        projectedWorkflows.add(state);
}
function jsonBytes(value: unknown): number {
    const json = JSON.stringify(value);
    return json === undefined ? 0 : Buffer.byteLength(json, "utf8");
}
function arrayBytes(items: readonly object[]): number {
    const cached = branchBytes.get(items);
    if (cached !== undefined)
        return cached;
    let bytes = 2 + Math.max(0, items.length - 1);
    for (const item of items) {
        let itemBytes = branchBytes.get(item);
        if (itemBytes === undefined) {
            itemBytes = jsonBytes(item);
            branchBytes.set(item, itemBytes);
        }
        bytes += itemBytes;
    }
    branchBytes.set(items, bytes);
    return bytes;
}
function runBytes(run: WorkflowRunState): number {
    const cached = branchBytes.get(run);
    if (cached !== undefined)
        return cached;
    const bytes = jsonBytes({ ...run, actors: null, nodes: null }) +
        arrayBytes(run.actors) +
        arrayBytes(run.nodes) -
        8;
    branchBytes.set(run, bytes);
    return bytes;
}
function projectedBytes(state: WorkflowRunsState): number | undefined {
    const cached = workflowBytes.get(state);
    if (cached !== undefined)
        return cached;
    if (state.runs.some((run) => typeof run.runId !== "string" ||
        (run.toolCallId !== undefined && typeof run.toolCallId !== "string") ||
        run.actors.some((actor) => actor.sessionId !== undefined && typeof actor.sessionId !== "string")))
        return undefined;
    let runsBytes = 2 + Math.max(0, state.runs.length - 1);
    for (const run of state.runs)
        runsBytes += runBytes(run);
    const bytes = jsonBytes({ ...state, runs: null }) + runsBytes - 4;
    workflowBytes.set(state, bytes);
    return bytes;
}
export function conversationJsonByteLength(value: unknown): number {
    let replacedBytes = 0;
    const json = JSON.stringify(value, (_key, item: unknown) => {
        if (typeof item !== "object" || item === null || !projectedWorkflows.has(item))
            return item;
        const bytes = projectedBytes(item as WorkflowRunsState);
        if (bytes === undefined)
            return item;
        replacedBytes += bytes - 4;
        return null;
    });
    return (json === undefined ? 0 : Buffer.byteLength(json, "utf8")) + replacedBytes;
}
