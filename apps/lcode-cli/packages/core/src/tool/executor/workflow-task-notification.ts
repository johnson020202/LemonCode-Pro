import type { BackgroundResultOriginMeta, DynamicWorkflowRunStopReason, WorkflowNotificationMeta } from "@lcode/contracts";
import type { ExecutableToolCall } from "../types.js";
import type { ToolExecutorDeps } from "./types.js";
import type { BackgroundTaskSnapshot } from "./background-task-lifecycle.js";
import { isRecord } from "./utils.js";
import { formatTaskNotification } from "../../runtime-task/notification.js";
import { describeWorkflowScriptPath } from "../handlers/workflow-script-path.js";
import { isDynamicWorkflowRunDispatchToolName } from "./background-task-registry.js";
import { buildWorkflowReportsManifestSection, buildWorkflowReportsNotificationSection, serializeWorkflowArtifact } from "./workflow-artifact.js";
import { buildWorkflowArtifactsManifestSection, buildWorkflowArtifactsNotificationSection, WORKFLOW_ARTIFACTS_NOTIFICATION_MAX_LINES } from "./workflow-published-artifacts.js";
import { normalizeBackgroundTaskNotificationStatus, runtimeString, stringField, workflowSnapshotArtifacts, workflowSnapshotReports, workflowSnapshotScriptPath, workflowSnapshotTerminal, workflowTaskSubject, type BashTaskNotificationStatus, type WorkflowTerminalRunStatus } from "./workflow-task-snapshot.js";
export function formatWorkflowTaskNotification(deps: ToolExecutorDeps, toolCall: ExecutableToolCall, taskId: string, status: string, snapshot: BackgroundTaskSnapshot | undefined, launchOutput?: Record<string, unknown>): string {
    const output = snapshot && "output" in snapshot && isRecord(snapshot.output) ? snapshot.output : launchOutput;
    const subject = workflowTaskSubject(toolCall, taskId, snapshot, output);
    const notificationStatus = normalizeBackgroundTaskNotificationStatus(status);
    const terminal = workflowSnapshotTerminal(status, snapshot);
    const stopReason = terminal?.stopReason ??
        (status === "cancelled" ? deps.runtimeTaskRegistry?.get(taskId)?.stopInitiator : undefined);
    const summary = buildWorkflowTaskSummary({ lost: status === "lost", status: notificationStatus, runStatus: terminal?.runStatus, stopReason, subject, });
    const result = isDynamicWorkflowRunDispatchToolName(toolCall.name)
        ? serializeWorkflowArtifact(snapshot && "output" in snapshot ? snapshot.output : undefined)
        : stringField(output, "response");
    const isDynamicWorkflow = isDynamicWorkflowRunDispatchToolName(toolCall.name);
    const reports = isDynamicWorkflow
        ? buildWorkflowReportsNotificationSection(workflowSnapshotReports(snapshot))
        : undefined;
    const artifacts = isDynamicWorkflow
        ? buildWorkflowArtifactsNotificationSection(workflowSnapshotArtifacts(snapshot), WORKFLOW_ARTIFACTS_NOTIFICATION_MAX_LINES)
        : undefined;
    const scriptPath = isDynamicWorkflow ? workflowSnapshotScriptPath(snapshot) : undefined;
    return formatTaskNotification({
        description: subject,
        ...(isDynamicWorkflow ? { deliveryGuidance: true } : {}),
        ...(scriptPath === undefined
            ? {}
            : { scriptPath: describeWorkflowScriptPath(scriptPath, deps.getWorkingDirectory()) }),
        error: snapshot && "error" in snapshot ? runtimeString(snapshot.error) : undefined,
        ...(reports === undefined ? {} : { reports }),
        ...(artifacts === undefined ? {} : { artifacts }),
        result,
        status: notificationStatus,
        ...(terminal?.runStatus === undefined ? {} : { runStatus: terminal.runStatus }),
        ...(stopReason === undefined ? {} : { stopReason }),
        ...(terminal?.failure === undefined ? {} : { failure: terminal.failure }),
        summary,
        taskId,
        taskType: "local_workflow",
        toolUseId: toolCall.id,
    });
}
function buildWorkflowTaskSummary(input: {
    lost?: boolean;
    status: BashTaskNotificationStatus;
    runStatus?: WorkflowTerminalRunStatus;
    stopReason?: DynamicWorkflowRunStopReason | undefined;
    subject: string;
}): string {
    const prefix = `Workflow "${input.subject}"`;
    if (input.lost)
        return `${prefix} failed because its in-process state was lost.`;
    if (input.runStatus === "errored")
        return `${prefix} errored: the script failed.`;
    if (input.runStatus === "stopped" || input.status === "killed") {
        switch (input.stopReason) {
            case "user":
                return `${prefix} was stopped by the user.`;
            case "model":
                return `${prefix} was stopped by you (TaskStop).`;
            case "provider":
                return `${prefix} was stopped on a provider error.`;
            case "interrupted":
                return `${prefix} was stopped: the process that owned it exited.`;
            case "superseded":
                return `${prefix} was stopped and superseded by an amended run.`;
            default:
                return `${prefix} was stopped.`;
        }
    }
    return input.status === "completed" ? `${prefix} completed.` : `${prefix} failed.`;
}
const WORKFLOW_NOTIFICATION_SUMMARY_MAX_CHARS = 500;
const WORKFLOW_NOTIFICATION_RESULT_MAX_CHARS = 4000;
const WORKFLOW_NOTIFICATION_ERROR_MAX_CHARS = 2000;
export function buildWorkflowNotificationOriginMeta(toolCall: ExecutableToolCall, taskId: string, status: string, snapshot: BackgroundTaskSnapshot | undefined, output: Record<string, unknown> | undefined): BackgroundResultOriginMeta {
    const subject = workflowTaskSubject(toolCall, taskId, snapshot, output);
    const workflowNotification = buildWorkflowTerminalNotification(status, subject, snapshot);
    return { backgroundSource: "workflow", title: subject, workId: taskId, ...(workflowNotification ? { workflowNotification } : {}), };
}
function buildWorkflowTerminalNotification(status: string, summary: string, snapshot: BackgroundTaskSnapshot | undefined): WorkflowNotificationMeta | undefined {
    const terminalStatus = workflowTerminalNotificationStatus(status);
    if (terminalStatus === undefined || snapshot === undefined)
        return undefined;
    const terminal = workflowSnapshotTerminal(status, snapshot);
    const meta: Extract<WorkflowNotificationMeta, { kind: "terminal"; }> = {
        kind: "terminal",
        status: terminal?.runStatus ?? terminalStatus,
        ...(terminal?.stopReason === undefined ? {} : { stopReason: terminal.stopReason }),
        summary: summary.slice(0, WORKFLOW_NOTIFICATION_SUMMARY_MAX_CHARS),
    };
    const outputValue = snapshot && "output" in snapshot ? snapshot.output : undefined;
    const serialized = serializeWorkflowArtifact(outputValue);
    if (serialized !== undefined) {
        if (serialized.length > WORKFLOW_NOTIFICATION_RESULT_MAX_CHARS) {
            meta.result = serialized.slice(0, WORKFLOW_NOTIFICATION_RESULT_MAX_CHARS);
            meta.resultTruncated = true;
        }
        else {
            meta.result = serialized;
        }
        meta.resultForm = typeof outputValue === "string" ? "prose" : "json";
    }
    const error = snapshot && "error" in snapshot ? runtimeString(snapshot.error) : undefined;
    if (error !== undefined)
        meta.error = error.slice(0, WORKFLOW_NOTIFICATION_ERROR_MAX_CHARS);
    const reports = buildWorkflowReportsManifestSection(workflowSnapshotReports(snapshot));
    if (reports !== undefined)
        meta.reports = reports;
    const artifactsSection = buildWorkflowArtifactsManifestSection(workflowSnapshotArtifacts(snapshot));
    if (artifactsSection !== undefined) {
        meta.artifacts = artifactsSection.artifacts;
        if (artifactsSection.artifactsTruncated)
            meta.artifactsTruncated = true;
    }
    const durationMs = workflowNotificationDurationMs(snapshot);
    if (durationMs !== undefined)
        meta.durationMs = durationMs;
    return meta;
}
function workflowTerminalNotificationStatus(status: string): "completed" | "errored" | "stopped" | undefined {
    switch (status) {
        case "completed":
            return "completed";
        case "failed":
            return "errored";
        case "cancelled":
            return "stopped";
        default:
            return undefined;
    }
}
function workflowNotificationDurationMs(snapshot: BackgroundTaskSnapshot): number | undefined {
    const startedAt = "startedAt" in snapshot && snapshot.startedAt instanceof Date
        ? snapshot.startedAt.getTime()
        : undefined;
    const completedAt = "completedAt" in snapshot && snapshot.completedAt instanceof Date
        ? snapshot.completedAt.getTime()
        : undefined;
    if (startedAt === undefined || completedAt === undefined)
        return undefined;
    const durationMs = completedAt - startedAt;
    return Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : undefined;
}
