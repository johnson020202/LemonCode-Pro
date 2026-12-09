import { BUILTIN_MODEL_PROVIDER_IDS, isStartPlanModelProviderId, type UsageEntitlementSnapshot } from "@lcode/shared";
import type { GlmQuotaBannerBusinessCode, StartPlanConcurrentLimitBannerReason } from "@/lib/providerBusinessError.js";
import type { McpUnavailableNotice } from "@/v4/mcpUnavailableBannerNotice.js";
import { allBucketsExhausted, bucketMatchesModel, bucketRemainingRatio, bucketReminderKey, getActiveModelBuckets } from "@/v4/startPlanQuotaBuckets.js";
export type SessionQuotaBannerKind = "model-very-low" | "model-exhausted" | "daily-exhausted" | "concurrent-limit" | "provider-limited" | "mcp-quota-exhausted" | "mcp-plan-required";
export interface SessionQuotaBannerState {
    visible: boolean;
    kind: SessionQuotaBannerKind | null;
    concurrentLimitBusinessCode: "3008" | "3009" | "3010" | null;
    concurrentLimitReason: StartPlanConcurrentLimitBannerReason | null;
    providerLimitedBusinessCode: GlmQuotaBannerBusinessCode | null;
    providerLimitedMessage: string | null;
    modelName: string | null;
    mcpServerName: string | null;
    mcpNoticeRowId: number | null;
    reminderKey?: string;
    reminderExpiresAt?: number;
    reminderReferenceTime?: number;
    quotaPeriod?: string;
    remainingTokens: number | null;
    remainingPercent: number | null;
    dismissible: boolean;
    blocksSubmit: boolean;
    priority: number;
}
const HIDDEN_SESSION_QUOTA_BANNER_STATE: SessionQuotaBannerState = {
    visible: false,
    kind: null,
    concurrentLimitBusinessCode: null,
    concurrentLimitReason: null,
    providerLimitedBusinessCode: null,
    providerLimitedMessage: null,
    modelName: null,
    mcpServerName: null,
    mcpNoticeRowId: null,
    remainingTokens: null,
    remainingPercent: null,
    dismissible: false,
    blocksSubmit: false,
    priority: 0,
};
function isGlmQuotaBannerProviderId(providerId: string): boolean {
    return (providerId === BUILTIN_MODEL_PROVIDER_IDS.zaiIndividualCodingPlan ||
        providerId === BUILTIN_MODEL_PROVIDER_IDS.zaiStartPlan ||
        providerId === BUILTIN_MODEL_PROVIDER_IDS.bigmodelIndividualCodingPlan ||
        providerId === BUILTIN_MODEL_PROVIDER_IDS.bigmodelStartPlan);
}
function normalizeProviderLimitedBannerMessage(message: string | null | undefined): string | null {
    const normalizedMessage = message?.trim();
    if (!normalizedMessage)
        return null;
    const bracketParts = [...normalizedMessage.matchAll(/\[([^\]]*)\]/gu)].map((match) => match[1]?.trim() ?? "");
    return bracketParts.length >= 3 && bracketParts[1] ? bracketParts[1] : normalizedMessage;
}
export function buildSessionQuotaBannerState(params: {
    activeProviderId: string | null;
    snapshot: UsageEntitlementSnapshot | null;
    modelId: string | null;
    serverQuotaExhausted?: boolean;
    isReminderHidden?: (key: string, referenceTime: number) => boolean;
    serverConcurrentLimited?: boolean;
    serverConcurrentLimitBusinessCode?: "3008" | "3009" | "3010";
    serverConcurrentLimitReason?: StartPlanConcurrentLimitBannerReason;
    serverProviderLimitedBusinessCode?: GlmQuotaBannerBusinessCode;
    serverProviderLimitedMessage?: string | null;
    mcpUnavailableNotice?: McpUnavailableNotice | null;
}): SessionQuotaBannerState {
    if (params.serverConcurrentLimited === true &&
        params.activeProviderId &&
        isStartPlanModelProviderId(params.activeProviderId)) {
        return {
            visible: true,
            kind: "concurrent-limit",
            concurrentLimitBusinessCode: params.serverConcurrentLimitBusinessCode ?? null,
            concurrentLimitReason: params.serverConcurrentLimitReason ?? "initial-busy",
            providerLimitedBusinessCode: null,
            providerLimitedMessage: null,
            modelName: params.modelId,
            mcpServerName: null,
            mcpNoticeRowId: null,
            remainingTokens: null,
            remainingPercent: null,
            dismissible: true,
            blocksSubmit: false,
            priority: 60,
        };
    }
    if (params.serverQuotaExhausted === true &&
        params.activeProviderId &&
        isStartPlanModelProviderId(params.activeProviderId)) {
        return {
            visible: true,
            kind: "daily-exhausted",
            concurrentLimitBusinessCode: null,
            concurrentLimitReason: null,
            providerLimitedBusinessCode: null,
            providerLimitedMessage: null,
            modelName: null,
            mcpServerName: null,
            mcpNoticeRowId: null,
            remainingTokens: null,
            remainingPercent: 0,
            dismissible: false,
            blocksSubmit: false,
            priority: 50,
        };
    }
    if (params.serverProviderLimitedBusinessCode &&
        params.activeProviderId &&
        isGlmQuotaBannerProviderId(params.activeProviderId)) {
        return {
            visible: true,
            kind: "provider-limited",
            concurrentLimitBusinessCode: null,
            concurrentLimitReason: null,
            providerLimitedBusinessCode: params.serverProviderLimitedBusinessCode,
            providerLimitedMessage: normalizeProviderLimitedBannerMessage(params.serverProviderLimitedMessage),
            modelName: params.modelId,
            mcpServerName: null,
            mcpNoticeRowId: null,
            remainingTokens: null,
            remainingPercent: null,
            dismissible: true,
            blocksSubmit: false,
            priority: 45,
        };
    }
    if (params.mcpUnavailableNotice) {
        const mcpQuotaExhausted = params.mcpUnavailableNotice.code === "quota_exceeded";
        return {
            visible: true,
            kind: mcpQuotaExhausted ? "mcp-quota-exhausted" : "mcp-plan-required",
            concurrentLimitBusinessCode: null,
            concurrentLimitReason: null,
            providerLimitedBusinessCode: null,
            providerLimitedMessage: null,
            modelName: null,
            mcpServerName: params.mcpUnavailableNotice.serverName,
            mcpNoticeRowId: params.mcpUnavailableNotice.rowId,
            remainingTokens: null,
            remainingPercent: null,
            dismissible: true,
            blocksSubmit: false,
            priority: mcpQuotaExhausted ? 6 : 8,
        };
    }
    if (!params.activeProviderId ||
        !isStartPlanModelProviderId(params.activeProviderId) ||
        params.snapshot?.provider?.id !== params.activeProviderId) {
        return HIDDEN_SESSION_QUOTA_BANNER_STATE;
    }
    const referenceTime = params.snapshot.serverTime ?? params.snapshot.generatedAt;
    const buckets = getActiveModelBuckets(params.snapshot);
    if (allBucketsExhausted(buckets)) {
        return {
            ...HIDDEN_SESSION_QUOTA_BANNER_STATE,
            visible: true,
            kind: "daily-exhausted",
            remainingTokens: 0,
            remainingPercent: 0,
            priority: 50,
        };
    }
    const modelId = params.modelId?.trim() ?? "";
    const modelBuckets = modelId
        ? buckets.filter((bucket) => bucketMatchesModel(bucket, modelId))
        : [];
    const modelName = modelBuckets.flatMap((bucket) => bucket.usageDetails).find((detail) => detail.displayName)
        ?.displayName ?? modelId;
    if (allBucketsExhausted(modelBuckets)) {
        return {
            ...HIDDEN_SESSION_QUOTA_BANNER_STATE,
            visible: true,
            kind: "model-exhausted",
            modelName,
            remainingTokens: 0,
            remainingPercent: 0,
            priority: 40,
        };
    }
    for (const bucket of modelBuckets) {
        const ratio = bucketRemainingRatio(bucket);
        const key = bucketReminderKey(bucket);
        if (ratio === null ||
            ratio <= 0 ||
            ratio > 0.1 ||
            !key ||
            params.isReminderHidden?.(key, referenceTime))
            continue;
        return {
            ...HIDDEN_SESSION_QUOTA_BANNER_STATE,
            visible: true,
            kind: "model-very-low",
            modelName,
            remainingTokens: bucket.remaining ?? null,
            remainingPercent: ratio * 100,
            reminderKey: key,
            reminderReferenceTime: referenceTime,
            reminderExpiresAt: Math.min(bucket.periodEnd!, bucket.nextResetTime ?? Infinity),
            quotaPeriod: bucket.period,
            dismissible: true,
            priority: 30,
        };
    }
    return HIDDEN_SESSION_QUOTA_BANNER_STATE;
}
export function buildSessionQuotaBannerDismissKey(state: SessionQuotaBannerState, serverErrorKey?: string | null): string | null {
    if (!state.visible || !state.kind)
        return null;
    if (state.reminderKey)
        return state.reminderKey;
    return [
        state.kind,
        state.concurrentLimitBusinessCode ?? "",
        state.concurrentLimitReason ?? "",
        state.providerLimitedBusinessCode ?? "",
        state.providerLimitedMessage ?? "",
        state.modelName ?? "",
        state.mcpServerName ?? "",
        state.mcpNoticeRowId ?? "",
        state.remainingTokens ?? "",
        state.remainingPercent ?? "",
        state.blocksSubmit ? "blocked" : "unblocked",
        serverErrorKey ?? "",
    ].join(":");
}
export function resolveQuotaBannerUpgradeProviderId(providerId: string | null): string | null {
    return providerId;
}
export function shouldOfferQuotaBannerUpgrade(kind: SessionQuotaBannerKind | null): boolean {
    return kind !== "mcp-quota-exhausted";
}
