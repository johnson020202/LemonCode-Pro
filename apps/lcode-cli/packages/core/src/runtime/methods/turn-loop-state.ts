import type { CompactPhase, CompactReason, MessageId, ModelStreamRecoveryStatus, Model, OutputStylePromptConfig, SessionEvent, TraceContext, TraceId, TurnId } from "../deps.js";
import type { ActiveTurnSteeringState } from "../types.js";
import type { ModelRequestDependencies, SubagentRunOptions } from "@lcode/contracts";
import type { DrainedPendingInputDiagnostics } from "../types.js";
import type { TurnMachineImpl } from "../deps.js";
import type { RuntimeMessageEntry } from "../../agent/message-history.js";
export type PendingStreamRecoveryRequest = ModelStreamRecoveryStatus;
export const RAPID_REFILL_TOOL_TURN_THRESHOLD = 3;
export const MAX_CONSECUTIVE_RAPID_REFILLS = 3;
export const AUTOMATION_MUTATION_TOOL_NAMES = ["CronCreate", "CronUpdate", "CronDelete"] as const;
const AUTOMATION_QUERY_ID_PREFIX = "automation-";
export const OFF_PEAK_MUTATION_TOOL_NAMES = ["OffPeakCreate", "SendMessage", "Workflow"] as const;
const OFF_PEAK_QUERY_ID_PREFIX = "offpeak-";
export interface CompactLoopTracking { consecutiveRapidRefills: number; toolTurnsSinceCompact: number; }
export interface RapidRefillDecision { consecutiveRapidRefills: number; shouldBlock: boolean; toolTurnsSinceCompact: number; }
export type CompactAttemptOutcome = "skipped" | "compacted" | "failed";
export type AutoCompactOutcome = CompactAttemptOutcome | "rapid_refill_blocked";
export interface AutoCompactLoopContext {
    compactReason: CompactReason;
    modelStepIndex: number;
    phase: CompactPhase;
    rapidRefill: RapidRefillDecision;
    model: Model;
    turnRequestState: TurnRequestState;
}
export interface ReactiveCompactLoopContext {
    activeEntries?: readonly RuntimeMessageEntry[];
    modelStepIndex: number;
    model: Model;
    rapidRefillCount: number;
    turnRequestState: TurnRequestState;
}
export interface TurnRequestState { entries: readonly RuntimeMessageEntry[]; outputTokenContinuationCount: number; }
export interface RegularTurnLoopState {
    activeTurn?: ActiveTurnSteeringState;
    automationId?: string;
    offPeakTaskId?: string;
    automationCreateLimitReached?: boolean;
    anomalyWarningsInjected: number;
    backgroundSubagentResultConsumed: boolean;
    workflowResultConsumed: boolean;
    compactTracking?: CompactLoopTracking;
    currentUserMessageId: MessageId;
    drainedSteerForNextRequest?: DrainedPendingInputDiagnostics;
    events: SessionEvent[];
    executionFailoverVisitedModels: Set<string>;
    executionFailoverTransitionCount: number;
    executionFailoverAutomaticTransitionCount?: number;
    executionFailoverUnsafePolicies: Set<string>;
    input: string;
    memoryRecallAttempted: boolean;
    sessionHistoryRecallAttempted: boolean;
    turnRecallQuery?: string;
    modelResponse: string;
    model: Model;
    modelRequestDependencies?: ModelRequestDependencies;
    pendingModelRetryContinuation?: { consumedRetryAttempts: number; requestIdentity: string; selectionIdentity: string; };
    modelSelectionScope?: "execution";
    subagentModelOverride?: SubagentRunOptions["modelOverride"];
    modelStepCount: number;
    historyRoundCount: number;
    reactiveCompactAttemptedInCurrentModelStep: boolean;
    repeatedToolCallSignature?: string;
    repeatedToolCallStreakCount: number;
    pendingStreamRecoveryRequest?: PendingStreamRecoveryRequest;
    stopHookContinuationCount: number;
    stableProductStartMessageId?: MessageId;
    stableBoundaryAssistantMessageId?: MessageId;
    streamRecoveryRetryCount: number;
    tokenCount: number;
    toolCallCount: number;
    turnRequestState: TurnRequestState;
    toolDisallowlist?: readonly string[];
    traceId: TraceId;
    turnAbortSignal: AbortSignal;
    turnId: TurnId;
    turnMachine: TurnMachineImpl;
    turnOutputStyle?: OutputStylePromptConfig;
    turnTraceContext: TraceContext;
    userMessageId: MessageId;
}
export function resolveTurnRecallQuery(displayInput: string, options?: { automationId?: string; inputSource?: string; inputVisibility?: string; offPeakTaskId?: string; skipInputRecord?: boolean; }): string | undefined {
    if (options?.inputVisibility === "model-only" ||
        options?.skipInputRecord === true ||
        options?.inputSource !== undefined ||
        options?.automationId !== undefined ||
        options?.offPeakTaskId !== undefined) {
        return undefined;
    }
    const query = displayInput.trim();
    return query.length > 0 ? query : undefined;
}
export function filterTurnRecallOverlayEntries(entries: readonly RuntimeMessageEntry[]): readonly RuntimeMessageEntry[] {
    const containsRecall = entries.some(isTurnRecallOverlayEntry);
    return containsRecall ? entries.filter((entry) => !isTurnRecallOverlayEntry(entry)) : entries;
}
export async function withTurnRecallOverlaysDetached<TResult>(state: TurnRequestState, operation: () => Promise<TResult>): Promise<TResult> {
    const overlayEntries = state.entries.filter(isTurnRecallOverlayEntry);
    if (overlayEntries.length === 0)
        return await operation();
    state.entries = filterTurnRecallOverlayEntries(state.entries);
    try {
        return await operation();
    }
    finally {
        state.entries = [...filterTurnRecallOverlayEntries(state.entries), ...overlayEntries];
    }
}
function isTurnRecallOverlayEntry(entry: RuntimeMessageEntry): boolean {
    return (entry.kind === "attachment" &&
        (entry.metadata.source === "memory_recall" || entry.metadata.source === "session_recall"));
}
export function isAutomationMutationRestrictedTurn(state: RegularTurnLoopState): boolean {
    if (state.automationId?.trim())
        return true;
    if (state.turnTraceContext.queryId?.trim().startsWith(AUTOMATION_QUERY_ID_PREFIX))
        return true;
    const disallowedTools = new Set(state.toolDisallowlist ?? []);
    return AUTOMATION_MUTATION_TOOL_NAMES.every((toolName) => disallowedTools.has(toolName));
}
export function isOffPeakCreateRestrictedTurn(state: RegularTurnLoopState): boolean {
    if (state.offPeakTaskId?.trim())
        return true;
    if (state.turnTraceContext.queryId?.trim().startsWith(OFF_PEAK_QUERY_ID_PREFIX))
        return true;
    const disallowedTools = new Set(state.toolDisallowlist ?? []);
    return disallowedTools.has(OFF_PEAK_MUTATION_TOOL_NAMES[0]);
}
export function evaluateRapidRefill(tracking: CompactLoopTracking | undefined): RapidRefillDecision {
    const toolTurnsSinceCompact = tracking?.toolTurnsSinceCompact ?? 0;
    const consecutiveRapidRefills = tracking && toolTurnsSinceCompact < RAPID_REFILL_TOOL_TURN_THRESHOLD
        ? tracking.consecutiveRapidRefills + 1
        : 0;
    return { consecutiveRapidRefills, shouldBlock: consecutiveRapidRefills >= MAX_CONSECUTIVE_RAPID_REFILLS, toolTurnsSinceCompact, };
}
export function recordCompactSuccess(state: RegularTurnLoopState, decision: RapidRefillDecision): void {
    state.compactTracking = { consecutiveRapidRefills: decision.consecutiveRapidRefills, toolTurnsSinceCompact: 0, };
}
export function recordCompletedToolBatch(state: RegularTurnLoopState): void {
    state.reactiveCompactAttemptedInCurrentModelStep = false;
    if (state.compactTracking) {
        state.compactTracking.toolTurnsSinceCompact += 1;
    }
}
export function recordModelHistoryRound(state: RegularTurnLoopState): void {
    state.historyRoundCount += 1;
}
export function recordCompactHistoryRound(state: RegularTurnLoopState): void {
    state.historyRoundCount += 1;
}
