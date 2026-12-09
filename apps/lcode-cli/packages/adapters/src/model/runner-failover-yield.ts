import type { Logger, ModelRetryYieldDecision } from "@lcode/contracts";
import type { AiSdkModelAdapterError } from "./errors.js";
import type { ClassifiedModelFailure } from "./failure-classifier.js";
import type { AiSdkModelTextRequest, ResolvedAiSdkModel } from "./runner-runtime.js";
export interface DeferredRetryYieldGate {
    adapterError: AiSdkModelAdapterError;
    failure: ClassifiedModelFailure;
    shouldYield: () => Promise<boolean>;
}
export class RetryYieldBeforeInvocationError extends Error {
    readonly adapterError: AiSdkModelAdapterError;
    constructor(adapterError: AiSdkModelAdapterError) {
        super("Model retry yielded to execution failover before provider invocation.");
        this.name = "RetryYieldBeforeInvocationError";
        this.adapterError = adapterError;
    }
}
export function createDeferredRetryYieldGate(input: Parameters<typeof shouldYieldRetryToFailover>[0], adapterError: AiSdkModelAdapterError): DeferredRetryYieldGate {
    return {
        adapterError,
        failure: input.failure,
        shouldYield: async () => {
            const decision = await shouldYieldRetryToFailover(input);
            if (decision.shouldYield) {
                adapterError.enrichContext({ ...adapterError.context, ...retryYieldDecisionContext(decision, input.consumedRetryAttempts), });
            }
            return decision.shouldYield;
        },
    };
}
export async function shouldYieldRetryToFailover(input: {
    attempt: number;
    canRetry: boolean;
    consumedRetryAttempts: number;
    failure: ClassifiedModelFailure;
    logger?: Logger;
    request: AiSdkModelTextRequest;
    resolved: ResolvedAiSdkModel;
}): Promise<ModelRetryYieldDecision> {
    if (!input.canRetry)
        return noRetryYield();
    const gate = input.request.shouldYieldRetryToFailover;
    if (!gate)
        return noRetryYield();
    try {
        const decision = await gate({
            attempt: input.attempt,
            errorCode: input.failure.code,
            modelId: String(input.resolved.modelId),
            providerId: String(input.resolved.providerId),
            reason: input.failure.reason === "unknown" ? input.failure.retryReason : input.failure.reason,
            retryable: true,
            statusCode: input.failure.statusCode,
        });
        return typeof decision === "boolean" ? { shouldYield: decision } : decision;
    }
    catch (error) {
        input.logger?.warn("Failed to evaluate model retry failover gate", {
            attempt: input.attempt,
            event: "model.failover_retry_gate.failed",
            error: error instanceof Error ? error.message : String(error),
            modelId: String(input.resolved.modelId),
            providerId: String(input.resolved.providerId),
        });
        return noRetryYield();
    }
}
export function retryYieldDecisionContext(decision: ModelRetryYieldDecision, consumedRetryAttempts: number): Record<string, unknown> {
    return {
        retryYieldedToFailover: true,
        retryYieldConsumedRetryAttempts: Math.max(0, Math.trunc(consumedRetryAttempts)),
        ...(decision.policyRevision === undefined
            ? {}
            : { retryYieldPolicyRevision: decision.policyRevision }),
        ...(decision.sourceCommandId === undefined
            ? {}
            : { retryYieldSourceCommandId: decision.sourceCommandId }),
    };
}
function noRetryYield(): ModelRetryYieldDecision {
    return { shouldYield: false };
}
