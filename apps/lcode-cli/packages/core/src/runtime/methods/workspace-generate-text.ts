import { SessionEventType, createChildTraceContext, runWithModelInvocationContext, traceContextToLogContext } from "../deps.js";
import type { ModelInputMessage, ModelSelection, ModelRequest, ModelToolCall, ModelToolContract, ModelUsage, SessionEvent, TraceContext } from "../deps.js";
import type { AgentRuntimeInternal } from "../internal.js";
import type { RuntimeModelFactory } from "../types.js";
import { createRefreshRuntimeHeadersBeforeModelAttempt } from "./model-runtime-headers.js";
import { recordModelUsageFact } from "./usage-observability.js";
import { createRuntimeModel } from "./runtime-model.js";
import { normalizeStreamError } from "../helpers/index.js";
import { auxiliaryModelOptions } from "../../model/auxiliary-model-options.js";
const WORKSPACE_GENERATE_TEXT_TIMEOUT_MS = 60000;
const CONNECTIVITY_PROBE_SYSTEM = "You are LCode connectivity probe.";
const CONNECTIVITY_PROBE_USER = "hi";
const GIT_COMMIT_MESSAGE_QUERY_SOURCE = "git_commit_message";
export interface WorkspaceGenerateTextInput {
    selection: ModelSelection;
    prompt?: string;
    messages?: ModelInputMessage[];
    tools?: ModelToolContract[];
    querySource: string;
    maxOutputTokens?: number;
}
export interface WorkspaceGenerateTextResult {
    text: string;
    selection: ModelSelection;
    finishReason: string;
    usage?: ModelUsage;
    toolCalls?: ModelToolCall[];
}
export interface ModelConnectivityTestInput { selection: ModelSelection; }
export interface ModelConnectivityTestOptions { abortSignal?: AbortSignal; traceContext?: TraceContext; rawModelFactory?: RuntimeModelFactory; }
export async function testModelConnectivity(this: AgentRuntimeInternal, input: ModelConnectivityTestInput, options?: ModelConnectivityTestOptions): Promise<void> {
    const baseModel = createRuntimeModel(this, { selection: input.selection, rawModelFactory: options?.rawModelFactory, });
    const model = baseModel.bind({ ...auxiliaryModelOptions(baseModel), maxOutputTokens: baseModel.optionSpecs.maxOutputTokens.max, });
    const traceContext = createChildTraceContext(options?.traceContext ?? this.rootTraceContext, {
        attributes: {
            providerId: String(model.providerId),
            modelId: String(model.modelId),
            querySource: "provider_settings_connectivity",
        },
    });
    const deadlineSignal = AbortSignal.timeout(WORKSPACE_GENERATE_TEXT_TIMEOUT_MS);
    const abortSignal = options?.abortSignal
        ? AbortSignal.any([options.abortSignal, deadlineSignal])
        : deadlineSignal;
    abortSignal.throwIfAborted();
    const request: ModelRequest = {
        abortSignal,
        messages: [ { role: "system", content: CONNECTIVITY_PROBE_SYSTEM }, { role: "user", content: CONNECTIVITY_PROBE_USER }, ],
    };
    let finished = false;
    await runWithModelInvocationContext({
        metadata: traceContextToLogContext(traceContext),
        modelRequestSessionType: "other",
        modelCall: { operation: "workspace_generate_text" },
        statusSink: this.createModelStatusSink(traceContext, []),
        traceContext,
        refreshRuntimeHeadersBeforeAttempt: createRefreshRuntimeHeadersBeforeModelAttempt(this, { abortSignal, model, traceContext, }),
    }, async () => {
        for await (const event of model.streamText(request)) {
            if (event.type === "error")
                throw normalizeStreamError(event.error);
            if (event.type === "finish")
                finished = true;
        }
    });
    if (!finished)
        throw new Error("\u6A21\u578B\u8FDE\u901A\u6027\u6D4B\u8BD5\u6D41\u5728 finish \u4E8B\u4EF6\u524D\u7ED3\u675F");
}
export async function generateWorkspaceText(this: AgentRuntimeInternal, input: WorkspaceGenerateTextInput, options?: { abortSignal?: AbortSignal; traceContext?: TraceContext; }): Promise<WorkspaceGenerateTextResult> {
    assertWorkspaceModelInput(input);
    const querySource = input.querySource.trim() || "workspace_generate_text";
    const traceContext = options?.traceContext ?? this.rootTraceContext;
    const operationTelemetry = this.agentTelemetry.detached({
        executionKind: "foreground",
        operation: querySource === GIT_COMMIT_MESSAGE_QUERY_SOURCE
            ? "workspace_git_commit_message"
            : "workspace_generate_text",
        targetKind: "workspace",
        trigger: "user",
        traceContext,
    });
    return operationTelemetry.run(async () => {
        try {
            const result = await generateWorkspaceTextImpl.call(this, input, options);
            operationTelemetry.setResultType("text");
            operationTelemetry.finishCompleted();
            return result;
        }
        catch (error) {
            if (options?.abortSignal?.aborted) {
                operationTelemetry.finishCancelled("abort_signal");
            }
            else {
                operationTelemetry.finishFailed("execute", "unknown", error);
            }
            throw error;
        }
    });
}
async function generateWorkspaceTextImpl(this: AgentRuntimeInternal, input: WorkspaceGenerateTextInput, options?: { abortSignal?: AbortSignal; traceContext?: TraceContext; }): Promise<WorkspaceGenerateTextResult> {
    assertWorkspaceModelInput(input);
    const requestedSelection = input.selection;
    const querySource = input.querySource.trim() || "workspace_generate_text";
    const baseModel = createRuntimeModel(this, { selection: requestedSelection });
    const model = querySource === GIT_COMMIT_MESSAGE_QUERY_SOURCE
        ? baseModel.bind(auxiliaryModelOptions(baseModel))
        : baseModel;
    const baseTraceContext = options?.traceContext ?? this.rootTraceContext;
    const modelTraceContext = createChildTraceContext(baseTraceContext, { attributes: { model: `${model.providerId}/${model.modelId}`, querySource, }, });
    const events: SessionEvent[] = [];
    const messages: ModelInputMessage[] = input.messages
        ? input.messages.map((message) => ({ ...message }))
        : [{ role: "user", content: input.prompt!.trim() }];
    const tools = input.tools ?? [];
    const modelRequestEvent = this.createEvent(SessionEventType.ModelRequest, {
        messages,
        providerId: String(model.providerId),
        modelId: String(model.modelId),
        querySource,
        toolCount: tools.length,
    }, modelTraceContext);
    await this.appendEvent(modelRequestEvent, modelTraceContext);
    events.push(modelRequestEvent);
    const modelStartedAt = Date.now();
    const networkEventStartIndex = events.length;
    const abortSignal = options?.abortSignal ?? AbortSignal.timeout(WORKSPACE_GENERATE_TEXT_TIMEOUT_MS);
    const requestMaxOutputTokens = querySource === GIT_COMMIT_MESSAGE_QUERY_SOURCE ? undefined : input.maxOutputTokens;
    const modelRequest = {
        abortSignal,
        messages,
        tools,
        ...(requestMaxOutputTokens === undefined
            ? {}
            : { options: { maxOutputTokens: requestMaxOutputTokens } }),
    };
    const result = await runWithModelInvocationContext({
        metadata: traceContextToLogContext(modelTraceContext),
        modelRequestSessionType: "other" as const,
        modelCall: {
            operation: querySource === GIT_COMMIT_MESSAGE_QUERY_SOURCE
                ? "workspace_git_commit_message"
                : "workspace_generate_text",
            ...(querySource === GIT_COMMIT_MESSAGE_QUERY_SOURCE && model.options.reasoningLevel
                ? { reasoning: { requestedLevel: model.options.reasoningLevel } }
                : {}),
        },
        statusSink: this.createModelStatusSink(modelTraceContext, events),
        traceContext: modelTraceContext,
        refreshRuntimeHeadersBeforeAttempt: createRefreshRuntimeHeadersBeforeModelAttempt(this, { abortSignal, model, traceContext: modelTraceContext, }),
    }, () => model.generateText(modelRequest)).catch(async (error: unknown) => {
        await recordModelUsageFact(this, {
            error,
            events,
            model,
            networkEventStartIndex,
            querySource,
            startedAt: modelStartedAt,
            status: "error",
            traceContext: modelTraceContext,
        });
        throw error;
    });
    const toolCalls = this.extractToolCallsFromResult(result);
    const modelCompleteEvent = this.createEvent(SessionEventType.ModelComplete, {
        content: result.text,
        querySource,
        stopReason: result.finishReason,
        toolCallCount: toolCalls.length,
        usage: result.usage,
    }, modelTraceContext);
    await this.appendEvent(modelCompleteEvent, modelTraceContext);
    events.push(modelCompleteEvent);
    await recordModelUsageFact(this, {
        events,
        model,
        networkEventStartIndex,
        querySource,
        result,
        startedAt: modelStartedAt,
        status: "completed",
        toolCallCount: toolCalls.length,
        traceContext: modelTraceContext,
    });
    return {
        text: result.text,
        selection: {
            providerId: requestedSelection.providerId,
            modelId: requestedSelection.modelId,
            ...(requestedSelection.options ? { options: { ...requestedSelection.options } } : {}),
        },
        finishReason: result.finishReason,
        usage: result.usage,
        ...(toolCalls.length > 0 ? { toolCalls } : {}),
    };
}
function assertWorkspaceModelInput(input: WorkspaceGenerateTextInput): void {
    if (input.messages && input.messages.length > 0)
        return;
    if (input.prompt?.trim())
        return;
    throw new Error("\u6A21\u578B\u6587\u672C\u751F\u6210 prompt \u6216 messages \u4E0D\u80FD\u4E3A\u7A7A");
}
