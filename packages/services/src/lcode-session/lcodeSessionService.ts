import type { ILCodeAgentService } from "#src/lcode-agent/lcodeAgent.js";
import type { LCodeTaskIndexSyncer } from "#src/lcode-agent/lcodeTaskIndexSyncer.js";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import { createSessionTraceId, resolveWorktreeProjectScope, type LCodeSessionStateSnapshot, type LCodeWorkspaceTaskListChanged } from "@lcode/shared";
import type { ILCodeSessionService, LCodeSessionCreateParams, LCodeSessionEventsParams, LCodeSessionListParams, LCodeSessionMessagesParams, LCodeSessionReadParams, LCodeSessionReadWorkspacePresentationParams, LCodeSessionResumeParams, LCodeSessionSetModeParams, LCodeSessionSetModelParams, LCodeSessionSetThoughtLevelParams, LCodeTaskTarget, LCodeSessionWorkspaceTarget } from "#src/lcode-session/lcodeSession.js";
import { formatModelPickerValue } from "#src/lcode-agent/lcodeConfigOptions.js";
import { createLCodeSessionApiRetryRuntimeTracker } from "#src/lcode-session/lcodeSessionApiRetry.js";
import { appendWorkspaceToFilesystemMcpServers } from "#src/session/mcpWorkspaceScope.js";
import { repairEmptyImportedClaudeSessionSnapshot } from "#src/lcode-session/importedClaudeSessionRepair.js";
import { createLCodeDeferredDraftRegistry } from "#src/lcode-session/lcodeSessionDraftRegistry.js";
import type { CuaProductMcpServerResolver } from "#src/cua-permission-broker/index.js";
const logger = createServiceLogger("lcode-session-service");
interface CreateLCodeSessionServiceOptions {
    agentService: ILCodeAgentService;
    taskIndexSyncer?: LCodeTaskIndexSyncer;
    cuaProductMcpServerResolver?: CuaProductMcpServerResolver;
    resolveWorkspaceSourceFolders?: (workspacePath: string, workspaceIdentity?: string) => Promise<readonly string[]>;
}
export function createLCodeSessionService({ agentService, taskIndexSyncer, cuaProductMcpServerResolver, resolveWorkspaceSourceFolders, }: CreateLCodeSessionServiceOptions): ILCodeSessionService {
    const { withApiRetryRuntime } = createLCodeSessionApiRetryRuntimeTracker();
    const deferredDraftSessions = createLCodeDeferredDraftRegistry();
    function notifySyncer(target: LCodeTaskTarget, options?: { includeSnapshot?: boolean; }): void {
        if (!taskIndexSyncer) {
            return;
        }
        taskIndexSyncer.ensureSessionSubscription({ workspacePath: target.workspacePath, workspaceIdentity: target.workspaceIdentity, sessionId: target.sessionId, }, options);
    }
    function getSessionSnapshotDiagnostics(snapshot: LCodeSessionStateSnapshot) {
        const messages = Array.isArray(snapshot.messages) ? snapshot.messages : [];
        const pendingRequestIds = Array.isArray(snapshot.runtime.pendingRequestIds)
            ? snapshot.runtime.pendingRequestIds
            : [];
        return {
            activeTurnId: snapshot.runtime.activeTurnId ?? null,
            eventSeq: snapshot.runtime.eventSeq,
            messageCount: messages.length,
            pendingRequestCount: pendingRequestIds.length,
            sessionStatus: snapshot.session.status,
            stateRevision: snapshot.runtime.stateRevision,
        };
    }
    function readSnapshotAvailableThoughtLevels(snapshot: LCodeSessionStateSnapshot): Set<string> | null {
        const thoughtLevel = snapshot.settings.thoughtLevel;
        if (!thoughtLevel.enabled) {
            return new Set();
        }
        const available = Array.isArray(thoughtLevel.available)
            ? (thoughtLevel.available as readonly unknown[])
            : [];
        if (available.length === 0) {
            return null;
        }
        const values = available
            .map((option) => {
            if (typeof option === "string") {
                return option.trim();
            }
            if (typeof option === "object" && option !== null && "value" in option) {
                const value = (option as { value?: unknown; }).value;
                return typeof value === "string" ? value.trim() : "";
            }
            return "";
        })
            .filter((value) => value.length > 0);
        return values.length > 0 ? new Set(values) : null;
    }
    function canReplayThoughtLevelFromResumeSnapshot(params: { snapshot: LCodeSessionStateSnapshot; thoughtLevel: string; }): boolean {
        const availableThoughtLevels = readSnapshotAvailableThoughtLevels(params.snapshot);
        return availableThoughtLevels === null || availableThoughtLevels.has(params.thoughtLevel);
    }
    async function broadcastSnapshot(snapshot: LCodeSessionStateSnapshot, tag: string, options: {
        modelOverride?: string;
        thoughtLevelOverride?: string;
        moveGroupedTaskToTop?: boolean;
        broadcastReason: LCodeWorkspaceTaskListChanged["reason"];
    }): Promise<void> {
        if (!taskIndexSyncer) {
            return;
        }
        try {
            logger.debug(undefined, `[list-refresh-trace] broadcastSnapshot tag=${tag} taskId=${snapshot.session.sessionId}`);
            await taskIndexSyncer.syncSnapshotAndBroadcast(snapshot, options);
        }
        catch (error) {
            logger.warn(undefined, `[lcode-session-service] ${tag} syncSnapshotAndBroadcast 失败 taskId=${snapshot.session.sessionId}`, error);
        }
    }
    async function repairEmptyImportedClaudeSession(snapshot: LCodeSessionStateSnapshot, params: LCodeSessionResumeParams | LCodeSessionReadParams): Promise<LCodeSessionStateSnapshot> {
        return withApiRetryRuntime(await repairEmptyImportedClaudeSessionSnapshot({ agentService, snapshot, target: params, }));
    }
    async function withResolvedMcpServers<T extends LCodeSessionCreateParams | LCodeSessionResumeParams>(params: T): Promise<T> {
        const sourceFolderPaths = resolveWorkspaceSourceFolders
            ? await resolveWorkspaceSourceFolders(params.workspacePath, params.workspaceIdentity)
            : [params.workspacePath];
        const mcpServers = appendWorkspaceToFilesystemMcpServers(params.mcpServers, [ params.workspacePath, ...sourceFolderPaths, ]);
        const resolvedMcpServers = cuaProductMcpServerResolver
            ? await cuaProductMcpServerResolver.resolveMcpServers(mcpServers, { workspacePath: params.workspacePath, })
            : mcpServers;
        if (resolvedMcpServers === params.mcpServers) {
            return params;
        }
        return { ...params, mcpServers: resolvedMcpServers };
    }
    return {
        async initializeWorkspace(params: LCodeSessionWorkspaceTarget) {
            const result = await agentService.initialize(params);
            if (result.available && taskIndexSyncer) {
                taskIndexSyncer.ensureWorkspaceSubscription({ workspacePath: params.workspacePath, workspaceIdentity: params.workspaceIdentity, });
            }
            return result;
        },
        getWorkspaceRuntimeIdentity(params: LCodeSessionWorkspaceTarget) {
            return agentService.getWorkspaceRuntimeIdentity(params);
        },
        readWorkspacePresentation(params: LCodeSessionReadWorkspacePresentationParams) {
            return agentService.readWorkspacePresentation(params);
        },
        async createSession(params: LCodeSessionCreateParams) {
            const startedAt = Date.now();
            const sessionTraceId = params.sessionTraceId ?? createSessionTraceId();
            const agentParams = await withResolvedMcpServers({ ...params, sessionTraceId });
            logger.info(sessionTraceId, "[lcode-session-service] createSession \u5206\u914D session trace", {
                persistence: agentParams.persistence,
                workspaceIdentity: agentParams.workspaceIdentity,
                workspacePath: agentParams.workspacePath,
            });
            const snapshot = await agentService.createSession(agentParams);
            logger.info(sessionTraceId, "[lcode-session-service] createSession agent \u8FD4\u56DE", {
                durationMs: Date.now() - startedAt,
                mcpServerCount: agentParams.mcpServers?.length ?? 0,
                persistence: agentParams.persistence,
                snapshotTraceId: snapshot.session.traceId ?? null,
                sessionId: snapshot.session.sessionId,
                workspaceIdentity: agentParams.workspaceIdentity,
                workspacePath: agentParams.workspacePath,
            });
            if (agentParams.persistence === "deferred") {
                deferredDraftSessions.remember(agentParams, snapshot);
                return snapshot;
            }
            notifySyncer({ ...resolveWorktreeProjectScope(snapshot.session.workspace), sessionId: snapshot.session.sessionId, });
            const snapshotWithRuntime = withApiRetryRuntime(snapshot);
            const broadcastStartedAt = Date.now();
            await broadcastSnapshot(snapshotWithRuntime, "createSession", { moveGroupedTaskToTop: true, broadcastReason: "task_meta_changed", });
            logger.info(sessionTraceId, "[lcode-session-service] createSession task index \u540C\u6B65\u5B8C\u6210", {
                broadcastDurationMs: Date.now() - broadcastStartedAt,
                durationMs: Date.now() - startedAt,
                sessionId: snapshot.session.sessionId,
                workspaceIdentity: params.workspaceIdentity,
                workspacePath: params.workspacePath,
            });
            return snapshotWithRuntime;
        },
        async resumeSession(params: LCodeSessionResumeParams) {
            const startedAt = Date.now();
            const { broadcastSnapshot: shouldBroadcastSnapshot = true, ...resumeParams } = params;
            const agentParams = await withResolvedMcpServers(resumeParams);
            let snapshot = await repairEmptyImportedClaudeSession(withApiRetryRuntime(await agentService.resumeSession(agentParams)), agentParams);
            const requestedThoughtLevelOverride = agentParams.thoughtLevel?.trim();
            let thoughtLevelOverride = requestedThoughtLevelOverride;
            if (requestedThoughtLevelOverride &&
                snapshot.settings.thoughtLevel.current !== requestedThoughtLevelOverride) {
                if (!canReplayThoughtLevelFromResumeSnapshot({ snapshot, thoughtLevel: requestedThoughtLevelOverride, })) {
                    thoughtLevelOverride = undefined;
                    logger.warn(undefined, "[lcode-session-service] resumeSession \u8DF3\u8FC7\u4E0D\u652F\u6301\u7684 task \u601D\u8003\u5F3A\u5EA6", {
                        availableThoughtLevels: Array.from(readSnapshotAvailableThoughtLevels(snapshot) ?? []),
                        requestedThoughtLevel: requestedThoughtLevelOverride,
                        sessionId: agentParams.sessionId,
                        snapshotThoughtLevel: snapshot.settings.thoughtLevel.current ?? null,
                        workspaceIdentity: agentParams.workspaceIdentity ?? null,
                        workspacePath: agentParams.workspacePath,
                    });
                }
            }
            if (thoughtLevelOverride && snapshot.settings.thoughtLevel.current !== thoughtLevelOverride) {
                logger.info(undefined, "[lcode-session-service] resumeSession \u91CD\u653E task \u601D\u8003\u5F3A\u5EA6", {
                    requestedThoughtLevel: thoughtLevelOverride,
                    sessionId: agentParams.sessionId,
                    snapshotThoughtLevel: snapshot.settings.thoughtLevel.current ?? null,
                    workspaceIdentity: agentParams.workspaceIdentity ?? null,
                    workspacePath: agentParams.workspacePath,
                });
                snapshot = await repairEmptyImportedClaudeSession(withApiRetryRuntime(await agentService.setThoughtLevel({
                    workspacePath: agentParams.workspacePath,
                    workspaceIdentity: agentParams.workspaceIdentity,
                    sessionId: agentParams.sessionId,
                    thoughtLevel: thoughtLevelOverride,
                })), agentParams);
            }
            const agentDurationMs = Date.now() - startedAt;
            notifySyncer(agentParams, { includeSnapshot: shouldBroadcastSnapshot });
            const broadcastStartedAt = Date.now();
            const modelOverride = agentParams.model
                ? formatModelPickerValue(agentParams.model)
                : undefined;
            const syncOptions = modelOverride || thoughtLevelOverride
                ? {
                    ...(modelOverride ? { modelOverride } : {}),
                    ...(thoughtLevelOverride ? { thoughtLevelOverride } : {}),
                }
                : undefined;
            if (shouldBroadcastSnapshot) {
                await broadcastSnapshot(snapshot, "resumeSession", { ...syncOptions, broadcastReason: "task_status_changed", });
            }
            else if (modelOverride && taskIndexSyncer) {
                await taskIndexSyncer.syncTaskModel({
                    workspacePath: agentParams.workspacePath,
                    workspaceIdentity: agentParams.workspaceIdentity,
                    sessionId: agentParams.sessionId,
                }, modelOverride);
            }
            logger.info(undefined, "[lcode-session-service] resumeSession \u5386\u53F2\u6062\u590D\u5B8C\u6210", {
                agentDurationMs,
                broadcastDurationMs: shouldBroadcastSnapshot ? Date.now() - broadcastStartedAt : 0,
                broadcastSnapshot: shouldBroadcastSnapshot,
                durationMs: Date.now() - startedAt,
                mcpServerCount: agentParams.mcpServers?.length ?? 0,
                sessionId: agentParams.sessionId,
                snapshot: getSessionSnapshotDiagnostics(snapshot),
                workspaceIdentity: agentParams.workspaceIdentity ?? null,
                workspacePath: agentParams.workspacePath,
            });
            return snapshot;
        },
        listSessions(params: LCodeSessionListParams) {
            return agentService.listSessions(params);
        },
        async readSession(params: LCodeSessionReadParams) {
            const startedAt = Date.now();
            const snapshot = await repairEmptyImportedClaudeSession(withApiRetryRuntime(await agentService.readSession(params)), params);
            logger.info(undefined, "[lcode-session-service] readSession \u5386\u53F2\u5FEB\u7167\u8BFB\u53D6\u5B8C\u6210", {
                deliveryKind: params.deliveryKind,
                durationMs: Date.now() - startedAt,
                messageLimit: params.messageLimit ?? null,
                sessionId: params.sessionId,
                snapshot: getSessionSnapshotDiagnostics(snapshot),
                workspaceIdentity: params.workspaceIdentity ?? null,
                workspacePath: params.workspacePath,
            });
            return snapshot;
        },
        readSessionMessages(params: LCodeSessionMessagesParams) {
            return agentService.readSessionMessages(params);
        },
        startDeviceSync(params: LCodeTaskTarget) {
            return agentService.startDeviceSync({ ...params, workspaceKey: params.workspaceIdentity?.trim() || params.workspacePath, });
        },
        stopDeviceSync(params: LCodeTaskTarget) {
            return agentService.stopDeviceSync(params);
        },
        readSessionEvents(params: LCodeSessionEventsParams) {
            return agentService.readSessionEvents(params);
        },
        promoteDeferredDraftSession(params: LCodeTaskTarget) {
            const wasDeferredDraft = deferredDraftSessions.has(params);
            deferredDraftSessions.forget(params);
            if (!wasDeferredDraft) {
                return Promise.resolve();
            }
            notifySyncer(params);
            logger.info(undefined, "[lcode-session-service] deferred draft session \u5DF2\u63D0\u5347\u4E3A task", {
                sessionId: params.sessionId,
                workspaceIdentity: params.workspaceIdentity ?? null,
                workspacePath: params.workspacePath,
            });
            return Promise.resolve();
        },
        closeSession(params: LCodeTaskTarget) {
            deferredDraftSessions.forget(params);
            return agentService.closeSession(params).then(() => undefined);
        },
        async closeDeferredDraftSession(params: LCodeTaskTarget) {
            try {
                const closed = await agentService.closeSession({ ...params, expectedPersistence: "deferred", });
                if (closed) {
                    deferredDraftSessions.forget(params);
                }
                return closed;
            }
            catch (error) {
                logger.warn(undefined, "[lcode-session-service] \u6761\u4EF6\u5173\u95ED deferred draft \u5931\u8D25\uFF0C\u4FDD\u7559\u65E7 session", {
                    error: error instanceof Error ? error.message : String(error),
                    sessionId: params.sessionId,
                    workspaceIdentity: params.workspaceIdentity ?? null,
                    workspacePath: params.workspacePath,
                });
                return false;
            }
        },
        async setModel(params: LCodeSessionSetModelParams) {
            const isDeferredDraft = deferredDraftSessions.has(params);
            if (!isDeferredDraft) {
                notifySyncer(params);
            }
            const snapshot = withApiRetryRuntime(await agentService.setModel(params));
            if (isDeferredDraft) {
                return snapshot;
            }
            await broadcastSnapshot(snapshot, "setModel", { modelOverride: formatModelPickerValue(params.model), broadcastReason: "task_model_changed", });
            return snapshot;
        },
        async setThoughtLevel(params: LCodeSessionSetThoughtLevelParams) {
            return withApiRetryRuntime(await agentService.setThoughtLevel(params));
        },
        async setMode(params: LCodeSessionSetModeParams) {
            return withApiRetryRuntime(await agentService.setMode(params));
        },
    };
}
