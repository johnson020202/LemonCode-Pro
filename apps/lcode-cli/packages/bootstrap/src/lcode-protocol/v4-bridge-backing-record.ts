import type { SessionId } from "@lcode/contracts";
import type { LCodeProtocolAgentServerContext, LCodeProtocolSessionRecord } from "./server-types.js";
export async function resolveConversationBackingRecord(context: LCodeProtocolAgentServerContext, sessionId: string): Promise<LCodeProtocolSessionRecord | undefined> {
    const direct = context.sessions.get(sessionId);
    if (direct)
        return direct;
    const stored = await context.deps.sessionStore?.getSession(sessionId as SessionId);
    const parentSessionId = stored?.parentID ? String(stored.parentID) : null;
    return parentSessionId ? context.sessions.get(parentSessionId) : undefined;
}
