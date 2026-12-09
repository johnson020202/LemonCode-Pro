import type { V4GatewayHost } from "../lcode-protocol-v4/v4-gateway.js";
import { parseRemoteWorkspaceIdentity, lcodeWorkspaceRefSchema } from "@lcode/shared";
import { type SessionSummary } from "@lcode/shared/lcode-protocol-v4";
import { TASK_LIST_SESSION_TYPES, isTaskListSessionType } from "../lcode-protocol-v4/task-list-session-membership.js";
import type { SessionId, WorkspaceId } from "@lcode/contracts";
import { buildLiveWorkspaceConfigStateV4 } from "./v4-workspace-config.js";
import { resolveSessionModelContextWindow } from "./workspace-model-runtime.js";
import { readSessionContextUsage } from "./server-operations.js";
import type { LCodeProtocolAgentServerContext } from "./server-types.js";
import { cloneModelSelection } from "./v4-bridge-model-selection.js";
import { sessionUsageSeedFromRuntimeContextUsage } from "./v4-bridge-hydration.js";
function normalizeStoredTitleSource(source: string | undefined): NonNullable<SessionSummary["titleSource"]> {
    if (source === "custom")
        return "custom";
    if (source === "default")
        return "default";
    return "generated";
}
export function createV4SessionIndexHost(context: LCodeProtocolAgentServerContext): Pick<V4GatewayHost, "getSessionMemoryEnabled" | "getSessionConfigSeed" | "getSessionUsageSeed" | "getSessionWorkspaceId" | "getSessionIndexMeta" | "listWorkspaceSessionIds" | "isDraftSession" | "getWorkspaceConfig" | "getStoredSessionSummaries" | "refreshLegacySessionSummaries"> {
    const loadStoredSessionSummaries = createStoredSessionSummaryReader(context);
    return {
        getSessionMemoryEnabled: (sessionId) => context.sessions.get(sessionId)?.memoryEnabled,
        getSessionConfigSeed: (sessionId) => {
            const record = context.sessions.get(sessionId);
            if (!record)
                return null;
            const selection = record.app.runtime.getSessionModelSelection() ?? record.restoredModelSelection;
            return {
                executionWorkspace: record.workspace,
                modelSelection: cloneModelSelection(selection),
                provider: selection?.providerId ?? "",
                model: selection?.modelId ?? "",
                thought: selection?.options?.reasoningLevel ?? "",
                thoughtLevels: selection
                    ? (record.app
                        .listModels()
                        .find((model) => model.ref.providerId === selection.providerId &&
                        model.ref.modelId === selection.modelId)
                        ?.reasoning?.levels.map((level) => level.value) ?? [])
                    : [],
                mode: record.app.getMode(),
                planEnabled: record.app.runtime.getPlanEnabled(),
                ...(record.app.runtime.lastPermissionGrantId
                    ? { permissionGrant: { interactionId: record.app.runtime.lastPermissionGrantId } }
                    : {}),
            };
        },
        getSessionUsageSeed: async (sessionId, persistedMessages) => {
            const record = context.sessions.get(sessionId);
            if (!record)
                return null;
            const contextUsage = await readSessionContextUsage(context, sessionId, persistedMessages);
            return sessionUsageSeedFromRuntimeContextUsage(contextUsage, resolveSessionModelContextWindow(context, record), persistedMessages);
        },
        getSessionWorkspaceId: (sessionId) => {
            const record = context.sessions.get(sessionId);
            return !record || !isTaskListSessionType(record.taskType)
                ? null
                : record.workspace.originWorkspaceIdentity?.trim() ||
                    record.workspace.originWorkspacePath ||
                    record.workspace.workspaceKey;
        },
        getSessionIndexMeta: (sessionId) => {
            const record = context.sessions.get(sessionId);
            if (!record)
                return null;
            return {
                createdAt: record.createdAt,
                lastActivityAt: record.updatedAt,
                ...(record.workspace.executionBindingId
                    ? { executionBindingId: record.workspace.executionBindingId }
                    : {}),
                ...(record.parentSessionId ? { parentSessionId: String(record.parentSessionId) } : {}),
            };
        },
        listWorkspaceSessionIds: (workspaceId) => [...context.sessions.values()]
            .filter((record) => isTaskListSessionType(record.taskType) &&
            (record.workspace.originWorkspaceIdentity?.trim() ||
                record.workspace.originWorkspacePath ||
                record.workspace.workspaceKey) === workspaceId)
            .map((record) => record.app.sessionId),
        isDraftSession: (sessionId) => context.sessions.get(sessionId)?.persistence === "deferred",
        getWorkspaceConfig: (workspaceId) => buildLiveWorkspaceConfigStateV4(context, workspaceId),
        getStoredSessionSummaries: loadStoredSessionSummaries,
        refreshLegacySessionSummaries: (workspaceId, legacyTaskIds) => parseRemoteWorkspaceIdentity(workspaceId)
            ? loadStoredSessionSummaries(workspaceId, legacyTaskIds)
            : null,
    };
}
function createStoredSessionSummaryReader(context: LCodeProtocolAgentServerContext) {
    const loadStoredSessionSummaries = async (workspaceId: string, legacyTaskIds?: readonly string[]) => {
        if (!context.deps.sessionStore)
            return [];
        try {
            const parsedRemote = parseRemoteWorkspaceIdentity(workspaceId);
            const persistedWorkspacePath = parsedRemote?.workspacePath ?? workspaceId;
            if (parsedRemote &&
                legacyTaskIds &&
                legacyTaskIds.length > 0 &&
                context.deps.sessionStore.claimLegacySessionWorkspace) {
                try {
                    const claimedCount = await context.deps.sessionStore.claimLegacySessionWorkspace({
                        sessionIDs: legacyTaskIds as SessionId[],
                        directory: persistedWorkspacePath,
                        workspaceID: workspaceId as WorkspaceId,
                    });
                    if (claimedCount > 0) {
                        context.logger?.info("legacy remote sessions claimed by task-index allowlist", {
                            claimedCount,
                            event: "lcode_protocol.v4.sessions_index_legacy_remote_claimed",
                            module: "bootstrap.lcode_protocol",
                            workspaceId,
                        });
                    }
                }
                catch (error) {
                    context.logger?.warn("legacy remote sessions claim failed; continuing strict load", {
                        error: error instanceof Error ? error.message : String(error),
                        event: "lcode_protocol.v4.sessions_index_legacy_remote_claim_failed",
                        module: "bootstrap.lcode_protocol",
                        workspaceId,
                    });
                }
            }
            const stored = await context.deps.sessionStore.listSessions({
                includeWorktreeOrigins: true,
                directory: persistedWorkspacePath,
                includeArchived: false,
                limit: 200,
                taskTypes: [...TASK_LIST_SESSION_TYPES],
                workspaceID: parsedRemote ? (workspaceId as WorkspaceId) : null,
            });
            return await Promise.all(stored.map(async (session) => {
                const entries = (await context.deps.sessionStore!.sessionEntries?.({ sessionID: session.id, type: "runtime/worktree_binding", })) ?? [];
                const binding = lcodeWorkspaceRefSchema.safeParse(entries.at(-1)?.data);
                return {
                    sessionId: String(session.id),
                    workspaceId,
                    ...(binding.success && binding.data.executionBindingId
                        ? { executionBindingId: binding.data.executionBindingId }
                        : {}),
                    ...(session.parentID ? { parentSessionId: String(session.parentID) } : {}),
                    title: session.title ?? "",
                    titleSource: normalizeStoredTitleSource(session.titleSource),
                    phase: "completedSuccess" as const,
                    sessionEnded: true,
                    hasBackgroundWork: false,
                    lastActivityAt: session.time?.updated ?? 0,
                    createdAt: session.time?.created ?? 0,
                };
            }));
        }
        catch (error) {
            context.logger?.warn("sessions-index stored summaries failed", {
                error: error instanceof Error ? error.message : String(error),
                event: "lcode_protocol.v4.sessions_index_stored_failed",
                module: "bootstrap.lcode_protocol",
            });
            return [];
        }
    };
    return loadStoredSessionSummaries;
}
