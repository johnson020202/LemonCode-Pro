import { normalizeReasoning, normalizeUsage } from "./runner-normalization.js";
import type { AiSdkGenerateTextOptions, AiSdkStreamTextOptions, AiSdkStreamTextResult, ResolvedAiSdkModel } from "./runner-runtime.js";
export function buildFallbackRequestBodyFromOptions(input: { options: AiSdkGenerateTextOptions | AiSdkStreamTextOptions; resolved: ResolvedAiSdkModel; stream: boolean; }): Record<string, unknown> {
    const options = input.options as Record<string, unknown>;
    return removeUndefined({
        bodySource: "ai_sdk_options",
        experimental_include: options.experimental_include,
        frequencyPenalty: options.frequencyPenalty,
        maxOutputTokens: options.maxOutputTokens,
        messages: options.messages,
        model: input.resolved.modelId,
        presencePenalty: options.presencePenalty,
        providerOptions: options.providerOptions,
        seed: options.seed,
        stopSequences: options.stopSequences,
        stream: input.stream,
        temperature: options.temperature,
        toolChoice: options.toolChoice,
        tools: options.tools,
        topK: options.topK,
        topP: options.topP,
    });
}
interface StreamModelIOAggregate {
    finishReason?: unknown;
    providerMetadata?: unknown;
    reasoning?: unknown;
    requestBody?: unknown;
    responseBody?: unknown;
    responseHeaders?: unknown;
    responseId?: unknown;
    responseModelId?: unknown;
    sources?: unknown;
    text?: unknown;
    toolResults?: unknown;
    usage?: Parameters<typeof normalizeUsage>[0];
}
export async function resolveStreamModelIOAggregate(result: AiSdkStreamTextResult): Promise<StreamModelIOAggregate> {
    const streamResult = result as unknown as {
        text?: Promise<unknown>;
        reasoning?: Promise<unknown>;
        finishReason?: Promise<unknown>;
        totalUsage?: Promise<unknown>;
        usage?: Promise<unknown>;
        toolResults?: Promise<unknown>;
        sources?: Promise<unknown>;
        providerMetadata?: Promise<unknown>;
        request?: Promise<unknown>;
        response?: Promise<unknown>;
    };
    const [text, reasoning, finishReason, totalUsage, usage, toolResults, sources, providerMetadata, request, response,] = await Promise.all([
        settleModelIOValue(streamResult.text),
        settleModelIOValue(streamResult.reasoning),
        settleModelIOValue(streamResult.finishReason),
        settleModelIOValue(streamResult.totalUsage),
        settleModelIOValue(streamResult.usage),
        settleModelIOValue(streamResult.toolResults),
        settleModelIOValue(streamResult.sources),
        settleModelIOValue(streamResult.providerMetadata),
        settleModelIOValue(streamResult.request),
        settleModelIOValue(streamResult.response),
    ]);
    const requestRecord = (request ?? undefined) as { body?: unknown; } | undefined;
    const responseRecord = (response ?? undefined) as { id?: unknown; modelId?: unknown; headers?: unknown; body?: unknown; } | undefined;
    return {
        text,
        reasoning,
        finishReason,
        usage: (totalUsage ?? usage) as StreamModelIOAggregate["usage"],
        toolResults,
        sources,
        providerMetadata,
        requestBody: requestRecord?.body,
        responseBody: responseRecord?.body,
        responseHeaders: responseRecord?.headers,
        responseId: responseRecord?.id,
        responseModelId: responseRecord?.modelId,
    };
}
export function modelIOReasoningText(reasoning: unknown): string | undefined {
    if (!Array.isArray(reasoning)) {
        return undefined;
    }
    const text = normalizeReasoning(reasoning)
        ?.map((part) => part.text)
        .filter((part) => part.trim().length > 0)
        .join("\n\n");
    return text && text.length > 0 ? text : undefined;
}
const FAILED_STREAM_AGGREGATE_TIMEOUT_MS = 1000;
export async function resolveFailedStreamModelIOAggregate(result: AiSdkStreamTextResult, abortSignal?: AbortSignal): Promise<StreamModelIOAggregate> {
    if (abortSignal?.aborted) {
        return {};
    }
    const streamResult = result as unknown as { request?: Promise<unknown>; response?: Promise<unknown>; };
    const [request, response] = await Promise.all([
        settleModelIOValueWithTimeout(streamResult.request, FAILED_STREAM_AGGREGATE_TIMEOUT_MS),
        settleModelIOValueWithTimeout(streamResult.response, FAILED_STREAM_AGGREGATE_TIMEOUT_MS),
    ]);
    const requestRecord = (request ?? undefined) as { body?: unknown; } | undefined;
    const responseRecord = (response ?? undefined) as { id?: unknown; modelId?: unknown; headers?: unknown; body?: unknown; } | undefined;
    return {
        requestBody: requestRecord?.body,
        responseBody: responseRecord?.body,
        responseHeaders: responseRecord?.headers,
        responseId: responseRecord?.id,
        responseModelId: responseRecord?.modelId,
    };
}
async function settleModelIOValue<T>(value: Promise<T> | T | undefined): Promise<T | undefined> {
    try {
        return await value;
    }
    catch {
        return undefined;
    }
}
async function settleModelIOValueWithTimeout<T>(value: Promise<T> | T | undefined, timeoutMs: number): Promise<T | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        const timeout = new Promise<undefined>((resolve) => {
            timer = setTimeout(() => resolve(undefined), timeoutMs);
            if (typeof timer === "object" && "unref" in timer) {
                timer.unref();
            }
        });
        return await Promise.race([settleModelIOValue(value), timeout]);
    }
    finally {
        if (timer) {
            clearTimeout(timer);
        }
    }
}
function removeUndefined<T extends Record<string, unknown>>(value: T): Partial<T> {
    return Object.fromEntries(Object.entries(value).filter(([, entryValue]) => entryValue !== undefined)) as Partial<T>;
}
export function serializeError(error: unknown): Record<string, unknown> {
    if (error instanceof Error) {
        return { name: error.name, message: error.message, stack: error.stack, };
    }
    return { name: "UnknownError", message: String(error), };
}
