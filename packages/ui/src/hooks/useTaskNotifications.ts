import { useEffect, useMemo, useRef, useState } from "react";
import type { IPlatformService, TaskNotificationPayload } from "@lcode/shared";
import type { ConversationSnapshot, SessionSummary } from "@lcode/shared/lcode-protocol-v4";
import { useServices } from "@/hooks/useServices.js";
import type { IntlInstance } from "@/i18n/index.js";
import { logger } from "@/logger.js";
import { collectPendingInteractionNotificationPayloads, collectRunningTaskNotificationPayloads, collectTerminalTaskNotificationPayloads } from "@/lib/taskNotificationOrchestrator.js";
import { acquireSessionsIndex, releaseSessionsIndex, type SessionsIndexScope } from "@/v4/sessionsIndexRegistry.js";
import type { SessionsIndexStoreStatus } from "@/v4/sessionsIndexStore.js";
type FormatMessage = IntlInstance["formatMessage"];
type TaskNotificationPlatform = Pick<IPlatformService, "showTaskNotification" | "supportsLiveTaskNotifications">;
interface WorkspaceTerminalTaskNotificationsParams {
    workspacePath: string;
    workspaceIdentity?: string;
    endpointKey?: string | null;
    enabled: boolean;
    rpcReady: boolean;
    platform: TaskNotificationPlatform | null | undefined;
    formatMessage: FormatMessage;
}
interface PendingInteractionTaskNotificationsParams {
    snapshot: ConversationSnapshot | null;
    enabled: boolean;
    platform: TaskNotificationPlatform | null | undefined;
    formatMessage: FormatMessage;
}
interface SessionsIndexNotificationState { signature: string; sessions: readonly SessionSummary[]; status: SessionsIndexStoreStatus; }
function trimOptional(value: string | null | undefined): string | undefined {
    const trimmed = value?.trim();
    return trimmed ? trimmed : undefined;
}
function buildWorkspaceNotificationSignature(params: { workspacePath: string; workspaceIdentity?: string; endpointKey?: string; }): string {
    return [ params.endpointKey ?? "__base__", params.workspaceIdentity ?? "", params.workspacePath, ].join("\0");
}
function toSessionMap(sessions: readonly SessionSummary[]): Map<string, SessionSummary> {
    return new Map(sessions.map((session) => [session.sessionId, session]));
}
function showTaskNotification(platform: TaskNotificationPlatform, payload: TaskNotificationPayload): void {
    try {
        platform.showTaskNotification(payload);
    }
    catch (error) {
        logger.warn("[task-notification] \u89E6\u53D1\u5E73\u53F0\u901A\u77E5\u5931\u8D25", { taskId: payload.taskId, status: payload.status, error, });
    }
}
export function useWorkspaceTerminalTaskNotifications({ workspacePath, workspaceIdentity: rawWorkspaceIdentity, endpointKey: rawEndpointKey, enabled, rpcReady, platform, formatMessage, }: WorkspaceTerminalTaskNotificationsParams): void {
    const { lcodeAgentService } = useServices();
    const workspaceIdentity = trimOptional(rawWorkspaceIdentity);
    const endpointKey = trimOptional(rawEndpointKey);
    const workspaceKey = workspaceIdentity ?? workspacePath;
    const signature = useMemo(() => buildWorkspaceNotificationSignature({ workspacePath, ...(workspaceIdentity ? { workspaceIdentity } : {}), ...(endpointKey ? { endpointKey } : {}), }), [endpointKey, workspaceIdentity, workspacePath]);
    const [indexState, setIndexState] = useState<SessionsIndexNotificationState>({ signature, sessions: [], status: "idle", });
    const previousBySessionIdRef = useRef<Map<string, SessionSummary> | null>(null);
    const runningStartedAtRef = useRef<Map<string, number>>(new Map());
    const runningLastEmittedAtRef = useRef<Map<string, number>>(new Map());
    const sessionsRef = useRef<readonly SessionSummary[]>([]);
    sessionsRef.current = indexState.sessions;
    useEffect(() => {
        previousBySessionIdRef.current = null;
        runningStartedAtRef.current.clear();
        runningLastEmittedAtRef.current.clear();
        setIndexState({ signature, sessions: [], status: "idle" });
    }, [signature]);
    useEffect(() => {
        if (!enabled || !rpcReady || !platform) {
            previousBySessionIdRef.current = null;
            setIndexState({ signature, sessions: [], status: "idle" });
            return;
        }
        const registryScope: SessionsIndexScope = {
            workspaceKey,
            workspacePath,
            ...(workspaceIdentity ? { workspaceIdentity } : {}),
            ...(endpointKey ? { endpointKey } : {}),
        };
        const store = acquireSessionsIndex(registryScope, lcodeAgentService);
        const syncState = () => {
            const nextSessions = store.getSessions();
            const nextStatus = store.getStatus();
            setIndexState((previous) => previous.signature === signature &&
                previous.status === nextStatus &&
                previous.sessions === nextSessions
                ? previous
                : { signature, sessions: nextSessions, status: nextStatus });
        };
        const unsubscribe = store.subscribe(syncState);
        syncState();
        return () => {
            unsubscribe();
            releaseSessionsIndex(registryScope, store);
        };
    }, [
        enabled,
        endpointKey,
        platform,
        rpcReady,
        signature,
        workspaceIdentity,
        workspaceKey,
        workspacePath,
        lcodeAgentService,
    ]);
    useEffect(() => {
        if (!enabled ||
            !platform ||
            indexState.signature !== signature ||
            indexState.status !== "live") {
            return;
        }
        const previousBySessionId = previousBySessionIdRef.current;
        const nextBySessionId = toSessionMap(indexState.sessions);
        if (!previousBySessionId) {
            previousBySessionIdRef.current = nextBySessionId;
            return;
        }
        const payloads = collectTerminalTaskNotificationPayloads({ previousBySessionId, sessions: indexState.sessions, formatMessage, });
        for (const payload of payloads) {
            showTaskNotification(platform, payload);
        }
        if (platform.supportsLiveTaskNotifications) {
            const now = Date.now();
            const runningPayloads = collectRunningTaskNotificationPayloads({
                previousBySessionId,
                sessions: indexState.sessions,
                formatMessage,
                now,
                startedAtBySessionId: runningStartedAtRef.current,
                lastEmittedAtBySessionId: runningLastEmittedAtRef.current,
            });
            for (const payload of runningPayloads) {
                if (!runningStartedAtRef.current.has(payload.taskId)) {
                    runningStartedAtRef.current.set(payload.taskId, payload.startedAt ?? now);
                }
                runningLastEmittedAtRef.current.set(payload.taskId, now);
                showTaskNotification(platform, payload);
            }
            const runningIds = new Set(indexState.sessions
                .filter((session) => session.phase === "running")
                .map((session) => session.sessionId));
            const terminalIds = new Set(payloads.map((payload) => payload.taskId));
            for (const id of runningStartedAtRef.current.keys()) {
                if (runningIds.has(id))
                    continue;
                runningStartedAtRef.current.delete(id);
                runningLastEmittedAtRef.current.delete(id);
                if (!terminalIds.has(id)) {
                    showTaskNotification(platform, {
                        taskId: id,
                        status: "dismiss",
                        title: "",
                        body: "",
                    });
                }
            }
        }
        previousBySessionIdRef.current = nextBySessionId;
    }, [enabled, formatMessage, indexState, platform, signature]);
    useEffect(() => {
        if (!enabled || !platform?.supportsLiveTaskNotifications)
            return;
        const handleVisibilityChange = () => {
            if (document.visibilityState !== "hidden")
                return;
            const sessions = sessionsRef.current;
            if (sessions.length === 0)
                return;
            const now = Date.now();
            const payloads = collectRunningTaskNotificationPayloads({
                previousBySessionId: previousBySessionIdRef.current ?? new Map(),
                sessions,
                formatMessage,
                now,
                startedAtBySessionId: runningStartedAtRef.current,
                lastEmittedAtBySessionId: runningLastEmittedAtRef.current,
                force: true,
            });
            for (const payload of payloads) {
                if (!runningStartedAtRef.current.has(payload.taskId)) {
                    runningStartedAtRef.current.set(payload.taskId, payload.startedAt ?? now);
                }
                runningLastEmittedAtRef.current.set(payload.taskId, now);
                showTaskNotification(platform, payload);
            }
        };
        document.addEventListener("visibilitychange", handleVisibilityChange);
        return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
    }, [enabled, formatMessage, platform]);
}
export function usePendingInteractionTaskNotifications({ snapshot, enabled, platform, formatMessage, }: PendingInteractionTaskNotificationsParams): void {
    const seenRef = useRef<{ sessionId: string; seenRequestIds: Set<string>; } | null>(null);
    useEffect(() => {
        if (!enabled || !snapshot) {
            seenRef.current = null;
            return;
        }
        const currentRequestIds = snapshot.pendingInteractions.map((interaction) => interaction.interactionId);
        const currentSeen = seenRef.current;
        if (!currentSeen || currentSeen.sessionId !== snapshot.sessionId) {
            seenRef.current = { sessionId: snapshot.sessionId, seenRequestIds: new Set(currentRequestIds), };
            return;
        }
        if (platform) {
            const payloads = collectPendingInteractionNotificationPayloads({ snapshot, seenRequestIds: currentSeen.seenRequestIds, formatMessage, });
            for (const payload of payloads) {
                showTaskNotification(platform, payload);
            }
        }
        for (const requestId of currentRequestIds) {
            currentSeen.seenRequestIds.add(requestId);
        }
    }, [enabled, formatMessage, platform, snapshot]);
}
