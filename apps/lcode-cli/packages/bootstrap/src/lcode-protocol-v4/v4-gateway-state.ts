import { LocalTtftRecorder } from "./local-ttft.js";
import { localTtftNow, localTtftFactsSchema } from "@lcode/shared/lcode-protocol-v4";
import type { SessionEvent } from "@lcode/contracts";
import type { CommandEnvelope, ConversationRowTarget } from "@lcode/shared/lcode-protocol-v4";
import { PROTOCOL_V4_LIMITS } from "@lcode/shared/lcode-protocol-v4";
import { AttachmentUploadRegistry } from "./attachment-upload-registry.js";
import { ColdSessionResumeCoordinator } from "./cold-session-resume.js";
import { CommandInbox } from "./command-inbox.js";
import { ConversationTopicPublisher } from "./conversation-topic-publisher.js";
import type { ConversationRowTargetAction } from "./product-projection.js";
import { SessionsIndexPublisherRegistry } from "./sessions-index-publisher-registry.js";
import { WorkspaceConfigPublisher } from "./workspace-config-publisher.js";
import { ConversationTelemetryFactNormalizer } from "./conversation-telemetry-facts.js";
import { CuaPermissionObservationNormalizer } from "./cua-permission-observation.js";
import { type V4GatewayHost, type ConversationV4GatewayOptions } from "./v4-gateway-contract.js";
export interface BinaryReadCacheEntry {
    sessionId: string;
    accessedAt: number;
    bytes: number | null;
    payload: Promise<{ bytes: Uint8Array; mediaType: string; }>;
}
export interface FlushState {
    sessionId: string;
    topic: string;
    subscriptionId: string;
    connectionId: string;
    deliveryProfile: "continuous" | "replayable";
    flushWindowMs: number;
    timer: ReturnType<typeof setTimeout> | null;
}
export interface HydrationBuffer { cancelled: boolean; eventIds: Set<string>; rawEvents: SessionEvent[]; }
export interface RawSequenceState {
    sourceEventSeq: number;
    offset: number;
    lastTransportSeq: number;
    seenEventIds: Set<string>;
    appliedEventIds: Set<string>;
    failedEventById: Map<string, Error>;
    pendingByRawSeq: Map<number, SessionEvent>;
    recentRawEventsById: Map<string, SessionEvent>;
}
export interface ProjectionEventCommitWaiter { resolve(): void; reject(error: Error): void; }
export interface V4GatewayState {
    readonly host: V4GatewayHost;
    readonly publishers: Map<string, ConversationTopicPublisher>;
    readonly indexPublishers: SessionsIndexPublisherRegistry;
    readonly configPublishers: Map<string, WorkspaceConfigPublisher>;
    readonly hydratedSessions: Set<string>;
    readonly hydrationInFlight: Map<string, Promise<ConversationTopicPublisher>>;
    readonly readyFlights: Map<string, Promise<ConversationTopicPublisher>>;
    readonly hydrationBuffers: Map<string, HydrationBuffer>;
    readonly rawSequenceStates: Map<string, RawSequenceState>;
    readonly projectionEventCommitWaiters: Map<string, Map<string, Set<ProjectionEventCommitWaiter>>>;
    readonly detachedLiveSessions: Set<string>;
    readonly detachedChildParent: Map<string, string>;
    readonly detachedChildrenByParent: Map<string, Set<string>>;
    readonly detachedTerminalAt: Map<string, number>;
    readonly coldResume: ColdSessionResumeCoordinator;
    readonly flushStates: Map<string, FlushState>;
    readonly controlReservations: WeakSet<object>;
    readonly pausedConnections: Set<string>;
    readonly projectionFaultedSessions: Set<string>;
    readonly inbox: CommandInbox;
    readonly attachmentUploads: AttachmentUploadRegistry;
    readonly binaryReadCache: Map<string, BinaryReadCacheEntry>;
    binaryReadCacheBytes: number;
    readonly localTtft: LocalTtftRecorder;
    readonly attachmentPruneTimer: ReturnType<typeof setInterval>;
    readonly now: () => number;
    readonly createLogEpoch: (sessionId: string) => string;
    readonly telemetryNormalizer: ConversationTelemetryFactNormalizer;
    readonly cuaPermissionNormalizer: CuaPermissionObservationNormalizer;
    readonly telemetryEventIds: Set<string>;
    disposed: boolean;
}
function defaultLogEpoch(): string {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
function rowTargetActionForCommand(type: CommandEnvelope["type"]): ConversationRowTargetAction | null {
    switch (type) {
        case "forkAssistant":
        case "editUserQuery":
        case "retryTurn":
        case "applyFileRewind":
        case "setAssistantFeedback":
            return type;
        default:
            return null;
    }
}
export function createGatewayState(host: V4GatewayHost, options: ConversationV4GatewayOptions): V4GatewayState {
    const now = options.now ?? Date.now;
    const state: V4GatewayState = {
        host,
        publishers: new Map<string, ConversationTopicPublisher>(),
        indexPublishers: new SessionsIndexPublisherRegistry(),
        configPublishers: new Map<string, WorkspaceConfigPublisher>(),
        hydratedSessions: new Set<string>(),
        hydrationInFlight: new Map<string, Promise<ConversationTopicPublisher>>(),
        readyFlights: new Map<string, Promise<ConversationTopicPublisher>>(),
        hydrationBuffers: new Map<string, HydrationBuffer>(),
        rawSequenceStates: new Map<string, RawSequenceState>(),
        projectionEventCommitWaiters: new Map<string, Map<string, Set<ProjectionEventCommitWaiter>>>(),
        detachedLiveSessions: new Set<string>(),
        detachedChildParent: new Map<string, string>(),
        detachedChildrenByParent: new Map<string, Set<string>>(),
        detachedTerminalAt: new Map<string, number>(),
        coldResume: new ColdSessionResumeCoordinator(host),
        flushStates: new Map<string, FlushState>(),
        controlReservations: new WeakSet<object>(),
        pausedConnections: new Set<string>(),
        projectionFaultedSessions: new Set<string>(),
        inbox: new CommandInbox({
            getRevision: (sessionId) => {
                if (!state.host.sessionExists(sessionId))
                    return null;
                return state.publishers.get(sessionId)?.getSnapshot().revision ?? 0;
            },
            getLogEpoch: (sessionId) => state.publishers.get(sessionId)?.getSnapshot().logEpoch ?? null,
            validateRowTarget: (envelope) => {
                const action = rowTargetActionForCommand(envelope.type);
                if (!action || envelope.sessionId === null)
                    return { verdict: "allow" };
                const target = (envelope.payload as { target?: ConversationRowTarget; }).target;
                if (!target)
                    return { verdict: "reject", reasonCode: "proto.invalidPayload" };
                const resolution = state.publishers
                    .get(envelope.sessionId)
                    ?.resolveRowActionTarget(target, action);
                if (!resolution)
                    return { verdict: "stale", reasonCode: "proto.staleTarget" };
                if (resolution.ok)
                    return { verdict: "allow" };
                return resolution.status === "stale"
                    ? { verdict: "stale", reasonCode: resolution.reasonCode }
                    : { verdict: "reject", reasonCode: resolution.reasonCode };
            },
            lookupTranscriptCommand: (key) => state.host.lookupTranscriptCommand?.(key) ?? null,
            lookupTimelineCommand: (key) => state.host.lookupTimelineCommand?.(key) ?? null,
            lookupChildCommand: (key) => state.host.lookupChildCommand?.(key) ?? null,
            lookupDiscardedCommand: (key) => state.host.lookupDiscardedCommand?.(key) ?? null,
            now,
        }),
        attachmentUploads: new AttachmentUploadRegistry({
            now,
            putDraftAttachment: async (draftId, input) => {
                if (!state.host.putDraftAttachment)
                    throw new Error("fault.attachment.putUnsupported");
                return state.host.putDraftAttachment(draftId, input);
            },
            putSessionAttachment: async (sessionId, input) => {
                if (!state.host.putSessionAttachment) {
                    throw new Error("fault.attachment.putUnsupported");
                }
                return state.host.putSessionAttachment(sessionId, input);
            },
        }),
        binaryReadCache: new Map<string, BinaryReadCacheEntry>(),
        binaryReadCacheBytes: 0,
        localTtft: new LocalTtftRecorder(localTtftNow, () => {
            state.host.onError?.("v4.localTtft.completedCapacity", new Error("TTFT completed record capacity exceeded"));
        }, (facts) => {
            const parsed = localTtftFactsSchema.safeParse(facts);
            if (parsed.success)
                state.host.emitLocalTtftFacts?.(parsed.data);
        }),
        attachmentPruneTimer: setInterval(() => state.attachmentUploads.pruneExpired(), Math.min(30000, PROTOCOL_V4_LIMITS.attachmentUploadTtlMs)),
        now,
        createLogEpoch: options.createLogEpoch ?? defaultLogEpoch,
        telemetryNormalizer: new ConversationTelemetryFactNormalizer(),
        cuaPermissionNormalizer: new CuaPermissionObservationNormalizer(),
        telemetryEventIds: new Set<string>(),
        disposed: false,
    };
    (state.attachmentPruneTimer as ReturnType<typeof setInterval> & { unref?: () => void; }).unref?.();
    return state;
}
