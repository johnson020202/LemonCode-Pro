import type { MessageWithParts } from "@lcode/contracts";
import { getConversationModelOnlyTurnTriggerSource, getConversationMessageProjectionPolicy, isConversationRealUserTurnStarter } from "@lcode/shared";
import { steerDeliveryOfMessage, workflowLaunchOfMessage } from "./transcript-hydration-input.js";
import { textOfMessage } from "./transcript-hydration-values.js";
export function isRealUserTurnStarter(message: MessageWithParts): boolean {
    return isConversationRealUserTurnStarter(message);
}
export function isProviderContextOnlyAssistant(message: MessageWithParts): boolean {
    return (message.info.role === "assistant" &&
        getConversationMessageProjectionPolicy(message) === "providerContextOnly");
}
export function forkContextOfMessage(message: MessageWithParts): { parentSessionId: string; restoredFileCount?: number; targetCheckpointId?: string; targetMessageId?: string; } | undefined {
    for (const part of message.parts) {
        if (part.type === "timeline" && part.timelineType === "session_fork") {
            return {
                parentSessionId: String(part.parentSessionId),
                ...(typeof part.restoredFileCount === "number"
                    ? { restoredFileCount: part.restoredFileCount }
                    : {}),
                ...(part.targetCheckpointId ? { targetCheckpointId: part.targetCheckpointId } : {}),
                ...(part.targetMessageId ? { targetMessageId: String(part.targetMessageId) } : {}),
            };
        }
        const metadata = part.type === "text" ? part.metadata : undefined;
        const context = forkContextFromMetadata(metadata);
        if (context)
            return context;
    }
    return message.info.role === "user" ? forkContextFromMetadata(message.info.metadata) : undefined;
}
function forkContextFromMetadata(metadata: Record<string, unknown> | undefined): { parentSessionId: string; restoredFileCount?: number; targetCheckpointId?: string; targetMessageId?: string; } | undefined {
    const forkContext = metadata?.forkContext;
    if (typeof forkContext !== "object" || forkContext === null || Array.isArray(forkContext)) {
        return undefined;
    }
    const context = forkContext as Record<string, unknown>;
    if (context.kind !== "session_fork" || typeof context.parentSessionId !== "string") {
        return undefined;
    }
    return {
        parentSessionId: context.parentSessionId,
        ...(typeof context.restoredFileCount === "number"
            ? { restoredFileCount: context.restoredFileCount }
            : {}),
        ...(typeof context.targetCheckpointId === "string"
            ? { targetCheckpointId: context.targetCheckpointId }
            : {}),
        ...(typeof context.targetMessageId === "string"
            ? { targetMessageId: context.targetMessageId }
            : {}),
    };
}
export function isForkTimelineMessage(message: MessageWithParts): boolean {
    return (getConversationMessageProjectionPolicy(message) === "timelineOnly" &&
        forkContextOfMessage(message) !== undefined);
}
export function isTurnBoundaryStarter(message: MessageWithParts): boolean {
    if (isRealUserTurnStarter(message)) {
        return steerDeliveryOfMessage(message) !== "guide";
    }
    if (workflowLaunchOfMessage(message))
        return true;
    return getConversationModelOnlyTurnTriggerSource(message) !== null;
}
export function isLegacyCompactMaintenanceInput(message: MessageWithParts, nextMessage: MessageWithParts | undefined): boolean {
    if (message.info.role !== "user")
        return false;
    if (message.info.visibility !== undefined || message.info.semantics !== undefined)
        return false;
    const text = textOfMessage(message.parts).trim();
    if (text !== "/compact" && !text.startsWith("/compact "))
        return false;
    if (!nextMessage || nextMessage.info.role !== "assistant")
        return false;
    return nextMessage.parts.some((part) => part.type === "compaction" ||
        (part.type === "timeline" && part.timelineType === "context_compaction"));
}
