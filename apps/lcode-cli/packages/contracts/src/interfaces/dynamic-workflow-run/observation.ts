export type DynamicWorkflowRunLifecycleStatus = "completed" | "errored" | "pending" | "running" | "stopped";
export type DynamicWorkflowRunStopReason = "user" | "model" | "provider" | "interrupted" | "superseded";
export interface DynamicWorkflowRunListQuery { cwd: string; limit: number; statuses?: readonly DynamicWorkflowRunLifecycleStatus[]; }
export interface DynamicWorkflowRunSummary {
    runId: string;
    label: string;
    labelSource: "name" | "script";
    status: DynamicWorkflowRunLifecycleStatus;
    stopReason?: DynamicWorkflowRunStopReason;
    resumedFrom?: string;
    supersededBy?: string;
    ownedByThisSession: boolean;
    possiblyInterrupted?: boolean;
    createdAt: number;
    updatedAt: number;
}
export interface DynamicWorkflowRunListItem extends DynamicWorkflowRunSummary { spentTokens: number; }
export interface DynamicWorkflowRunListResult { runs: DynamicWorkflowRunListItem[]; truncated?: boolean; }
export interface DynamicWorkflowRunUsage {
    spentTokens: number;
    nodesObserved: number;
    nodesRunning: number;
    nodesCompleted: number;
    nodesFailed: number;
}
export interface DynamicWorkflowRunActor { siteId: string; ordinal: number; name?: string; }
export interface DynamicWorkflowRunLogEntry { sequence: number; message: string; at?: number; }
export interface DynamicWorkflowRunError { code: string; message: string; providerStop?: DynamicWorkflowRunProviderStop; }
export interface DynamicWorkflowRunProviderStop {
    kind: "auth" | "not_configured" | "model_unavailable" | "invalid_request" | "quota" | "other";
    reason: string;
    providerId?: string;
    providerLabel?: string;
    modelId?: string;
    providerCode?: string;
    subagent?: string;
    subagentName?: string;
    phase?: string;
    rawMessage?: string;
    resetAt?: number;
}
