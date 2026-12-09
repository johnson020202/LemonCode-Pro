import type { V4GatewayHost } from "../lcode-protocol-v4/v4-gateway.js";
import { type LCodeSessionContextUsage } from "@lcode/shared";
import { buildColdFileChangeSummaries } from "../lcode-protocol-v4/cold-file-change-summaries.js";
import { loadPersistedConversationMaterialization, mergeColdConversationEvents } from "../lcode-protocol-v4/cold-event-merge.js";
import type { SessionUsageSeed } from "../lcode-protocol-v4/product-projection.js";
import { SessionEventType } from "@lcode/contracts";
import type { DynamicWorkflowRunProgressPayload, EventId, SessionEvent, SessionId, TraceId } from "@lcode/contracts";
import { HYDRATION_TRACE_ID } from "../lcode-protocol-v4/projection-state.js";
import { resolveSessionModelContextWindow } from "./workspace-model-runtime.js";
import { listSessionSubagents, readSessionContextUsage } from "./server-operations.js";
import type { LCodeProtocolAgentServerContext, LCodeProtocolSessionRecord } from "./server-types.js";
import { createProtocolLogger } from "./server-types.js";
import { cumulativeFromPersistedMessages } from "./session-usage-cumulative.js";
import type { MessageWithParts } from "@lcode/contracts";
import { resolveConversationBackingRecord } from "./v4-bridge-backing-record.js";
export function sessionUsageSeedFromRuntimeContextUsage(contextUsage: LCodeSessionContextUsage | undefined, contextWindowOverride?: number, persistedMessages?: readonly MessageWithParts[]): SessionUsageSeed | null {
    const recoveredCumulative = persistedMessages
        ? cumulativeFromPersistedMessages(persistedMessages)
        : null;
    if (!contextUsage || contextUsage.used <= 0) {
        return recoveredCumulative
            ? {
                contextWindow: {
                    usedTokens: 0,
                    maxTokens: contextWindowOverride ?? null,
                    autoCompactThresholdTokens: null,
                },
                cumulative: recoveredCumulative,
            }
            : null;
    }
    return {
        contextWindow: {
            usedTokens: contextUsage.used,
            maxTokens: contextWindowOverride ?? null,
            autoCompactThresholdTokens: null,
            ...(contextUsage.cache ? { cache: contextUsage.cache } : {}),
            ...(contextUsage.breakdown ? { breakdown: contextUsage.breakdown } : {}),
        },
        ...(recoveredCumulative ? { cumulative: recoveredCumulative } : {}),
    };
}
async function replayDynamicWorkflowRunEvents(context: LCodeProtocolAgentServerContext, sessionId: string, record: LCodeProtocolSessionRecord, memoryEvents: readonly SessionEvent[]): Promise<SessionEvent[]> {
    if (context.sessions.get(sessionId) !== record)
        return [];
    const replay = record.app.replayDynamicWorkflowRuns;
    if (!replay)
        return [];
    const excludeRunIds = new Set<string>();
    for (const event of memoryEvents) {
        if (event.type !== SessionEventType.DynamicWorkflowRunProgress)
            continue;
        const runId = (event.payload as { runId?: unknown; } | undefined)?.runId;
        if (typeof runId === "string")
            excludeRunIds.add(runId);
    }
    let payloads: DynamicWorkflowRunProgressPayload[];
    try {
        payloads = await replay({ excludeRunIds });
    }
    catch (error) {
        context.logger?.warn("v4 hydrate dynamic workflow replay failed", {
            error: error instanceof Error ? error.message : String(error),
            event: "lcode_protocol.v4.hydrate_workflow_replay_failed",
            module: "bootstrap.lcode_protocol",
            sessionId,
        });
        return [];
    }
    return payloads.map((payload, index) => ({
        id: `dwf-replay-${index + 1}` as EventId,
        sessionId: sessionId as SessionId,
        type: SessionEventType.DynamicWorkflowRunProgress,
        timestamp: new Date(0),
        traceId: HYDRATION_TRACE_ID as TraceId,
        sequenceNumber: 0,
        payload,
    }));
}
export function createV4HydrationHost(context: LCodeProtocolAgentServerContext, log: ReturnType<typeof createProtocolLogger>): Pick<V4GatewayHost, "loadPersistedEvents"> {
    return {
        loadPersistedEvents: async (sessionId, persistedMessages) => {
            const record = await resolveConversationBackingRecord(context, sessionId);
            if (!record) {
                context.logger?.warn("LCode Protocol v4 hydrate has no active runtime", {
                    activeSessionCount: context.sessions.size,
                    event: "lcode_protocol.v4.hydrate_runtime_missing",
                    module: "bootstrap.lcode_protocol",
                    phase: "loadPersistedEvents",
                    sessionId,
                });
                return { events: [], synthesized: false, sourceEventSeq: 0 };
            }
            const [liveEvents, sourceEventSeq] = await Promise.all([
                record.eventStore.getEvents(sessionId as SessionId),
                record.eventStore.getLatestSequenceNumber(sessionId as SessionId),
            ]);
            const replayed = await replayDynamicWorkflowRunEvents(context, sessionId, record, liveEvents);
            const events = replayed.length === 0 ? liveEvents : [...replayed, ...liveEvents];
            const store = context.deps.sessionStore;
            const source = await loadPersistedConversationMaterialization({
                memoryEvents: events,
                persistedMessages,
                sessionId,
                ...(store
                    ? {
                        store: {
                            getSession: (id) => store.getSession(id),
                            messages: (input) => store.messages(input),
                            readTarget: (input) => store.readTarget(input),
                            ...(store.sessionEntries
                                ? {
                                    sessionEntries: (input) => store.sessionEntries!(input).catch((error) => {
                                        context.logger?.warn("v4 hydrate session entries read failed", {
                                            error: error instanceof Error ? error.message : String(error),
                                            event: "lcode_protocol.v4.hydrate_session_entries_failed",
                                            module: "bootstrap.lcode_protocol",
                                        });
                                        return [];
                                    }),
                                }
                                : {}),
                        },
                    }
                    : {}),
            });
            const fileChangeSummariesByMessageId = await buildColdFileChangeSummaries({
                events: source.memoryEvents,
                messageIds: source.messages.map((message) => String(message.info.id)),
                readArtifact: async (snapshotRef) => (await record.app.readToolResultArtifact(snapshotRef)).content,
                onArtifactError: (messageId, error) => context.logger?.warn("v4 cold file change artifact read failed", {
                    error: error instanceof Error ? error.message : String(error),
                    event: "lcode_protocol.v4.hydrate_file_changes_failed",
                    messageId,
                    module: "bootstrap.lcode_protocol",
                    sessionId,
                }),
            });
            const contextWindow = resolveSessionModelContextWindow(context, record);
            const usageSeed = sessionUsageSeedFromRuntimeContextUsage(await readSessionContextUsage(context, sessionId, source.messages), contextWindow, source.messages);
            const merged = mergeColdConversationEvents({
                contextWindow,
                fileChangeSummariesByMessageId,
                memoryEvents: source.memoryEvents,
                messages: source.messages,
                sessionId,
                goalVerificationEntries: source.goalVerificationEntries,
                ...(Object.prototype.hasOwnProperty.call(source, "target")
                    ? { target: source.target }
                    : {}),
            });
            for (const diagnostic of merged.diagnostics) {
                const fields = {
                    ...diagnostic,
                    event: "lcode_protocol.v4.hydrate_three_source_merge",
                    module: "bootstrap.lcode_protocol",
                    sessionId,
                };
                if (diagnostic.code === "cold_merge.ambiguous_legacy_turn_preserved" ||
                    diagnostic.code === "cold_merge.memory_boundary_preserved" ||
                    diagnostic.code === "cold_merge.unclassified_event_preserved") {
                    context.logger?.warn("v4 hydrate preserved ambiguous cold fact", fields);
                }
                else {
                    log?.debug("v4 hydrate merged duplicate cold facts", fields);
                }
            }
            const subagents = await listSessionSubagents(context, { sessionId, endedLimit: 1 }, persistedMessages);
            return {
                events: merged.events,
                usageSeed,
                synthesized: merged.usedDurableTranscript,
                subagentsSeed: {
                    revision: subagents.revision,
                    childSessionIds: subagents.childSessionIds,
                    running: subagents.running,
                },
                ...(source.sharedContextImport ? { sharedContextImport: source.sharedContextImport } : {}),
                sourceEventSeq,
            };
        },
    };
}
