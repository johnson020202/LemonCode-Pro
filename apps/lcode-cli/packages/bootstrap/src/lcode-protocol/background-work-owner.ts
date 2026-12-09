import type { SessionId, SessionInfo } from "@lcode/contracts";
import type { BackgroundBashOutputResult } from "@lcode/shared";
import type { LCodeProtocolAgentServerContext } from "./server-types.js";
export async function readBackgroundBashOutputFromOwner(context: LCodeProtocolAgentServerContext, sessionId: string, workId: string): Promise<BackgroundBashOutputResult> {
    const visited = new Set<string>();
    let current: string | undefined = sessionId;
    while (current && !visited.has(current)) {
        visited.add(current);
        const live = context.sessions.get(current);
        if (live) {
            const result = await live.app.readBackgroundBashOutput(workId, sessionId);
            if (result.kind !== "unavailable")
                return result;
        }
        const stored: SessionInfo | null | undefined = await context.deps.sessionStore?.getSession(current as SessionId);
        current = stored?.parentID ? String(stored.parentID) : undefined;
    }
    return { kind: "unavailable", workId };
}
