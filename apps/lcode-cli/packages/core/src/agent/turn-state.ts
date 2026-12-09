import type { ModelMessageContent, PendingTurnInput, SessionId, ToolCallId, TraceId, TurnId } from "@lcode/contracts";
import type { ModelToolCall as ToolCall } from "@lcode/contracts";
export type { ModelToolCall as ToolCall } from "@lcode/contracts";
export const TurnPhase = {
    Idle: "idle",
    ProcessingInput: "processing_input",
    AwaitingModelResponse: "awaiting_model_response",
    Streaming: "streaming",
    SchedulingTools: "scheduling_tools",
    ExecutingTools: "executing_tools",
    AggregatingResults: "aggregating_results",
    AwaitingPermission: "awaiting_permission",
    Completing: "completing",
    Error: "error",
} as const;
export type TurnPhase = (typeof TurnPhase)[keyof typeof TurnPhase];
export interface TurnState {
    id: TurnId;
    sessionId: SessionId;
    turnNumber: number;
    phase: TurnPhase;
    traceId: TraceId;
    input: string;
    attachments?: TurnAttachment[];
    modelRequest?: ModelRequestState;
    streamingContent: string;
    finalResponse?: string;
    toolCalls: ToolCallState[];
    toolResults: ToolResultState[];
    scheduledTools: ToolScheduleState;
    pendingInputs: PendingTurnInput[];
    acceptsPendingInput: boolean;
    pendingPermissions: PermissionRequestState[];
    resolvedPermissions: PermissionResultState[];
    resultType: TurnResultType;
    error?: TurnErrorState;
    startedAt: Date;
    completedAt?: Date;
}
export interface ModelRequestState {
    model: string;
    messages: ModelMessage[];
    temperature?: number;
    maxTokens?: number;
    stopReason?: string;
    usage?: TokenUsageState;
}
export interface ModelMessage {
    role: "system" | "user" | "assistant" | "tool";
    content: ModelMessageContent;
    toolCalls?: ToolCall[];
    toolCallId?: string;
}
export interface TokenUsageState { inputTokens: number; outputTokens: number; totalTokens: number; }
export interface ToolCallState {
    id: ToolCallId;
    name: string;
    input: unknown;
    status: ToolCallStateStatus;
    scheduledAt?: Date;
    startedAt?: Date;
    completedAt?: Date;
    result?: ToolResultState;
}
export type ToolCallStateStatus = "scheduled" | "waiting_permission" | "permission_denied" | "running" | "completed" | "failed";
export interface ToolResultState { success: boolean; content: ModelMessageContent; error?: TurnErrorState; }
export interface ToolScheduleState { items: ToolScheduleItem[]; parallelGroups: ToolCallId[][]; executionOrder: ToolCallId[]; }
export interface ToolScheduleItem { toolCallId: ToolCallId; dependencies: ToolCallId[]; canRunParallel: boolean; }
export interface PermissionRequestState { toolCallId: ToolCallId; toolName: string; riskLevel: string; requestedAt: Date; }
export interface PermissionResultState {
    toolCallId: ToolCallId;
    decision: PermissionDecision;
    reason?: string;
    modifiedInput?: unknown;
    resolvedAt: Date;
}
export type PermissionDecision = "allow" | "deny" | "escalate" | "modify";
export type TurnResultType = "success" | "cancelled" | "error_max_turns" | "error_max_budget" | "error_during_execution" | "error_max_tool_calls";
export interface TurnErrorState { type: string; message: string; recoverable: boolean; }
export interface TurnAttachment {
    type: "file" | "image" | "video" | "pdf" | "url";
    path?: string;
    content?: string;
    sourceKind?: "clipboard-text";
    filename?: string;
    mimeType?: string;
    sizeBytes?: number;
}
export function createTurnState(id: TurnId, sessionId: SessionId, turnNumber: number, traceId: TraceId, input: string, attachments?: TurnAttachment[]): TurnState {
    return {
        id,
        sessionId,
        turnNumber,
        phase: TurnPhase.Idle,
        traceId,
        input,
        attachments,
        streamingContent: "",
        toolCalls: [],
        toolResults: [],
        scheduledTools: { items: [], parallelGroups: [], executionOrder: [], },
        pendingInputs: [],
        acceptsPendingInput: true,
        pendingPermissions: [],
        resolvedPermissions: [],
        resultType: "success",
        startedAt: new Date(),
    };
}
export function isTerminalPhase(phase: TurnPhase): boolean {
    return phase === TurnPhase.Completing || phase === TurnPhase.Error;
}
export function isWaitingPhase(phase: TurnPhase): boolean {
    return (phase === TurnPhase.AwaitingModelResponse ||
        phase === TurnPhase.AwaitingPermission ||
        phase === TurnPhase.ExecutingTools);
}
export function canTransitionTo(current: TurnPhase, next: TurnPhase): boolean {
    const validTransitions: Record<TurnPhase, TurnPhase[]> = {
        [TurnPhase.Idle]: [TurnPhase.ProcessingInput],
        [TurnPhase.ProcessingInput]: [TurnPhase.AwaitingModelResponse, TurnPhase.Completing],
        [TurnPhase.AwaitingModelResponse]: [TurnPhase.Streaming, TurnPhase.Completing, TurnPhase.Error],
        [TurnPhase.Streaming]: [ TurnPhase.SchedulingTools, TurnPhase.AggregatingResults, TurnPhase.Completing, TurnPhase.Error, ],
        [TurnPhase.SchedulingTools]: [ TurnPhase.ExecutingTools, TurnPhase.AwaitingPermission, TurnPhase.Error, ],
        [TurnPhase.ExecutingTools]: [ TurnPhase.AggregatingResults, TurnPhase.AwaitingPermission, TurnPhase.Error, ],
        [TurnPhase.AggregatingResults]: [ TurnPhase.AwaitingModelResponse, TurnPhase.SchedulingTools, TurnPhase.Completing, TurnPhase.Error, ],
        [TurnPhase.AwaitingPermission]: [TurnPhase.ExecutingTools, TurnPhase.Error],
        [TurnPhase.Completing]: [TurnPhase.Idle],
        [TurnPhase.Error]: [TurnPhase.Idle],
    };
    return validTransitions[current]?.includes(next) ?? false;
}
