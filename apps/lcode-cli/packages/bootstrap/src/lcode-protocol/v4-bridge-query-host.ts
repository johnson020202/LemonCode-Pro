import { isConversationRealUserTurnStarter } from "@lcode/shared";
import type { V4CommandCoreHost } from "../lcode-protocol-v4/commands/types.js";
import { resolveStableForkTargetFromTranscript } from "../lcode-protocol-v4/stable-fork-target.js";
import { persistAssistantFeedback } from "../lcode-protocol-v4/assistant-feedback-persistence.js";
import type { SessionId } from "@lcode/contracts";
import type { LCodeProtocolAgentServerContext } from "./server-types.js";
export function createV4QueryHost(context: LCodeProtocolAgentServerContext): Pick<V4CommandCoreHost, "getQueueItem" | "hasQueueItemKind" | "hasQueuedDelivery" | "getQueueLength" | "waitForProjectionEventCommit" | "getInputRoutingMode" | "getMessageIdForRow" | "resolveRowActionTarget" | "getMessageIdsForTurnRow" | "isLatestAssistantSegmentRow" | "resolveStableForkTarget" | "isLatestRetryAssistantRow" | "isLatestEditableUserRow" | "getTurnIdForRow" | "hasUsableRuntimeModelTarget" | "getTurnRewindAnchor" | "resolveUserMessageIdForRow" | "resolveTurnUserPrompt" | "setAssistantFeedback"> {
    return {
        getQueueItem: (sessionId, queueItemId) => context.v4Gateway?.getQueueItem(sessionId, queueItemId) ?? null,
        hasQueueItemKind: (sessionId, kind) => context.v4Gateway?.hasQueueItemKind(sessionId, kind) ?? false,
        hasQueuedDelivery: (sessionId, delivery) => context.v4Gateway?.hasQueuedDelivery(sessionId, delivery) ?? false,
        getQueueLength: (sessionId) => context.v4Gateway?.getQueueLength(sessionId) ?? 0,
        waitForProjectionEventCommit: (sessionId, eventId, options) => {
            const gateway = context.v4Gateway;
            if (!gateway) {
                return Promise.reject(new Error("v4 gateway unavailable for projection commit wait"));
            }
            return gateway.waitForProjectionEventCommit(sessionId, eventId, options);
        },
        getInputRoutingMode: (sessionId) => context.v4Gateway?.getInputRoutingMode(sessionId) ?? null,
        getMessageIdForRow: (sessionId, rowId) => context.v4Gateway?.getMessageIdForRow(sessionId, rowId) ?? null,
        resolveRowActionTarget: (sessionId, target, action) => context.v4Gateway?.resolveRowActionTarget(sessionId, target, action) ?? null,
        getMessageIdsForTurnRow: (sessionId, rowId) => context.v4Gateway?.getMessageIdsForTurnRow(sessionId, rowId) ?? [],
        isLatestAssistantSegmentRow: (sessionId, rowId) => context.v4Gateway?.isLatestAssistantSegmentRow(sessionId, rowId) ?? null,
        resolveStableForkTarget: async (sessionId, rowId) => {
            const candidate = context.v4Gateway?.resolveStableForkCandidate(sessionId, rowId) ?? null;
            if (!candidate)
                return { ok: false, reasonCode: "guard.forkTargetAmbiguous" };
            if (!candidate.ok)
                return candidate;
            const store = context.deps.sessionStore;
            if (!store)
                return { ok: false, reasonCode: "guard.forkTargetAmbiguous" };
            const messages = await store.messages({ sessionID: sessionId as SessionId });
            return await resolveStableForkTargetFromTranscript({ candidate: candidate.candidate, messages, store, });
        },
        isLatestRetryAssistantRow: (sessionId, rowId) => context.v4Gateway?.isLatestRetryAssistantRow(sessionId, rowId) ?? null,
        isLatestEditableUserRow: (sessionId, rowId) => context.v4Gateway?.isLatestEditableUserRow(sessionId, rowId) ?? null,
        getTurnIdForRow: (sessionId, rowId) => context.v4Gateway?.getTurnIdForRow(sessionId, rowId) ?? null,
        hasUsableRuntimeModelTarget: (record) => record.app.listModels().length > 0,
        getTurnRewindAnchor: (sessionId, rowId) => context.v4Gateway?.getTurnRewindAnchor(sessionId, rowId) ?? null,
        resolveUserMessageIdForRow: async (sessionId, rowId) => {
            const turnId = context.v4Gateway?.getTurnIdForRow(sessionId, rowId) ?? null;
            const sessionStore = context.deps.sessionStore;
            if (!turnId || !sessionStore)
                return null;
            const messages = await sessionStore.messages({ sessionID: sessionId as SessionId, });
            const user = messages
                .filter((message) => message.info.role === "user" &&
                String(message.info.anchor?.turnId ?? "") === turnId &&
                isConversationRealUserTurnStarter(message))
                .at(-1);
            return user ? String(user.info.id) : null;
        },
        resolveTurnUserPrompt: async (sessionId, assistantMessageId) => {
            const sessionStore = context.deps.sessionStore;
            if (!sessionStore)
                return null;
            const messages = await sessionStore.messages({ sessionID: sessionId as SessionId, });
            const assistantInfo = messages.find((message) => message.info.id === assistantMessageId)?.info;
            if (assistantInfo?.role !== "assistant")
                return null;
            const user = messages.find((message) => message.info.id === assistantInfo.parentID);
            if (!user || user.info.role !== "user")
                return null;
            const text = user.parts
                .filter((part): part is Extract<(typeof user.parts)[number], { type: "text"; }> => part.type === "text" && part.ignored !== true)
                .map((part) => part.text)
                .join("");
            return text.length > 0 ? text : null;
        },
        setAssistantFeedback: async (sessionId, input) => {
            const record = context.sessions.get(sessionId);
            const sessionStore = context.deps.sessionStore;
            if (!record || !sessionStore)
                throw new Error("proto.sessionNotFound");
            await persistAssistantFeedback({
                sessionStore,
                eventStore: record.eventStore,
                sessionId,
                messageId: input.messageId,
                entityId: input.entityId,
                feedback: input.feedback,
                traceId: String(record.traceContext.traceId),
                onPersistedEvent: (persisted) => context.v4Gateway?.ingest(sessionId, persisted),
                onLiveProjectionError: (error) => context.logger?.warn("v4 assistant feedback live projection failed", { error: error instanceof Error ? error.message : String(error), sessionId, }),
            });
        },
    };
}
