import type { ConversationSnapshot } from "@lcode/shared/lcode-protocol-v4";
import { readSessionTokenTotal, type ChildSessionUsage } from "./sessionTokenStats.js";
export interface TokenUsageStatusBarPreferences {
    enabled: boolean;
    speed: boolean;
    context: boolean;
    session: boolean;
    cache: boolean;
    request: boolean;
    subagents: boolean;
    animations: boolean;
}
export const DEFAULT_TOKEN_USAGE_STATUS_BAR_PREFERENCES: TokenUsageStatusBarPreferences = { enabled: true, speed: true, context: true, session: true, cache: true, request: true, subagents: true, animations: true, };
export interface TokenUsageTotals { own: number | null; children: number; total: number | null; partial: boolean; }
export function resolveTokenUsageTotals(cumulative: ConversationSnapshot["usage"]["cumulative"] | undefined, childUsage: ChildSessionUsage | undefined, contextUsedTokens: number): TokenUsageTotals {
    const own = readSessionTokenTotal(cumulative ?? null, contextUsedTokens);
    const children = (childUsage?.inputTokens ?? 0) + (childUsage?.outputTokens ?? 0);
    return {
        own,
        children,
        total: own === null && children === 0 ? null : (own ?? 0) + children,
        partial: own === null || (childUsage?.unknownCount ?? 0) > 0,
    };
}
export function resolveTokenUsageLastRequest(snapshot: ConversationSnapshot | null | undefined): NonNullable<ConversationSnapshot["usage"]["modelOutput"]>["lastRequest"] | null {
    const recorded = snapshot?.usage.modelOutput ?? null;
    const request = recorded?.lastRequest ?? null;
    if (!request || recorded?.turnId !== snapshot?.rows.window.at(-1)?.turnId)
        return null;
    if (!Number.isFinite(request.outputTokens) ||
        request.outputTokens <= 0 ||
        !Number.isFinite(request.durationMs) ||
        request.durationMs <= 0) {
        return null;
    }
    return request;
}
export function shouldShowTokenUsageCache(ownSessionTotal: number | null, cacheReadTokens: number | null | undefined, cacheWriteTokens: number | null | undefined): boolean {
    return (ownSessionTotal !== null &&
        Number.isFinite(cacheReadTokens) &&
        (cacheReadTokens ?? 0) >= 0 &&
        ((cacheReadTokens ?? 0) > 0 || (cacheWriteTokens ?? 0) > 0));
}
