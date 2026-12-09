import type { MessageWithParts } from "@lcode/contracts";
import type { EventId, SessionEvent, SessionId, TraceId, TurnId } from "@lcode/contracts";
import { SessionEventType } from "@lcode/contracts";
import { getConversationModelOnlyTurnTriggerSource } from "@lcode/shared";
import { HYDRATION_TRACE_ID } from "./projection-state.js";
import { type SynthesizeOptions, type GoalVerificationFact, type HydratedTurnCompletion } from "./transcript-hydration-types.js";
import { indexDurableCompactParts } from "./transcript-hydration-compact.js";
import { mergeGoalVerificationEntryFacts, pushGoalVerificationFact } from "./transcript-hydration-goal.js";
import { createHydrationModelSelector, modelChangeToModelOf, turnModelSelectionOfUserMessage, assistantModelSelectionOf } from "./transcript-hydration-model.js";
import { finishHydratedTurn, collectTurnOutput } from "./transcript-hydration-turn-output.js";
import { isProviderContextOnlyAssistant, isLegacyCompactMaintenanceInput, isForkTimelineMessage, forkContextOfMessage, isRealUserTurnStarter } from "./transcript-hydration-message-policy.js";
import { workflowLaunchOfMessage, backgroundResultOriginMetaOfMessage, attachmentMetasOfMessage, inputIntentOfMessage, executionKindOfMessage, epilogueStartOfMessage } from "./transcript-hydration-input.js";
import { textOfMessage, messageCreatedAtMs } from "./transcript-hydration-values.js";
import { assistantMessageHasSynthesizableContent } from "./transcript-hydration-assistant.js";
export function synthesizeEventsFromMessages(messages: readonly MessageWithParts[], options: SynthesizeOptions): SessionEvent[] {
    const sessionId = options.sessionId as SessionId;
    const traceId = HYDRATION_TRACE_ID as TraceId;
    let seq = 0;
    const baseMs = options.baseTimestampMs ?? messages[0]?.info.time.created ?? 0;
    const events: SessionEvent[] = [];
    const push = (type: SessionEventType, payload: unknown, turnId?: string, sourceTimestampMs?: number): void => {
        seq += 1;
        events.push({
            id: `hydrate-${seq}` as EventId,
            sessionId,
            turnId: turnId as TurnId | undefined,
            type,
            timestamp: new Date(sourceTimestampMs ?? baseMs + seq),
            traceId,
            sequenceNumber: seq,
            payload,
        });
    };
    const contextWindow = options.contextWindow;
    push(SessionEventType.SessionCreated, { mode: "default", contextWindow, });
    let turnNumber = 0;
    let index = 0;
    const emittedCompactOperations = new Set<string>();
    const durableCompactPartsByOperation = indexDurableCompactParts(messages);
    const emittedGoalVerifications = new Set<string>();
    let lastTurnId: string | undefined;
    const entryFacts = mergeGoalVerificationEntryFacts(options.goalVerificationEntries ?? []);
    const goalVerificationsByAnchor = new Map<string, GoalVerificationFact[]>();
    for (const fact of entryFacts) {
        if (!fact.anchorAssistantMessageId)
            continue;
        const list = goalVerificationsByAnchor.get(fact.anchorAssistantMessageId) ?? [];
        list.push(fact);
        goalVerificationsByAnchor.set(fact.anchorAssistantMessageId, list);
    }
    const { selectAcceptedTurnModel, recordTimelineModel } = createHydrationModelSelector(push);
    const finishTurn = (input: HydratedTurnCompletion): void => finishHydratedTurn(input, push, contextWindow);
    while (index < messages.length) {
        const message = messages[index]!;
        if (isProviderContextOnlyAssistant(message)) {
            index += 1;
            continue;
        }
        if (isLegacyCompactMaintenanceInput(message, messages[index + 1])) {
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
                });
            }
            index += 1;
            continue;
        }
        const timelineModel = modelChangeToModelOf(message);
        if (timelineModel) {
            recordTimelineModel(timelineModel);
            index += 1;
            continue;
        }
        const workflowLaunch = workflowLaunchOfMessage(message);
        if (workflowLaunch) {
            turnNumber += 1;
            const turnId = `hydrate-turn-${turnNumber}`;
            lastTurnId = turnId;
            const launchText = textOfMessage(message.parts);
            const turnStartedAtMs = messageCreatedAtMs(message) ?? baseMs + seq;
            selectAcceptedTurnModel(turnModelSelectionOfUserMessage(message));
            push(SessionEventType.TurnStarted, {
                turnNumber,
                input: launchText,
                messageId: String(message.info.id),
                executionKind: "controlOnly",
                inputSource: "workflow_launch",
                workflowLaunch,
            }, turnId, turnStartedAtMs);
            index += 1;
            const collected = collectTurnOutput({
                messages,
                startIndex: index,
                turnId,
                turnStartedAtMs,
                emittedCompactOperations,
                durableCompactPartsByOperation,
                emittedGoalVerifications,
                goalVerificationsByAnchor,
                onModelChange: recordTimelineModel,
                push,
            });
            index = collected.nextIndex;
            finishTurn({
                failure: collected.failure,
                turnId,
                resultType: collected.resultType,
                toolCallCount: collected.toolCallCount,
                historyRoundCount: collected.historyRoundCount,
                turnStartedAtMs,
                turnEndedAtMs: collected.turnEndedAtMs,
            });
            continue;
        }
        if (!isRealUserTurnStarter(message)) {
            const wakeSource = getConversationModelOnlyTurnTriggerSource(message);
            if (wakeSource) {
                turnNumber += 1;
                const turnId = `hydrate-turn-${turnNumber}`;
                lastTurnId = turnId;
                const turnStartedAtMs = messageCreatedAtMs(message) ?? baseMs + seq;
                selectAcceptedTurnModel(turnModelSelectionOfUserMessage(message));
                push(SessionEventType.TurnStarted, {
                    turnNumber,
                    input: wakeSource === "background_task" ? textOfMessage(message.parts) : "",
                    inputVisibility: "model-only",
                    inputSource: wakeSource,
                    ...(wakeSource === "background_task"
                        ? { originMeta: backgroundResultOriginMetaOfMessage(message) }
                        : {}),
                    messageId: String(message.info.id),
                }, turnId, turnStartedAtMs);
                index += 1;
                const collected = collectTurnOutput({
                    messages,
                    startIndex: index,
                    turnId,
                    turnStartedAtMs,
                    emittedCompactOperations,
                    durableCompactPartsByOperation,
                    emittedGoalVerifications,
                    goalVerificationsByAnchor,
                    onModelChange: recordTimelineModel,
                    push,
                });
                index = collected.nextIndex;
                finishTurn({
                    failure: collected.failure,
                    fileChanges: options.fileChangeSummariesByMessageId?.get(String(message.info.id)),
                    turnId,
                    resultType: collected.resultType,
                    toolCallCount: collected.toolCallCount,
                    historyRoundCount: collected.historyRoundCount,
                    turnStartedAtMs,
                    turnEndedAtMs: collected.turnEndedAtMs,
                });
                continue;
            }
            if (message.info.role !== "assistant" || !assistantMessageHasSynthesizableContent(message)) {
                index += 1;
                continue;
            }
            turnNumber += 1;
            const turnId = `hydrate-turn-${turnNumber}`;
            lastTurnId = turnId;
            const turnStartedAtMs = messageCreatedAtMs(message) ?? baseMs + seq;
            selectAcceptedTurnModel(assistantModelSelectionOf(message));
            push(SessionEventType.TurnStarted, { turnNumber, input: "", inputVisibility: "model-only" }, turnId, turnStartedAtMs);
            const collected = collectTurnOutput({
                messages,
                startIndex: index,
                turnId,
                turnStartedAtMs,
                emittedCompactOperations,
                durableCompactPartsByOperation,
                emittedGoalVerifications,
                goalVerificationsByAnchor,
                onModelChange: recordTimelineModel,
                push,
            });
            index = collected.nextIndex;
            finishTurn({
                failure: collected.failure,
                turnId,
                resultType: collected.resultType,
                toolCallCount: collected.toolCallCount,
                historyRoundCount: collected.historyRoundCount,
                turnStartedAtMs,
                turnEndedAtMs: collected.turnEndedAtMs,
            });
            continue;
        }
        turnNumber += 1;
        const turnId = `hydrate-turn-${turnNumber}`;
        lastTurnId = turnId;
        const userText = textOfMessage(message.parts);
        const attachments = attachmentMetasOfMessage(message.parts);
        const intent = inputIntentOfMessage(message);
        const executionKind = executionKindOfMessage(message);
        const epilogueStart = epilogueStartOfMessage(message);
        const turnStartedAtMs = messageCreatedAtMs(message) ?? baseMs + seq;
        selectAcceptedTurnModel(turnModelSelectionOfUserMessage(message));
        push(SessionEventType.TurnStarted, {
            turnNumber,
            input: userText,
            ...(epilogueStart === undefined ? {} : { epilogueStart }),
            messageId: String(message.info.id),
            ...(executionKind ? { executionKind } : {}),
            ...(message.info.anchor?.sourceCommandId
                ? { inputId: message.info.anchor.sourceCommandId }
                : {}),
            ...(intent ? { intent } : {}),
            ...(attachments.length > 0 ? { attachments } : {}),
        }, turnId, turnStartedAtMs);
        index += 1;
        const collected = collectTurnOutput({
            messages,
            startIndex: index,
            turnId,
            turnStartedAtMs,
            emittedCompactOperations,
            durableCompactPartsByOperation,
            emittedGoalVerifications,
            goalVerificationsByAnchor,
            onModelChange: recordTimelineModel,
            push,
        });
        index = collected.nextIndex;
        finishTurn({
            failure: collected.failure,
            fileChanges: options.fileChangeSummariesByMessageId?.get(String(message.info.id)),
            turnId,
            resultType: collected.resultType,
            toolCallCount: collected.toolCallCount,
            historyRoundCount: collected.historyRoundCount,
            turnStartedAtMs,
            turnEndedAtMs: collected.turnEndedAtMs,
        });
    }
    for (const fact of entryFacts) {
        pushGoalVerificationFact(fact, emittedGoalVerifications, push, lastTurnId);
    }
    return events;
}
export { type HydratedGoalVerificationEntry } from "./transcript-hydration-types.js";
export { goalVerificationEntriesFromSessionEntries } from "./transcript-hydration-goal.js";
