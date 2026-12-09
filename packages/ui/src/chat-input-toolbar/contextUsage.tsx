import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { TID_CHAT_CONTEXT_USAGE_TRIGGER, type CodingPlanResetType, type LCodeContextUsageBreakdownItem, type LCodeProvider } from "@lcode/shared";
import { Context, ContextContentBody, ContextContent, ContextTrigger } from "@/components/ai-elements/context.js";
import { cn } from "@/components/lib/utils.js";
import { Progress } from "@/components/ui/progress.js";
import { useOptionalTabStore } from "@/store/TabStoreProvider.js";
import { isSettingsTab } from "@/store/tabStore.js";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { resolveCodingPlanUsageRemainingState } from "@/CodingPlanUsageRemainingPanel.js";
import { CodingPlanQuotaResetStatusContent } from "@/components/coding-plan-quota-reset/CodingPlanQuotaResetStatus.js";
import { useCodingPlanQuotaResetUi } from "@/hooks/useCodingPlanQuotaResetUi.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { CODING_PLAN_QUOTA_RESET_AUTOMATIC_PROCESSING_MS, CODING_PLAN_QUOTA_RESET_TYPES, advanceCodingPlanQuotaResetCelebration, pruneCodingPlanQuotaResetConfettiArms, resolveCodingPlanQuotaResetAutomaticPhase, type CodingPlanQuotaResetAutomaticPhase, type CodingPlanQuotaResetCelebrationState, type CodingPlanQuotaResetUiEntry } from "@/lib/codingPlanQuotaResetUi.js";
import { ChatCodingPlanUsageRemainingPanel, hasChatCodingPlanUsageRemaining, type ChatCodingPlanUsageRemainingConfig, type CodingPlanQuotaResetAutoConfettiArms } from "@/chat-input-toolbar/CodingPlanContextUsage.js";
import { resolveChatCodingPlanResetOpportunityBadge } from "@/chat-input-toolbar/codingPlanResetOpportunityBadge.js";
import { ChatStartPlanBalancePanel, hasChatStartPlanBalance, type ChatStartPlanBalanceConfig } from "@/chat-input-toolbar/StartPlanContextBalance.js";
import { runContextPanelActionWithClose } from "@/chat-input-toolbar/contextPanelAction.js";
import { coordinateCodingPlanQuotaResetAutoPlay } from "@/chat-input-toolbar/codingPlanQuotaResetAutoPlay.js";
import { formatCompactTokenNumber } from "@/lib/tokenNumberFormat.js";
import { getContextBreakdownTone } from "@/chat-input-toolbar/contextUsagePalette.js";
import { buildSessionUsageGroupModel } from "@/chat-input-toolbar/sessionUsageGroups.js";
import type { SessionUsageState } from "@lcode/shared/lcode-protocol-v4";
import { readDisplayableSessionTokenTotal, readSessionTokenTotal, type ChildSessionUsage } from "@/v4/composer/sessionTokenStats.js";
import { combineOutputSpeeds, type SessionOutputSpeed } from "@/v4/composer/sessionOutputSpeed.js";
import { SessionOutputSpeedValue } from "@/v4/composer/SessionOutputSpeedValue.js";
import { CONTEXT_QUOTA_RESET_URGENT_SECONDS, ContextQuotaResetOpportunityReminderContent, contextQuotaResetOpportunityDismissalStore, resolveContextQuotaResetOpportunityReminder, resolveContextQuotaResetOpportunityTriggerTone, resolveContextTriggerTooltipKind, shouldDismissContextQuotaResetOpportunityReminder } from "@/chat-input-toolbar/contextQuotaResetOpportunityReminder.js";
type ContextUsageBreakdownSource = LCodeContextUsageBreakdownItem["source"];
interface ContextUsageBreakdownSegment { chars: number; percent: number; source: ContextUsageBreakdownSource; }
const PERCENT_MAX = 100;
const CACHE_HIT_RATE_DISPLAY_THRESHOLD = 0.78;
function formatContextUsageTokenCount(value: number, locale: string, options: { maximumFractionDigits?: number; } = {}): string {
    return formatCompactTokenNumber(locale, value, options);
}
function formatContextUsageSummary({ locale, percent, size, used, }: { locale: string; percent: number; size: number; used: number; }): string {
    const percentageFormatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, style: "percent", });
    return `${formatContextUsageTokenCount(used, locale)}/${formatContextUsageTokenCount(size, locale, { maximumFractionDigits: 0, })} (${percentageFormatter.format(percent)})`;
}
function formatContextCacheHitRateLabel(hitRate: number | null | undefined, locale: string, options: { showBelowThreshold?: boolean; } = {}): string | null {
    if (hitRate === null || hitRate === undefined || !Number.isFinite(hitRate)) {
        return null;
    }
    if (!options.showBelowThreshold && hitRate < CACHE_HIT_RATE_DISPLAY_THRESHOLD) {
        return null;
    }
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 1, style: "percent", }).format(Math.max(0, hitRate));
}
function getBreakdownToneStyle(source: ContextUsageBreakdownSource): CSSProperties {
    return { backgroundColor: getContextBreakdownTone(source), };
}
const BREAKDOWN_SOURCE_LABEL_ID: Record<ContextUsageBreakdownSource, string> = {
    messages: "chat.contextUsage.breakdown.messages",
    system_prompt: "chat.contextUsage.breakdown.systemPrompt",
    meta_user_context: "chat.contextUsage.breakdown.metaUserContext",
    skills: "chat.contextUsage.breakdown.skills",
    tool_prompt: "chat.contextUsage.breakdown.toolPrompt",
    system_tool_schemas: "chat.contextUsage.breakdown.systemTools",
    mcp_tool_schemas: "chat.contextUsage.breakdown.mcpTools",
};
const BREAKDOWN_SOURCE_ORDER: Record<ContextUsageBreakdownSource, number> = { messages: 0, system_prompt: 1, meta_user_context: 2, skills: 3, tool_prompt: 4, system_tool_schemas: 5, mcp_tool_schemas: 6, };
function buildContextUsageBreakdownSegments(breakdown: readonly LCodeContextUsageBreakdownItem[] | undefined): ContextUsageBreakdownSegment[] {
    const charsBySource = new Map<ContextUsageBreakdownSource, number>();
    for (const item of breakdown ?? []) {
        if (!Number.isFinite(item.chars) || item.chars <= 0) {
            continue;
        }
        charsBySource.set(item.source, (charsBySource.get(item.source) ?? 0) + item.chars);
    }
    const totalChars = [...charsBySource.values()].reduce((sum, chars) => sum + chars, 0);
    if (totalChars <= 0) {
        return [];
    }
    return [...charsBySource.entries()]
        .map(([source, chars]) => ({ chars, percent: chars / totalChars, source, }))
        .sort((left, right) => right.chars - left.chars ||
        BREAKDOWN_SOURCE_ORDER[left.source] - BREAKDOWN_SOURCE_ORDER[right.source]);
}
function buildContextUsageProgressSegments(segments: readonly ContextUsageBreakdownSegment[]) {
    return segments.map((segment) => ({ id: segment.source, percent: segment.percent, style: getBreakdownToneStyle(segment.source), }));
}
export function getRenderableTaskUsage<T extends { used: number; size: number; }>(taskUsage: T | null): T | null {
    if (!taskUsage) {
        return null;
    }
    if (!Number.isFinite(taskUsage.used) ||
        !Number.isFinite(taskUsage.size) ||
        taskUsage.used <= 0 ||
        taskUsage.size <= 0) {
        return null;
    }
    return taskUsage;
}
export function getContextCompressionCommand(_provider: LCodeProvider): string {
    return "/compact";
}
function resolveAutomaticCompletedAt(entry: CodingPlanQuotaResetUiEntry | null): number | null {
    return entry?.status === "completed" && entry.startedAt === null && entry.observedAt !== null
        ? entry.completedAt
        : null;
}
export function ChatContextUsage({ codingPlanUsageRemaining, startPlanBalance, taskUsage, sessionUsage, liveOutputRate = null, outputSpeed, childUsage, childCount = 0, childCurrentOutputTokens = null, childLiveOutputRate = null, childOutputSpeed, selectedProvider: _selectedProvider, intl, locale, summaryMode = "summary", }: {
    codingPlanUsageRemaining?: ChatCodingPlanUsageRemainingConfig;
    startPlanBalance?: ChatStartPlanBalanceConfig;
    taskUsage: {
        used: number;
        size: number;
        cache?: { hitRate: number | null; };
        breakdown?: LCodeContextUsageBreakdownItem[];
    } | null;
    sessionUsage?: SessionUsageState["cumulative"];
    liveOutputRate?: number | null;
    outputSpeed?: SessionOutputSpeed;
    childUsage?: ChildSessionUsage;
    childCount?: number;
    childCurrentOutputTokens?: number | null;
    childLiveOutputRate?: number | null;
    childOutputSpeed?: SessionOutputSpeed;
    selectedProvider: LCodeProvider;
    intl: ReturnType<typeof useLCodeIntl>["intl"];
    locale: string;
    onSendCompressionCommand?: (command: string) => void;
    compressionDisabled?: boolean;
    summaryMode?: "summary" | "context";
}) {
    const isWorkspaceVisible = useOptionalTabStore((state) => !state.tabs.some((tab) => tab.id === state.activeTabId && isSettingsTab(tab)));
    const [contextOpen, setContextOpen] = useState(false);
    const [contextAccessRefreshing, setContextAccessRefreshing] = useState(false);
    const [quotaResetDialogOpen, setQuotaResetDialogOpen] = useState(false);
    const quotaResetDialogOpenRef = useRef(false);
    const contextUsageTriggerRef = useRef<HTMLElement | null>(null);
    const contextAccessRefreshSeqRef = useRef(0);
    const handleContextOpenChange = useCallback((open: boolean) => {
        if (!open && quotaResetDialogOpenRef.current) {
            return;
        }
        setContextOpen(open);
        const accessRefresh = codingPlanUsageRemaining?.onAccess ?? startPlanBalance?.onAccess;
        if (!open || !accessRefresh) {
            return;
        }
        const refreshSeq = contextAccessRefreshSeqRef.current + 1;
        contextAccessRefreshSeqRef.current = refreshSeq;
        setContextAccessRefreshing(true);
        Promise.resolve(accessRefresh()).finally(() => {
            if (contextAccessRefreshSeqRef.current === refreshSeq) {
                setContextAccessRefreshing(false);
            }
        });
    }, [codingPlanUsageRemaining?.onAccess, startPlanBalance?.onAccess]);
    const handleQuotaResetDialogOpenChange = useCallback((open: boolean) => {
        quotaResetDialogOpenRef.current = open;
        setQuotaResetDialogOpen(open);
        if (!open) {
            setContextOpen(false);
        }
    }, []);
    const renderableTaskUsage = getRenderableTaskUsage(taskUsage);
    const codingPlanUsageRemainingWithClose = useMemo<ChatCodingPlanUsageRemainingConfig | undefined>(() => {
        if (!codingPlanUsageRemaining) {
            return undefined;
        }
        const base = { ...codingPlanUsageRemaining, refreshing: contextAccessRefreshing || codingPlanUsageRemaining.refreshing === true, };
        if (!codingPlanUsageRemaining.onUsageClick) {
            return base;
        }
        return {
            ...base,
            onUsageClick: () => runContextPanelActionWithClose({ action: codingPlanUsageRemaining.onUsageClick, close: () => setContextOpen(false), }),
        };
    }, [codingPlanUsageRemaining, contextAccessRefreshing]);
    const startPlanBalanceWithClose = useMemo<ChatStartPlanBalanceConfig | undefined>(() => {
        if (!startPlanBalance) {
            return undefined;
        }
        const base: ChatStartPlanBalanceConfig = { ...startPlanBalance, refreshing: contextAccessRefreshing || startPlanBalance.refreshing === true, };
        if (!startPlanBalance.onUpgradeClick) {
            return base;
        }
        return {
            ...base,
            onUpgradeClick: () => {
                setContextOpen(false);
                startPlanBalance.onUpgradeClick?.();
            },
        };
    }, [startPlanBalance, contextAccessRefreshing]);
    const hasCodingPlanUsageRemaining = codingPlanUsageRemainingWithClose
        ? hasChatCodingPlanUsageRemaining(codingPlanUsageRemainingWithClose)
        : false;
    const hasStartPlanBalance = hasChatStartPlanBalance(startPlanBalanceWithClose);
    const resetCodingPlanState = useMemo(() => codingPlanUsageRemainingWithClose
        ? resolveCodingPlanUsageRemainingState(codingPlanUsageRemainingWithClose)
        : null, [codingPlanUsageRemainingWithClose]);
    const resetSourceKey = resetCodingPlanState?.displayedProviderId ?? null;
    const contextPanelWidthClass = "!w-[min(20rem,calc(100dvw-1rem))]";
    const resetUi = useCodingPlanQuotaResetUi({
        sourceKey: resetSourceKey,
        preferredProviderId: resetCodingPlanState?.displayedEntitlement?.providerId,
        accountAccess: resetCodingPlanState?.displayedEntitlement?.accountAccess,
        onEntitlementRefresh: codingPlanUsageRemainingWithClose?.onEntitlementRefresh,
    });
    const opportunityBadge = resolveChatCodingPlanResetOpportunityBadge(resetCodingPlanState, resetUi);
    const [opportunityNow, setOpportunityNow] = useState(() => Date.now());
    const opportunityDismissal = useSyncExternalStore(contextQuotaResetOpportunityDismissalStore.subscribe, contextQuotaResetOpportunityDismissalStore.getSnapshot, contextQuotaResetOpportunityDismissalStore.getSnapshot);
    useEffect(() => {
        const now = Date.now();
        if (!opportunityBadge.visible ||
            opportunityBadge.expiresAt === null ||
            opportunityBadge.expiresAt <= now) {
            return;
        }
        setOpportunityNow(now);
        let countdownTimer: number | undefined;
        let urgentThresholdTimer: number | undefined;
        const startUrgentCountdown = () => {
            const update = () => {
                const currentNow = Date.now();
                setOpportunityNow(currentNow);
                const expired = (opportunityBadge.expiresAt ?? 0) <= currentNow;
                if (expired && countdownTimer !== undefined) {
                    window.clearInterval(countdownTimer);
                    countdownTimer = undefined;
                }
                return expired;
            };
            if (!update()) {
                countdownTimer = window.setInterval(update, 1000);
            }
        };
        const untilUrgent = opportunityBadge.expiresAt - now - CONTEXT_QUOTA_RESET_URGENT_SECONDS * 1000;
        if (untilUrgent <= 0) {
            startUrgentCountdown();
        }
        else {
            urgentThresholdTimer = window.setTimeout(startUrgentCountdown, untilUrgent);
        }
        return () => {
            if (countdownTimer !== undefined)
                window.clearInterval(countdownTimer);
            if (urgentThresholdTimer !== undefined)
                window.clearTimeout(urgentThresholdTimer);
        };
    }, [opportunityBadge.expiresAt, opportunityBadge.visible, resetSourceKey]);
    const opportunityReminder = resolveContextQuotaResetOpportunityReminder({ dismissal: opportunityDismissal, now: opportunityNow, opportunity: { ...opportunityBadge, sourceKey: resetSourceKey }, });
    const opportunityTriggerTone = resolveContextQuotaResetOpportunityTriggerTone({ now: opportunityNow, opportunity: { ...opportunityBadge, sourceKey: resetSourceKey }, });
    const dismissOpportunityReminder = useCallback(() => {
        if (!opportunityReminder)
            return;
        contextQuotaResetOpportunityDismissalStore.dismiss(opportunityReminder);
    }, [opportunityReminder?.opportunityKey, opportunityReminder?.phase]);
    useEffect(() => {
        if (!isWorkspaceVisible || !opportunityReminder || contextOpen)
            return;
        const handleOutsidePointerDown = (event: PointerEvent) => {
            if (shouldDismissContextQuotaResetOpportunityReminder(event.target, contextUsageTriggerRef.current)) {
                dismissOpportunityReminder();
            }
        };
        document.addEventListener("pointerdown", handleOutsidePointerDown, true);
        return () => document.removeEventListener("pointerdown", handleOutsidePointerDown, true);
    }, [
        isWorkspaceVisible,
        contextOpen,
        dismissOpportunityReminder,
        opportunityReminder?.opportunityKey,
        opportunityReminder?.phase,
    ]);
    const resetCelebrationStateByTypeRef = useRef<Record<CodingPlanResetType, CodingPlanQuotaResetCelebrationState | null>>({ FIVE_HOUR: null, WEEK: null });
    const fiveHourEntry = resetUi.entry;
    const weekEntry = resetUi.week.entry;
    const automaticCompletionCandidateByType = useMemo<Record<CodingPlanResetType, number | null>>(() => ({ FIVE_HOUR: resolveAutomaticCompletedAt(fiveHourEntry), WEEK: resolveAutomaticCompletedAt(weekEntry), }), [fiveHourEntry, weekEntry]);
    const [claimedAutomaticCompletion, setClaimedAutomaticCompletion] = useState<{ sourceKey: string | null; completedAtByType: CodingPlanQuotaResetAutoConfettiArms; }>({ sourceKey: null, completedAtByType: { FIVE_HOUR: null, WEEK: null }, });
    const claimedAutomaticCompletionRef = useRef(claimedAutomaticCompletion);
    claimedAutomaticCompletionRef.current = claimedAutomaticCompletion;
    const latestAutomaticCompletionCandidateRef = useRef({ sourceKey: resetSourceKey, completedAtByType: automaticCompletionCandidateByType, });
    latestAutomaticCompletionCandidateRef.current = { sourceKey: resetSourceKey, completedAtByType: automaticCompletionCandidateByType, };
    const [autoPlayReservationRetryTick, setAutoPlayReservationRetryTick] = useState(0);
    useEffect(() => {
        let active = true;
        const retryTimers: Array<ReturnType<typeof setTimeout>> = [];
        const previous = claimedAutomaticCompletionRef.current;
        const sameSource = previous.sourceKey === resetSourceKey;
        const synchronized = {
            sourceKey: resetSourceKey,
            completedAtByType: {
                FIVE_HOUR: sameSource &&
                    previous.completedAtByType.FIVE_HOUR === automaticCompletionCandidateByType.FIVE_HOUR
                    ? previous.completedAtByType.FIVE_HOUR
                    : null,
                WEEK: sameSource && previous.completedAtByType.WEEK === automaticCompletionCandidateByType.WEEK
                    ? previous.completedAtByType.WEEK
                    : null,
            },
        };
        if (previous.sourceKey !== synchronized.sourceKey ||
            previous.completedAtByType.FIVE_HOUR !== synchronized.completedAtByType.FIVE_HOUR ||
            previous.completedAtByType.WEEK !== synchronized.completedAtByType.WEEK) {
            claimedAutomaticCompletionRef.current = synchronized;
            setClaimedAutomaticCompletion(synchronized);
        }
        for (const resetType of CODING_PLAN_QUOTA_RESET_TYPES) {
            const completedAt = automaticCompletionCandidateByType[resetType];
            if (completedAt === null || synchronized.completedAtByType[resetType] === completedAt) {
                continue;
            }
            void coordinateCodingPlanQuotaResetAutoPlay({
                reserve: () => resetUi.reserveAutomaticCompletion(resetType, completedAt),
                isCurrent: () => {
                    const latest = latestAutomaticCompletionCandidateRef.current;
                    return (active &&
                        latest.sourceKey === resetSourceKey &&
                        latest.completedAtByType[resetType] === completedAt);
                },
                commit: resetUi.commitAutomaticCompletion,
                release: resetUi.releaseAutomaticCompletion,
                onCommitted: () => {
                    const current = claimedAutomaticCompletionRef.current;
                    const completedAtByType = current.sourceKey === resetSourceKey
                        ? current.completedAtByType
                        : { FIVE_HOUR: null, WEEK: null };
                    if (completedAtByType[resetType] === completedAt) {
                        return;
                    }
                    const next = {
                        sourceKey: resetSourceKey,
                        completedAtByType: { ...completedAtByType, [resetType]: completedAt, },
                    };
                    claimedAutomaticCompletionRef.current = next;
                    setClaimedAutomaticCompletion(next);
                },
            }).then((result) => {
                if (result.status !== "retry" || !active) {
                    return;
                }
                const latest = latestAutomaticCompletionCandidateRef.current;
                if (latest.sourceKey !== resetSourceKey ||
                    latest.completedAtByType[resetType] !== completedAt) {
                    return;
                }
                retryTimers.push(setTimeout(() => {
                    if (active) {
                        setAutoPlayReservationRetryTick((tick) => tick + 1);
                    }
                }, result.retryAfterMs));
            });
        }
        return () => {
            active = false;
            for (const timer of retryTimers) {
                clearTimeout(timer);
            }
        };
    }, [
        automaticCompletionCandidateByType.FIVE_HOUR,
        automaticCompletionCandidateByType.WEEK,
        autoPlayReservationRetryTick,
        resetSourceKey,
        resetUi.commitAutomaticCompletion,
        resetUi.releaseAutomaticCompletion,
        resetUi.reserveAutomaticCompletion,
    ]);
    const automaticCompletedAtByType = useMemo<Record<CodingPlanResetType, number | null>>(() => {
        if (claimedAutomaticCompletion.sourceKey !== resetSourceKey) {
            return { FIVE_HOUR: null, WEEK: null };
        }
        return {
            FIVE_HOUR: claimedAutomaticCompletion.completedAtByType.FIVE_HOUR ===
                automaticCompletionCandidateByType.FIVE_HOUR
                ? claimedAutomaticCompletion.completedAtByType.FIVE_HOUR
                : null,
            WEEK: claimedAutomaticCompletion.completedAtByType.WEEK ===
                automaticCompletionCandidateByType.WEEK
                ? claimedAutomaticCompletion.completedAtByType.WEEK
                : null,
        };
    }, [
        automaticCompletionCandidateByType.FIVE_HOUR,
        automaticCompletionCandidateByType.WEEK,
        claimedAutomaticCompletion,
        resetSourceKey,
    ]);
    const [resetTooltipNow, setResetTooltipNow] = useState(() => Date.now());
    const [resetTooltipDismissed, setResetTooltipDismissed] = useState<CodingPlanQuotaResetAutoConfettiArms>({ FIVE_HOUR: null, WEEK: null, });
    const [armedAutoConfetti, setArmedAutoConfetti] = useState<CodingPlanQuotaResetAutoConfettiArms>({ FIVE_HOUR: null, WEEK: null, });
    const isTypeDismissed = useCallback((resetType: CodingPlanResetType): boolean => {
        const completedAt = automaticCompletedAtByType[resetType];
        return completedAt !== null && resetTooltipDismissed[resetType] === completedAt;
    }, [automaticCompletedAtByType, resetTooltipDismissed]);
    const phaseByType = useMemo<Record<CodingPlanResetType, CodingPlanQuotaResetAutomaticPhase | null>>(() => ({
        FIVE_HOUR: automaticCompletedAtByType.FIVE_HOUR === null
            ? null
            : resolveCodingPlanQuotaResetAutomaticPhase(fiveHourEntry, resetTooltipNow, isTypeDismissed("FIVE_HOUR")),
        WEEK: automaticCompletedAtByType.WEEK === null
            ? null
            : resolveCodingPlanQuotaResetAutomaticPhase(weekEntry, resetTooltipNow, isTypeDismissed("WEEK")),
    }), [
        automaticCompletedAtByType.FIVE_HOUR,
        automaticCompletedAtByType.WEEK,
        fiveHourEntry,
        weekEntry,
        resetTooltipNow,
        isTypeDismissed,
    ]);
    const activeResetType = useMemo<CodingPlanResetType | null>(() => {
        const candidates = CODING_PLAN_QUOTA_RESET_TYPES.filter((resetType) => phaseByType[resetType] !== null);
        if (candidates.length === 0) {
            return null;
        }
        return candidates.reduce((chosen, resetType) => {
            const chosenObserved = (chosen === "WEEK" ? weekEntry : fiveHourEntry)?.observedAt ?? 0;
            const currentObserved = (resetType === "WEEK" ? weekEntry : fiveHourEntry)?.observedAt ?? 0;
            return currentObserved > chosenObserved ? resetType : chosen;
        });
    }, [phaseByType, fiveHourEntry, weekEntry]);
    const resetTooltipPhase = activeResetType ? phaseByType[activeResetType] : null;
    const activeEntry = activeResetType === "WEEK" ? weekEntry : activeResetType === "FIVE_HOUR" ? fiveHourEntry : null;
    const triggerTooltipKind = resolveContextTriggerTooltipKind(resetTooltipPhase, opportunityReminder?.phase ?? null);
    const resetStatusTooltipOpen = isWorkspaceVisible && triggerTooltipKind !== null && !contextOpen;
    useEffect(() => {
        const armedByType: Partial<Record<CodingPlanResetType, number>> = {};
        for (const resetType of CODING_PLAN_QUOTA_RESET_TYPES) {
            const entry = resetType === "WEEK" ? weekEntry : fiveHourEntry;
            const automaticCompletedAt = automaticCompletedAtByType[resetType];
            const result = advanceCodingPlanQuotaResetCelebration(resetCelebrationStateByTypeRef.current[resetType], {
                sourceKey: resetSourceKey,
                completedAt: entry?.completedAt ?? null,
                automaticCompletion: automaticCompletedAt !== null,
            });
            resetCelebrationStateByTypeRef.current[resetType] = result.state;
            if (result.shouldCelebrate && automaticCompletedAt !== null) {
                armedByType[resetType] = automaticCompletedAt;
            }
        }
        if (Object.keys(armedByType).length > 0) {
            setResetTooltipNow(Date.now());
            setArmedAutoConfetti((prev) => ({ ...prev, ...armedByType }));
        }
    }, [automaticCompletedAtByType, fiveHourEntry, weekEntry, resetSourceKey]);
    useEffect(() => {
        setArmedAutoConfetti((prev) => pruneCodingPlanQuotaResetConfettiArms(prev, automaticCompletedAtByType));
    }, [automaticCompletedAtByType]);
    useEffect(() => {
        const observedAt = activeEntry?.observedAt ?? null;
        if (resetTooltipPhase !== "processing" || observedAt === null) {
            return;
        }
        const remaining = observedAt + CODING_PLAN_QUOTA_RESET_AUTOMATIC_PROCESSING_MS - Date.now();
        const timer = window.setTimeout(() => setResetTooltipNow(Date.now()), Math.max(0, remaining));
        return () => window.clearTimeout(timer);
    }, [resetTooltipPhase, activeEntry?.observedAt]);
    useEffect(() => {
        if (!contextOpen) {
            return;
        }
        if (opportunityReminder) {
            dismissOpportunityReminder();
        }
        setResetTooltipDismissed((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const resetType of CODING_PLAN_QUOTA_RESET_TYPES) {
                const completedAt = automaticCompletedAtByType[resetType];
                if (phaseByType[resetType] !== null &&
                    completedAt !== null &&
                    next[resetType] !== completedAt) {
                    next[resetType] = completedAt;
                    changed = true;
                }
            }
            return changed ? next : prev;
        });
    }, [
        contextOpen,
        phaseByType,
        automaticCompletedAtByType,
        opportunityReminder?.opportunityKey,
        opportunityReminder?.phase,
        dismissOpportunityReminder,
    ]);
    const handleAutoResetCelebrated = useCallback((completedAt: number) => {
        setArmedAutoConfetti((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const resetType of CODING_PLAN_QUOTA_RESET_TYPES) {
                if (next[resetType] === completedAt) {
                    next[resetType] = null;
                    changed = true;
                }
            }
            return changed ? next : prev;
        });
    }, []);
    const numberFormatter = useMemo(() => new Intl.NumberFormat(locale), [locale]);
    const ownSessionTotal = readSessionTokenTotal(sessionUsage ?? null, taskUsage?.used);
    const childTokenTotal = (childUsage?.inputTokens ?? 0) + (childUsage?.outputTokens ?? 0);
    const sessionTokenTotal = readDisplayableSessionTokenTotal(ownSessionTotal, childTokenTotal);
    const incompleteTotal = (childUsage?.unknownCount ?? 0) > 0;
    const mainSpeed = outputSpeed ?? { liveRate: liveOutputRate, average: null, pending: false };
    const childSpeed = childOutputSpeed ?? { liveRate: childLiveOutputRate, average: null, pending: false, };
    const combinedOutputSpeed = combineOutputSpeeds([mainSpeed, childSpeed]);
    const hasOutputSpeed = combinedOutputSpeed.liveRate !== null ||
        combinedOutputSpeed.average !== null ||
        combinedOutputSpeed.pending;
    const contextUsageLabel = useMemo(() => {
        if (!renderableTaskUsage) {
            return null;
        }
        return intl.formatMessage({ id: "chat.contextUsage" }, { used: numberFormatter.format(renderableTaskUsage.used), total: numberFormatter.format(renderableTaskUsage.size), });
    }, [intl, numberFormatter, renderableTaskUsage]);
    const cacheHitRateLabel = useMemo(() => {
        return formatContextCacheHitRateLabel(renderableTaskUsage?.cache?.hitRate, locale, { showBelowThreshold: import.meta.env.DEV, });
    }, [locale, renderableTaskUsage]);
    const breakdownSegments = useMemo(() => buildContextUsageBreakdownSegments(renderableTaskUsage?.breakdown), [renderableTaskUsage?.breakdown]);
    const progressSegments = useMemo(() => buildContextUsageProgressSegments(breakdownSegments), [breakdownSegments]);
    const percentageFormatter = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 1, style: "percent", }), [locale]);
    if ((!renderableTaskUsage || !contextUsageLabel) &&
        !hasCodingPlanUsageRemaining &&
        !hasStartPlanBalance &&
        sessionTokenTotal === null &&
        !hasOutputSpeed) {
        return null;
    }
    const usagePercent = renderableTaskUsage
        ? Math.min(Math.max(renderableTaskUsage.used / renderableTaskUsage.size, 0), 1)
        : 0;
    const compactTokenUsageLabel = renderableTaskUsage
        ? formatContextUsageSummary({ locale, percent: usagePercent, size: renderableTaskUsage.size, used: renderableTaskUsage.used, })
        : null;
    const triggerLabel = contextUsageLabel ??
        (hasCodingPlanUsageRemaining
            ? intl.formatMessage({ id: "sidebar.usage.plan.title" })
            : intl.formatMessage({ id: "settings.modelProvider.startPlan.balance.title", }));
    const sessionUsageGroups = buildSessionUsageGroupModel(childCount);
    const sessionSummaryLabel = sessionTokenTotal === null
        ? null
        : intl.formatMessage({ id: incompleteTotal ? "chat.sessionUsage.partial" : "chat.sessionUsage.summary" }, { total: numberFormatter.format(sessionTokenTotal) });
    const contextUsedTokens = renderableTaskUsage?.used ?? 0;
    const contextMaxTokens = renderableTaskUsage?.size ?? 1;
    return (<Context usedTokens={contextUsedTokens} maxTokens={contextMaxTokens} open={contextOpen} onOpenChange={handleContextOpenChange}>
      <ControlHintTooltip className={triggerTooltipKind === "reset-status" ? undefined : "bg-background py-0.5 pr-0.5"} open={resetStatusTooltipOpen} side="top" standalone triggerRef={contextUsageTriggerRef} title={triggerTooltipKind === "reset-status" && resetTooltipPhase ? (<CodingPlanQuotaResetStatusContent status={resetTooltipPhase} resetType={activeResetType ?? "FIVE_HOUR"}/>) : opportunityReminder ? (<ContextQuotaResetOpportunityReminderContent count={opportunityReminder.count} intl={intl} onDismiss={dismissOpportunityReminder} phase={opportunityReminder.phase} remainingSeconds={opportunityReminder.remainingSeconds}/>) : null}>
        
        <span className="inline-flex shrink-0">
          <ContextTrigger aria-label={[
            sessionSummaryLabel,
            combinedOutputSpeed.liveRate !== null
                ? intl.formatMessage({ id: "chat.sessionUsage.speed" })
                : combinedOutputSpeed.average !== null
                    ? intl.formatMessage({ id: "chat.sessionUsage.averageSpeed" })
                    : combinedOutputSpeed.pending
                        ? intl.formatMessage({ id: "chat.sessionUsage.speedPending" })
                        : null,
            triggerLabel,
        ]
            .filter(Boolean)
            .join(", ")} className={cn("text-foreground-subtle", opportunityTriggerTone === "available" && "text-success", opportunityTriggerTone === "urgent" && "bg-warning/10 text-warning")} data-chat-toolbar-popover-trigger="true" data-testid={TID_CHAT_CONTEXT_USAGE_TRIGGER} summary={summaryMode === "context" ? (compactTokenUsageLabel === null ? undefined : (<span className="inline-flex min-w-0 items-center gap-1 font-mono text-ui-xs tabular-nums">
                    <span className="text-foreground-subtle">
                      {intl.formatMessage({ id: "chat.tokenUsageStatusBar.context" })}
                    </span>
                    <span>
                      {percentageFormatter.format(usagePercent)}
                    </span>
                  </span>)) : sessionTokenTotal === null && !hasOutputSpeed ? undefined : (<span className="inline-flex min-w-0 flex-wrap items-center gap-1.5 font-mono text-ui-xs tabular-nums">
                  {sessionTokenTotal === null ? null : (<span>
                      {incompleteTotal ? "\u2265" : ""}
                      {formatCompactTokenNumber(locale, sessionTokenTotal)}
                    </span>)}
                  <SessionOutputSpeedValue speed={combinedOutputSpeed} intl={intl} locale={locale} compact/>
                </span>)} onPointerDown={(event) => {
            if (!event.defaultPrevented &&
                event.pointerType === "touch" &&
                typeof window !== "undefined" &&
                window.matchMedia?.("(hover: none)").matches) {
                if (!contextOpen) {
                    handleContextOpenChange(true);
                }
            }
        }}/>
        </span>
      </ControlHintTooltip>
      <ContextContent className={cn(contextPanelWidthClass, "!rounded-xl !shadow-md")} side="top" sideOffset={2}>
        <ContextContentBody className="min-w-0 space-y-3 [overflow-wrap:anywhere]">
          
          {(sessionTokenTotal !== null || hasOutputSpeed) && sessionUsage ? (<div className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-3 text-ui-base font-medium text-foreground">
                  <span>
                    {intl.formatMessage({ id: incompleteTotal ? "chat.sessionUsage.partialTitle" : "chat.sessionUsage.title", })}
                  </span>
                  <span className="font-mono tabular-nums">
                    {incompleteTotal ? "\u2265" : ""}
                    {sessionTokenTotal === null ? "-" : numberFormatter.format(sessionTokenTotal)}
                  </span>
                </div>
              </div>
              <div className="space-y-2 border-t border-border pt-3">
                <div className="flex items-center gap-2 text-ui-xs font-medium uppercase tracking-wide text-foreground-subtle">
                  <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[var(--color-usage-chart-1)]"/>
                  <span>{intl.formatMessage({ id: "chat.sessionUsage.mainGroup" })}</span>
                </div>
                <div className="space-y-1.5 pl-4">
                  <div className="flex items-center justify-between gap-3 text-ui-sm text-foreground-subtle">
                    <span>{intl.formatMessage({ id: "chat.sessionUsage.mainInput" })}</span>
                    <span className="font-mono tabular-nums">
                      {numberFormatter.format(sessionUsage.inputTokens)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 text-ui-sm text-foreground-subtle">
                    <span>{intl.formatMessage({ id: "chat.sessionUsage.mainOutput" })}</span>
                    <span className="font-mono tabular-nums">
                      {numberFormatter.format(sessionUsage.outputTokens)}
                    </span>
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-ui-sm text-foreground-subtle">
                    <span>{intl.formatMessage({ id: "chat.sessionUsage.mainSpeed" })}</span>
                    {mainSpeed.liveRate === null &&
                mainSpeed.average === null &&
                !mainSpeed.pending ? ("-") : (<SessionOutputSpeedValue speed={mainSpeed} intl={intl} locale={locale}/>)}
                  </div>
                </div>
              </div>
              {sessionUsageGroups.child ? (<div className="space-y-2 border-t border-border pt-3">
                  <div className="flex items-center gap-2 text-ui-xs font-medium uppercase tracking-wide text-foreground-subtle">
                    <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[var(--color-usage-chart-2)]"/>
                    <span>
                      {intl.formatMessage({ id: "chat.sessionUsage.childGroup" }, { count: childCount })}
                    </span>
                  </div>
                  <div className="space-y-1.5 pl-4">
                    <div className="flex items-center justify-between gap-3 text-ui-sm text-foreground-subtle">
                      <span>{intl.formatMessage({ id: "chat.sessionUsage.subagents" })}</span>
                      <span className="font-mono tabular-nums">
                        {numberFormatter.format(childTokenTotal)}
                      </span>
                    </div>
                    {childCurrentOutputTokens !== null ? (<div className="flex items-center justify-between gap-3 text-ui-sm text-foreground-subtle">
                        <span>
                          {intl.formatMessage({ id: "chat.sessionUsage.childCurrentOutput" })}
                        </span>
                        <span className="font-mono tabular-nums">
                          {numberFormatter.format(childCurrentOutputTokens)}
                        </span>
                      </div>) : null}
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-ui-sm text-foreground-subtle">
                      <span>{intl.formatMessage({ id: "chat.sessionUsage.childSpeed" })}</span>
                      {childSpeed.liveRate === null &&
                    childSpeed.average === null &&
                    !childSpeed.pending ? ("-") : (<SessionOutputSpeedValue speed={childSpeed} intl={intl} locale={locale}/>)}
                    </div>
                  </div>
                </div>) : null}
            </div>) : null}
          {renderableTaskUsage && compactTokenUsageLabel ? (<div className={cn("space-y-2", sessionTokenTotal !== null && "border-t border-border pt-3")}>
              
              <div className="mb-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <span className="min-w-0 text-ui-base font-medium text-foreground">
                  {intl.formatMessage({ id: "chat.contextUsage.title" })}
                </span>
                <span className="ml-auto min-w-0 max-w-full text-right font-mono text-ui-sm text-foreground-subtle">
                  {compactTokenUsageLabel}
                </span>
              </div>
              <Progress className="h-2 bg-surface" indicatorClassName="min-w-2" segments={progressSegments} value={usagePercent * PERCENT_MAX}/>
            </div>) : null}
          {renderableTaskUsage && (breakdownSegments.length > 0 || cacheHitRateLabel) ? (<>
              {breakdownSegments.length > 0 ? (<div aria-label={intl.formatMessage({ id: "chat.contextUsage.breakdown", })} className="space-y-1.5">
                  <div className="grid gap-1.5">
                    {breakdownSegments.map((segment) => (<div className="flex min-w-0 items-center gap-2 text-ui-sm" key={segment.source}>
                        <span aria-hidden="true" className="size-2 shrink-0 rounded-sm border border-border" style={getBreakdownToneStyle(segment.source)}/>
                        <span className="min-w-0 truncate text-foreground-subtle">
                          {intl.formatMessage({ id: BREAKDOWN_SOURCE_LABEL_ID[segment.source], })}
                        </span>
                        
                        <span className="ml-auto min-w-10 shrink-0 text-right font-mono text-ui-sm tabular-nums text-foreground">
                          {percentageFormatter.format(segment.percent)}
                        </span>
                      </div>))}
                  </div>
                </div>) : null}
              {cacheHitRateLabel ? (<div className={cn("flex items-center justify-between gap-3 text-ui-sm", breakdownSegments.length > 0 && "border-t border-border pt-3")}>
                  <span className="text-foreground-subtle">
                    {intl.formatMessage({ id: "chat.contextUsage.cacheHitRate", })}
                  </span>
                  <span className="font-mono text-ui-sm text-foreground">{cacheHitRateLabel}</span>
                </div>) : null}
            </>) : null}
          {codingPlanUsageRemainingWithClose && hasCodingPlanUsageRemaining ? (<ChatCodingPlanUsageRemainingPanel autoCelebrateArm={armedAutoConfetti} config={codingPlanUsageRemainingWithClose} intl={intl} locale={locale} quotaResetDialogOpen={quotaResetDialogOpen} separated={Boolean(renderableTaskUsage && compactTokenUsageLabel)} onAutoCelebrated={handleAutoResetCelebrated} onQuotaResetDialogOpenChange={handleQuotaResetDialogOpenChange}/>) : null}
          {startPlanBalanceWithClose && hasStartPlanBalance ? (<ChatStartPlanBalancePanel config={startPlanBalanceWithClose} intl={intl} locale={locale} separated={Boolean((renderableTaskUsage && compactTokenUsageLabel) || hasCodingPlanUsageRemaining)}/>) : null}
        </ContextContentBody>
      </ContextContent>
    </Context>);
}
