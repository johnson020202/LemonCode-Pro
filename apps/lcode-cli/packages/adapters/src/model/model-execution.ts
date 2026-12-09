import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import { compileModelOptionMaps, type CompiledModelOptionMaps, type ModelOptionValues } from "@lcode/model-option-map";
import { type Logger, type ModelId, type ModelProviderId, type ModelRequestAuth } from "@lcode/contracts";
import { resolveApiKeyAccessKeys, type ProviderApiKey, type RegistryProviderConfig } from "@lcode/provider";
import { withOpenRouterAttributionHeaders } from "@lcode/shared";
import { createAnthropicCompatFetch } from "./anthropic-stream-compat.js";
import { createOpenAIResponsesJsonCompatFetch } from "./openai-responses-json-compat.js";
import { createModelOptionMapFetch, type RawRequestBodyCapture } from "./model-option-map-fetch.js";
import { createNetworkProxyFetch } from "../network/proxy-fetch.js";
import { createOfficialCodingPlanGatewayFetch } from "./official-coding-plan-gateway.js";
import { normalizeModelTlsFailure } from "./failure-tls.js";
import { mergeModelRequestHeaders } from "./model-request-headers.js";
export type AiSdkProviderKind = "openai" | "anthropic" | "openai-compatible";
export type EnvRecord = Record<string, string | undefined>;
interface AiSdkProviderConfig {
    access: RegistryProviderConfig["access"];
    kind: AiSdkProviderKind;
    apiKey?: string;
    apiKeys?: readonly ProviderApiKey[];
    baseURL: string;
    headers?: Record<string, string>;
    providerOptions?: Record<string, unknown>;
    name?: string;
}
export interface AiSdkModelExecutionConfig { defaultHeaders?: Readonly<Record<string, string>>; env?: EnvRecord; network?: AiSdkNetworkConfig; }
export interface AiSdkModelExecutionOptions { logger?: Logger; transport?: ProviderFetch; }
export interface AiSdkNetworkConfig { caCertFile?: string; httpProxy?: string; noProxy?: string; }
export interface AiSdkResolvedModel {
    baseURL?: string;
    headers?: Record<string, string>;
    providerId: ModelProviderId;
    modelId: ModelId;
    model: LanguageModel;
    providerKind: AiSdkProviderKind;
    providerOptions?: Record<string, unknown>;
    rawRequestBodyCapture?: RawRequestBodyCapture;
}
export interface AiSdkBoundModelResolution {
    readonly resolved: AiSdkResolvedModel;
    resolveRequest(input: { readonly options: ModelOptionValues; readonly requestAuth?: ModelRequestAuth; }): AiSdkResolvedModel;
}
type LanguageModelFactory = (modelId: string) => LanguageModel;
type ProviderFetch = typeof globalThis.fetch;
type ProviderCode = string | number;
export interface ProviderBusinessErrorFetchOptions {
    caCertFile?: string;
    env?: EnvRecord;
    providerId: string;
    providerKind: AiSdkProviderKind;
    fetch?: ProviderFetch;
    httpProxy?: string;
    noProxy?: string;
}
export interface ApiKeyFailoverState { readonly failedKeyIds: Set<string>; nextIndex: number; }
export interface ProviderBusinessErrorOptions {
    providerCode?: ProviderCode;
    providerId: string;
    providerKind: AiSdkProviderKind;
    providerMessage?: string;
    providerRequestId?: string;
    responseBodySummary?: Record<string, unknown>;
    responseHeaders?: Record<string, string>;
    responseStatus?: number;
    statusCode?: number;
}
export class ProviderBusinessError extends Error {
    readonly code = "PROVIDER_BUSINESS_ERROR";
    readonly isProviderBusinessError = true;
    readonly providerCode?: ProviderCode;
    readonly providerId: string;
    readonly providerKind: AiSdkProviderKind;
    readonly providerMessage?: string;
    readonly providerRequestId?: string;
    readonly responseBodySummary?: Record<string, unknown>;
    readonly responseHeaders?: Record<string, string>;
    readonly responseStatus?: number;
    readonly statusCode?: number;
    constructor(options: ProviderBusinessErrorOptions) {
        const providerMessage = normalizeProviderMessage(options.providerMessage) ?? "Provider returned a business error.";
        super(providerMessage);
        this.name = "ProviderBusinessError";
        this.providerCode = options.providerCode;
        this.providerId = options.providerId;
        this.providerKind = options.providerKind;
        this.providerMessage = providerMessage;
        this.providerRequestId = options.providerRequestId;
        this.responseBodySummary = options.responseBodySummary;
        this.responseHeaders = options.responseHeaders;
        this.responseStatus = options.responseStatus;
        this.statusCode = options.statusCode;
    }
}
export function isProviderBusinessError(error: unknown): error is ProviderBusinessError {
    if (error instanceof ProviderBusinessError) {
        return true;
    }
    const record = asRecord(error);
    return record?.isProviderBusinessError === true && record.name === "ProviderBusinessError";
}
const MAX_BUSINESS_ERROR_BODY_CHARS = 64000;
const MAX_PROVIDER_MESSAGE_CHARS = 1000;
const PROVIDER_BUSINESS_ERROR_BODY_CLEANUP_TIMEOUT_MS = 1000;
const PROVIDER_BUSINESS_ERROR_WRAPPER_CODE = "PROVIDER_BUSINESS_ERROR";
const SSE_FRAME_SEPARATOR_PATTERN = /\r\n\r\n|\n\n|\r\r/;
const AUTHORIZATION_HEADER_NAME = "Authorization";
export class AiSdkModelExecution {
    private readonly env: EnvRecord;
    private readonly defaultHeaders: Record<string, string>;
    private readonly network: AiSdkNetworkConfig;
    private readonly logger?: Logger;
    private readonly baseTransport?: ProviderFetch;
    private readonly providerTransports = new Map<string, ProviderFetch>();
    private readonly providerApiKeyStates = new Map<string, ApiKeyFailoverState>();
    constructor(config: AiSdkModelExecutionConfig = {}, options: AiSdkModelExecutionOptions = {}) {
        this.env = config.env ?? process.env;
        this.defaultHeaders = { ...config.defaultHeaders };
        this.network = { ...config.network };
        this.logger = options.logger;
        this.baseTransport = options.transport;
    }
    bindModel(input: {
        readonly providerId: string;
        readonly modelId: string;
        readonly providerConfig: RegistryProviderConfig;
        readonly providerSaveGeneration?: string;
        readonly supportsJsonSchemaOutput: boolean;
        readonly optionSpecs: {
            readonly reasoningLevel: { readonly map: string; };
            readonly maxOutputTokens: { readonly map: string; };
            readonly speed?: { readonly map: string; };
        };
    }): AiSdkBoundModelResolution {
        const snapshot = this.captureModelSnapshot(input);
        const optionMaps = compileModelOptionMaps(input.optionSpecs);
        return {
            resolved: this.resolveSnapshot(snapshot, undefined, undefined, undefined),
            resolveRequest: ({ options, requestAuth }) => this.resolveSnapshot(snapshot, requestAuth, optionMaps, options),
        };
    }
    private captureModelSnapshot(input: {
        readonly providerId: string;
        readonly modelId: string;
        readonly providerConfig: RegistryProviderConfig;
        readonly providerSaveGeneration?: string;
        readonly supportsJsonSchemaOutput: boolean;
    }): AiSdkModelSnapshot {
        const configuredProvider = toAiSdkProviderConfig(input.providerId, input.providerConfig);
        const providerSaveGeneration = input.providerSaveGeneration;
        configuredProvider.headers = mergeModelRequestHeaders(withOpenRouterAttributionHeaders(this.defaultHeaders, configuredProvider.baseURL), configuredProvider.headers);
        const apiKey = this.resolveApiKey(configuredProvider);
        return {
            providerConfig: {
                ...configuredProvider,
                ...(apiKey ? { apiKey } : {}),
                ...(configuredProvider.headers ? { headers: { ...configuredProvider.headers } } : {}),
                ...(configuredProvider.providerOptions
                    ? { providerOptions: { ...configuredProvider.providerOptions } }
                    : {}),
            },
            providerId: input.providerId as ModelProviderId,
            modelId: input.modelId as ModelId,
            supportsJsonSchemaOutput: input.supportsJsonSchemaOutput,
            ...(providerSaveGeneration === undefined ? {} : { providerSaveGeneration }),
        };
    }
    private resolveSnapshot(snapshot: AiSdkModelSnapshot, requestAuth: ModelRequestAuth | undefined, optionMaps: CompiledModelOptionMaps | undefined, optionValues: ModelOptionValues | undefined): AiSdkResolvedModel {
        const providerConfig = applyModelRequestAuth(snapshot.providerConfig, requestAuth);
        const rawRequestBodyCapture: RawRequestBodyCapture = {};
        const factory = this.createFactory(snapshot.providerId, snapshot.providerSaveGeneration, providerConfig, optionMaps, optionValues, rawRequestBodyCapture, snapshot.supportsJsonSchemaOutput);
        return {
            baseURL: providerConfig.baseURL,
            headers: providerConfig.headers,
            providerId: snapshot.providerId,
            modelId: snapshot.modelId,
            model: factory(snapshot.modelId.toString()),
            providerKind: providerConfig.kind,
            providerOptions: providerConfig.providerOptions,
            rawRequestBodyCapture,
        };
    }
    private createFactory(providerId: string, providerSaveGeneration: string | undefined, providerConfig: AiSdkProviderConfig, optionMaps: CompiledModelOptionMaps | undefined, optionValues: ModelOptionValues | undefined, rawRequestBodyCapture: RawRequestBodyCapture, supportsJsonSchemaOutput: boolean): LanguageModelFactory {
        const apiKey = this.resolveApiKey(providerConfig);
        const headers = providerConfig.headers;
        const providerTransport = this.resolveProviderTransport(providerId);
        const apiKeyTransport = providerConfig.apiKeys?.length
            ? createApiKeyFailoverFetch({
                fetch: providerTransport,
                keys: providerConfig.apiKeys,
                providerKind: providerConfig.kind,
                state: this.resolveApiKeyFailoverState(providerId, providerConfig.apiKeys, providerSaveGeneration),
            })
            : providerTransport;
        const fetch = createProviderBusinessErrorFetch({ fetch: apiKeyTransport, providerId, providerKind: providerConfig.kind, });
        const optionFetch = optionMaps && optionValues
            ? createModelOptionMapFetch({ capture: rawRequestBodyCapture, fetch, maps: optionMaps, values: optionValues, })
            : fetch;
        switch (providerConfig.kind) {
            case "openai": {
                const provider = createOpenAI({
                    apiKey,
                    baseURL: providerConfig.baseURL,
                    fetch: createOpenAIResponsesJsonCompatFetch(optionFetch),
                    headers,
                });
                return provider.responses as LanguageModelFactory;
            }
            case "anthropic": {
                const provider = createAnthropic({
                    apiKey,
                    baseURL: normalizeAnthropicBaseURL(providerConfig.baseURL),
                    fetch: createAnthropicCompatFetch(optionFetch, { speed: optionValues?.speed }),
                    headers: withAnthropicAuthorizationHeader(apiKey, headers),
                });
                return provider as LanguageModelFactory;
            }
            case "openai-compatible": {
                const provider = createOpenAICompatible<string, string, string, string>({
                    name: providerConfig.name ?? providerId,
                    baseURL: providerConfig.baseURL,
                    apiKey,
                    fetch: optionFetch,
                    headers,
                    includeUsage: true,
                    supportsStructuredOutputs: supportsJsonSchemaOutput,
                });
                return provider as LanguageModelFactory;
            }
        }
    }
    private resolveApiKey(providerConfig: AiSdkProviderConfig): string | undefined {
        return providerConfig.apiKey;
    }
    private resolveApiKeyFailoverState(providerId: string, keys: readonly ProviderApiKey[], saveGeneration: string | undefined): ApiKeyFailoverState {
        const keySignature = keys
            .map((key) => `${key.id}:${key.enabled === false ? "0" : "1"}:${key.apiKey}`)
            .join("\0");
        const slot = `${providerId}\u0001${saveGeneration ?? ""}\u0001${keySignature}`;
        const current = this.providerApiKeyStates.get(slot);
        if (current)
            return current;
        const state = { failedKeyIds: new Set<string>(), nextIndex: 0 };
        this.providerApiKeyStates.set(slot, state);
        return state;
    }
    private resolveProviderTransport(providerId: string): ProviderFetch {
        const current = this.providerTransports.get(providerId);
        if (current) {
            return current;
        }
        const transport = createProviderTransportFetch({
            caCertFile: this.network.caCertFile,
            env: this.env,
            fetch: this.baseTransport,
            httpProxy: this.network.httpProxy,
            noProxy: this.network.noProxy,
        });
        this.providerTransports.set(providerId, transport);
        return transport;
    }
}
interface AiSdkModelSnapshot {
    readonly supportsJsonSchemaOutput: boolean;
    readonly providerConfig: AiSdkProviderConfig;
    readonly providerId: ModelProviderId;
    readonly modelId: ModelId;
    readonly providerSaveGeneration?: string;
}
function toAiSdkProviderConfig(providerId: string, config: RegistryProviderConfig): AiSdkProviderConfig {
    const apiKeys = config.access.type === "zhipu-account" ? [] : resolveApiKeyAccessKeys(config.access);
    const primaryApiKey = apiKeys.find((entry) => entry.enabled !== false)?.apiKey;
    const common = {
        ...(primaryApiKey ? { apiKey: primaryApiKey } : {}),
        ...(apiKeys.length > 0 ? { apiKeys } : {}),
        baseURL: config.api.baseUrl,
        ...(config.api.headers ? { headers: { ...config.api.headers } } : {}),
        providerOptions: { apiFormat: config.api.type },
        access: config.access,
    };
    switch (config.api.type) {
        case "anthropic-messages":
            return { kind: "anthropic", ...common };
        case "openai-responses":
            return { kind: "openai", ...common };
        case "openai-chat-completions":
            return { kind: "openai-compatible", name: providerId, ...common };
    }
    throw new Error(`Unsupported Provider API type: ${String(config.api.type)}`);
}
function applyModelRequestAuth(providerConfig: AiSdkProviderConfig, requestAuth: ModelRequestAuth | undefined): AiSdkProviderConfig {
    if (!requestAuth)
        return providerConfig;
    return {
        ...providerConfig,
        ...(requestAuth.apiKey ? { apiKey: requestAuth.apiKey } : {}),
        ...(requestAuth.apiKey ? { apiKeys: [] } : {}),
        ...(requestAuth.headers
            ? { headers: mergeModelRequestHeaders(providerConfig.headers, requestAuth.headers) }
            : {}),
    };
}
export function createApiKeyFailoverFetch(options: {
    readonly fetch: ProviderFetch;
    readonly keys: readonly ProviderApiKey[];
    readonly providerKind: AiSdkProviderKind;
    readonly state?: ApiKeyFailoverState;
}): ProviderFetch {
    const state = options.state ?? { failedKeyIds: new Set<string>(), nextIndex: 0 };
    const enabledKeys = options.keys.filter((entry) => entry.enabled !== false && entry.apiKey.trim().length > 0);
    if (enabledKeys.length === 0)
        return options.fetch;
    return async (input, init) => {
        const requestTemplate = new Request(input, init);
        const availableKeys = enabledKeys.filter((entry) => !state.failedKeyIds.has(entry.id));
        const candidates = availableKeys.length > 0
            ? [
                ...availableKeys.slice(state.nextIndex % availableKeys.length),
                ...availableKeys.slice(0, state.nextIndex % availableKeys.length),
            ]
            : [enabledKeys.at(-1)!];
        let response: Response | undefined;
        for (const [index, entry] of candidates.entries()) {
            const request = requestTemplate.clone();
            const headers = new Headers(request.headers);
            headers.set(AUTHORIZATION_HEADER_NAME, `Bearer ${entry.apiKey}`);
            if (options.providerKind === "anthropic") {
                headers.set("x-api-key", entry.apiKey);
            }
            response = await options.fetch(new Request(request, { headers }));
            if (response.status !== 401 && response.status !== 403) {
                const successfulIndex = availableKeys.findIndex((key) => key.id === entry.id);
                state.nextIndex = successfulIndex < 0 ? 0 : (successfulIndex + 1) % availableKeys.length;
                return response;
            }
            state.failedKeyIds.add(entry.id);
            if (index < candidates.length - 1) {
                await response.body?.cancel().catch(() => undefined);
            }
        }
        return response!;
    };
}
function withAnthropicAuthorizationHeader(apiKey: string | undefined, headers: Record<string, string> | undefined): Record<string, string> | undefined {
    if (!apiKey || hasHeader(headers, AUTHORIZATION_HEADER_NAME)) {
        return headers;
    }
    return { [AUTHORIZATION_HEADER_NAME]: `Bearer ${apiKey}`, ...headers, };
}
function hasHeader(headers: Record<string, string> | undefined, name: string): boolean {
    if (!headers) {
        return false;
    }
    const normalizedName = name.toLowerCase();
    return Object.keys(headers).some((key) => key.toLowerCase() === normalizedName);
}
function normalizeAnthropicBaseURL(baseURL: string | undefined): string | undefined {
    const trimmed = baseURL?.trim();
    if (!trimmed) {
        return undefined;
    }
    try {
        const url = new URL(trimmed);
        const pathname = url.pathname.replace(/\/+$/u, "");
        if (pathname.toLowerCase().endsWith("/v1")) {
            url.pathname = pathname;
            return url.href;
        }
        url.pathname = `${pathname}/v1`;
        return url.href;
    }
    catch {
        const withoutTrailingSlash = trimmed.replace(/\/+$/u, "");
        return withoutTrailingSlash.toLowerCase().endsWith("/v1")
            ? withoutTrailingSlash
            : `${withoutTrailingSlash}/v1`;
    }
}
export function createProviderBusinessErrorFetch(options: ProviderBusinessErrorFetchOptions): ProviderFetch {
    const baseFetch = createProviderProxyFetch(options);
    return async (input, init) => {
        let response: Response;
        try {
            response = await baseFetch(input, init);
        }
        catch (error) {
            throw normalizeModelTlsFailure(error);
        }
        if (!response.ok) {
            const nonOkBusinessError = await detectProviderBusinessError(response, options);
            if (nonOkBusinessError) {
                await consumeBusinessErrorResponseBodyBestEffort(response);
                throw nonOkBusinessError;
            }
        }
        if (responseMayContainSseBusinessError(response)) {
            return createProviderBusinessErrorSseResponse(response, options);
        }
        const businessError = await detectProviderBusinessError(response, options);
        if (businessError) {
            await consumeBusinessErrorResponseBodyBestEffort(response);
            throw businessError;
        }
        return response;
    };
}
async function consumeBusinessErrorResponseBodyBestEffort(response: Response): Promise<void> {
    const body = response.body;
    if (!body)
        return;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
        await Promise.race([
            response.arrayBuffer().then(() => undefined),
            new Promise<void>((resolve) => {
                timeout = setTimeout(resolve, PROVIDER_BUSINESS_ERROR_BODY_CLEANUP_TIMEOUT_MS);
            }),
        ]);
    }
    catch {
    }
    finally {
        if (timeout !== undefined)
            clearTimeout(timeout);
    }
}
interface ProviderProxyFetchOptions { caCertFile?: string; env?: EnvRecord; fetch?: ProviderFetch; httpProxy?: string; noProxy?: string; }
function createProviderProxyFetch(options: ProviderProxyFetchOptions): ProviderFetch {
    return createNetworkProxyFetch(options);
}
function createProviderTransportFetch(options: ProviderProxyFetchOptions): ProviderFetch {
    return createOfficialCodingPlanGatewayFetch({ env: options.env, fetch: createProviderProxyFetch(options), });
}
async function detectProviderBusinessError(response: Response, options: ProviderBusinessErrorFetchOptions): Promise<ProviderBusinessError | undefined> {
    if (!responseMayContainBusinessJson(response)) {
        return undefined;
    }
    let body: unknown;
    try {
        const text = await readLimitedResponseText(response);
        if (text === undefined || text.trim().length === 0) {
            return undefined;
        }
        body = JSON.parse(text);
    }
    catch {
        return undefined;
    }
    const failure = readProviderBusinessFailureFromBody(body);
    if (!failure) {
        return undefined;
    }
    return new ProviderBusinessError({
        providerCode: failure.providerCode,
        providerId: options.providerId,
        providerKind: options.providerKind,
        providerMessage: failure.providerMessage,
        providerRequestId: failure.providerRequestId,
        responseBodySummary: failure.responseBodySummary,
        responseHeaders: responseHeadersToRecord(response.headers),
        responseStatus: response.status,
        statusCode: failure.statusCode,
    });
}
export function readProviderBusinessFailureFromBody(body: unknown): {
    providerCode?: ProviderCode;
    providerMessage?: string;
    providerRequestId?: string;
    responseBodySummary: Record<string, unknown>;
    statusCode?: number;
} | undefined {
    const record = asRecord(body);
    if (!record) {
        return undefined;
    }
    const errorRecord = asRecord(record.error);
    const providerCode = toProviderCode(record.providerCode) ??
        toProviderCode(errorRecord?.providerCode) ??
        toProviderCode(record.error_code) ??
        toProviderCode(errorRecord?.error_code) ??
        toProviderCode(record.code) ??
        toProviderCode(errorRecord?.code);
    const providerMessage = readProviderMessage(record);
    const failedBySuccess = record.success === false;
    const failedByCode = isNonZeroProviderCode(providerCode);
    if (!failedBySuccess && !failedByCode) {
        return undefined;
    }
    return {
        providerCode,
        providerMessage,
        providerRequestId: readProviderRequestId(record),
        responseBodySummary: summarizeProviderBusinessBody(record),
        statusCode: providerCodeToStatusCode(providerCode),
    };
}
function responseMayContainBusinessJson(response: Response): boolean {
    if (!response.ok) {
        return true;
    }
    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    if (contentType.includes("event-stream")) {
        return false;
    }
    if (contentType.includes("json")) {
        return true;
    }
    const contentLength = parseContentLength(response.headers.get("content-length"));
    return contentLength !== undefined && contentLength <= MAX_BUSINESS_ERROR_BODY_CHARS;
}
async function readLimitedResponseText(response: Response): Promise<string | undefined> {
    const contentLength = parseContentLength(response.headers.get("content-length"));
    if (contentLength !== undefined && contentLength > MAX_BUSINESS_ERROR_BODY_CHARS) {
        return undefined;
    }
    const clone = response.clone();
    if (!clone.body) {
        const text = await clone.text();
        return text.length > MAX_BUSINESS_ERROR_BODY_CHARS ? undefined : text;
    }
    const reader = clone.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    try {
        for (;;) {
            const chunk = await reader.read();
            if (chunk.done) {
                text += decoder.decode();
                return text.length > MAX_BUSINESS_ERROR_BODY_CHARS ? undefined : text;
            }
            text += decoder.decode(chunk.value, { stream: true });
            if (text.length > MAX_BUSINESS_ERROR_BODY_CHARS) {
                await reader.cancel();
                return undefined;
            }
        }
    }
    finally {
        reader.releaseLock();
    }
}
function parseContentLength(value: string | null): number | undefined {
    if (!value) {
        return undefined;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}
function responseMayContainSseBusinessError(response: Response): boolean {
    return (response.body !== null &&
        response.headers.get("content-type")?.toLowerCase().includes("event-stream") === true);
}
function responseHeadersToRecord(headers: Headers): Record<string, string> {
    const record: Record<string, string> = {};
    headers.forEach((value, key) => {
        record[key] = value;
    });
    return record;
}
function createProviderBusinessErrorSseResponse(response: Response, options: ProviderBusinessErrorFetchOptions): Response {
    const body = response.body;
    if (!body) {
        return response;
    }
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    headers.delete("content-encoding");
    const responseHeaders = responseHeadersToRecord(response.headers);
    return new Response(body.pipeThrough(createProviderBusinessErrorSseTransform(options, response.status, responseHeaders)), { headers, status: response.status, statusText: response.statusText, });
}
function createProviderBusinessErrorSseTransform(options: ProviderBusinessErrorFetchOptions, responseStatus: number, responseHeaders: Record<string, string>): TransformStream<Uint8Array, Uint8Array> {
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    let pending = "";
    let streamFailed = false;
    return new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
            if (streamFailed) {
                return;
            }
            pending += decoder.decode(chunk, { stream: true });
            pending = emitCompleteProviderBusinessSseFrames(pending, controller, encoder, options, responseStatus, responseHeaders, () => {
                streamFailed = true;
            });
        },
        flush(controller) {
            if (streamFailed) {
                return;
            }
            pending += decoder.decode();
            pending = emitCompleteProviderBusinessSseFrames(pending, controller, encoder, options, responseStatus, responseHeaders, () => {
                streamFailed = true;
            });
            if (!streamFailed && pending.length > 0) {
                emitProviderBusinessSseFrame(pending, "", controller, encoder, options, responseStatus, responseHeaders, () => {
                    streamFailed = true;
                });
            }
        },
    });
}
function emitCompleteProviderBusinessSseFrames(input: string, controller: TransformStreamDefaultController<Uint8Array>, encoder: TextEncoder, options: ProviderBusinessErrorFetchOptions, responseStatus: number, responseHeaders: Record<string, string>, markFailed: () => void): string {
    let pending = input;
    for (;;) {
        const match = SSE_FRAME_SEPARATOR_PATTERN.exec(pending);
        if (!match) {
            return pending;
        }
        const separator = match[0] ?? "";
        const frame = pending.slice(0, match.index);
        pending = pending.slice(match.index + separator.length);
        const emitted = emitProviderBusinessSseFrame(frame, separator, controller, encoder, options, responseStatus, responseHeaders, markFailed);
        if (!emitted) {
            return "";
        }
    }
}
function emitProviderBusinessSseFrame(frame: string, separator: string, controller: TransformStreamDefaultController<Uint8Array>, encoder: TextEncoder, options: ProviderBusinessErrorFetchOptions, responseStatus: number, responseHeaders: Record<string, string>, markFailed: () => void): boolean {
    const failure = detectProviderBusinessSseFrameFailure(frame);
    if (failure) {
        controller.error(new ProviderBusinessError({
            providerCode: failure.providerCode,
            providerId: options.providerId,
            providerKind: options.providerKind,
            providerMessage: failure.providerMessage,
            providerRequestId: failure.providerRequestId,
            responseBodySummary: failure.responseBodySummary,
            responseHeaders,
            responseStatus,
            statusCode: failure.statusCode,
        }));
        markFailed();
        return false;
    }
    controller.enqueue(encoder.encode(`${frame}${separator}`));
    return true;
}
function detectProviderBusinessSseFrameFailure(frame: string): {
    providerCode?: ProviderCode;
    providerMessage?: string;
    providerRequestId?: string;
    responseBodySummary: Record<string, unknown>;
    statusCode?: number;
} | undefined {
    const sse = readSseFrame(frame);
    const data = sse.data?.trim();
    if (!data || data === "[DONE]") {
        return undefined;
    }
    const body = safeParseRecord(data);
    if (!body) {
        return undefined;
    }
    const businessFailure = readProviderBusinessFailureFromBody(body);
    if (businessFailure) {
        return { ...businessFailure, providerRequestId: readProviderRequestId(body), };
    }
    if (sse.event?.toLowerCase() !== "error") {
        return undefined;
    }
    const errorRecord = asRecord(body.error);
    const providerCode = toProviderCode(body.providerCode) ??
        toProviderCode(errorRecord?.providerCode) ??
        toProviderCode(body.error_code) ??
        toProviderCode(errorRecord?.error_code) ??
        toProviderCode(body.code) ??
        toProviderCode(errorRecord?.code);
    return {
        providerCode,
        providerMessage: readProviderMessage(body),
        providerRequestId: readProviderRequestId(body),
        responseBodySummary: summarizeProviderBusinessBody(body),
        statusCode: providerCodeToStatusCode(providerCode),
    };
}
function readSseFrame(frame: string): { data?: string; event?: string; } {
    const dataLines: string[] = [];
    let event: string | undefined;
    for (const rawLine of frame.split(/\r\n|\n|\r/)) {
        if (rawLine.startsWith("event:")) {
            event = trimSseFieldValue(rawLine.slice("event:".length));
            continue;
        }
        if (!rawLine.startsWith("data:")) {
            continue;
        }
        dataLines.push(trimSseFieldValue(rawLine.slice("data:".length)));
    }
    return { data: dataLines.length === 0 ? undefined : dataLines.join("\n"), event, };
}
function trimSseFieldValue(value: string): string {
    return value.startsWith(" ") ? value.slice(1) : value;
}
function safeParseRecord(value: string): Record<string, unknown> | undefined {
    try {
        return asRecord(JSON.parse(value));
    }
    catch {
        return undefined;
    }
}
function isNonZeroProviderCode(value: ProviderCode | undefined): boolean {
    if (value === undefined) {
        return false;
    }
    if (typeof value === "number") {
        return Number.isFinite(value) && value !== 0;
    }
    const normalized = value.trim();
    if (normalized.length === 0) {
        return false;
    }
    const numeric = Number(normalized);
    return Number.isFinite(numeric) ? numeric !== 0 : true;
}
function providerCodeToStatusCode(value: ProviderCode | undefined): number | undefined {
    if (typeof value === "number" && Number.isFinite(value)) {
        const statusCode = Math.trunc(value);
        return isHttpStatusCode(statusCode) ? statusCode : undefined;
    }
    if (typeof value !== "string") {
        return undefined;
    }
    const normalized = value.trim();
    if (!/^\d+$/.test(normalized)) {
        return undefined;
    }
    const statusCode = Number(normalized);
    return isHttpStatusCode(statusCode) ? statusCode : undefined;
}
function isHttpStatusCode(value: number): boolean {
    return Number.isInteger(value) && value >= 100 && value <= 599;
}
function toProviderCode(value: unknown): ProviderCode | undefined {
    if (typeof value === "number" && Number.isFinite(value)) {
        return value;
    }
    if (typeof value === "string" && value.trim().length > 0) {
        const normalized = value.trim();
        return normalized.toUpperCase() === PROVIDER_BUSINESS_ERROR_WRAPPER_CODE
            ? undefined
            : normalized;
    }
    return undefined;
}
function readProviderMessage(record: Record<string, unknown>): string | undefined {
    const errorRecord = asRecord(record.error);
    return (normalizeProviderMessage(record.msg) ??
        normalizeProviderMessage(record.message) ??
        normalizeProviderMessage(errorRecord?.msg) ??
        normalizeProviderMessage(errorRecord?.message) ??
        normalizeProviderMessage(record.error));
}
function readProviderRequestId(record: Record<string, unknown>): string | undefined {
    const errorRecord = asRecord(record.error);
    return (normalizeProviderId(record.request_id) ??
        normalizeProviderId(record.requestId) ??
        normalizeProviderId(record.id) ??
        normalizeProviderId(errorRecord?.request_id) ??
        normalizeProviderId(errorRecord?.requestId) ??
        normalizeProviderId(errorRecord?.id));
}
function normalizeProviderMessage(value: unknown): string | undefined {
    if (typeof value !== "string") {
        return undefined;
    }
    const normalized = value.trim().replace(/\s+/g, " ");
    if (normalized.length === 0) {
        return undefined;
    }
    return normalized.length > MAX_PROVIDER_MESSAGE_CHARS
        ? `${normalized.slice(0, MAX_PROVIDER_MESSAGE_CHARS)}...`
        : normalized;
}
function normalizeProviderId(value: unknown): string | undefined {
    if (typeof value !== "string") {
        return undefined;
    }
    const normalized = value.trim();
    if (normalized.length === 0) {
        return undefined;
    }
    return normalized.length > MAX_PROVIDER_MESSAGE_CHARS
        ? `${normalized.slice(0, MAX_PROVIDER_MESSAGE_CHARS)}...`
        : normalized;
}
function summarizeProviderBusinessBody(record: Record<string, unknown>): Record<string, unknown> {
    const summary: Record<string, unknown> = { keys: Object.keys(record).slice(0, 20), };
    copyScalar(record, summary, "success");
    copyScalar(record, summary, "code");
    copyScalar(record, summary, "error_code");
    copyScalar(record, summary, "msg");
    copyScalar(record, summary, "message");
    copyScalar(record, summary, "request_id");
    copyScalar(record, summary, "requestId");
    const errorRecord = asRecord(record.error);
    if (errorRecord) {
        const errorSummary: Record<string, unknown> = { keys: Object.keys(errorRecord).slice(0, 20), };
        copyScalar(errorRecord, errorSummary, "code");
        copyScalar(errorRecord, errorSummary, "error_code");
        copyScalar(errorRecord, errorSummary, "msg");
        copyScalar(errorRecord, errorSummary, "message");
        copyScalar(errorRecord, errorSummary, "request_id");
        copyScalar(errorRecord, errorSummary, "requestId");
        copyScalar(errorRecord, errorSummary, "type");
        summary.error = errorSummary;
    }
    return summary;
}
function copyScalar(source: Record<string, unknown>, target: Record<string, unknown>, key: string): void {
    const value = source[key];
    if (value === undefined ||
        value === null ||
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean") {
        target[key] = value;
    }
}
function asRecord(value: unknown): Record<string, unknown> | undefined {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : undefined;
}
