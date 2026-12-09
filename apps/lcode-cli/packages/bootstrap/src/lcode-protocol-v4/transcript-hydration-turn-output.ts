import type { MessagePart, MessageWithParts } from "@lcode/contracts";
import { SessionEventType } from "@lcode/contracts";
import { type GoalVerificationFact, type HydratedTimelineModel, type PushEvent, type TurnOutputCollection, type TurnResultForHydration, type HydratedTurnCompletion } from "./transcript-hydration-types.js";
import { isTurnBoundaryStarter, isProviderContextOnlyAssistant, isForkTimelineMessage, forkContextOfMessage } from "./transcript-hydration-message-policy.js";
import { steerDeliveryOfMessage, inputIntentOfMessage } from "./transcript-hydration-input.js";
import { textOfMessage, messageCreatedAtMs, messageEndAtMs, normalizeTurnResult } from "./transcript-hydration-values.js";
import { isPersistedStreamRecoveryDiscard, isPersistedAssistantCancellation, assistantErrorData, persistedErrorAttribution } from "./transcript-hydration-errors.js";
import { modelChangeToModelOf } from "./transcript-hydration-model.js";
import { synthesizeAssistantParts } from "./transcript-hydration-assistant.js";
import { pushGoalVerificationFact } from "./transcript-hydration-goal.js";
export function collectTurnOutput(options: {
    messages: readonly MessageWithParts[];
    startIndex: number;
    turnId: string;
    turnStartedAtMs: number;
    emittedCompactOperations: Set<string>;
    durableCompactPartsByOperation: ReadonlyMap<string, Extract<MessagePart, { type: "compaction"; }>>;
    emittedGoalVerifications: Set<string>;
    goalVerificationsByAnchor: ReadonlyMap<string, GoalVerificationFact[]>;
    onModelChange: (selection: HydratedTimelineModel) => void;
    push: PushEvent;
}): TurnOutputCollection {
    const { messages, turnId, push } = options;
    let index = options.startIndex;
    let resultType: TurnResultForHydration = "success";
    let failure: TurnOutputCollection["failure"];
    let awaitingStreamRecovery = false;
    let toolCallCount = 0;
    let historyRoundCount = 0;
    let turnEndedAtMs = options.turnStartedAtMs;
    while (index < messages.length && !isTurnBoundaryStarter(messages[index]!)) {
        const message = messages[index]!;
        if (isProviderContextOnlyAssistant(message)) {
            index += 1;
            continue;
        }
        if (isForkTimelineMessage(message)) {
            const forkContext = forkContextOfMessage(message);
            if (forkContext) {
                push(SessionEventType.SessionForked, {
                    forkPoint: 0,
                    originalSessionId: forkContext.parentSessionId,
                    restoredFileCount: forkContext.restoredFileCount,
                    targetCheckpointId: forkContext.targetCheckpointId,
                    targetMessageId: forkContext.targetMessageId,
                }, turnId);
            }
            index += 1;
            continue;
        }
        if (message.info.role === "user" && steerDeliveryOfMessage(message) === "guide") {
            const intent = inputIntentOfMessage(message);
            const pendingInputId = intent?.queueItemId ?? `hydrate-steer-${String(message.info.id)}`;
            push(SessionEventType.TurnSteerDrained, {
                pendingInputIds: [pendingInputId],
                injectedMessageIds: [String(message.info.id)],
                drainedInputs: [
                    {
                        pendingInputId,
                        messageId: String(message.info.id),
                        text: textOfMessage(message.parts),
                        delivery: "guide",
                        ...(intent ? { intent } : {}),
                    },
                ],
                targetTurnId: turnId,
            }, turnId, messageCreatedAtMs(message));
            index += 1;
            continue;
        }
        if (message.info.role !== "assistant") {
            index += 1;
            continue;
        }
        awaitingStreamRecovery =
            message.info.error !== undefined && isPersistedStreamRecoveryDiscard(message.info.error);
        if (message.info.error &&
            !isPersistedAssistantCancellation(message.info.error) &&
            !awaitingStreamRecovery) {
            const data = assistantErrorData(message.info.error);
            const attribution = persistedErrorAttribution(data);
            failure = {
                type: message.info.error.name,
                message: (typeof data?.message === "string" && data.message) || message.info.error.name,
                ...(attribution ? { attribution } : {}),
                ...(typeof data?.retryable === "boolean" ? { retryable: data.retryable } : {}),
                ...(message.info.error.data !== undefined ? { data: message.info.error.data } : {}),
            };
        }
        const timelineModel = modelChangeToModelOf(message);
        if (timelineModel) {
            options.onModelChange(timelineModel);
            index += 1;
            continue;
        }
        historyRoundCount = message.info.anchor?.historyRoundCount ?? historyRoundCount + 1;
        const messageEnd = messageEndAtMs(message);
        if (messageEnd !== undefined) {
            turnEndedAtMs = Math.max(turnEndedAtMs, messageEnd);
        }
        const synthesized = synthesizeAssistantParts(message, options.emittedCompactOperations, options.durableCompactPartsByOperation, options.emittedGoalVerifications, push, turnId);
        resultType = normalizeTurnResult(resultType, synthesized.resultType);
        toolCallCount += synthesized.toolCallCount;
        if (message.info.role === "assistant" &&
            message.info.finish?.trim().toLowerCase() === "length" &&
            synthesized.toolCallCount === 0) {
            push(SessionEventType.ModelComplete, {
                content: "",
                stopReason: "length",
                querySource: "main_turn",
                toolCallCount: 0,
                usage: {
                    inputTokens: 0,
                    outputTokens: 0,
                    cacheReadTokens: 0,
                    cacheWriteTokens: 0,
                },
            }, turnId, messageEnd);
        }
        const anchored = options.goalVerificationsByAnchor.get(String(message.info.id));
        if (anchored) {
            for (const fact of anchored) {
                pushGoalVerificationFact(fact, options.emittedGoalVerifications, push, turnId);
            }
        }
        index += 1;
    }
    if (awaitingStreamRecovery) {
        resultType = normalizeTurnResult(resultType, "cancelled");
    }
    return {
        ...(failure ? { failure } : {}),
        nextIndex: index,
        resultType,
        toolCallCount,
        historyRoundCount,
        turnEndedAtMs,
    };
}
export function finishHydratedTurn(input: HydratedTurnCompletion, push: PushEvent, contextWindow: number | undefined): void {
    if (input.failure) {
        push(SessionEventType.TurnError, { error: input.failure, turnPhase: "model" }, input.turnId, input.turnEndedAtMs);
        return;
    }
    push(SessionEventType.ModelComplete, {
        content: "",
        stopReason: "end_turn",
        querySource: "main_turn",
        contextWindow,
        usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, },
        ...(input.fileChanges ? { fileChanges: input.fileChanges } : {}),
    }, input.turnId, input.turnEndedAtMs);
    push(SessionEventType.TurnComplete, {
        response: "",
        tokenCount: 0,
        toolCallCount: input.toolCallCount,
        historyRoundCount: input.historyRoundCount,
        duration: Math.max(0, input.turnEndedAtMs - input.turnStartedAtMs),
        resultType: input.resultType,
    }, input.turnId, input.turnEndedAtMs);
}
