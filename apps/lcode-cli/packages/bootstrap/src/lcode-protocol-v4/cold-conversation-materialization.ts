import { selectActiveConversationBranch, type MessageWithParts, type SessionEntryInfo, type SessionEvent, type SessionGoal } from "@lcode/contracts";
import type { ConversationSnapshot } from "@lcode/shared/lcode-protocol-v4";
import { goalVerificationEntriesFromSessionEntries, type HydratedGoalVerificationEntry } from "./transcript-hydration.js";
interface ConversationMaterializationSource {
    goalVerificationEntries: HydratedGoalVerificationEntry[];
    memoryEvents: SessionEvent[];
    messages: MessageWithParts[];
    sharedContextImport?: ConversationSnapshot["sharedContextImport"];
    target?: SessionGoal | null;
}
interface PersistedConversationMaterializationStore {
    getSession(sessionId: import("@lcode/contracts").SessionId): Promise<{
        title?: string;
        revert?: {
            branchCutAfterMessageID?: import("@lcode/contracts").MessageId;
            branchGeneration?: number;
            createdMessageID?: import("@lcode/contracts").MessageId;
            keptMessageIDs?: import("@lcode/contracts").MessageId[];
            targetMessageID?: import("@lcode/contracts").MessageId;
        };
    } | null>;
    messages(input: { sessionID: import("@lcode/contracts").SessionId; }): Promise<MessageWithParts[]>;
    readTarget(input: { sessionID: import("@lcode/contracts").SessionId; }): Promise<SessionGoal | null>;
    sessionEntries?(input: { sessionID: import("@lcode/contracts").SessionId; type?: string; }): Promise<SessionEntryInfo[]>;
}
export async function loadPersistedConversationMaterialization(input: {
    memoryEvents: readonly SessionEvent[];
    persistedMessages?: MessageWithParts[];
    sessionId: string;
    store?: PersistedConversationMaterializationStore;
}): Promise<ConversationMaterializationSource> {
    if (!input.store) {
        return { goalVerificationEntries: [], memoryEvents: [...input.memoryEvents], messages: [], };
    }
    const sessionID = input.sessionId as import("@lcode/contracts").SessionId;
    const [session, allMessages, target, entries] = await Promise.all([
        input.store.getSession(sessionID),
        input.persistedMessages ?? input.store.messages({ sessionID }),
        input.store.readTarget({ sessionID }),
        input.store.sessionEntries ? input.store.sessionEntries({ sessionID }) : Promise.resolve([]),
    ]);
    const messages = selectActiveConversationBranch(allMessages, {
        branchCutAfterMessageId: session?.revert?.branchCutAfterMessageID,
        rewindCreatedMessageId: session?.revert?.createdMessageID,
        rewindKeptMessageIds: session?.revert?.keptMessageIDs,
        rewindTargetMessageId: session?.revert?.targetMessageID,
    });
    const sharedContextMessage = messages.find((message) => message.info.role === "user" &&
        message.info.source === "shared_context" &&
        message.info.semantics?.origin === "import" &&
        message.info.semantics?.kind === "shared_context");
    const sharedContextEntry = entries.find((entry) => entry.type === "v4/shared_context_import");
    const sharedContextData = sharedContextEntry?.data && typeof sharedContextEntry.data === "object"
        ? (sharedContextEntry.data as Record<string, unknown>)
        : undefined;
    const contextId = typeof sharedContextData?.contextId === "string" ? sharedContextData.contextId : undefined;
    const shareUrl = typeof sharedContextData?.shareUrl === "string" ? sharedContextData.shareUrl : undefined;
    const status = sharedContextData?.status;
    const sharedContextImport = sharedContextMessage && session?.title?.trim()
        ? contextId &&
            shareUrl &&
            ["pending", "reserved", "attached", "discarded"].includes(String(status))
            ? {
                contextId,
                title: session.title.trim(),
                shareUrl,
                status: status as "pending" | "reserved" | "attached" | "discarded",
            }
            : { title: session.title.trim() }
        : undefined;
    return {
        goalVerificationEntries: goalVerificationEntriesFromSessionEntries(entries),
        memoryEvents: [...input.memoryEvents],
        messages,
        ...(sharedContextImport ? { sharedContextImport } : {}),
        target,
    };
}
