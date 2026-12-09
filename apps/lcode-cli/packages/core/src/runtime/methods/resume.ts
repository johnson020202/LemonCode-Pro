import { restorePermissionGrantMarker } from "../helpers/permission-grant-resume.js";
import { executionStateSchema, resolveExecutionState } from "@lcode/shared";
import { SESSION_ENTRY_EXECUTION_STATE } from "@lcode/contracts";
import { CoreErrorType, HookEventName, SessionEventType, createCoreError, traceContextToLogContext, activeSessionMessages, hydrateReadFileStateFromSession, hydrateMessageHistoryFromSession, MessageHistoryImpl } from "../deps.js";
import type { TurnId, TurnState, ToolSchedule } from "../deps.js";
import { getLatestActiveSessionMessageId } from "../helpers/index.js";
import type { ResumeSessionOptions, ResumeSessionResult } from "../types.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { announceSessionShellEnvironmentNoticeAfterResume, getSessionShellSelection, restoreSessionShellEnvironmentSelectionForResume } from "./session-shell-environment.js";
import { repairPersistedRemoteSessionPaths } from "../helpers/persisted-remote-session-path-repair.js";
import { restoreWorkspaceCheckpointEntries, restoreWorkspaceFileRewindEntries } from "./workspace-checkpoint-persistence.js";
import { mainTurnCacheHitAggregateFromMessages } from "./turn-model-step-usage.js";
import { acquireCheckoutExecutionLease } from "./checkout-execution-lease.js";
import { syncPersistedSessionTitleForResume, extractPersistedEnvInfo } from "./resume-session-context.js";
export { readSessionTodosForContext, readSessionTargetForContext, injectTargetStateIntoMessageHistory } from "./resume-session-context.js";
export function toScheduleState(this: AgentRuntimeInternal, schedule: ToolSchedule): TurnState["scheduledTools"] {
    return {
        items: schedule.items.map((item) => ({ toolCallId: item.toolCallId, dependencies: item.dependencies, canRunParallel: item.canRunParallel, })),
        parallelGroups: schedule.parallelGroups,
        executionOrder: schedule.executionOrder,
    };
}
export async function resumeFromStore(this: AgentRuntimeInternal, options?: ResumeSessionOptions): Promise<ResumeSessionResult> {
    if (!this.sessionStore) {
        throw createCoreError(CoreErrorType.ConfigurationError, "Cannot resume session without a session store", { recoverable: false });
    }
    const traceContext = options?.traceContext ?? this.rootTraceContext;
    const persistedSession = await this.sessionStore.getSession(this.sessionId);
    if (!persistedSession || persistedSession.time.archived !== undefined) {
        throw createCoreError(CoreErrorType.SessionNotFound, `Session not found: ${this.sessionId}`, { context: { sessionId: this.sessionId }, recoverable: true, });
    }
    const session = await repairPersistedRemoteSessionPaths(this.sessionStore, persistedSession, {
        onPersistenceFailure: (error) => {
            this.logger?.warn("Session path repair persistence failed; using in-memory repair", {
                ...traceContextToLogContext(traceContext),
                errorMessage: error instanceof Error ? error.message : String(error),
                event: "session.path_repair.persist_failed",
                module: "core.runtime",
                sessionId: this.sessionId,
            });
        },
    });
    const messages = options?.persistedMessages ??
        (await this.sessionStore.messages({ sessionID: this.sessionId, }));
    const rewindTargetMessageId = session.revert?.targetMessageID;
    const rewindCreatedMessageId = session.revert?.createdMessageID;
    const rewindKeptMessageIds = session.revert?.keptMessageIDs;
    const branchCutAfterMessageId = session.revert?.branchCutAfterMessageID;
    this.branchGeneration = session.revert?.branchGeneration ?? 0;
    this.runtimeTaskRegistry.setActiveBranchGeneration?.(this.branchGeneration);
    if (messages.length === 0) {
        this.logger?.warn("Session resume loaded zero persisted messages", {
            ...traceContextToLogContext(traceContext),
            directory: session.directory,
            event: "session.resume.persisted_messages_zero",
            module: "core.runtime",
            rewindCreatedMessageId,
            rewindKeptMessageCount: rewindKeptMessageIds?.length ?? 0,
            rewindTargetMessageId,
            sessionId: this.sessionId,
        });
    }
    const persistedEnvInfo = extractPersistedEnvInfo(messages);
    if (persistedEnvInfo) {
        this.config.envInfo = persistedEnvInfo;
    }
    const shellRestore = await restoreSessionShellEnvironmentSelectionForResume(this, { currentSelection: getSessionShellSelection(this), traceContext, });
    this.workingDirectory = session.directory;
    this.config.taskType = session.taskType;
    if (this.config.memory) {
        this.config.memory.workspaceIdentity = session.workspaceID
            ? String(session.workspaceID)
            : undefined;
    }
    this.messageHistory = new MessageHistoryImpl();
    this.contextBuilder = null;
    this.contextInitialized = false;
    this.lastEmittedLocalDate = undefined;
    const readFileStateHydration = await hydrateReadFileStateFromSession({
        branchCutAfterMessageId,
        messages,
        readFileState: this.readFileState,
        rewindCreatedMessageId,
        rewindKeptMessageIds,
        rewindTargetMessageId,
        workingDirectory: this.workingDirectory,
        workspaceRoot: this.workspaceRoot,
    });
    await this.ensureContextInitialized(traceContext);
    const recoveredCompactTimelineCount = await this.recoverInterruptedCompactTimelines(messages, traceContext);
    const hydration = await hydrateMessageHistoryFromSession({
        artifactStore: this.artifactStore,
        branchCutAfterMessageId,
        history: this.messageHistory,
        messages,
        rewindCreatedMessageId,
        rewindKeptMessageIds,
        rewindTargetMessageId,
    });
    announceSessionShellEnvironmentNoticeAfterResume(this, { persistedEnvInfo, restore: shellRestore, });
    const activeMessages = activeSessionMessages(messages, { branchCutAfterMessageId, rewindCreatedMessageId, rewindKeptMessageIds, rewindTargetMessageId, });
    const timelineActiveMessages = activeSessionMessages(messages, {
        branchCutAfterMessageId,
        includeCompactPreservedSegment: false,
        rewindCreatedMessageId,
        rewindKeptMessageIds,
        rewindTargetMessageId,
    });
    const latestAssistant = [...timelineActiveMessages]
        .reverse()
        .find((message) => message.info.role === "assistant");
    this.latestConversationMessageId = getLatestActiveSessionMessageId(timelineActiveMessages);
    this.latestAssistantMessageId = latestAssistant?.info.id;
    this.latestAssistantTurnId = latestAssistant?.info.anchor?.turnId as TurnId | undefined;
    this.lastAssistantCompletedAtMs =
        latestAssistant && "completed" in latestAssistant.info.time
            ? latestAssistant.info.time.completed
            : undefined;
    await restoreWorkspaceCheckpointEntries(this, traceContext);
    await restoreWorkspaceFileRewindEntries(this, traceContext);
    const restoredEvents = await this.eventStore.getEvents(this.sessionId);
    const restoredModeEvents = restoredEvents.filter((event) => event.type === SessionEventType.SessionCreated ||
        event.type === SessionEventType.SessionModeChanged);
    const restoredMode = restoredModeEvents.length > 0 ? this.eventReducer.reduce(restoredModeEvents).mode : undefined;
    const resolvedMode = options?.modeOverride ?? restoredMode ?? session.permission?.mode;
    if (resolvedMode !== undefined) {
        Object.assign(this.config, resolveExecutionState({ mode: resolvedMode }));
    }
    const executionEntries = await this.sessionStore.sessionEntries?.({ sessionID: this.sessionId, type: SESSION_ENTRY_EXECUTION_STATE, });
    const savedExecution = executionStateSchema.safeParse(executionEntries?.at(-1)?.data);
    if (savedExecution.success && options?.modeOverride === undefined) {
        Object.assign(this.config, savedExecution.data);
    }
    await restorePermissionGrantMarker(this, traceContext);
    this.mainTurnCacheHitAggregate = mainTurnCacheHitAggregateFromMessages({ activeMessages, persistedMessages: messages, });
    this.turnNumber = activeMessages.filter((message) => message.info.role === "user" && !message.info.summary).length;
    this.sessionPersisted = true;
    await syncPersistedSessionTitleForResume.call(this, { restoredEvents, session, traceContext, });
    await this.discardPersistedPendingSteerInputs(traceContext);
    const recoveredSteerInputCount = 0;
    const resumedTodos = await this.readSessionTodosForContext(traceContext);
    const resumedTarget = await this.readSessionTargetForContext(traceContext);
    this.injectTargetStateIntoMessageHistory(resumedTarget);
    await this.executionFailoverPolicyPort.reset();
    const resumedEvent = this.createEvent(SessionEventType.SessionResumed, {
        directory: session.directory,
        interruptedToolCount: hydration.interruptedToolCount,
        messageCount: hydration.messageCount,
        partCount: hydration.partCount,
        recoveredCompactTimelineCount,
        recoveredSteerInputCount,
        resumedTodoCount: resumedTodos.length,
        resumedTarget: resumedTarget?.status,
    }, traceContext);
    await this.appendEvent(resumedEvent, traceContext);
    const checkoutLease = await acquireCheckoutExecutionLease(this, `resume:${traceContext.traceId}`, options?.abortSignal ?? new AbortController().signal);
    try {
        const sessionStartHookResult = await this.runSessionStartHooks("resume", traceContext, options?.abortSignal);
        this.injectHookAdditionalContextIntoMessageHistory(HookEventName.SessionStart, sessionStartHookResult.additionalContexts);
    }
    finally {
        await checkoutLease?.release();
    }
    if (messages.length > 0 && activeMessages.length === 0) {
        this.logger?.warn("Session resume produced zero active messages", {
            ...traceContextToLogContext(traceContext),
            activeMessageCount: activeMessages.length,
            appliedMessageCount: hydration.appliedMessageCount,
            directory: session.directory,
            event: "session.resume.active_messages_zero",
            hydrationMessageCount: hydration.messageCount,
            module: "core.runtime",
            persistedMessageCount: messages.length,
            recoveredCompactTimelineCount,
            rewindCreatedMessageId,
            rewindKeptMessageCount: rewindKeptMessageIds?.length ?? 0,
            sessionId: this.sessionId,
            rewindTargetMessageId,
        });
    }
    if (activeMessages.length > 0 && hydration.appliedMessageCount === 0) {
        this.logger?.warn("Session resume applied zero history messages", {
            ...traceContextToLogContext(traceContext),
            activeMessageCount: activeMessages.length,
            directory: session.directory,
            event: "session.resume.applied_messages_zero",
            hydrationMessageCount: hydration.messageCount,
            module: "core.runtime",
            persistedMessageCount: messages.length,
            recoveredCompactTimelineCount,
            rewindCreatedMessageId,
            rewindKeptMessageCount: rewindKeptMessageIds?.length ?? 0,
            rewindTargetMessageId,
            sessionId: this.sessionId,
        });
    }
    this.logger?.info("Session resumed", {
        ...traceContextToLogContext(traceContext),
        appliedMessageCount: hydration.appliedMessageCount,
        directory: session.directory,
        event: "session.resumed",
        interruptedToolCount: hydration.interruptedToolCount,
        messageCount: hydration.messageCount,
        module: "core.runtime",
        partCount: hydration.partCount,
        readFileStateRestoredCount: readFileStateHydration.restoredCount,
        readFileStateSkippedRangeReadCount: readFileStateHydration.skippedRangeReadCount,
        readFileStateSkippedUnreadableEditCount: readFileStateHydration.skippedUnreadableEditCount,
        recoveredCompactTimelineCount,
        resumedTodoCount: resumedTodos.length,
        resumedTargetStatus: resumedTarget?.status,
        sessionId: this.sessionId,
        status: "completed",
    });
    return {
        ...hydration,
        directory: session.directory,
        persistedMessagesReloadRequired: recoveredCompactTimelineCount > 0,
        readFileStateRestoredCount: readFileStateHydration.restoredCount,
        readFileStateSkippedRangeReadCount: readFileStateHydration.skippedRangeReadCount,
        readFileStateSkippedUnreadableEditCount: readFileStateHydration.skippedUnreadableEditCount,
        traceId: traceContext.traceId,
    };
}
