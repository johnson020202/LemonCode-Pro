import type { ModelStreamEvent } from "@lcode/contracts";
import { canRetryEmptyCompletion } from "./empty-completion-retry.js";
import { type AttemptAdmission } from "./request-admission.js";
import { isZeroOutputModelCompletion } from "./runner-diagnostics.js";
import { publishModelStatus, publishModelTelemetryMilestone } from "./runner-status.js";
import { readNextWithStreamIdleTimeout } from "./stream-idle-timeout.js";
import { statusPublishOptions } from "./runner-attempt-status.js";
import type { ModelRunnerRetryState } from "./runner-request-state.js";
import { compactDirectToolCallCommitEvent } from "./runner-stream-boundary.js";
import { handleStreamChunk } from "./runner-stream-chunk.js";
import { observeVisibleStreamEvent, publishVisibleMilestones } from "./runner-stream-observation.js";
import type { StreamAttemptState, StreamRunnerInput } from "./runner-stream-state.js";
type AttemptState = Pick<StreamAttemptState, "attempt" | "retryBudgetAttempt" | "startedAt" | "streamIdleTimeoutMs" | "emittedEvent" | "emittedRetryBoundaryEvent" | "emittedError" | "retryScheduledFromStreamChunk" | "offPeakQueueHoldFromStreamChunk" | "pendingRetrySafeEvents" | "diagnostics" | "attemptAbortController" | "statusContext" | "toolCallAssembler" | "streamIterator" | "streamReachedNaturalEnd" | "attemptFailed" | "awaitIteratorClose" | "requestHeaders" | "requestHeaderCount" | "timeToFirstProviderEventMs" | "timeToFirstContentMs" | "timeToFirstTextMs" | "streamMaxIdleMs" | "streamStallCount" | "streamOutputCommitted">;
type RetryState = Pick<ModelRunnerRetryState, "emptyCompletionRetryCount" | "pendingRetryYield">;
export async function* consumeStreamAttempt(input: StreamRunnerInput, retryState: RetryState, state: AttemptState, admission: AttemptAdmission, repairThinkingSignatureRejection: (error: unknown) => boolean, closeAttemptBeforeRetryYield: () => Promise<void>): AsyncGenerator<ModelStreamEvent> {
    while (true) {
        const next = await readNextWithStreamIdleTimeout(state.streamIterator!, {
            abortController: state.attemptAbortController.controller,
            onTimeout: async (error) => {
                state.streamStallCount += 1;
                state.streamMaxIdleMs = Math.max(state.streamMaxIdleMs, error.idleMs);
                await publishModelStatus({
                    ...state.statusContext,
                    attempt: state.attempt,
                    idleMs: error.idleMs,
                    message: error.message,
                    requestHeaderCount: state.requestHeaderCount,
                    requestHeaders: state.requestHeaders,
                    timeoutMs: error.timeoutMs,
                    timestamp: new Date().toISOString(),
                    type: "model_stream_stalled",
                }, statusPublishOptions(input, admission));
            },
            timeoutMs: state.streamIdleTimeoutMs,
        });
        if (next.done) {
            state.streamReachedNaturalEnd = true;
            break;
        }
        if (state.timeToFirstProviderEventMs === undefined) {
            state.timeToFirstProviderEventMs = Date.now() - state.startedAt;
            await publishModelTelemetryMilestone({
                ...state.statusContext,
                attempt: state.attempt,
                elapsedMs: state.timeToFirstProviderEventMs,
                timestamp: new Date(state.startedAt + state.timeToFirstProviderEventMs).toISOString(),
                type: "model_first_provider_event",
            }, { logger: input.logger, statusSink: input.statusSink });
        }
        let event: Awaited<ReturnType<typeof handleStreamChunk>>;
        try {
            event = await handleStreamChunk({
                admission,
                attempt: state.attempt,
                chunk: next.value,
                diagnostics: state.diagnostics,
                emittedRetryBoundaryEvent: state.emittedRetryBoundaryEvent,
                beforeRetryYieldEvaluation: closeAttemptBeforeRetryYield,
                input,
                pendingRetrySafeEvents: state.pendingRetrySafeEvents,
                requestHeaderCount: state.requestHeaderCount,
                requestHeaders: state.requestHeaders,
                repairThinkingSignatureRejection,
                retryBudgetAttempt: state.retryBudgetAttempt,
                startedAt: state.startedAt,
                statusContext: state.statusContext,
                toolCallAssembler: state.toolCallAssembler,
            });
        }
        catch (error) {
            const directToolCommit = compactDirectToolCallCommitEvent(input.request, next.value);
            if (directToolCommit) {
                state.emittedRetryBoundaryEvent = true;
                for (const pendingEvent of state.pendingRetrySafeEvents.splice(0)) {
                    state.emittedEvent = true;
                    yield pendingEvent;
                }
                state.emittedEvent = true;
                yield directToolCommit;
            }
            throw error;
        }
        const shouldHoldEmptyCompletionEvents = !event.emittedError &&
            event.visibleEvents.some((visibleEvent) => visibleEvent.type === "finish") &&
            input.request.preserveProviderStreamBoundaries !== true &&
            isZeroOutputModelCompletion({
                finishReason: state.diagnostics.finishReason,
                reasoningLength: state.diagnostics.reasoningDeltaChars,
                textLength: state.diagnostics.textDeltaChars,
                toolCallCount: state.diagnostics.toolCallCount,
                usage: state.diagnostics.usage,
            }) &&
            canRetryEmptyCompletion({
                abortSignal: input.request.abortSignal,
                attempt: state.attempt,
                maxAttempts: input.retry.maxAttempts,
                retryCount: retryState.emptyCompletionRetryCount,
            });
        if (shouldHoldEmptyCompletionEvents) {
            event.visibleEvents.length = 0;
        }
        state.emittedError = state.emittedError || event.emittedError;
        state.emittedEvent = state.emittedEvent || event.emittedEvent;
        state.emittedRetryBoundaryEvent =
            state.emittedRetryBoundaryEvent || event.emittedRetryBoundaryEvent;
        if (event.retryScheduled) {
            state.attemptFailed = true;
            state.awaitIteratorClose = true;
            state.retryScheduledFromStreamChunk = true;
            state.offPeakQueueHoldFromStreamChunk = event.offPeakQueueHold;
            retryState.pendingRetryYield = event.deferredRetryYield;
            break;
        }
        if (event.terminalError) {
            throw event.terminalError;
        }
        if (event.visibleEvents.length > 0) {
            for (const visibleEvent of event.visibleEvents) {
                const observation = observeVisibleStreamEvent(visibleEvent, Date.now() - state.startedAt);
                await publishVisibleMilestones(input, state, observation);
                state.streamOutputCommitted = state.streamOutputCommitted || observation.outputCommitted;
                yield visibleEvent;
            }
        }
    }
}
