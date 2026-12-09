import type { ModelStatusSink, ModelFailureReason } from "./network-status.js";
import type { ModelErrorCode } from "./protocol-identity.js";
export const ModelRequestSessionType = { Main: "main", Other: "other", Subagent: "subagent", } as const;
export const ModelRetryBudget = { Default: "default", Unbounded: "unbounded", } as const;
export type ModelRetryBudget = (typeof ModelRetryBudget)[keyof typeof ModelRetryBudget];
export interface ModelRequestAdmissionTicket extends ModelStatusSink { release(): void; }
export interface ModelRequestAdmission {
    tryAcquire?(input: { model: ModelRequestTarget; }): ModelRequestAdmissionTicket | undefined;
    acquire(input: { model: ModelRequestTarget; signal?: AbortSignal; }): Promise<ModelRequestAdmissionTicket>;
}
export interface ModelRequestTarget { providerId: string; modelId: string; }
export interface ModelRetryYieldInput extends ModelRequestTarget {
    attempt: number;
    errorCode?: ModelErrorCode;
    reason: ModelFailureReason;
    retryable: boolean;
    statusCode?: number;
}
export interface ModelRetryYieldDecision { policyRevision?: number; shouldYield: boolean; sourceCommandId?: string; }
export type ModelRetryYieldGate = (input: ModelRetryYieldInput) => boolean | ModelRetryYieldDecision | Promise<boolean | ModelRetryYieldDecision>;
export type ModelRequestSessionType = (typeof ModelRequestSessionType)[keyof typeof ModelRequestSessionType];
