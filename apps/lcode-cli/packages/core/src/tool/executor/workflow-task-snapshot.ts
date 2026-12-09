import type { DynamicWorkflowRunError, DynamicWorkflowRunStopReason } from "@lcode/contracts";
import type { ExecutableToolCall } from "../types.js";
import { isRecord } from "./utils.js";
import type { BackgroundTaskSnapshot } from "./background-task-lifecycle.js";
import { toPublishedArtifactSummaries } from "./workflow-published-artifacts.js";
export type BashTaskNotificationStatus = "completed" | "failed" | "killed";
export function normalizeBackgroundTaskNotificationStatus(status: string): BashTaskNotificationStatus {
    switch (status) {
        case "completed":
            return "completed";
        case "cancelled":
        case "timed_out":
        case "killed":
        case "stopped":
            return "killed";
        default:
            return "failed";
    }
}
export type WorkflowTerminalRunStatus = "completed" | "errored" | "stopped";
export function workflowSnapshotTerminal(status: string, snapshot: BackgroundTaskSnapshot | undefined): { runStatus: WorkflowTerminalRunStatus; stopReason?: DynamicWorkflowRunStopReason; failure?: DynamicWorkflowRunError; } | undefined {
    const record = snapshot === undefined ? undefined : (snapshot as Record<string, unknown>);
    const declared = record?.runStatus;
    const runStatus: WorkflowTerminalRunStatus | undefined = declared === "completed" || declared === "errored" || declared === "stopped"
        ? declared
        : status === "completed"
            ? "completed"
            : status === "failed"
                ? "errored"
                : status === "cancelled"
                    ? "stopped"
                    : undefined;
    if (runStatus === undefined)
        return undefined;
    const reason = record?.stopReason;
    const stopReason = runStatus === "stopped" &&
        (reason === "user" ||
            reason === "model" ||
            reason === "provider" ||
            reason === "interrupted" ||
            reason === "superseded")
        ? reason
        : undefined;
    const failure = isRecord(record?.failure)
        ? (record?.failure as unknown as DynamicWorkflowRunError)
        : undefined;
    return { runStatus, ...(stopReason === undefined ? {} : { stopReason }), ...(failure === undefined ? {} : { failure }), };
}
export function workflowTaskSubject(toolCall: ExecutableToolCall, taskId: string, snapshot: BackgroundTaskSnapshot | undefined, output: Record<string, unknown> | undefined): string {
    const input = isRecord(toolCall.input) ? toolCall.input : {};
    return (stringField(input, "description") ??
        (snapshot && "description" in snapshot ? runtimeString(snapshot.description) : undefined) ??
        (snapshot && "name" in snapshot ? runtimeString(snapshot.name) : undefined) ??
        stringField(output, "name") ??
        stringField(input, "name") ??
        stringField(input, "scriptPath") ??
        taskId);
}
export function runtimeString(value: unknown): string | undefined {
    return typeof value === "string" ? value : undefined;
}
export function workflowSnapshotScriptPath(snapshot: BackgroundTaskSnapshot | undefined): string | undefined {
    if (snapshot === undefined || !("scriptPath" in snapshot))
        return undefined;
    return typeof snapshot.scriptPath === "string" && snapshot.scriptPath.length > 0
        ? snapshot.scriptPath
        : undefined;
}
export function workflowSnapshotReports(snapshot: BackgroundTaskSnapshot | undefined): readonly unknown[] | undefined {
    if (snapshot === undefined || !("reports" in snapshot))
        return undefined;
    return Array.isArray(snapshot.reports) ? snapshot.reports : undefined;
}
export function workflowSnapshotArtifacts(snapshot: BackgroundTaskSnapshot | undefined): ReturnType<typeof toPublishedArtifactSummaries> {
    if (snapshot === undefined || !("artifacts" in snapshot))
        return undefined;
    return toPublishedArtifactSummaries(snapshot.artifacts);
}
export function stringField(record: Record<string, unknown> | undefined, key: string): string | undefined {
    const value = record?.[key];
    return typeof value === "string" ? value : undefined;
}
