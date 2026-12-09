import { repairReasoningHistoryAfterSignatureRejection } from "./reasoning-history-normalization.js";
import type { ModelRunnerRetryState } from "./runner-request-state.js";
import type { StreamAttemptState, StreamRunnerInput } from "./runner-stream-state.js";
type AttemptState = Pick<StreamAttemptState, "attempt" | "statusContext" | "resolved">;
type RetryState = Pick<ModelRunnerRetryState, "requestMessages" | "signatureRepairAttempted">;
export function repairStreamThinkingSignature(input: Pick<StreamRunnerInput, "logger" | "retry">, retryState: RetryState, state: AttemptState, error: unknown): boolean {
    if (retryState.signatureRepairAttempted || state.resolved.providerKind !== "anthropic") {
        return false;
    }
    const repairedMessages = repairReasoningHistoryAfterSignatureRejection(retryState.requestMessages, error);
    if (!repairedMessages)
        return false;
    retryState.signatureRepairAttempted = true;
    retryState.requestMessages = repairedMessages;
    input.logger?.warn("Retrying model stream after thinking signature rejection", {
        attempt: state.attempt,
        event: "model.reasoning_signature_repair.retry",
        maxAttempts: input.retry.maxAttempts + 1,
        nextAttempt: state.attempt + 1,
        requestId: state.statusContext.requestId,
        status: "waiting",
    });
    return true;
}
