import type { MessageWithParts, SessionInfo } from "@lcode/contracts";
import { activeSessionMessages } from "../agent/session-history-hydrator.js";
export function activeSessionMessagesForSession(messages: MessageWithParts[], session: Pick<SessionInfo, "revert">): MessageWithParts[] {
    const revert = session.revert;
    return activeSessionMessages(messages, {
        branchCutAfterMessageId: revert?.branchCutAfterMessageID,
        rewindCreatedMessageId: revert?.createdMessageID,
        rewindKeptMessageIds: revert?.keptMessageIDs,
        rewindTargetMessageId: revert?.targetMessageID,
    });
}
