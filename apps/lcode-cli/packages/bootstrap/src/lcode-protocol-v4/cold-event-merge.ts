import { SessionEventType, type MessageWithParts, type SessionEvent, type SessionGoal, type TurnFileChangeSummary, type TurnId } from "@lcode/contracts";
import { synthesizeEventsFromMessages, type HydratedGoalVerificationEntry } from "./transcript-hydration.js";
import { type ColdEventMergeDiagnostic, recordDiagnostic, stringField, HOOK_LIFECYCLE_EVENT_TYPES, MEMORY_ONLY_EVENT_TYPES, TRANSCRIPT_DERIVED_EVENT_TYPES, resequence } from "./cold-event-classification.js";
import { memoryAuthorityTurnIds, queueStateEventIndexes, resumedSubagentLifecycleEventIndexes, setupModelEventIndexes } from "./cold-memory-authority.js";
import { durableBoundaryKeys, durableBoundaryKeyForEvent, boundaryAnchorMessageId, insertAtDurableTurnBoundaries } from "./cold-event-boundaries.js";
import { durableTurnByMessageId, durableTurnByRuntimeAnchor, hookInvocationTurnIds, durableHookTurnByInvocationId } from "./cold-event-turn-identity.js";
export interface ColdEventMergeResult { diagnostics: ColdEventMergeDiagnostic[]; events: SessionEvent[]; usedDurableTranscript: boolean; }
interface MergeInput {
    contextWindow?: number;
    fileChangeSummariesByMessageId?: ReadonlyMap<string, TurnFileChangeSummary>;
    goalVerificationEntries?: readonly HydratedGoalVerificationEntry[];
    memoryEvents: readonly SessionEvent[];
    messages: readonly MessageWithParts[];
    sessionId: string;
    target?: SessionGoal | null;
}
export function mergeColdConversationEvents(input: MergeInput): ColdEventMergeResult {
    const diagnostics = new Map<ColdEventMergeDiagnostic["code"], ColdEventMergeDiagnostic>();
    const hasPersistedTargetAuthority = Object.prototype.hasOwnProperty.call(input, "target");
    const authorityTurns = memoryAuthorityTurnIds(input.memoryEvents, input.messages);
    const authorityTurnIds = authorityTurns.turnIds;
    for (const event of authorityTurns.ambiguousLegacyStarts) {
        recordDiagnostic(diagnostics, "cold_merge.ambiguous_legacy_turn_preserved", event);
    }
    const durableMessages = input.messages.filter((message) => !message.info.anchor?.turnId || !authorityTurnIds.has(String(message.info.anchor.turnId)));
    const durableGoalEntries = (input.goalVerificationEntries ?? []).filter((entry) => !entry.payload.anchorTurnId || !authorityTurnIds.has(entry.payload.anchorTurnId));
    const transcriptEvents = synthesizeEventsFromMessages(durableMessages, {
        sessionId: input.sessionId,
        contextWindow: input.contextWindow,
        fileChangeSummariesByMessageId: input.fileChangeSummariesByMessageId,
        goalVerificationEntries: durableGoalEntries,
    });
    const durableEvents = input.target
        ? [
            ...transcriptEvents.slice(0, 1),
            {
                id: "hydrate-goal-state" as SessionEvent["id"],
                sessionId: input.sessionId as SessionEvent["sessionId"],
                type: SessionEventType.TargetChanged,
                timestamp: new Date(input.target.time.updated),
                traceId: "trace-hydration" as SessionEvent["traceId"],
                sequenceNumber: 0,
                payload: { action: "set", source: "runtime", target: input.target },
            },
            ...transcriptEvents.slice(1),
        ]
        : transcriptEvents;
    const durableTurnIds = new Set(durableEvents.flatMap((event) => (event.turnId ? [String(event.turnId)] : [])));
    const queueIndexes = queueStateEventIndexes(input.memoryEvents);
    const resumedSubagentIndexes = resumedSubagentLifecycleEventIndexes(input.memoryEvents);
    const modelSetupIndexes = setupModelEventIndexes(input.memoryEvents, authorityTurnIds, input.messages);
    const supplements: SessionEvent[] = [];
    const prefixEventsByTurnId = new Map<string, SessionEvent[]>();
    const boundaryEventsByTurnId = new Map<string, SessionEvent[]>();
    const boundaryKeys = durableBoundaryKeys(durableMessages, durableGoalEntries);
    const turnByMessageId = durableTurnByMessageId(durableMessages, durableEvents);
    const turnByRuntimeAnchor = durableTurnByRuntimeAnchor(durableMessages, turnByMessageId);
    const hookTurnIdByInvocationId = hookInvocationTurnIds(input.memoryEvents);
    const durableHookTurnByInvocation = durableHookTurnByInvocationId(input.memoryEvents, turnByMessageId);
    input.memoryEvents.forEach((event, index) => {
        if (event.type === SessionEventType.BackgroundTaskResultConsumed) {
            const messageId = stringField(event.payload, "messageId");
            const durableTurnId = messageId ? turnByMessageId.get(messageId) : undefined;
            if (durableTurnId) {
                const events = prefixEventsByTurnId.get(durableTurnId) ?? [];
                events.push({ ...event, turnId: durableTurnId as TurnId });
                prefixEventsByTurnId.set(durableTurnId, events);
            }
            else {
                supplements.push(event);
            }
            return;
        }
        if (HOOK_LIFECYCLE_EVENT_TYPES.has(event.type)) {
            const invocationId = stringField(event.payload, "hookInvocationId");
            const resolvedTurnId = invocationId
                ? (hookTurnIdByInvocationId.get(invocationId) ??
                    (event.turnId ? String(event.turnId) : undefined))
                : event.turnId
                    ? String(event.turnId)
                    : undefined;
            const durableTurnId = (invocationId ? durableHookTurnByInvocation.get(invocationId) : undefined) ??
                (resolvedTurnId
                    ? durableTurnIds.has(resolvedTurnId)
                        ? resolvedTurnId
                        : turnByRuntimeAnchor.get(resolvedTurnId)
                    : undefined);
            if (durableTurnId) {
                const eventName = stringField(event.payload, "hookEventName");
                const target = eventName === "SessionStart" ? prefixEventsByTurnId : boundaryEventsByTurnId;
                const events = target.get(durableTurnId) ?? [];
                events.push({ ...event, turnId: durableTurnId as TurnId });
                target.set(durableTurnId, events);
            }
            else {
                supplements.push(event);
            }
            return;
        }
        const boundary = durableBoundaryKeyForEvent(event);
        if (boundary) {
            if (boundary.key && boundaryKeys[boundary.kind].has(boundary.key)) {
                recordDiagnostic(diagnostics, "cold_merge.durable_event_suppressed", event);
                return;
            }
            const anchorMessageId = boundaryAnchorMessageId(event);
            const durableTurnId = anchorMessageId ? turnByMessageId.get(anchorMessageId) : undefined;
            if (durableTurnId) {
                const events = boundaryEventsByTurnId.get(durableTurnId) ?? [];
                events.push({ ...event, turnId: durableTurnId as TurnId });
                boundaryEventsByTurnId.set(durableTurnId, events);
            }
            else {
                supplements.push(event);
            }
            recordDiagnostic(diagnostics, "cold_merge.memory_boundary_preserved", event);
            return;
        }
        const turnId = event.turnId ? String(event.turnId) : null;
        if (turnId && authorityTurnIds.has(turnId)) {
            supplements.push(event);
            return;
        }
        if (queueIndexes.has(index) || modelSetupIndexes.has(index)) {
            supplements.push(event);
            return;
        }
        if (event.type === SessionEventType.TurnSteerQueued ||
            event.type === SessionEventType.TurnSteerDeliveryChanged ||
            event.type === SessionEventType.TurnSteerDispatchChanged ||
            event.type === SessionEventType.TurnSteerDrained ||
            event.type === SessionEventType.TurnSteerDiscarded ||
            event.type === SessionEventType.SessionInputPromoted ||
            event.type === SessionEventType.TurnSteerReordered ||
            event.type === SessionEventType.QueueAutoDrainChanged ||
            event.type === SessionEventType.FollowupModeChanged) {
            recordDiagnostic(diagnostics, "cold_merge.settled_queue_event_suppressed", event);
            return;
        }
        if (event.type === SessionEventType.TargetChanged && hasPersistedTargetAuthority) {
            recordDiagnostic(diagnostics, "cold_merge.durable_event_suppressed", event);
            return;
        }
        if (MEMORY_ONLY_EVENT_TYPES.has(event.type)) {
            supplements.push(event);
            return;
        }
        if (resumedSubagentIndexes.has(index)) {
            supplements.push(event);
            return;
        }
        if (TRANSCRIPT_DERIVED_EVENT_TYPES.has(event.type)) {
            recordDiagnostic(diagnostics, "cold_merge.durable_event_suppressed", event);
            return;
        }
        supplements.push(event);
        recordDiagnostic(diagnostics, "cold_merge.unclassified_event_preserved", event);
    });
    return {
        diagnostics: [...diagnostics.values()],
        events: resequence(insertAtDurableTurnBoundaries({
            durableEvents,
            trailingEvents: supplements,
            turnPrefixEvents: prefixEventsByTurnId,
            turnTailEvents: boundaryEventsByTurnId,
        })),
        usedDurableTranscript: durableMessages.length > 0 || durableGoalEntries.length > 0 || hasPersistedTargetAuthority,
    };
}
export { loadPersistedConversationMaterialization } from "./cold-conversation-materialization.js";
