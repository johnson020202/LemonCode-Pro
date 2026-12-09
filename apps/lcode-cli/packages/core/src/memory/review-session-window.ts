import type { MessageWithParts, SessionInfo, SessionTranscriptWindow } from "@lcode/contracts";
import { isActiveCompactionBoundaryPart } from "../agent/compact-session.js";
export function activeReviewWindowMessages(window: SessionTranscriptWindow, session: SessionInfo, boundaryMessageId: string): MessageWithParts[] | undefined {
    if (!window.boundaryFound ||
        window.throughMessageID !== boundaryMessageId ||
        window.truncated ||
        typeof window.prefixTruncated !== "boolean" ||
        window.messages.at(-1)?.info.id !== boundaryMessageId)
        return undefined;
    const { messages } = window;
    const revert = session.revert;
    let active = messages;
    if (revert) {
        const hasBranch = Boolean(revert.targetMessageID ||
            revert.createdMessageID ||
            revert.branchCutAfterMessageID ||
            revert.keptMessageIDs);
        if (hasBranch && !revert.targetMessageID)
            return undefined;
        if (revert.targetMessageID) {
            if (revert.branchCutAfterMessageID) {
                const cut = messages.findIndex((message) => message.info.id === revert.branchCutAfterMessageID);
                if (cut < 0)
                    return undefined;
                active = messages.slice(cut + 1);
            }
            else if (revert.createdMessageID) {
                const created = messages.findIndex((message) => message.info.id === revert.createdMessageID);
                if (created < 0)
                    return undefined;
                active = messages.slice(created);
            }
            else {
                const kept = new Set<string>(revert.keptMessageIDs ?? []);
                if (!kept.has(boundaryMessageId))
                    return undefined;
                let start = messages.length;
                while (start > 0 && kept.has(messages[start - 1]!.info.id))
                    start -= 1;
                active = messages.slice(start);
            }
        }
    }
    if (active.at(-1)?.info.id !== boundaryMessageId)
        return undefined;
    const compactIndex = active.findLastIndex((message) => message.parts.some(isActiveCompactionBoundaryPart));
    if (compactIndex >= 0)
        active = active.slice(compactIndex + 1);
    return active.filter((message) => !isDerivedSummary(message));
}
export function isDerivedSummary(message: MessageWithParts): boolean {
    if (message.parts.some((part) => part.type === "compaction"))
        return true;
    return message.info.role === "assistant"
        ? message.info.summary === true
        : message.info.summary !== undefined;
}
