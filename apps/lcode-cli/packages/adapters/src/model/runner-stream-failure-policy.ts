import { ModelFailureReason as ModelFailureReasonValue, type ModelRetryBudget } from "@lcode/contracts";
import { findProviderBusinessError, inspectProviderFailure, type ClassifiedModelFailure } from "./failure-classifier.js";
import { getErrorCode, getHttpResponseStatus, unwrapRetryError } from "./failure-inspection.js";
import { retryBudgetAllows } from "./retry-budget.js";
import { isModelStreamIdleTimeoutError } from "./stream-idle-timeout.js";
import { retryAllowedByFailurePolicy } from "./workflow-model-failure-policy.js";
type StreamFailurePhase = "request_setup" | "response_body";
function classifyStreamFailurePhase(input: {
    emittedRetryBoundaryEvent: boolean;
    httpResponseStatus?: number;
    responseHeaders: Record<string, string>;
    streamErrorChunkObserved?: boolean;
    streamIteratorCreated?: boolean;
}): StreamFailurePhase | undefined {
    if (input.streamIteratorCreated === false) {
        return "request_setup";
    }
    if (input.emittedRetryBoundaryEvent) {
        return "response_body";
    }
    const responseStatus = input.httpResponseStatus;
    if (responseStatus !== undefined) {
        if (responseStatus >= 200 && responseStatus < 300) {
            return "response_body";
        }
        if (responseStatus >= 300 && responseStatus < 600) {
            return "request_setup";
        }
    }
    if (input.streamErrorChunkObserved) {
        return "response_body";
    }
    const contentType = readHeader(input.responseHeaders, "content-type")?.toLowerCase();
    if (contentType?.includes("text/event-stream")) {
        return "response_body";
    }
    return undefined;
}
export function compactStreamFailureContext(preserveProviderStreamBoundaries: boolean | undefined, streamFailurePhase: StreamFailurePhase | undefined, httpResponseStatus?: number): Record<string, unknown> | undefined {
    if (preserveProviderStreamBoundaries !== true || !streamFailurePhase) {
        return undefined;
    }
    return { ...(httpResponseStatus !== undefined ? { httpResponseStatus } : {}), streamFailurePhase, };
}
export function resolveStreamFailureDecision(input: {
    attempt: number;
    emittedRetryBoundaryEvent: boolean;
    error: unknown;
    failure: ClassifiedModelFailure;
    maxAttempts: number;
    preserveProviderStreamBoundaries?: boolean;
    responseHeaders: Record<string, string>;
    retryBudget?: ModelRetryBudget;
    streamErrorChunkObserved?: boolean;
    streamIteratorCreated?: boolean;
}): { canRetry: boolean; context?: Record<string, unknown>; } {
    const httpResponseStatus = input.preserveProviderStreamBoundaries
        ? resolveCompactHttpResponseStatus(input.error)
        : undefined;
    const streamFailurePhase = input.preserveProviderStreamBoundaries
        ? classifyStreamFailurePhase({
            emittedRetryBoundaryEvent: input.emittedRetryBoundaryEvent,
            httpResponseStatus,
            responseHeaders: input.responseHeaders,
            streamErrorChunkObserved: input.streamErrorChunkObserved,
            streamIteratorCreated: input.streamIteratorCreated,
        })
        : undefined;
    return {
        canRetry: canRetryStreamFailure({
            attempt: input.attempt,
            emittedRetryBoundaryEvent: input.emittedRetryBoundaryEvent,
            error: input.error,
            failure: input.failure,
            httpResponseStatus,
            maxAttempts: input.maxAttempts,
            preserveProviderStreamBoundaries: input.preserveProviderStreamBoundaries,
            retryBudget: input.retryBudget,
            streamFailurePhase,
        }),
        context: compactStreamFailureContext(input.preserveProviderStreamBoundaries, streamFailurePhase, httpResponseStatus),
    };
}
function canRetryStreamFailure(input: {
    attempt: number;
    emittedRetryBoundaryEvent: boolean;
    error: unknown;
    failure: ClassifiedModelFailure;
    httpResponseStatus?: number;
    maxAttempts: number;
    preserveProviderStreamBoundaries?: boolean;
    retryBudget?: ModelRetryBudget;
    streamFailurePhase?: StreamFailurePhase;
}): boolean {
    const providerCode = inspectProviderFailure(input.error).providerErrorCode;
    if (input.emittedRetryBoundaryEvent ||
        !retryBudgetAllows(input.retryBudget, input.attempt, input.maxAttempts)) {
        return false;
    }
    if (input.failure.reason === ModelFailureReasonValue.Cancelled) {
        return false;
    }
    if (input.preserveProviderStreamBoundaries === true &&
        isCompactStaleStreamFailure(input.error, input.httpResponseStatus)) {
        return true;
    }
    if (!retryAllowedByFailurePolicy(input.failure, input.retryBudget, providerCode)) {
        return false;
    }
    return (input.preserveProviderStreamBoundaries !== true || input.streamFailurePhase !== "response_body");
}
function resolveCompactHttpResponseStatus(error: unknown): number | undefined {
    const unwrapped = unwrapRetryError(error);
    return findProviderBusinessError(unwrapped)?.responseStatus ?? getHttpResponseStatus(unwrapped);
}
function isCompactStaleStreamFailure(error: unknown, httpResponseStatus: number | undefined): boolean {
    const unwrapped = unwrapRetryError(error);
    if (isModelStreamIdleTimeoutError(unwrapped)) {
        return true;
    }
    if (isCompactStaleCode(getErrorCode(unwrapped))) {
        return true;
    }
    if (httpResponseStatus !== undefined) {
        return false;
    }
    const providerCode = findProviderBusinessError(unwrapped)?.providerCode;
    return isCompactStaleCode(typeof providerCode === "number" ? String(providerCode) : providerCode);
}
function isCompactStaleCode(value: string | undefined): boolean {
    const normalized = value?.trim().toUpperCase();
    return normalized === "ECONNRESET" || normalized === "EPIPE" || normalized === "CONNECTIONCLOSED";
}
function readHeader(headers: Record<string, string>, name: string): string | undefined {
    const normalizedName = name.toLowerCase();
    return Object.entries(headers).find(([key]) => key.toLowerCase() === normalizedName)?.[1];
}
