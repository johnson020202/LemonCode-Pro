import { Component, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type TouchEvent as ReactTouchEvent, type WheelEvent as ReactWheelEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDownIcon } from "lucide-react";
import { TID_V4_TIMELINE, TID_V4_TIMELINE_BOTTOM } from "@lcode/shared";
import type { ApiRetryState, AttachmentRef, CommandAck, ConversationRow, ConversationRowTarget, QueueItem, SessionPhase } from "@lcode/shared/lcode-protocol-v4";
import { cn } from "@/components/lib/utils.js";
import { runUserAction } from "@/lib/userActionTelemetry.js";
import { Button } from "@/components/ui/button.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";
import { ConversationTurnGroup } from "@/v4/ConversationTurnGroup.js";
import { ConversationPendingGuideList } from "@/v4/ConversationPendingGuideList.js";
import type { AssistantFeedbackHandler } from "@/v4/ConversationRowView.js";
import { ConversationTurnNavigator } from "@/v4/ConversationTurnNavigator.js";
import { syncConversationShareSelectionPanelLayout } from "@/v4/conversationShareSelectionPanelLayout.js";
import type { ConversationRowRenderContext } from "@/v4/conversationRowContext.js";
import { splitConversationTimelineLiveTail } from "@/v4/conversationTimelineLiveTail.js";
import { getConversationContentWidthClassName, getConversationStatusPanelOffsetClassName } from "@/v4/conversationLayout.js";
import { buildConversationTurnRenderUnits, type ConversationTurnRenderUnit } from "@/v4/conversationTurnRenderUnits.js";
import { resolveConversationTurnNavigatorActiveQueryRowId, resolveConversationTurnNavigatorHydrationRetryDelayMs, shouldHydrateConversationTurnNavigatorDirectory, type ConversationTurnNavigatorHydrationResult, type ConversationTurnNavigatorQueryPosition, type ConversationTurnNavigatorVirtualItem } from "@/v4/conversationTurnNavigatorHelpers.js";
import { DEFAULT_ROW_HEIGHT_ESTIMATE_PX, TimelineRowHeightCache } from "@/v4/timelineRowHeightCache.js";
import { readChatSessionScrollMemoryState, resolveChatSessionScrollRestoreTop, saveChatSessionScrollMemoryState, type ChatSessionScrollMemoryState } from "@/lib/chatSessionScrollMemory.js";
import type { ChatSearchResultHighlightRequest, ConversationFindMatchState } from "@/v4/legacyChatViewTypes.js";
import { anchorActionAfterContentChange, historyPrefetchTriggerPx, initialFollowing, isAtBottom, prependScrollAdjustment, prependVirtualAnchorAdjustment, reconcileFollowingForContentAnchor, resolveFollowingAfterScroll, shouldAdjustVirtualizerForItemSizeChange, shouldShowBackToBottom, shouldTriggerLoadOlder, timelineKeyboardScrollIntent, timelineTouchScrollIntent, timelineWheelScrollIntent, type PrependVirtualAnchor, type TimelineUserScrollIntent } from "@/v4/timelineScrollAnchor.js";
import { useConversationTimelineFind } from "@/v4/useConversationTimelineFind.js";
import { ConversationSelectionTooltip } from "@/v4/ConversationSelectionTooltip.js";
import type { ConversationSelectionReference } from "@/lib/conversationSelectionReference.js";
const EMPTY_PENDING_GUIDES: readonly QueueItem[] = [];
const ROW_OVERSCAN = 8;
const RUNNING_WORK_DURATION_TICK_MS = 1000;
const COMPOSER_MESSAGE_MASK_FADE_PX = 24;
const COMPOSER_MESSAGE_MASK_TRANSPARENT_HEIGHT_PX = 96;
const USER_SCROLL_INTENT_TTL_MS = 1200;
const LAYOUT_SCROLL_GUARD_MS = 250;
const CONTENT_WIDTH_RESIZE_SETTLE_MS = 120;
const SCROLL_MEMORY_RESTORE_TOLERANCE_PX = 1;
function scheduleMicrotask(callback: () => void): void {
    if (typeof globalThis.queueMicrotask === "function") {
        globalThis.queueMicrotask(callback);
        return;
    }
    void Promise.resolve().then(callback);
}
function isEditableScrollTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement))
        return false;
    return (target.isContentEditable ||
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT");
}
function ConversationBackToBottomButton({ className, label, onClick, }: { className: string; label: string; onClick: () => void; }) {
    return (<Button aria-label={label} title={label} type="button" size="icon" variant="outline" className={cn("rounded-full bg-card hover:bg-card-selected", className)} data-testid={TID_V4_TIMELINE_BOTTOM} onClick={() => runUserAction({
            input: { featureId: "conversation.navigation", action: "jump_bottom", trigger: "button" },
            operation: onClick,
            completed: { resultSource: "local_commit" },
            failureStage: "timeline_scroll",
        })}>
      <ArrowDownIcon className="size-4"/>
    </Button>);
}
interface ConversationScrollMemoryScopeSnapshot { key: string; state: ChatSessionScrollMemoryState; }
type PendingScrollMemoryRestoreWait = "rows" | "content";
interface PendingScrollMemoryRestore extends ConversationScrollMemoryScopeSnapshot {
    rowWindowKey: string;
    waitFor: PendingScrollMemoryRestoreWait;
}
function resolvePendingScrollMemoryRestoreWait(state: ChatSessionScrollMemoryState | null, element: Pick<HTMLElement, "clientHeight" | "scrollHeight"> | null, hasRows: boolean): PendingScrollMemoryRestoreWait | null {
    if (!state || state.wasPinnedToBottom !== false)
        return null;
    if (!hasRows || !element)
        return "rows";
    const restoredTop = resolveChatSessionScrollRestoreTop(state, element);
    return restoredTop + SCROLL_MEMORY_RESTORE_TOLERANCE_PX < state.scrollTop ? "content" : null;
}
function canReleasePendingScrollMemoryRestore(pendingRestore: PendingScrollMemoryRestore, element: Pick<HTMLElement, "clientHeight" | "scrollHeight"> | null, rowCount: number, hasOlderRows: boolean, rowWindowKey: string): boolean {
    if (!element)
        return false;
    if (pendingRestore.waitFor === "rows" && rowCount === 0)
        return false;
    const restoredTop = resolveChatSessionScrollRestoreTop(pendingRestore.state, element);
    const targetIsRepresentable = restoredTop + SCROLL_MEMORY_RESTORE_TOLERANCE_PX >= pendingRestore.state.scrollTop;
    if (targetIsRepresentable || element.scrollHeight >= pendingRestore.state.scrollHeight) {
        return true;
    }
    return rowCount > 0 && !hasOlderRows && pendingRestore.rowWindowKey !== rowWindowKey;
}
interface ConversationScrollMemoryScopeCaptureProps {
    scopeKey: string | null;
    capture: (previousKey: string | null) => ConversationScrollMemoryScopeSnapshot | null;
    commit: (snapshot: ConversationScrollMemoryScopeSnapshot | null) => void;
}
class ConversationScrollMemoryScopeCapture extends Component<ConversationScrollMemoryScopeCaptureProps, unknown, ConversationScrollMemoryScopeSnapshot | null> {
    getSnapshotBeforeUpdate(previousProps: ConversationScrollMemoryScopeCaptureProps): ConversationScrollMemoryScopeSnapshot | null {
        if (previousProps.scopeKey === this.props.scopeKey)
            return null;
        return this.props.capture(previousProps.scopeKey);
    }
    componentDidUpdate(_previousProps: ConversationScrollMemoryScopeCaptureProps, _previousState: unknown, snapshot: ConversationScrollMemoryScopeSnapshot | null): void {
        this.props.commit(snapshot);
    }
    render(): null {
        return null;
    }
}
function measureRowHeight(element: Element, entry: ResizeObserverEntry | undefined): number {
    const boxSize = entry?.borderBoxSize?.[0];
    if (boxSize) {
        return Math.round(boxSize.blockSize);
    }
    return Math.round(element.getBoundingClientRect().height);
}
function getUnitHeightCacheKey(unit: ConversationTurnRenderUnit | undefined): string | undefined {
    return unit?.key;
}
interface ConversationTimelineProps {
    rows: readonly ConversationRow[];
    pendingGuides?: readonly QueueItem[];
    apiRetry?: ApiRetryState | null;
    totalCount: number;
    sessionKey: string;
    scrollMemoryKey?: string | null;
    rowContext: ConversationRowRenderContext;
    onFork?: (target: ConversationRowTarget) => void;
    onRetry?: (target: ConversationRowTarget) => void;
    onFeedbackChange?: AssistantFeedbackHandler;
    onEdit?: (target: ConversationRowTarget, newText: string, attachments?: readonly AttachmentRef[], workspaceMode?: "preserve" | "rewind") => Promise<CommandAck | boolean | void> | CommandAck | boolean | void;
    canLoadOlder?: boolean;
    loadingOlder?: boolean;
    onLoadOlder?: () => Promise<void> | void;
    onLoadAllOlder?: () => Promise<ConversationTurnNavigatorHydrationResult>;
    turnNavigatorDirectoryRevision?: number;
    bottomDock?: ReactNode;
    selectionPanelLayoutContainerRef?: { current: HTMLElement | null; };
    backgroundScrollLocked?: boolean;
    emptyState?: ReactNode;
    headerSlot?: ReactNode;
    initialUserInputSlot?: ReactNode;
    centerEmptyStateWithDock?: boolean;
    compactEmptyStateWithDock?: boolean;
    summaryPanelLayout?: "none" | "auto" | "inline";
    conversationFindQuery?: string;
    conversationFindActiveIndex?: number;
    conversationFindNavigationRequestId?: number;
    onConversationFindMatchStateChange?: (state: ConversationFindMatchState) => void;
    searchResultHighlightRequest?: ChatSearchResultHighlightRequest | null;
    onSearchResultHighlightDone?: (requestId: number) => void;
    sessionPhase?: SessionPhase;
    scrollToBottomActionRef?: { current: (() => void) | null; };
    scrollToQueryActionRef?: { current: ((target: { unitIndex: number; rowId: number; }) => void) | null; };
    selectionActions?: {
        enabled: boolean;
        sideActionDisabled?: boolean;
        onAddToCurrentTask: (reference: ConversationSelectionReference) => void;
        onAskInSideChat: (reference: ConversationSelectionReference) => void;
    };
    shareSelection?: { eligibleRowIds: ReadonlySet<number>; selectedRowIds: ReadonlySet<number>; onToggle: (rowId: number) => void; };
    hideTurnNavigator?: boolean;
}
function ConversationTimelineImpl({ rows, pendingGuides = EMPTY_PENDING_GUIDES, apiRetry = null, totalCount, sessionKey, scrollMemoryKey = null, rowContext, onFork, onRetry, onFeedbackChange, onEdit, canLoadOlder = false, loadingOlder = false, onLoadOlder, onLoadAllOlder, turnNavigatorDirectoryRevision = 0, bottomDock, selectionPanelLayoutContainerRef, backgroundScrollLocked = false, emptyState, headerSlot, initialUserInputSlot, centerEmptyStateWithDock = false, compactEmptyStateWithDock = false, summaryPanelLayout = "none", conversationFindQuery = "", conversationFindActiveIndex = -1, conversationFindNavigationRequestId = 0, onConversationFindMatchStateChange, searchResultHighlightRequest, onSearchResultHighlightDone, sessionPhase, scrollToBottomActionRef, scrollToQueryActionRef, selectionActions, shareSelection, hideTurnNavigator = false, }: ConversationTimelineProps) {
    const { intl } = useLCodeIntl();
    const initialUserInputRowId = canLoadOlder
        ? undefined
        : rows.find((row) => row.kind === "userInput" && row.origin === "realUser")?.rowId;
    const renderRowContext = useMemo<ConversationRowRenderContext>(() => initialUserInputSlot && initialUserInputRowId !== undefined
        ? { ...rowContext, afterUserInput: { rowId: initialUserInputRowId, content: initialUserInputSlot }, }
        : rowContext, [rowContext, initialUserInputSlot, initialUserInputRowId]);
    const scrollRef = useRef<HTMLDivElement>(null);
    const headerSlotRef = useRef<HTMLDivElement>(null);
    const hasHeaderSlot = Boolean(headerSlot);
    const [headerSlotHeight, setHeaderSlotHeight] = useState(0);
    useEffect(() => {
        const element = headerSlotRef.current;
        if (!element) {
            setHeaderSlotHeight(0);
            return;
        }
        const sync = () => {
            const next = element.getBoundingClientRect().height;
            setHeaderSlotHeight((current) => (Math.abs(current - next) < 0.5 ? current : next));
        };
        sync();
        if (typeof ResizeObserver === "undefined")
            return;
        const observer = new ResizeObserver(sync);
        observer.observe(element);
        return () => observer.disconnect();
    }, [hasHeaderSlot]);
    const [liveNowMs, setLiveNowMs] = useState(() => Date.now());
    const renderUnits = useMemo(() => buildConversationTurnRenderUnits(rows, { nowMs: liveNowMs, sessionPhase, }), [liveNowMs, rows, sessionPhase]);
    const { virtualizedUnits, liveUnit, liveUnitIndex } = useMemo(() => splitConversationTimelineLiveTail(renderUnits), [renderUnits]);
    const hasRunningUnit = useMemo(() => renderUnits.some((unit) => unit.isRunning), [renderUnits]);
    const turnNavigatorQueryRowIds = useMemo(() => new Set(renderUnits.flatMap((unit) => unit.visibleUserInputs.filter((row) => row.origin === "realUser").map((row) => row.rowId))), [renderUnits]);
    const turnNavigatorQueryRowIdsRef = useRef(turnNavigatorQueryRowIds);
    turnNavigatorQueryRowIdsRef.current = turnNavigatorQueryRowIds;
    const centeredEmptyLayout = centerEmptyStateWithDock && renderUnits.length === 0;
    const responsiveCenteredEmptyLayout = centeredEmptyLayout && !compactEmptyStateWithDock;
    const rowsRef = useRef(rows);
    rowsRef.current = rows;
    const unitsRef = useRef(renderUnits);
    unitsRef.current = renderUnits;
    const virtualizedUnitsRef = useRef(virtualizedUnits);
    virtualizedUnitsRef.current = virtualizedUnits;
    const liveTailRef = useRef<HTMLDivElement>(null);
    const messageLayerRef = useRef<HTMLDivElement>(null);
    const virtualHistoryRef = useRef<HTMLDivElement>(null);
    const stableContentWidthRef = useRef<number | null>(null);
    const contentWidthResizeActiveRef = useRef(false);
    const contentWidthResizeSettleTimerRef = useRef<number | null>(null);
    const isContentWidthChanging = useCallback(() => {
        const currentContentWidth = virtualHistoryRef.current?.clientWidth ?? null;
        const stableContentWidth = stableContentWidthRef.current;
        return (contentWidthResizeActiveRef.current ||
            (currentContentWidth !== null &&
                stableContentWidth !== null &&
                currentContentWidth !== stableContentWidth));
    }, []);
    const loadOlderRef = useRef({ canLoadOlder, loadingOlder, onLoadOlder });
    loadOlderRef.current = { canLoadOlder, loadingOlder, onLoadOlder };
    const followingRef = useRef(initialFollowing());
    const programmaticScrollFrameRef = useRef<number | null>(null);
    const userScrollIntentRef = useRef<{ intent: TimelineUserScrollIntent; observedAt: number; }>({ intent: "none", observedAt: 0 });
    const touchClientYRef = useRef<number | null>(null);
    const scrollbarPointerIdRef = useRef<number | null>(null);
    const layoutScrollGuardUntilRef = useRef(0);
    const userAdjustedScrollSinceRestoreRef = useRef(false);
    const suppressVirtualizerAdjustmentDuringRestoreRef = useRef(false);
    const latestScrollMemoryStateRef = useRef<{ key: string; state: ChatSessionScrollMemoryState; } | null>(null);
    const pendingDetachedScrollRestoreRef = useRef<PendingScrollMemoryRestore | null>(null);
    const lastObservedScrollTopRef = useRef(0);
    const prependAnchorRef = useRef<{ firstRowId: number | null; totalSize: number; }>({ firstRowId: null, totalSize: 0 });
    const pendingPrependVirtualAnchorRef = useRef<PrependVirtualAnchor | null>(null);
    const heightCacheRef = useRef<TimelineRowHeightCache | null>(null);
    if (heightCacheRef.current === null) {
        heightCacheRef.current = new TimelineRowHeightCache();
    }
    const [backToBottomVisible, setBackToBottomVisible] = useState(false);
    const [turnNavigatorViewport, setTurnNavigatorViewport] = useState({ scrollOffsetPx: 0, viewportHeightPx: 0, activeQueryRowId: undefined as number | undefined, });
    const [turnNavigatorContainerWidthPx, setTurnNavigatorContainerWidthPx] = useState(0);
    const turnNavigatorJumpFrameRef = useRef<number | null>(null);
    const turnNavigatorHydrationAttemptRef = useRef<{
        attemptCount: number;
        key: string | null;
        retryTimer: number | null;
        status: "idle" | "in-flight" | "waiting" | "terminal";
    }>({ attemptCount: 0, key: null, retryTimer: null, status: "idle" });
    const [turnNavigatorHydrationRetryRevision, setTurnNavigatorHydrationRetryRevision] = useState(0);
    const timelineRootRef = useRef<HTMLDivElement>(null);
    const composerDockRef = useRef<HTMLDivElement>(null);
    const shareSelectionPanelLayoutRef = useRef<{ centerYPx: number; maxHeightPx: number; } | null>(null);
    const summaryPanelInlineOffsetClassName = getConversationStatusPanelOffsetClassName(summaryPanelLayout);
    const contentWidthClassName = getConversationContentWidthClassName({ centeredEmptyLayout, statusPanelLayout: summaryPanelLayout, });
    const syncShareSelectionPanelLayout = useCallback(() => {
        if (!backgroundScrollLocked)
            return;
        const container = selectionPanelLayoutContainerRef?.current;
        const dock = composerDockRef.current;
        if (!container || !dock)
            return;
        const layout = syncConversationShareSelectionPanelLayout(container, dock);
        const previous = shareSelectionPanelLayoutRef.current;
        if (previous?.centerYPx === layout.centerYPx && previous.maxHeightPx === layout.maxHeightPx) {
            return;
        }
        shareSelectionPanelLayoutRef.current = layout;
    }, [backgroundScrollLocked, selectionPanelLayoutContainerRef]);
    useLayoutEffect(() => {
        if (!backgroundScrollLocked)
            return;
        const container = selectionPanelLayoutContainerRef?.current;
        const dock = composerDockRef.current;
        if (!container || !dock)
            return;
        syncShareSelectionPanelLayout();
        let resizeObserver: ResizeObserver | null = null;
        if (typeof ResizeObserver !== "undefined") {
            resizeObserver = new ResizeObserver(syncShareSelectionPanelLayout);
            resizeObserver.observe(container);
            resizeObserver.observe(timelineRootRef.current ?? container);
            if (scrollRef.current)
                resizeObserver.observe(scrollRef.current);
            resizeObserver.observe(dock);
        }
        window.addEventListener("resize", syncShareSelectionPanelLayout);
        return () => {
            window.removeEventListener("resize", syncShareSelectionPanelLayout);
            resizeObserver?.disconnect();
        };
    }, [backgroundScrollLocked, selectionPanelLayoutContainerRef, syncShareSelectionPanelLayout]);
    useEffect(() => {
        if (!hasRunningUnit) {
            return;
        }
        setLiveNowMs(Date.now());
        const timer = window.setInterval(() => {
            setLiveNowMs(Date.now());
        }, RUNNING_WORK_DURATION_TICK_MS);
        return () => window.clearInterval(timer);
    }, [hasRunningUnit]);
    useLayoutEffect(() => {
        const element = timelineRootRef.current;
        if (!element)
            return;
        const commitWidth = (width: number) => {
            const normalizedWidth = Math.max(0, Math.round(width));
            setTurnNavigatorContainerWidthPx((current) => current === normalizedWidth ? current : normalizedWidth);
        };
        const readWidth = () => commitWidth(element.clientWidth);
        readWidth();
        if (typeof ResizeObserver !== "undefined") {
            const observer = new ResizeObserver((entries) => {
                const entry = entries[0];
                const borderBox = entry?.borderBoxSize?.[0];
                commitWidth(borderBox?.inlineSize ?? entry?.contentRect.width ?? element.clientWidth);
            });
            observer.observe(element);
            return () => observer.disconnect();
        }
        window.addEventListener("resize", readWidth);
        return () => window.removeEventListener("resize", readWidth);
    }, []);
    useEffect(() => {
        if (!shouldHydrateConversationTurnNavigatorDirectory({
            canLoadOlder,
            containerWidthPx: turnNavigatorContainerWidthPx,
            hasLoadHandler: Boolean(onLoadAllOlder),
            loadingOlder,
        })) {
            return;
        }
        const hydrationKey = `${sessionKey}:${rowContext.logEpoch ?? "unknown"}:${turnNavigatorDirectoryRevision}`;
        const attempt = turnNavigatorHydrationAttemptRef.current;
        if (attempt.key !== hydrationKey) {
            if (attempt.retryTimer !== null)
                window.clearTimeout(attempt.retryTimer);
            Object.assign(attempt, { attemptCount: 0, key: hydrationKey, retryTimer: null, status: "idle" as const, });
        }
        if (attempt.status !== "idle" || !onLoadAllOlder)
            return;
        attempt.status = "in-flight";
        logger.debug("[v4-turn-navigator] \u76EE\u5F55\u8BF7\u6C42\u8865\u9F50\u5B8C\u6574\u5386\u53F2", { attempt: attempt.attemptCount + 1, loadedRows: rows.length, sessionKey, totalRows: totalCount, });
        void onLoadAllOlder().then((result) => {
            if (attempt.key !== hydrationKey)
                return;
            if (result.status === "hydrated" || result.status === "not-enough-queries") {
                attempt.status = "terminal";
                return;
            }
            if (result.status === "stale") {
                attempt.status = "idle";
                return;
            }
            attempt.attemptCount += 1;
            const retryDelayMs = resolveConversationTurnNavigatorHydrationRetryDelayMs(attempt.attemptCount);
            if (retryDelayMs === null) {
                attempt.status = "terminal";
                return;
            }
            attempt.status = "waiting";
            attempt.retryTimer = window.setTimeout(() => {
                if (attempt.key !== hydrationKey)
                    return;
                attempt.retryTimer = null;
                attempt.status = "idle";
                setTurnNavigatorHydrationRetryRevision((revision) => revision + 1);
            }, retryDelayMs);
        });
    }, [
        canLoadOlder,
        loadingOlder,
        onLoadAllOlder,
        rowContext.logEpoch,
        rows,
        sessionKey,
        totalCount,
        turnNavigatorContainerWidthPx,
        turnNavigatorDirectoryRevision,
        turnNavigatorHydrationRetryRevision,
    ]);
    useEffect(() => () => {
        const timer = turnNavigatorHydrationAttemptRef.current.retryTimer;
        if (timer !== null)
            window.clearTimeout(timer);
    }, []);
    const getScrollElement = useCallback(() => scrollRef.current, []);
    const getItemKey = useCallback((index: number) => virtualizedUnitsRef.current[index]?.key ?? index, []);
    const estimateSize = useCallback((index: number) => heightCacheRef.current?.estimate(getUnitHeightCacheKey(virtualizedUnitsRef.current[index]), DEFAULT_ROW_HEIGHT_ESTIMATE_PX) ?? DEFAULT_ROW_HEIGHT_ESTIMATE_PX, []);
    const measureElement = useCallback((element: Element, entry: ResizeObserverEntry | undefined) => {
        const height = measureRowHeight(element, entry);
        const indexAttr = element.getAttribute("data-index");
        const unit = indexAttr === null ? undefined : virtualizedUnitsRef.current[Number(indexAttr)];
        const cacheKey = getUnitHeightCacheKey(unit);
        if (cacheKey !== undefined) {
            heightCacheRef.current?.set(cacheKey, height);
        }
        return height;
    }, []);
    const virtualizer = useVirtualizer({
        count: virtualizedUnits.length,
        getScrollElement,
        estimateSize,
        overscan: ROW_OVERSCAN,
        getItemKey,
        measureElement,
        scrollMargin: headerSlotHeight,
    });
    virtualizer.shouldAdjustScrollPositionOnItemSizeChange = (item) => {
        return shouldAdjustVirtualizerForItemSizeChange({
            suppressAdjustment: suppressVirtualizerAdjustmentDuringRestoreRef.current,
            following: followingRef.current,
            contentWidthChanging: isContentWidthChanging(),
            itemEnd: item.end,
            scrollTop: scrollRef.current?.scrollTop ?? 0,
        });
    };
    const virtualRows = virtualizer.getVirtualItems();
    const totalSize = virtualizer.getTotalSize();
    const turnNavigatorVirtualItems: ConversationTurnNavigatorVirtualItem[] = useMemo(() => {
        const historyItems = virtualRows.map((row) => ({ index: row.index, size: row.size, start: row.start, }));
        if (liveUnitIndex === null)
            return historyItems;
        return [
            ...historyItems,
            { index: liveUnitIndex, start: totalSize, size: Number.MAX_SAFE_INTEGER - totalSize, },
        ];
    }, [liveUnitIndex, totalSize, virtualRows]);
    const mountedRowsKey = useMemo(() => [ ...virtualRows.map((row) => String(row.key)), ...(liveUnit === null ? [] : [String(liveUnit.key)]), ].join(":"), [liveUnit, virtualRows]);
    const markProgrammaticScroll = useCallback(() => {
        if (programmaticScrollFrameRef.current !== null) {
            window.cancelAnimationFrame(programmaticScrollFrameRef.current);
        }
        programmaticScrollFrameRef.current = window.requestAnimationFrame(() => {
            programmaticScrollFrameRef.current = null;
        });
    }, []);
    const commitFollowing = useCallback((following: boolean) => {
        if (followingRef.current === following)
            return;
        followingRef.current = following;
        setBackToBottomVisible(shouldShowBackToBottom(following, unitsRef.current.length));
    }, []);
    const clearUserScrollIntent = useCallback(() => {
        userScrollIntentRef.current = { intent: "none", observedAt: 0 };
        touchClientYRef.current = null;
        scrollbarPointerIdRef.current = null;
    }, []);
    const getActiveUserScrollIntent = useCallback((): TimelineUserScrollIntent => {
        const current = userScrollIntentRef.current;
        const interactionActive = touchClientYRef.current !== null || scrollbarPointerIdRef.current !== null;
        if (interactionActive) {
            return current.intent === "none" ? "unknown" : current.intent;
        }
        return Date.now() - current.observedAt <= USER_SCROLL_INTENT_TTL_MS ? current.intent : "none";
    }, []);
    const markLayoutScrollGuard = useCallback(() => {
        layoutScrollGuardUntilRef.current = Date.now() + LAYOUT_SCROLL_GUARD_MS;
    }, []);
    const markUserScrollIntent = useCallback((intent: TimelineUserScrollIntent) => {
        if (intent === "none")
            return;
        userScrollIntentRef.current = { intent, observedAt: Date.now() };
        const element = scrollRef.current;
        if (intent === "awayFromBottom" && element && element.scrollHeight > element.clientHeight) {
            commitFollowing(false);
        }
    }, [commitFollowing]);
    const handleWheelCapture = useCallback((event: ReactWheelEvent<HTMLDivElement>) => {
        markUserScrollIntent(timelineWheelScrollIntent(event.deltaY));
    }, [markUserScrollIntent]);
    const handleTouchStartCapture = useCallback((event: ReactTouchEvent<HTMLDivElement>) => {
        touchClientYRef.current = event.touches[0]?.clientY ?? null;
    }, []);
    const handleTouchMoveCapture = useCallback((event: ReactTouchEvent<HTMLDivElement>) => {
        const nextClientY = event.touches[0]?.clientY;
        const previousClientY = touchClientYRef.current;
        if (nextClientY === undefined || previousClientY === null)
            return;
        markUserScrollIntent(timelineTouchScrollIntent(previousClientY, nextClientY));
        touchClientYRef.current = nextClientY;
    }, [markUserScrollIntent]);
    const handleTouchEndCapture = useCallback(() => {
        touchClientYRef.current = null;
    }, []);
    const handleKeyDownCapture = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
        markUserScrollIntent(timelineKeyboardScrollIntent({ key: event.key, shiftKey: event.shiftKey, editableTarget: isEditableScrollTarget(event.target), }));
    }, [markUserScrollIntent]);
    const handlePointerDownCapture = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
        if (event.target !== event.currentTarget)
            return;
        scrollbarPointerIdRef.current = event.pointerId;
        markUserScrollIntent("unknown");
    }, [markUserScrollIntent]);
    const handlePointerEndCapture = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
        if (scrollbarPointerIdRef.current === event.pointerId) {
            scrollbarPointerIdRef.current = null;
        }
    }, []);
    const syncMessageLayerMask = useCallback((element: HTMLDivElement) => {
        const messageLayer = messageLayerRef.current;
        if (!messageLayer)
            return;
        if (isAtBottom({ scrollTop: element.scrollTop, viewportHeight: element.clientHeight, contentHeight: element.scrollHeight, })) {
            messageLayer.style.maskImage = "none";
            messageLayer.style.webkitMaskImage = "none";
            return;
        }
        const viewportHeight = element.clientHeight;
        const transparentStart = Math.max(0, viewportHeight - COMPOSER_MESSAGE_MASK_TRANSPARENT_HEIGHT_PX);
        const opaqueEnd = Math.max(0, transparentStart - COMPOSER_MESSAGE_MASK_FADE_PX);
        const viewportTopInLayer = Math.max(0, element.scrollTop - messageLayer.offsetTop);
        const maskImage = `linear-gradient(to bottom, black 0, black ${opaqueEnd}px, transparent ${transparentStart}px, transparent 100%)`;
        messageLayer.style.maskImage = maskImage;
        messageLayer.style.webkitMaskImage = maskImage;
        messageLayer.style.maskPosition = `0 ${viewportTopInLayer}px`;
        messageLayer.style.webkitMaskPosition = `0 ${viewportTopInLayer}px`;
        messageLayer.style.maskSize = `100% ${viewportHeight}px`;
        messageLayer.style.webkitMaskSize = `100% ${viewportHeight}px`;
    }, []);
    const syncTurnNavigatorViewport = useCallback((element: HTMLDivElement) => {
        syncMessageLayerMask(element);
        const viewportRect = element.getBoundingClientRect();
        const queryPositions: ConversationTurnNavigatorQueryPosition[] = [];
        for (const rowElement of element.querySelectorAll<HTMLElement>("[data-row-id]")) {
            const rowId = Number(rowElement.dataset.rowId);
            if (!Number.isSafeInteger(rowId) || !turnNavigatorQueryRowIdsRef.current.has(rowId)) {
                continue;
            }
            const rowRect = rowElement.getBoundingClientRect();
            const start = element.scrollTop + rowRect.top - viewportRect.top;
            queryPositions.push({ rowId, start, end: start + rowRect.height });
        }
        const nextViewport = {
            scrollOffsetPx: element.scrollTop,
            viewportHeightPx: element.clientHeight,
            activeQueryRowId: resolveConversationTurnNavigatorActiveQueryRowId({
                positions: queryPositions,
                scrollOffsetPx: element.scrollTop,
                viewportHeightPx: element.clientHeight,
            }),
        };
        setTurnNavigatorViewport((current) => current.scrollOffsetPx === nextViewport.scrollOffsetPx &&
            current.viewportHeightPx === nextViewport.viewportHeightPx &&
            current.activeQueryRowId === nextViewport.activeQueryRowId
            ? current
            : nextViewport);
    }, [syncMessageLayerMask]);
    useLayoutEffect(() => {
        const scrollElement = scrollRef.current;
        const messageLayer = messageLayerRef.current;
        if (!scrollElement || !messageLayer)
            return;
        // 切换会话时先清除上个会话遗留的 -webkit-mask-position，杜绝 macOS WKWebView
        // 在较短会话上沿用旧偏移导致整屏被透明遮罩盖住（白屏）的问题！
        messageLayer.style.maskImage = "none";
        messageLayer.style.webkitMaskImage = "none";
        const sync = () => syncMessageLayerMask(scrollElement);
        sync();
        if (typeof ResizeObserver !== "undefined") {
            const observer = new ResizeObserver(sync);
            observer.observe(scrollElement);
            observer.observe(messageLayer);
            return () => observer.disconnect();
        }
        window.addEventListener("resize", sync);
        return () => window.removeEventListener("resize", sync);
    }, [syncMessageLayerMask, sessionKey, renderUnits.length === 0, totalSize]);
    const buildCurrentScrollMemoryState = useCallback((element: HTMLDivElement): ChatSessionScrollMemoryState => {
        const metrics = { scrollTop: element.scrollTop, viewportHeight: element.clientHeight, contentHeight: element.scrollHeight, };
        const wasPinnedToBottom = reconcileFollowingForContentAnchor({ following: followingRef.current, metrics, lastObservedScrollTop: lastObservedScrollTopRef.current, });
        return {
            scrollTop: element.scrollTop,
            scrollHeight: element.scrollHeight,
            clientHeight: element.clientHeight,
            wasPinnedToBottom,
            updatedAt: Date.now(),
        };
    }, []);
    const cacheCurrentScrollMemoryState = useCallback((element: HTMLDivElement): ChatSessionScrollMemoryState => {
        const state = buildCurrentScrollMemoryState(element);
        if (scrollMemoryKey) {
            latestScrollMemoryStateRef.current = { key: scrollMemoryKey, state };
        }
        return state;
    }, [buildCurrentScrollMemoryState, scrollMemoryKey]);
    const notifyScrollObserversAfterCommit = useCallback((element: HTMLDivElement) => {
        scheduleMicrotask(() => {
            if (scrollRef.current !== element)
                return;
            element.dispatchEvent(new Event("scroll"));
        });
    }, []);
    const captureScrollMemoryBeforeScopeMutation = useCallback((previousKey: string | null): ConversationScrollMemoryScopeSnapshot | null => {
        const pendingRestore = pendingDetachedScrollRestoreRef.current;
        if (pendingRestore?.key === previousKey) {
            return pendingRestore;
        }
        const element = scrollRef.current;
        if (!previousKey || !element)
            return null;
        return { key: previousKey, state: buildCurrentScrollMemoryState(element), };
    }, [buildCurrentScrollMemoryState]);
    const commitCapturedScrollMemory = useCallback((snapshot: ConversationScrollMemoryScopeSnapshot | null) => {
        if (!snapshot)
            return;
        latestScrollMemoryStateRef.current = snapshot;
        saveChatSessionScrollMemoryState(snapshot.key, snapshot.state);
    }, []);
    const scrollToBottom = useCallback(() => {
        const element = scrollRef.current;
        if (!element)
            return;
        markProgrammaticScroll();
        element.scrollTop = responsiveCenteredEmptyLayout ? 0 : element.scrollHeight;
        lastObservedScrollTopRef.current = element.scrollTop;
        syncTurnNavigatorViewport(element);
        userAdjustedScrollSinceRestoreRef.current = false;
        cacheCurrentScrollMemoryState(element);
        notifyScrollObserversAfterCommit(element);
    }, [
        cacheCurrentScrollMemoryState,
        responsiveCenteredEmptyLayout,
        markProgrammaticScroll,
        notifyScrollObserversAfterCommit,
        syncTurnNavigatorViewport,
    ]);
    useLayoutEffect(() => {
        const contentColumn = virtualHistoryRef.current;
        if (!contentColumn || typeof ResizeObserver === "undefined")
            return;
        stableContentWidthRef.current = contentColumn.clientWidth;
        const observer = new ResizeObserver(() => {
            const nextWidth = contentColumn.clientWidth;
            if (nextWidth === stableContentWidthRef.current)
                return;
            contentWidthResizeActiveRef.current = true;
            if (contentWidthResizeSettleTimerRef.current !== null) {
                window.clearTimeout(contentWidthResizeSettleTimerRef.current);
            }
            contentWidthResizeSettleTimerRef.current = window.setTimeout(() => {
                stableContentWidthRef.current = contentColumn.clientWidth;
                contentWidthResizeActiveRef.current = false;
                contentWidthResizeSettleTimerRef.current = null;
                if (followingRef.current) {
                    scrollToBottom();
                }
            }, CONTENT_WIDTH_RESIZE_SETTLE_MS);
        });
        observer.observe(contentColumn);
        return () => {
            observer.disconnect();
            if (contentWidthResizeSettleTimerRef.current !== null) {
                window.clearTimeout(contentWidthResizeSettleTimerRef.current);
                contentWidthResizeSettleTimerRef.current = null;
            }
            contentWidthResizeActiveRef.current = false;
        };
    }, [renderUnits.length === 0, scrollToBottom]);
    useLayoutEffect(() => {
        const element = liveTailRef.current;
        const cacheKey = getUnitHeightCacheKey(liveUnit ?? undefined);
        if (!element || cacheKey === undefined)
            return;
        const cacheHeight = (entry?: ResizeObserverEntry) => {
            const height = measureRowHeight(element, entry);
            heightCacheRef.current?.set(cacheKey, height);
            return height;
        };
        let observedHeight = cacheHeight();
        if (typeof ResizeObserver === "undefined")
            return;
        const observer = new ResizeObserver((entries) => {
            const nextHeight = cacheHeight(entries[0]);
            if (nextHeight === observedHeight)
                return;
            observedHeight = nextHeight;
            const scrollElement = scrollRef.current;
            if (!scrollElement)
                return;
            markLayoutScrollGuard();
            const following = reconcileFollowingForContentAnchor({
                following: followingRef.current,
                metrics: {
                    scrollTop: scrollElement.scrollTop,
                    viewportHeight: scrollElement.clientHeight,
                    contentHeight: scrollElement.scrollHeight,
                },
                lastObservedScrollTop: lastObservedScrollTopRef.current,
                userScrollIntent: getActiveUserScrollIntent(),
            });
            commitFollowing(following);
            if (anchorActionAfterContentChange(following, isContentWidthChanging()) === "stickToBottom") {
                scrollToBottom();
            }
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, [
        commitFollowing,
        getActiveUserScrollIntent,
        isContentWidthChanging,
        liveUnit?.key,
        markLayoutScrollGuard,
        scrollToBottom,
    ]);
    const saveCurrentScrollMemory = useCallback(() => {
        const key = scrollMemoryKey;
        const element = scrollRef.current;
        if (!key)
            return;
        const pendingRestore = pendingDetachedScrollRestoreRef.current;
        const cached = latestScrollMemoryStateRef.current;
        const cachedState = cached?.key === key ? cached.state : null;
        const state = pendingRestore?.key === key
            ? pendingRestore.state
            : element
                ? cacheCurrentScrollMemoryState(element)
                : cachedState;
        if (state)
            saveChatSessionScrollMemoryState(key, state);
    }, [cacheCurrentScrollMemoryState, scrollMemoryKey]);
    const restoreScrollMemory = useCallback((state: ChatSessionScrollMemoryState) => {
        const element = scrollRef.current;
        if (!element)
            return;
        clearUserScrollIntent();
        markProgrammaticScroll();
        element.scrollTop = resolveChatSessionScrollRestoreTop(state, element);
        lastObservedScrollTopRef.current = element.scrollTop;
        followingRef.current = false;
        setBackToBottomVisible(shouldShowBackToBottom(false, unitsRef.current.length));
        syncTurnNavigatorViewport(element);
        userAdjustedScrollSinceRestoreRef.current = false;
        cacheCurrentScrollMemoryState(element);
    }, [ cacheCurrentScrollMemoryState, clearUserScrollIntent, markProgrammaticScroll, syncTurnNavigatorViewport, ]);
    const handleScroll = useCallback(() => {
        const element = scrollRef.current;
        if (!element)
            return;
        const programmaticScroll = programmaticScrollFrameRef.current !== null &&
            Math.abs(element.scrollTop - lastObservedScrollTopRef.current) < 1;
        const userScrollIntent = getActiveUserScrollIntent();
        const scrollSource = userScrollIntent !== "none"
            ? "user"
            : programmaticScroll
                ? "programmatic"
                : Date.now() <= layoutScrollGuardUntilRef.current
                    ? "layout"
                    : "user";
        if (scrollSource !== "layout") {
            suppressVirtualizerAdjustmentDuringRestoreRef.current = false;
        }
        lastObservedScrollTopRef.current = element.scrollTop;
        syncTurnNavigatorViewport(element);
        const following = resolveFollowingAfterScroll({
            following: followingRef.current,
            source: scrollSource,
            metrics: {
                scrollTop: element.scrollTop,
                viewportHeight: element.clientHeight,
                contentHeight: element.scrollHeight,
            },
        });
        commitFollowing(following);
        if (scrollSource === "user") {
            pendingDetachedScrollRestoreRef.current = null;
            userAdjustedScrollSinceRestoreRef.current = true;
            saveCurrentScrollMemory();
        }
        const loadOlder = loadOlderRef.current;
        const triggerPx = historyPrefetchTriggerPx(element.clientHeight);
        if (shouldTriggerLoadOlder({
            scrollTop: element.scrollTop,
            canLoadOlder: loadOlder.canLoadOlder,
            loadingOlder: loadOlder.loadingOlder,
            triggerPx,
        })) {
            const anchorMeasurement = virtualizer.getVirtualItemForOffset(element.scrollTop);
            const anchorUnit = anchorMeasurement
                ? virtualizedUnitsRef.current[anchorMeasurement.index]
                : undefined;
            pendingPrependVirtualAnchorRef.current =
                anchorMeasurement && anchorUnit?.key === anchorMeasurement.key
                    ? {
                        key: anchorUnit.key,
                        offsetTop: anchorMeasurement.start - element.scrollTop,
                        start: anchorMeasurement.start,
                    }
                    : null;
            logger.debug("[v4-timeline] \u63A5\u8FD1\u5386\u53F2\u7A97\u53E3\u9876\u90E8\uFF0C\u81EA\u52A8\u9884\u53D6\u66F4\u65E9\u884C", { scrollTop: element.scrollTop, triggerPx, });
            loadOlder.onLoadOlder?.();
        }
    }, [ commitFollowing, getActiveUserScrollIntent, saveCurrentScrollMemory, syncTurnNavigatorViewport, virtualizer, ]);
    const handleBackToBottom = useCallback(() => {
        pendingDetachedScrollRestoreRef.current = null;
        clearUserScrollIntent();
        commitFollowing(true);
        scrollToBottom();
        saveCurrentScrollMemory();
    }, [clearUserScrollIntent, commitFollowing, saveCurrentScrollMemory, scrollToBottom]);
    useLayoutEffect(() => {
        if (!scrollToBottomActionRef)
            return;
        scrollToBottomActionRef.current = handleBackToBottom;
        return () => {
            if (scrollToBottomActionRef.current === handleBackToBottom) {
                scrollToBottomActionRef.current = null;
            }
        };
    }, [handleBackToBottom, scrollToBottomActionRef]);
    const scrollToQuery = useCallback((target: { unitIndex: number; rowId: number; }, behavior: ScrollBehavior = "auto") => {
        clearUserScrollIntent();
        commitFollowing(false);
        if (turnNavigatorJumpFrameRef.current !== null) {
            window.cancelAnimationFrame(turnNavigatorJumpFrameRef.current);
            turnNavigatorJumpFrameRef.current = null;
        }
        const scrollMountedQuery = (element: HTMLDivElement): boolean => {
            const rowElement = element.querySelector<HTMLElement>(`[data-row-id="${target.rowId}"]`);
            if (!rowElement)
                return false;
            const targetTop = element.scrollTop +
                rowElement.getBoundingClientRect().top -
                element.getBoundingClientRect().top;
            if (behavior === "auto") {
                element.scrollTop = targetTop;
            }
            else {
                element.scrollTo({ top: targetTop, behavior });
            }
            lastObservedScrollTopRef.current = element.scrollTop;
            syncTurnNavigatorViewport(element);
            logger.debug("[v4-turn-navigator] \u5B9A\u4F4D\u7528\u6237 query", { behavior, rowId: target.rowId, unitIndex: target.unitIndex, });
            return true;
        };
        const element = scrollRef.current;
        if (!element || scrollMountedQuery(element))
            return;
        if (target.unitIndex === liveUnitIndex) {
            const liveTail = liveTailRef.current;
            if (liveTail) {
                element.scrollTop =
                    element.scrollTop +
                        liveTail.getBoundingClientRect().top -
                        element.getBoundingClientRect().top;
            }
        }
        else {
            virtualizer.scrollToIndex(target.unitIndex, { align: "start", behavior: "auto", });
        }
        let remainingAttempts = 12;
        const alignMountedQuery = () => {
            turnNavigatorJumpFrameRef.current = null;
            const currentElement = scrollRef.current;
            if (currentElement && scrollMountedQuery(currentElement))
                return;
            remainingAttempts -= 1;
            if (remainingAttempts <= 0) {
                logger.warn("[v4-turn-navigator] query \u951A\u70B9\u6302\u8F7D\u8D85\u65F6", { rowId: target.rowId, unitIndex: target.unitIndex, });
                return;
            }
            turnNavigatorJumpFrameRef.current = window.requestAnimationFrame(alignMountedQuery);
        };
        turnNavigatorJumpFrameRef.current = window.requestAnimationFrame(alignMountedQuery);
    }, [clearUserScrollIntent, commitFollowing, liveUnitIndex, syncTurnNavigatorViewport, virtualizer]);
    useLayoutEffect(() => {
        if (!scrollToQueryActionRef)
            return;
        const action = (target: { unitIndex: number; rowId: number; }) => {
            scrollToQuery(target);
        };
        scrollToQueryActionRef.current = action;
        return () => {
            if (scrollToQueryActionRef.current === action) {
                scrollToQueryActionRef.current = null;
            }
        };
    }, [scrollToQuery, scrollToQueryActionRef]);
    useEffect(() => () => {
        if (turnNavigatorJumpFrameRef.current !== null) {
            window.cancelAnimationFrame(turnNavigatorJumpFrameRef.current);
            turnNavigatorJumpFrameRef.current = null;
        }
    }, [sessionKey]);
    const scrollToUnit = useCallback((unitIndex: number, behavior: ScrollBehavior = "auto") => {
        clearUserScrollIntent();
        commitFollowing(false);
        if (unitIndex === liveUnitIndex) {
            const element = scrollRef.current;
            const liveTail = liveTailRef.current;
            if (!element || !liveTail)
                return;
            const targetTop = element.scrollTop +
                liveTail.getBoundingClientRect().top -
                element.getBoundingClientRect().top;
            if (behavior === "auto") {
                element.scrollTop = targetTop;
            }
            else {
                element.scrollTo({ top: targetTop, behavior });
            }
            lastObservedScrollTopRef.current = element.scrollTop;
            syncTurnNavigatorViewport(element);
            return;
        }
        virtualizer.scrollToIndex(unitIndex, { align: "start", behavior });
    }, [clearUserScrollIntent, commitFollowing, liveUnitIndex, syncTurnNavigatorViewport, virtualizer]);
    useConversationTimelineFind({
        rootRef: scrollRef,
        renderUnits,
        rows,
        mountedRowsKey,
        canLoadOlder,
        loadingOlder,
        onLoadOlder,
        sessionPhase,
        conversationFindQuery,
        conversationFindActiveIndex,
        conversationFindNavigationRequestId,
        onConversationFindMatchStateChange,
        searchResultHighlightRequest,
        onSearchResultHighlightDone,
        scrollToUnit,
    });
    const saveCurrentScrollMemoryRef = useRef(saveCurrentScrollMemory);
    saveCurrentScrollMemoryRef.current = saveCurrentScrollMemory;
    useLayoutEffect(() => {
        return () => {
            saveCurrentScrollMemoryRef.current();
        };
    }, []);
    const rowCount = renderUnits.length;
    const rowWindowKey = `${rows.length}:${rows[0]?.rowId ?? "none"}:${rows[rows.length - 1]?.rowId ?? "none"}`;
    const pendingGuideKey = pendingGuides.map((item) => item.queueItemId).join(":");
    useLayoutEffect(() => {
        clearUserScrollIntent();
        heightCacheRef.current?.clear();
        prependAnchorRef.current = { firstRowId: null, totalSize: 0 };
        pendingPrependVirtualAnchorRef.current = null;
        suppressVirtualizerAdjustmentDuringRestoreRef.current = true;
        virtualizer.measure();
        userAdjustedScrollSinceRestoreRef.current = false;
        const restoredState = readChatSessionScrollMemoryState(scrollMemoryKey);
        const pendingRestoreWait = resolvePendingScrollMemoryRestoreWait(restoredState, scrollRef.current, unitsRef.current.length > 0);
        pendingDetachedScrollRestoreRef.current =
            scrollMemoryKey && restoredState && pendingRestoreWait
                ? {
                    key: scrollMemoryKey,
                    rowWindowKey,
                    state: restoredState,
                    waitFor: pendingRestoreWait,
                }
                : null;
        const restore = () => {
            if (!restoredState || restoredState.wasPinnedToBottom === true) {
                suppressVirtualizerAdjustmentDuringRestoreRef.current = false;
                followingRef.current = initialFollowing();
                setBackToBottomVisible(false);
                scrollToBottom();
            }
            else {
                restoreScrollMemory(restoredState);
            }
            virtualizer.measure();
            if (scrollRef.current) {
                syncMessageLayerMask(scrollRef.current);
            }
        };
        restore();
        let releaseGuardFrame: number | null = null;
        const correctionFrame = window.requestAnimationFrame(() => {
            if (!userAdjustedScrollSinceRestoreRef.current) {
                restore();
            }
            releaseGuardFrame = window.requestAnimationFrame(() => {
                suppressVirtualizerAdjustmentDuringRestoreRef.current = false;
                virtualizer.measure();
                if (scrollRef.current) {
                    syncMessageLayerMask(scrollRef.current);
                }
            });
        });
        return () => {
            window.cancelAnimationFrame(correctionFrame);
            if (releaseGuardFrame !== null) {
                window.cancelAnimationFrame(releaseGuardFrame);
            }
            suppressVirtualizerAdjustmentDuringRestoreRef.current = false;
        };
    }, [ clearUserScrollIntent, restoreScrollMemory, scrollMemoryKey, scrollToBottom, sessionKey, virtualizer, ]);
    useLayoutEffect(() => {
        const pendingRestore = pendingDetachedScrollRestoreRef.current;
        if (rowCount === 0 || !pendingRestore || pendingRestore.key !== scrollMemoryKey) {
            return;
        }
        suppressVirtualizerAdjustmentDuringRestoreRef.current = true;
        restoreScrollMemory(pendingRestore.state);
        let releaseGuardFrame: number | null = null;
        const correctionFrame = window.requestAnimationFrame(() => {
            if (pendingDetachedScrollRestoreRef.current === pendingRestore &&
                !userAdjustedScrollSinceRestoreRef.current) {
                restoreScrollMemory(pendingRestore.state);
            }
            releaseGuardFrame = window.requestAnimationFrame(() => {
                if (pendingDetachedScrollRestoreRef.current === pendingRestore &&
                    canReleasePendingScrollMemoryRestore(pendingRestore, scrollRef.current, rowCount, canLoadOlder || totalCount > rows.length, rowWindowKey)) {
                    pendingDetachedScrollRestoreRef.current = null;
                }
                suppressVirtualizerAdjustmentDuringRestoreRef.current = false;
            });
        });
        return () => {
            window.cancelAnimationFrame(correctionFrame);
            if (releaseGuardFrame !== null) {
                window.cancelAnimationFrame(releaseGuardFrame);
            }
            suppressVirtualizerAdjustmentDuringRestoreRef.current = false;
        };
    }, [
        canLoadOlder,
        restoreScrollMemory,
        rowCount,
        rowWindowKey,
        scrollMemoryKey,
        totalCount,
        totalSize,
    ]);
    useLayoutEffect(() => {
        const prev = prependAnchorRef.current;
        const nextFirstRowId = rowsRef.current[0]?.rowId ?? null;
        const nextTotalSize = virtualizer.getTotalSize();
        const pendingRestore = pendingDetachedScrollRestoreRef.current;
        const pendingRestoreOwnsAnchor = pendingRestore?.key === scrollMemoryKey;
        const didPrepend = prev.firstRowId !== null && nextFirstRowId !== null && nextFirstRowId < prev.firstRowId;
        let viewportAdjustment: number | null = null;
        if (didPrepend && !pendingRestoreOwnsAnchor && scrollRef.current) {
            const previousVirtualAnchor = pendingPrependVirtualAnchorRef.current;
            const nextAnchorMeasurement = previousVirtualAnchor
                ? virtualizer.measurementsCache.find((measurement) => measurement.key === previousVirtualAnchor.key)
                : undefined;
            if (previousVirtualAnchor && nextAnchorMeasurement) {
                viewportAdjustment = prependVirtualAnchorAdjustment(previousVirtualAnchor, {
                    key: previousVirtualAnchor.key,
                    offsetTop: previousVirtualAnchor.offsetTop,
                    start: nextAnchorMeasurement.start,
                }, scrollRef.current.scrollTop);
            }
        }
        if (didPrepend)
            pendingPrependVirtualAnchorRef.current = null;
        const adjustment = pendingRestoreOwnsAnchor
            ? null
            : (viewportAdjustment ??
                prependScrollAdjustment({
                    prevFirstRowId: prev.firstRowId,
                    nextFirstRowId,
                    prevTotalSize: prev.totalSize,
                    nextTotalSize,
                }));
        if (adjustment !== null && scrollRef.current) {
            const element = scrollRef.current;
            markLayoutScrollGuard();
            element.scrollTop += adjustment;
            lastObservedScrollTopRef.current = element.scrollTop;
            syncTurnNavigatorViewport(element);
            cacheCurrentScrollMemoryState(element);
            notifyScrollObserversAfterCommit(element);
        }
        prependAnchorRef.current = { firstRowId: nextFirstRowId, totalSize: nextTotalSize, };
    });
    useLayoutEffect(() => {
        const element = scrollRef.current;
        markLayoutScrollGuard();
        if (element) {
            const following = reconcileFollowingForContentAnchor({
                following: followingRef.current,
                metrics: {
                    scrollTop: element.scrollTop,
                    viewportHeight: element.clientHeight,
                    contentHeight: element.scrollHeight,
                },
                lastObservedScrollTop: lastObservedScrollTopRef.current,
                userScrollIntent: getActiveUserScrollIntent(),
            });
            commitFollowing(following);
        }
        if (anchorActionAfterContentChange(followingRef.current, isContentWidthChanging()) ===
            "stickToBottom") {
            scrollToBottom();
        }
    }, [
        getActiveUserScrollIntent,
        isContentWidthChanging,
        markLayoutScrollGuard,
        commitFollowing,
        headerSlotHeight,
        pendingGuideKey,
        rowCount,
        rows,
        scrollToBottom,
        totalSize,
    ]);
    useLayoutEffect(() => {
        if (scrollRef.current) {
            syncTurnNavigatorViewport(scrollRef.current);
        }
    }, [pendingGuideKey, rowCount, syncTurnNavigatorViewport, totalSize]);
    useEffect(() => {
        if (rowCount === 0) {
            if (pendingDetachedScrollRestoreRef.current?.key === scrollMemoryKey) {
                return;
            }
            followingRef.current = initialFollowing();
            if (backToBottomVisible) {
                setBackToBottomVisible(false);
            }
        }
    }, [rowCount, backToBottomVisible, scrollMemoryKey]);
    useEffect(() => {
        return () => {
            if (programmaticScrollFrameRef.current !== null) {
                window.cancelAnimationFrame(programmaticScrollFrameRef.current);
                programmaticScrollFrameRef.current = null;
            }
        };
    }, []);
    return (<div ref={timelineRootRef} className="relative flex min-h-0 flex-1 flex-col">
      {selectionActions ? (<ConversationSelectionTooltip rootRef={scrollRef} rows={rows} sourceSessionId={sessionKey} enabled={selectionActions.enabled} sideActionDisabled={selectionActions.sideActionDisabled} onAddToCurrentTask={selectionActions.onAddToCurrentTask} onAskInSideChat={selectionActions.onAskInSideChat}/>) : null}
      <ConversationScrollMemoryScopeCapture scopeKey={scrollMemoryKey} capture={captureScrollMemoryBeforeScopeMutation} commit={commitCapturedScrollMemory}/>
      
      {hideTurnNavigator ? null : (<ConversationTurnNavigator renderUnits={renderUnits} isHydratingDirectory={loadingOlder} scrollOffsetPx={virtualizer.scrollOffset ?? turnNavigatorViewport.scrollOffsetPx} viewportHeightPx={virtualizer.scrollRect?.height ?? turnNavigatorViewport.viewportHeightPx} virtualItems={turnNavigatorVirtualItems} activeQueryRowId={turnNavigatorViewport.activeQueryRowId} onJumpToQuery={scrollToQuery}/>)}
      <div ref={scrollRef} data-testid={TID_V4_TIMELINE} data-v4-timeline-scroll="true" data-v4-timeline-scroll-locked={backgroundScrollLocked ? "true" : "false"} data-markdown-table-layout-root="true" data-row-count={rows.length} data-window-row-count={rows.length} data-render-unit-count={renderUnits.length} data-total-row-count={totalCount} data-following={backToBottomVisible ? "false" : "true"} data-loading-older={loadingOlder ? "true" : "false"} onKeyDownCapture={handleKeyDownCapture} onPointerCancelCapture={handlePointerEndCapture} onPointerDownCapture={handlePointerDownCapture} onPointerUpCapture={handlePointerEndCapture} onScroll={handleScroll} onTouchCancelCapture={handleTouchEndCapture} onTouchEndCapture={handleTouchEndCapture} onTouchMoveCapture={handleTouchMoveCapture} onTouchStartCapture={handleTouchStartCapture} onWheelCapture={handleWheelCapture} className={cn("min-h-0 flex-1 overflow-x-hidden overflow-y-auto [scrollbar-gutter:stable] [--markdown-table-layout-left-inset:16px] [--markdown-table-layout-right-inset:16px] max-md:[--markdown-table-layout-left-inset:8px] max-md:[--markdown-table-layout-right-inset:8px]", backgroundScrollLocked && "!overflow-y-hidden", turnNavigatorQueryRowIds.size >= 2 &&
            "@min-[864px]/conversation:[--markdown-table-layout-left-inset:48px]")}>
        <div className={cn(responsiveCenteredEmptyLayout
            ?
                "flex min-h-full flex-col items-center px-4 before:block before:min-h-[52px] before:w-full before:shrink before:basis-[29dvh] before:content-[''] after:block after:min-h-4 after:w-full after:flex-1 after:content-['']"
            : centeredEmptyLayout
                ? "flex min-h-full flex-col items-center justify-center gap-4 px-4"
                : "flex min-h-full flex-col")} style={{ overflowAnchor: "none" }}>
          {renderUnits.length === 0 && !headerSlot ? (<div className={cn(centeredEmptyLayout
                ? "flex w-full max-w-2xl shrink-0 items-center justify-center"
                : "min-h-0 flex-1", !centeredEmptyLayout && summaryPanelInlineOffsetClassName)}>
              {emptyState}
            </div>) : (<div ref={messageLayerRef} data-v4-timeline-message-layer="true" className="relative w-full flex-1 [mask-repeat:no-repeat] [-webkit-mask-repeat:no-repeat]">
              
              {headerSlot ? (<div ref={headerSlotRef} data-v4-timeline-header-slot="true" data-v4-timeline-content-column="true" className={cn("relative mx-auto w-full shrink-0", contentWidthClassName, summaryPanelInlineOffsetClassName)}>
                  {headerSlot}
                </div>) : null}
              <div ref={virtualHistoryRef} data-v4-timeline-virtual-history="true" data-v4-timeline-content-column="true" className={cn("relative mx-auto w-full shrink-0 transition-[width,max-width,transform] duration-150 ease-out @min-[1280px]/conversation:transition-[transform]", contentWidthClassName, summaryPanelInlineOffsetClassName)} style={{ height: totalSize }}>
                {virtualRows.map((virtualRow) => {
                const unit = virtualizedUnits[virtualRow.index];
                if (!unit)
                    return null;
                return (<div key={`${virtualRow.key}:${rowContext.logEpoch ?? ""}`} ref={virtualizer.measureElement} data-index={virtualRow.index} data-v4-turn-unit="true" data-turn-id={unit.turnId} className="absolute left-0 top-0 w-full" style={{ transform: `translateY(${virtualRow.start - headerSlotHeight}px)` }}>
                      <ConversationTurnGroup unit={unit} apiRetry={null} context={renderRowContext} onFork={onFork} onRetry={onRetry} onFeedbackChange={onFeedbackChange} onEdit={onEdit} shareSelection={shareSelection}/>
                    </div>);
            })}
              </div>
              {liveUnit !== null && liveUnitIndex !== null ? (<div key={`${liveUnit.key}:${rowContext.logEpoch ?? ""}`} ref={liveTailRef} data-index={liveUnitIndex} data-v4-running-live-tail="true" data-v4-turn-unit="true" data-turn-id={liveUnit.turnId} data-v4-timeline-content-column="true" className={cn("relative mx-auto w-full shrink-0 transition-[width,max-width,transform] duration-150 ease-out @min-[1280px]/conversation:transition-[transform]", contentWidthClassName, summaryPanelInlineOffsetClassName)}>
                  <ConversationTurnGroup unit={liveUnit} apiRetry={apiRetry} context={renderRowContext} onFork={onFork} onRetry={onRetry} onFeedbackChange={onFeedbackChange} onEdit={onEdit} shareSelection={shareSelection}/>
                </div>) : null}
              {pendingGuides.length > 0 ? (<div data-v4-timeline-content-column="true" className={cn("relative mx-auto w-full shrink-0", contentWidthClassName, summaryPanelInlineOffsetClassName)}>
                  <ConversationPendingGuideList context={rowContext} items={pendingGuides} turnId={liveUnit?.turnId ??
                    rows.at(-1)?.productTurnId ??
                    rows.at(-1)?.turnId ??
                    "pending-guide"}/>
                </div>) : null}
            </div>)}
          {bottomDock ? (<div ref={composerDockRef} data-v4-composer-dock="true" className={cn("pointer-events-none z-20 flex w-full justify-center", responsiveCenteredEmptyLayout
                ? "mt-3 shrink-0"
                : centeredEmptyLayout
                    ? "shrink-0"
                    : "sticky bottom-0")}>
              <div data-v4-composer-dock-content="true" className={cn("pointer-events-auto relative z-10 w-full shrink-0 transition-[width,max-width,transform] duration-150 ease-out @min-[1280px]/conversation:transition-[transform]", contentWidthClassName, !centeredEmptyLayout && "px-4 pb-4", !centeredEmptyLayout && summaryPanelInlineOffsetClassName)}>
                <div data-v4-back-to-bottom-anchor="composer-dock" className="relative">
                  {backToBottomVisible ? (<ConversationBackToBottomButton className="pointer-events-auto absolute bottom-full left-1/2 z-30 mb-2 -translate-x-1/2 shadow-sm" label={intl.formatMessage({ id: "chat.scrollToBottom" })} onClick={handleBackToBottom}/>) : null}
                  {bottomDock}
                </div>
              </div>
            </div>) : null}
        </div>
      </div>
      {backToBottomVisible && !bottomDock ? (<ConversationBackToBottomButton className="absolute bottom-3 left-1/2 -translate-x-1/2 shadow-sm" label={intl.formatMessage({ id: "chat.scrollToBottom" })} onClick={handleBackToBottom}/>) : null}
    </div>);
}
export const ConversationTimeline = memo(ConversationTimelineImpl);
