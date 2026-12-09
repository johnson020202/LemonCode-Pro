import type { ModelSelection, TurnFileChangeSummary } from "@lcode/contracts";
import { SessionEventType } from "@lcode/contracts";
import { type ErrorAttribution } from "@lcode/shared/lcode-protocol-v4";
export type PushEvent = (type: SessionEventType, payload: unknown, turnId?: string, sourceTimestampMs?: number) => void;
export type TurnResultForHydration = "success" | "cancelled" | "error_during_execution";
export interface AssistantSynthesisState { toolCallCount: number; resultType: TurnResultForHydration; }
export interface SynthesizeOptions {
    sessionId: string;
    contextWindow?: number;
    baseTimestampMs?: number;
    goalVerificationEntries?: readonly HydratedGoalVerificationEntry[];
    fileChangeSummariesByMessageId?: ReadonlyMap<string, TurnFileChangeSummary>;
}
export interface GoalVerificationFact {
    key: string;
    targetId: string;
    verificationId: string;
    goalIteration?: number;
    anchorAssistantMessageId?: string;
    anchorTurnId?: string;
    status?: string;
    verification?: unknown;
}
export interface HydratedGoalVerificationEntry {
    payload: {
        targetId: string;
        status?: string;
        verificationId: string;
        verification?: unknown;
        goalIteration?: number;
        anchorAssistantMessageId?: string;
        anchorTurnId?: string;
    };
    sequenceNumber?: number;
    timeCreated: number;
}
export interface HydratedTimelineModel { modelSelection: ModelSelection; previousModelSelection?: ModelSelection | null; }
export interface TurnOutputCollection {
    failure?: { type: string; message: string; attribution?: ErrorAttribution; retryable?: boolean; data?: unknown; };
    nextIndex: number;
    resultType: TurnResultForHydration;
    toolCallCount: number;
    historyRoundCount: number;
    turnEndedAtMs: number;
}
export interface HydratedTurnCompletion {
    failure?: TurnOutputCollection["failure"];
    fileChanges?: TurnFileChangeSummary;
    turnId: string;
    resultType: TurnResultForHydration;
    toolCallCount: number;
    historyRoundCount: number;
    turnStartedAtMs: number;
    turnEndedAtMs: number;
}
