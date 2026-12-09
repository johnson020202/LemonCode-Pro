import type { LCodeTaskMode } from "./lcode-task-types-core.js";
import type { ModelSelection } from "./model-selection.js";
export const AUTOMATION_CREATE_LIMIT = 20;
export const AUTOMATION_CREATE_LIMIT_ERROR_CODE = "AUTOMATION_CREATE_LIMIT_REACHED";
export function isAutomationCreateLimitError(error: unknown): boolean {
    const message = typeof error === "string" ? error : error instanceof Error ? error.message : "";
    return message.includes(AUTOMATION_CREATE_LIMIT_ERROR_CODE);
}
export type LCodeAutomationLifecycleStatus = "active" | "completed" | "failed" | "paused";
export type LCodeAutomationDispatchStatus = "idle" | "claimed" | "dispatched" | "failed_to_dispatch";
export type LCodeAutomationLocationKind = "local" | "remote";
export type LCodeAutomationTrigger = "schedule" | "manual";
export interface LCodeAutomationScheduleRule {
    unit: "minute" | "hourly" | "daily" | "weekly" | "monthly" | "yearly";
    interval: number;
    hour: number;
    minute: number;
    anchorAt: number;
    weekdays?: number[];
    monthDays?: number[];
    months?: number[];
    monthlyMode?: "date" | "weekday";
}
export type LCodeAutomationIntervalUnit = LCodeAutomationScheduleRule["unit"];
export type LCodeAutomationRunDispatchStatus = "claimed" | "dispatched" | "failed_to_dispatch" | "skipped";
export type LCodeAutomationRunOutcome = "running" | "succeeded" | "failed" | "stopped";
export interface LCodeAutomation {
    automationId: string;
    title: string;
    cronExpr: string;
    prompt: string;
    modelSelection?: ModelSelection;
    mode?: LCodeTaskMode;
    workspaceKey: string;
    workspacePath: string;
    workspaceIdentity?: string;
    targetTaskId?: string;
    locationKind: LCodeAutomationLocationKind;
    recurring: boolean;
    maxRuns?: number;
    endAt?: number;
    scheduleRule?: LCodeAutomationScheduleRule;
    scheduleEditedByUser?: boolean;
    runCount: number;
    enabled: boolean;
    lifecycleStatus: LCodeAutomationLifecycleStatus;
    nextRunAt?: number;
    lastRunAt?: number;
    dispatchStatus: LCodeAutomationDispatchStatus;
    dispatchAttempts: number;
    retryAt?: number;
    lastError?: string;
    createdAt: number;
    updatedAt: number;
}
export interface LCodeAutomationRunIdParts { automationId: string; trigger: LCodeAutomationTrigger; scheduledAt?: number; }
export function parseAutomationRunId(runId: string): LCodeAutomationRunIdParts | null {
    const separatorIndex = runId.indexOf(":");
    if (separatorIndex <= 0)
        return null;
    const automationId = runId.slice(0, separatorIndex);
    const rest = runId.slice(separatorIndex + 1);
    if (rest.startsWith("manual:")) {
        return rest.length > "manual:".length ? { automationId, trigger: "manual" } : null;
    }
    const scheduledAt = Number(rest);
    if (!Number.isSafeInteger(scheduledAt) || scheduledAt <= 0)
        return null;
    return { automationId, trigger: "schedule", scheduledAt };
}
export interface LCodeAutomationRun {
    runId: string;
    automationId: string;
    workspaceKey: string;
    scheduledAt?: number;
    trigger: LCodeAutomationTrigger;
    modelSelection?: ModelSelection;
    dispatchStatus: LCodeAutomationRunDispatchStatus;
    outcome?: LCodeAutomationRunOutcome;
    sessionId?: string;
    error?: string;
    attempts: number;
    createdAt: number;
    updatedAt: number;
}
export interface LCodeAutomationCreateParams {
    title: string;
    cronExpr: string;
    relativeDelayMinutes?: number;
    prompt: string;
    modelSelection?: ModelSelection;
    mode?: LCodeTaskMode;
    workspacePath: string;
    workspaceIdentity?: string;
    targetTaskId?: string;
    recurring: boolean;
    maxRuns?: number;
    endAt?: number;
    scheduleRule?: LCodeAutomationScheduleRule;
    intervalUnit?: LCodeAutomationIntervalUnit;
    interval?: number;
}
export interface LCodeAutomationUpdateParams {
    title?: string;
    cronExpr?: string;
    prompt?: string;
    modelSelection?: ModelSelection | null;
    mode?: LCodeTaskMode | null;
    recurring?: boolean;
    maxRuns?: number | null;
    endAt?: number | null;
    scheduleRule?: LCodeAutomationScheduleRule | null;
    intervalUnit?: LCodeAutomationIntervalUnit;
    interval?: number;
    scheduleEditedByUser?: boolean;
}
