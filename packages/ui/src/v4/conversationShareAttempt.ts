import type { ConversationShareAttempt } from "@/store/conversationShareSelectionStore.js";
export type { ConversationShareAttempt } from "@/store/conversationShareSelectionStore.js";
interface ConversationShareAttemptIdFactory { now?: () => number; randomUUID?: () => string | undefined; }
export function ensureConversationShareAttempt(current: ConversationShareAttempt | null, attemptKey: string, sessionId: string, factory: ConversationShareAttemptIdFactory = {}): ConversationShareAttempt {
    if (current?.key === attemptKey)
        return current;
    const now = factory.now ?? Date.now;
    const disclosureAcceptedAt = now();
    const requestSuffix = factory.randomUUID?.() ?? `${sessionId}-${disclosureAcceptedAt}`;
    return { key: attemptKey, clientRequestId: `share-${requestSuffix}`, disclosureAcceptedAt, };
}
