import { ModelFailureReason as ModelFailureReasonValue } from "@lcode/contracts";
import { type AttemptAdmission } from "./request-admission.js";
import { publishModelStatus } from "./runner-status.js";
import { statusPublishOptions } from "./runner-attempt-status.js";
import { closeStreamIteratorBestEffort } from "./runner-stream-cleanup.js";
import type { StreamAttemptState, StreamRunnerInput } from "./runner-stream-state.js";
type AttemptState = Pick<StreamAttemptState, "attempt" | "startedAt" | "emittedError" | "attemptAbortController" | "statusContext" | "streamIterator" | "streamReachedNaturalEnd" | "attemptFailed" | "awaitIteratorClose" | "terminalStatusPublished" | "result" | "requestHeaders" | "requestHeaderCount" | "streamOutputCommitted">;
export async function closeAttemptBeforeRetryYield(input: Pick<StreamRunnerInput, "logger">, state: AttemptState, admission: AttemptAdmission): Promise<void> {
    admission.release();
    if (!state.streamIterator || state.streamReachedNaturalEnd)
        return;
    state.attemptFailed = true;
    state.awaitIteratorClose = true;
    if (!state.attemptAbortController.signal.aborted) {
        state.attemptAbortController.controller.abort(new Error("Model stream attempt yielded before its retry."));
    }
    await closeStreamIteratorBestEffort(state.streamIterator, { attempt: state.attempt, logger: input.logger, result: state.result, });
    state.streamIterator = undefined;
}
export async function cleanupStreamAttempt(input: Pick<StreamRunnerInput, "logger" | "request" | "statusSink">, state: AttemptState, admission: AttemptAdmission): Promise<void> {
    if (!state.streamReachedNaturalEnd &&
        (state.attemptFailed || input.request.preserveProviderStreamBoundaries === true)) {
        if (!state.attemptAbortController.signal.aborted) {
            state.attemptAbortController.controller.abort(new Error("Model stream attempt ended before natural EOF."));
        }
        if (!state.attemptFailed && !state.terminalStatusPublished && !state.emittedError) {
            const completedAt = Date.now();
            await publishModelStatus({
                ...state.statusContext,
                attempt: state.attempt,
                durationMs: completedAt - state.startedAt,
                message: "Model stream consumer closed before natural EOF.",
                reason: ModelFailureReasonValue.Cancelled,
                requestHeaderCount: state.requestHeaderCount,
                requestHeaders: state.requestHeaders,
                retryable: false,
                errorCode: "model_request_cancelled",
                errorPhase: "stream",
                exceptionType: "AbortError",
                streamOutputCommitted: state.streamOutputCommitted,
                timestamp: new Date(completedAt).toISOString(),
                type: "model_request_failed",
            }, statusPublishOptions(input, admission));
        }
        if (state.attemptFailed && state.awaitIteratorClose) {
            await closeStreamIteratorBestEffort(state.streamIterator, { attempt: state.attempt, logger: input.logger, result: state.result, });
        }
        else {
            void closeStreamIteratorBestEffort(state.streamIterator, { attempt: state.attempt, logger: input.logger, });
        }
    }
    else if (state.attemptAbortController.signal.aborted) {
        void closeStreamIteratorBestEffort(state.streamIterator, { attempt: state.attempt, logger: input.logger, });
    }
    state.attemptAbortController.cleanup();
    admission.release();
}
