import type { MessageWithParts, SessionId, SessionInfo, SessionStorePort } from "@lcode/contracts";
import { canReadSessionContextFromWorkspace } from "./workspace-session-scope.js";
export interface ScopedSessionContextSnapshot { messages: MessageWithParts[]; session: SessionInfo; }
export async function loadScopedSessionContextSnapshot(input: { sessionId: SessionId; sessionStore: SessionStorePort; workspace: { workspaceIdentity?: string; workspaceRoot: string }; }): Promise<ScopedSessionContextSnapshot | undefined> {
  const initialSession = await input.sessionStore.getSession(input.sessionId);
  if (!isScopedTarget(initialSession, input.sessionId, input.workspace)) return undefined;
  const messages = await input.sessionStore.messages({ sessionID: input.sessionId });
  const refreshedSession = await input.sessionStore.getSession(input.sessionId);
  if (!isScopedTarget(refreshedSession, input.sessionId, input.workspace)) return undefined;
  return { messages, session: refreshedSession };
}
function isScopedTarget(
  session: SessionInfo | null,
  expectedSessionId: SessionId,
  workspace: { workspaceIdentity?: string; workspaceRoot: string },
): session is SessionInfo {
  return (
    session !== null &&
    session.id === expectedSessionId &&
    canReadSessionContextFromWorkspace(session, workspace)
  );
}
