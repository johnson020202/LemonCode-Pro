import { generateText as aiGenerateText, streamText as aiStreamText } from "ai";
import type { ModelErrorCode, ModelFailureReason, ModelProperties, ModelRequestAuth, ModelTextRequest, TraceContext } from "@lcode/contracts";
import type { LCodeProviderAccountAccess } from "@lcode/shared";
import type { AiSdkResolvedModel } from "./model-execution.js";
export type AiSdkGenerateTextOptions = Parameters<typeof aiGenerateText>[0];
export type AiSdkGenerateTextResult = Awaited<ReturnType<typeof aiGenerateText>>;
export type AiSdkStreamTextOptions = Parameters<typeof aiStreamText>[0];
export type AiSdkStreamTextResult = ReturnType<typeof aiStreamText>;
export type ResolvedAiSdkModel = AiSdkResolvedModel & { properties: ModelProperties; accountAccess?: LCodeProviderAccountAccess; };
export interface AiSdkModelRuntime {
    generateText(options: AiSdkGenerateTextOptions): Promise<AiSdkGenerateTextResult>;
    streamText(options: AiSdkStreamTextOptions): AiSdkStreamTextResult;
}
export interface AiSdkModelTextRequest extends ModelTextRequest {
    abortSignal?: AbortSignal;
    traceContext?: TraceContext;
    refreshRuntimeHeadersBeforeAttempt?: (input: {
        accountAccess?: LCodeProviderAccountAccess;
        attempt: number;
        reason?: "model-request";
        abortSignal?: AbortSignal;
        providerId: string;
        modelId: string;
        traceContext?: TraceContext;
    }) => Promise<{ headersApplied: boolean; requestAuth?: ModelRequestAuth; }>;
    shouldYieldRetryToFailover?: (input: {
        attempt: number;
        errorCode?: ModelErrorCode;
        reason: ModelFailureReason;
        retryable: boolean;
        statusCode?: number;
        providerId: string;
        modelId: string;
    }) => boolean | { policyRevision?: number; shouldYield: boolean; sourceCommandId?: string; } | Promise<boolean | { policyRevision?: number; shouldYield: boolean; sourceCommandId?: string; }>;
    retryAttemptOffset?: number;
    streamIdleTimeoutRetryNumber?: number;
    preserveProviderStreamBoundaries?: boolean;
}
export const defaultRuntime: AiSdkModelRuntime = { generateText: aiGenerateText, streamText: aiStreamText, };
