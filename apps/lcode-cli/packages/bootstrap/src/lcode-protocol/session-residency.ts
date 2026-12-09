import type { SessionId } from "@lcode/contracts";
import type { SessionDeactivationDecision, SessionResidentPoolHost } from "./session-resident-pool.js";
import type { LCodeProtocolAgentServerContext } from "./server-types.js";
interface SessionResidencyFinalizationOwner { residencyFinalizationCount?: number; }
function acquireSessionResidencyFinalization(record: SessionResidencyFinalizationOwner): () => void {
    record.residencyFinalizationCount = (record.residencyFinalizationCount ?? 0) + 1;
    let released = false;
    return () => {
        if (released)
            return;
        released = true;
        record.residencyFinalizationCount = Math.max(0, (record.residencyFinalizationCount ?? 1) - 1);
    };
}
export function runWithSessionResidencyFinalization<T>(record: SessionResidencyFinalizationOwner, run: () => Promise<T>): Promise<T> {
    const release = acquireSessionResidencyFinalization(record);
    try {
        return run().finally(release);
    }
    catch (error) {
        release();
        return Promise.reject(error);
    }
}
async function deactivateSessionRecord(context: LCodeProtocolAgentServerContext, sessionId: string): Promise<void> {
    const record = context.sessions.get(sessionId);
    if (!record)
        return;
    context.v4Gateway?.assertSessionRuntimeDeactivatable(sessionId);
    record.unsubscribe?.();
    context.v4Gateway?.deactivateSession(sessionId);
    context.sessions.delete(sessionId);
    await record.app.close?.();
    await record.eventStore.deleteSession(sessionId as SessionId);
}
export function createSessionResidentPoolHost(context: LCodeProtocolAgentServerContext): SessionResidentPoolHost {
    return {
        deactivate: (sessionId) => deactivateSessionRecord(context, sessionId),
        listSessionIds: () => [...context.sessions.keys()],
        readResidencyFacts: (sessionId) => {
            const record = context.sessions.get(sessionId);
            if (!record)
                return null;
            return {
                hasPendingInteractions: context.v4Interactions.hasPendingForSession(sessionId),
                hasQueuedCommands: context.v4Gateway?.hasResidencyBlockingCommands(sessionId) ?? false,
                hasLegacySubscriber: record.legacyStreamSubscribed === true,
                hasResidencyBlockingWork: record.activeAbortController !== undefined ||
                    (record.residencyFinalizationCount ?? 0) > 0 ||
                    record.app.runtime.hasResidencyBlockingWork(),
                hasSubscribers: context.v4Gateway?.hasConversationSubscribers(sessionId) ?? false,
                lastActivityAt: record.updatedAt,
                persisted: record.persistence === "immediate",
            };
        },
        onDeactivated: (sessionId, decision) => {
            context.logger?.info("Session resident runtime deactivated", {
                ...deactivationLogContext(decision),
                event: "lcode_protocol.session.resident_deactivated",
                sessionId,
            });
        },
        onError: (sessionId, error, decision) => {
            context.logger?.warn("Session resident deactivation failed", {
                ...deactivationLogContext(decision),
                error: error instanceof Error ? error.message : String(error),
                event: "lcode_protocol.session.resident_deactivation_failed",
                sessionId,
            });
        },
    };
}
function deactivationLogContext(decision: SessionDeactivationDecision): Record<string, number | string> {
    return {
        highWaterCount: decision.highWaterCount,
        idleMs: decision.idleMs,
        idleTimeoutMs: decision.idleTimeoutMs,
        reason: decision.reason,
        residentCountBefore: decision.residentCountBefore,
        targetCount: decision.targetCount,
    };
}
