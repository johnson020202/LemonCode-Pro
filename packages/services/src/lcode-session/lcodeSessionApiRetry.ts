import { normalizeLCodeApiRetryStatus, isLCodeModelRetryRecoveryProgressPayload, resolveWorkspaceKey, type LCodeSessionApiRetryStatus, type LCodeSessionStateSnapshot, lcodeApiRetryFromModelNetworkStatusPayload, lcodeApiRetryFromStreamRecoveryPayload } from "@lcode/shared";
import type { LCodeSessionServiceEvent, LCodeTaskTarget } from "#src/lcode-session/lcodeSession.js";
export function createLCodeSessionApiRetryRuntimeTracker(): {
    trackApiRetryFromSessionEvent: (params: LCodeTaskTarget, event: LCodeSessionServiceEvent) => LCodeSessionServiceEvent;
    withApiRetryRuntime: (snapshot: LCodeSessionStateSnapshot) => LCodeSessionStateSnapshot;
} {
    const apiRetryBySessionKey = new Map<string, LCodeSessionApiRetryStatus | null>();
    function trackApiRetryFromSessionEvent(params: LCodeTaskTarget, event: LCodeSessionServiceEvent): LCodeSessionServiceEvent {
        if (event.type === "session.event" &&
            (event.event.type === "session.updated" || event.event.type === "streamRecovery.updated")) {
            const apiRetry = apiRetryFromSessionPayload(asRecord(event.event.payload));
            const key = sessionKey({
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                sessionId: event.event.sessionId,
            });
            if (apiRetry !== undefined) {
                apiRetryBySessionKey.set(key, apiRetry);
            }
            else if (apiRetryBySessionKey.get(key) != null &&
                isLCodeModelRetryRecoveryProgressPayload(asRecord(event.event.payload))) {
                apiRetryBySessionKey.set(key, null);
            }
            return event;
        }
        if (event.type === "snapshot") {
            return { ...event, snapshot: withApiRetryRuntime(event.snapshot), };
        }
        return event;
    }
    function withApiRetryRuntime(snapshot: LCodeSessionStateSnapshot): LCodeSessionStateSnapshot {
        const sessionId = snapshot.session?.sessionId;
        const workspacePath = snapshot.session?.workspace?.workspacePath;
        if (!sessionId || !workspacePath) {
            return snapshot;
        }
        const key = sessionKey({ workspacePath, workspaceIdentity: snapshot.session.workspace.workspaceIdentity, sessionId, });
        if (snapshot.runtime?.apiRetry !== undefined) {
            apiRetryBySessionKey.set(key, snapshot.runtime.apiRetry);
            return snapshot;
        }
        if (snapshot.session.status === "completed" || snapshot.session.status === "error") {
            apiRetryBySessionKey.set(key, null);
            return {
                ...snapshot,
                runtime: { ...snapshot.runtime, apiRetry: null, },
            };
        }
        if (!apiRetryBySessionKey.has(key)) {
            return snapshot;
        }
        return {
            ...snapshot,
            runtime: { ...snapshot.runtime, apiRetry: apiRetryBySessionKey.get(key) ?? null, },
        };
    }
    function sessionKey(params: LCodeTaskTarget): string {
        return `${resolveWorkspaceKey(params)}\u0000${params.sessionId}`;
    }
    return { trackApiRetryFromSessionEvent, withApiRetryRuntime, };
}
function apiRetryFromSessionPayload(payload: Record<string, unknown>): LCodeSessionApiRetryStatus | null | undefined {
    if ("apiRetry" in payload) {
        return normalizeLCodeApiRetryStatus(payload.apiRetry);
    }
    const runtimeRetry = normalizeLCodeApiRetryStatus(asRecord(payload.runtime).apiRetry);
    if (runtimeRetry !== undefined) {
        return runtimeRetry;
    }
    const metaRetry = normalizeLCodeApiRetryStatus(asRecord(asRecord(payload._meta).lcode).apiRetry);
    if (metaRetry !== undefined) {
        return metaRetry;
    }
    return (lcodeApiRetryFromStreamRecoveryPayload(payload) ??
        lcodeApiRetryFromModelNetworkStatusPayload(payload));
}
function asRecord(value: unknown): Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
}
