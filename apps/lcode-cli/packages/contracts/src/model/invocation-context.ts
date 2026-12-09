import { AsyncLocalStorage } from "node:async_hooks";
import type { LCodeProviderAccountAccess } from "@lcode/shared";
import type { ModelApiCallObservation } from "../telemetry/index.js";
import type { TraceContext } from "../tracing/tracer.js";
import type { ModelRequestAdmission, ModelRequestSessionType, ModelRetryYieldGate, ModelRetryBudget, ModelStatusSink, ModelStreamRecoveryStatus } from "./index.js";
export interface ModelInvocationContext {
    metadata?: Record<string, unknown>;
    modelCall?: ModelApiCallObservation;
    modelRequestSessionType?: ModelRequestSessionType;
    modelRetryBudget?: ModelRetryBudget;
    modelRequestAdmission?: ModelRequestAdmission;
    shouldYieldRetryToFailover?: ModelRetryYieldGate;
    retryAttemptOffset?: number;
    statusSink?: ModelStatusSink;
    traceContext?: TraceContext;
    streamIdleTimeoutRetryNumber?: number;
    streamRecovery?: ModelStreamRecoveryStatus;
    preserveProviderStreamBoundaries?: boolean;
    refreshRuntimeHeadersBeforeAttempt?: (input: {
        accountAccess?: LCodeProviderAccountAccess;
        attempt: number;
        reason?: "model-request";
        abortSignal?: AbortSignal;
        providerId: string;
        modelId: string;
        traceContext?: TraceContext;
    }) => Promise<{ headersApplied: boolean; requestAuth?: ModelRequestAuth; }>;
}
export interface ModelRequestAuth { apiKey?: string; headers?: Record<string, string>; }
export interface ModelRequestAuthSourceInput {
    attempt: number;
    abortSignal?: AbortSignal;
    providerId: string;
    modelId: string;
    traceContext?: TraceContext;
}
export interface ModelRequestAuthSource { resolve(input: ModelRequestAuthSourceInput): Promise<ModelRequestAuth | undefined>; }
export interface ModelRequestDependencies { requestAuth?: { source?: ModelRequestAuthSource; }; }
const modelInvocationStorage = new AsyncLocalStorage<ModelInvocationContext>();
export function getCurrentModelInvocationContext(): ModelInvocationContext | undefined {
    return modelInvocationStorage.getStore();
}
export function runWithModelInvocationContext<T>(context: ModelInvocationContext, run: () => T): T {
    const result = modelInvocationStorage.run(context, run);
    if (!isAsyncIterable(result))
        return result;
    const source = result;
    return {
        [Symbol.asyncIterator]() {
            const iterator = source[Symbol.asyncIterator]();
            return {
                next: (value?: unknown) => modelInvocationStorage.run(context, () => iterator.next(value as never)),
                return: (value?: unknown) => modelInvocationStorage.run(context, () => iterator.return
                    ? iterator.return(value as never)
                    : Promise.resolve({ done: true, value })),
                throw: (error?: unknown) => modelInvocationStorage.run(context, () => iterator.throw ? iterator.throw(error) : Promise.reject(error)),
            };
        },
    } as T;
}
function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
    return (typeof value === "object" &&
        value !== null &&
        Symbol.asyncIterator in value &&
        typeof (value as AsyncIterable<unknown>)[Symbol.asyncIterator] === "function");
}
