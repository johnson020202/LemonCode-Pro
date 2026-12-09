import { repairSubagentTaskIndex } from "#src/lcode-agent/repairSubagentTaskIndex.js";
import { deriveLCodeTaskStatusFromSessionSnapshot, generateTraceId, getLCodeUserVisibleMessages, isLCodeGoalContinuationReminderText, isLCodeModelOnlySyntheticUserMessage, resolveWorkspaceKey, resolveWorktreeProjectScope, resolveLCodeVisibleSessionTitle, LCODE_AGENT_PROVIDER_NOT_READY_CODE, LCODE_AGENT_PROVIDER, type LCodeTaskGoal, type LCodeTaskMode, type LCodeTaskMeta, type LCodeMessagePart, type LCodeSessionMode, type LCodeSessionStateSnapshot, type LCodeWorkspaceEvent, type LCodeWorkspaceTaskListChanged } from "@lcode/shared";
import { PROTOCOL_V4_LIMITS, sessionsIndexTopic, sessionsIndexTopicFrameSchema, workspaceConfigTopic, workspaceConfigTopicFrameSchema, TopicWireFrameAssembler, type SessionPhase, type SessionSummary, type SessionsIndexTopicFrame, type SessionsIndexTopicWireCandidate, type V4SessionsIndexSubscribeResult, type V4WorkspaceConfigSubscribeResult, type WorkspaceConfigTopicFrame, type WorkspaceConfigTopicWireCandidate } from "@lcode/shared/lcode-protocol-v4";
import { Emitter, type Event, type IDisposable } from "@lcode/rpc";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import { TaskIndexRepo } from "#src/session/taskIndexRepo.js";
import type { LCodeWorkspaceEventSubscriptionParams } from "#src/session/lcodeTaskListTypes.js";
import type { ILCodeAgentService, LCodeAgentSessionTarget, LCodeAgentWorkspaceTarget } from "./lcodeAgent.js";
import { LCODE_AGENT_RUNTIME_UNAVAILABLE_CODE } from "./lcodeAgent.js";
import { formatTaskMetaModelSelectionFromSnapshot } from "./lcodeConfigOptions.js";
const logger = createServiceLogger("lcode-task-index-syncer");
const TASK_INDEX_SUBSCRIBER_SCOPE = "task-index";
const MAX_PENDING_TOPIC_FRAMES = 1024;
const MAX_PENDING_TOPIC_BYTES = 32 * 1024 * 1024;
const INITIAL_BASELINE_SEED_BATCH_SIZE = 64;
const PROVIDER_NOT_READY_RETRY_MS = 5000;
const TOPIC_SUBSCRIBE_WARN_INTERVAL_MS = 60000;
type TopicSubscribeReason = "initial" | "runtime-restart" | "snapshot-recovery-gap" | "recovery-frame-timeout" | "resync-ack-mismatch" | "resync-failed" | "force-recovery-gap" | "pre-ack-overflow" | "provider-not-ready-wait" | "retry";
type TopicRetryKind = "provider-not-ready" | "transient";
type TaskIndexTopicKind = "sessions-index" | "workspace-config";
type WorkspaceEventInput = string | LCodeWorkspaceEventSubscriptionParams;
interface WorkspaceBroadcastTarget { workspacePath: string; workspaceIdentity?: string; taskId?: string; }
export interface LCodeTaskIndexTerminalEvent { target: LCodeAgentSessionTarget; kind: "turn.completed" | "turn.failed"; }
export interface LCodeTaskIndexReadyEvent { target: LCodeAgentSessionTarget; reason: "prompt_completed" | "prompt_failed"; }
export interface LCodeTaskIndexSyncer {
    ensureWorkspaceSubscription(target: LCodeAgentWorkspaceTarget): void;
    ensureSessionSubscription(target: LCodeAgentSessionTarget, options?: { includeSnapshot?: boolean; }): void;
    syncSnapshotAndBroadcast(snapshot: LCodeSessionStateSnapshot, options: {
        modelOverride?: string;
        thoughtLevelOverride?: string;
        moveGroupedTaskToTop?: boolean;
        unreadSignal?: LCodeWorkspaceTaskListChanged["unreadSignal"];
        broadcastReason: LCodeWorkspaceTaskListChanged["reason"];
    }): Promise<LCodeTaskMeta>;
    syncTaskModel(target: LCodeAgentSessionTarget, model: string): Promise<LCodeTaskMeta | null>;
    emitWorkspaceTaskListChanged(target: WorkspaceBroadcastTarget, meta: LCodeTaskMeta | undefined, reason: LCodeWorkspaceTaskListChanged["reason"], options?: Pick<LCodeWorkspaceTaskListChanged, "unreadSignal">): void;
    getWorkspaceEmitter(workspace: WorkspaceEventInput): Emitter<LCodeWorkspaceEvent>;
    onDynamicWorkspaceEvent(workspace: WorkspaceEventInput): Event<LCodeWorkspaceEvent>;
    onSessionTerminalEvent: Event<LCodeTaskIndexTerminalEvent>;
    onSessionReadyEvent: Event<LCodeTaskIndexReadyEvent>;
    disposeAll(): void;
}
export interface LCodeGlobalTaskActivityEvent {
    workspacePath: string;
    workspaceIdentity?: string;
    taskId?: string;
    reason: LCodeWorkspaceTaskListChanged["reason"];
    status?: LCodeTaskMeta["status"];
}
interface CreateLCodeTaskIndexSyncerOptions {
    agentService: ILCodeAgentService;
    taskIndexRepo: TaskIndexRepo;
    onGlobalTaskActivity?: (event: LCodeGlobalTaskActivityEvent) => void;
}
function isTerminalPhase(phase: SessionPhase): boolean {
    return phase === "completedSuccess" || phase === "completedInterrupted" || phase === "error";
}
function resolveTerminalUnreadSignal(summary: Pick<SessionSummary, "phase" | "goalStatus">): LCodeWorkspaceTaskListChanged["unreadSignal"] {
    if (summary.phase === "error") {
        return "background_terminal";
    }
    if ((summary.phase === "completedSuccess" || summary.phase === "completedInterrupted") &&
        (summary.goalStatus === undefined || summary.goalStatus === "verified")) {
        return "background_terminal";
    }
    return undefined;
}
function taskStatusFromSummaryPhase(phase: SessionPhase): LCodeTaskMeta["status"] {
    switch (phase) {
        case "running":
        case "prewarming":
            return "running";
        case "completedSuccess":
        case "completedInterrupted":
            return "completed";
        case "error":
            return "error";
        default:
            return undefined;
    }
}
function buildBaselineMetaFromSummary(target: LCodeAgentWorkspaceTarget, summary: SessionSummary): LCodeTaskMeta {
    const status = taskStatusFromSummaryPhase(summary.phase);
    return {
        taskId: summary.sessionId,
        traceId: generateTraceId(summary.sessionId),
        title: summary.title,
        ...(summary.titleSource === "custom" ? { titleOverridden: true } : {}),
        workspacePath: target.workspacePath,
        workspaceIdentity: target.workspaceIdentity,
        createdAt: summary.createdAt,
        updatedAt: summary.lastActivityAt,
        mode: "build",
        provider: LCODE_AGENT_PROVIDER,
        ...(summary.parentSessionId ? { forkedFromTaskId: summary.parentSessionId } : {}),
        ...(status ? { status } : {}),
    };
}
interface WorkspaceIngestState {
    target: LCodeAgentWorkspaceTarget;
    runtimeGeneration: number | null;
    indexSubscriptionId: string | null;
    configSubscriptionId: string | null;
    indexSubscriptionGeneration: number;
    configSubscriptionGeneration: number;
    indexPending: PendingTopicFrames<SessionsIndexTopicWireCandidate> | null;
    configPending: PendingTopicFrames<WorkspaceConfigTopicWireCandidate> | null;
    indexLogEpoch: string | null;
    indexSeq: number;
    configLogEpoch: string | null;
    configSeq: number;
    indexHasAppliedBase: boolean;
    configHasAppliedBase: boolean;
    indexRecovery: TopicRecoveryState | null;
    configRecovery: TopicRecoveryState | null;
    indexRecoveryGeneration: number;
    configRecoveryGeneration: number;
    indexRetryTimer: ReturnType<typeof setTimeout> | null;
    configRetryTimer: ReturnType<typeof setTimeout> | null;
    indexRetryAttempt: number;
    configRetryAttempt: number;
    indexLastWarnAt: number | null;
    configLastWarnAt: number | null;
    summaries: Map<string, SessionSummary>;
    seeded: boolean;
    frameListenersInstalled: boolean;
    disposables: IDisposable[];
    indexAssembler: TopicWireFrameAssembler<SessionsIndexTopicFrame>;
    configAssembler: TopicWireFrameAssembler<WorkspaceConfigTopicFrame>;
    assemblyTimer: ReturnType<typeof setTimeout> | null;
}
type TopicDeliveryKind = "initial" | "online" | "recovery";
interface TopicRecoveryState {
    generation: number;
    subscriptionId: string;
    forceSnapshot: boolean;
    ackReceived: boolean;
    frameApplied: boolean;
    upgradeToSnapshot: boolean;
    postRecoveryGapPending: boolean;
    frameDeadline: ReturnType<typeof setTimeout> | null;
}
interface PendingTopicFrames<TFrame> { generation: number; frames: TFrame[]; stagedBytes: number; recoveryNeeded: boolean; }
export function createLCodeTaskIndexSyncer(options: CreateLCodeTaskIndexSyncerOptions): LCodeTaskIndexSyncer {
    const { agentService, taskIndexRepo, onGlobalTaskActivity } = options;
    const workspaceIngests = new Map<string, WorkspaceIngestState>();
    const workspaceEmitters = new Map<string, Emitter<LCodeWorkspaceEvent>>();
    const terminalEventEmitter = new Emitter<LCodeTaskIndexTerminalEvent>();
    const readyEventEmitter = new Emitter<LCodeTaskIndexReadyEvent>();
    let disposed = false;
    const indexTopicFor = (state: WorkspaceIngestState) => sessionsIndexTopic(resolveWorkspaceKey(state.target));
    const configTopicFor = (state: WorkspaceIngestState) => workspaceConfigTopic(resolveWorkspaceKey(state.target));
    const isProviderNotReadyError = (error: unknown): boolean => typeof error === "object" &&
        error !== null &&
        (error as { code?: unknown; }).code === LCODE_AGENT_PROVIDER_NOT_READY_CODE;
    const isRuntimeUnavailableError = (error: unknown): boolean => typeof error === "object" &&
        error !== null &&
        (error as { code?: unknown; }).code === LCODE_AGENT_RUNTIME_UNAVAILABLE_CODE;
    const logTopicSubscribeFailure = (state: WorkspaceIngestState, topic: TaskIndexTopicKind, reason: TopicSubscribeReason, error: unknown, retryKind: TopicRetryKind): void => {
        const message = `task index ${topic} 订阅失败 reason=${reason} workspace=${state.target.workspacePath}`;
        if (retryKind === "provider-not-ready") {
            logger.debug(undefined, message, error);
            return;
        }
        const lastWarnAt = topic === "sessions-index" ? state.indexLastWarnAt : state.configLastWarnAt;
        const now = Date.now();
        if (lastWarnAt === null || now - lastWarnAt >= TOPIC_SUBSCRIBE_WARN_INTERVAL_MS) {
            if (topic === "sessions-index")
                state.indexLastWarnAt = now;
            else
                state.configLastWarnAt = now;
            logger.warn(undefined, message, error);
            return;
        }
        logger.debug(undefined, message, error);
    };
    const createPendingFrames = <TFrame>(generation: number): PendingTopicFrames<TFrame> => ({ generation, frames: [], stagedBytes: 0, recoveryNeeded: false, });
    const discardPendingFrames = <TFrame>(pending: PendingTopicFrames<TFrame> | null): void => {
        if (!pending)
            return;
        pending.frames.length = 0;
        pending.stagedBytes = 0;
    };
    const frameBytes = (frame: SessionsIndexTopicWireCandidate | WorkspaceConfigTopicWireCandidate): number => new TextEncoder().encode(JSON.stringify(frame)).byteLength;
    const stagePendingFrame = <TFrame extends SessionsIndexTopicWireCandidate | WorkspaceConfigTopicWireCandidate,>(state: WorkspaceIngestState, kind: "sessions-index" | "workspace-config", pending: PendingTopicFrames<TFrame>, frame: TFrame): void => {
        if (pending.recoveryNeeded)
            return;
        const bytes = frameBytes(frame);
        if (bytes > MAX_PENDING_TOPIC_BYTES ||
            pending.frames.length + 1 > MAX_PENDING_TOPIC_FRAMES ||
            pending.stagedBytes + bytes > MAX_PENDING_TOPIC_BYTES) {
            discardPendingFrames(pending);
            pending.recoveryNeeded = true;
            logger.warn(undefined, `task index ${kind} ACK staging overflow; recovery-needed workspace=${resolveWorkspaceKey(state.target)}`);
            return;
        }
        pending.frames.push(frame);
        pending.stagedBytes += bytes;
    };
    const clearIndexPendingState = (state: WorkspaceIngestState): void => {
        discardPendingFrames(state.indexPending);
        state.indexPending = null;
        state.indexAssembler.clear();
    };
    const clearConfigPendingState = (state: WorkspaceIngestState): void => {
        discardPendingFrames(state.configPending);
        state.configPending = null;
        state.configAssembler.clear();
    };
    const clearPendingState = (state: WorkspaceIngestState): void => {
        clearIndexPendingState(state);
        clearConfigPendingState(state);
        if (state.assemblyTimer)
            clearTimeout(state.assemblyTimer);
        state.assemblyTimer = null;
    };
    const unsubscribeIndex = async (state: WorkspaceIngestState, subscriptionId: string): Promise<void> => {
        try {
            await agentService.unsubscribeSessionsIndexV4({ ...state.target, subscriptionId, runtimePolicy: "existing-only", });
        }
        catch (error) {
            logger.warn(undefined, `清理 task index sessions-index 订阅失败 workspace=${state.target.workspacePath}`, error);
        }
    };
    const unsubscribeConfig = async (state: WorkspaceIngestState, subscriptionId: string): Promise<void> => {
        try {
            await agentService.unsubscribeWorkspaceConfigV4({ ...state.target, subscriptionId, runtimePolicy: "existing-only", });
        }
        catch (error) {
            logger.warn(undefined, `清理 task index workspace-config 订阅失败 workspace=${state.target.workspacePath}`, error);
        }
    };
    const clearActiveSubscriptions = (state: WorkspaceIngestState): void => {
        const indexSubscriptionId = state.indexSubscriptionId;
        const configSubscriptionId = state.configSubscriptionId;
        state.indexSubscriptionId = null;
        state.configSubscriptionId = null;
        if (indexSubscriptionId)
            void unsubscribeIndex(state, indexSubscriptionId);
        if (configSubscriptionId)
            void unsubscribeConfig(state, configSubscriptionId);
    };
    function getWorkspaceEmitter(workspace: WorkspaceEventInput): Emitter<LCodeWorkspaceEvent> {
        const key = typeof workspace === "string"
            ? workspace
            : resolveWorkspaceKey({ workspacePath: workspace.workspacePath, workspaceIdentity: workspace.workspaceIdentity, });
        let emitter = workspaceEmitters.get(key);
        if (!emitter) {
            emitter = new Emitter<LCodeWorkspaceEvent>();
            workspaceEmitters.set(key, emitter);
        }
        return emitter;
    }
    function emitWorkspaceTaskListChanged(target: WorkspaceBroadcastTarget, taskMeta: LCodeTaskMeta | undefined, reason: LCodeWorkspaceTaskListChanged["reason"], options?: Pick<LCodeWorkspaceTaskListChanged, "unreadSignal">): void {
        logger.debug(undefined, `[list-refresh-trace] emitWorkspaceTaskListChanged reason=${reason} taskId=${target.taskId ?? "-"} workspace=${target.workspacePath} hasMeta=${Boolean(taskMeta)}`);
        getWorkspaceEmitter({ workspacePath: target.workspacePath, workspaceIdentity: target.workspaceIdentity, }).fire({
            type: "workspace_task_list_changed",
            workspacePath: target.workspacePath,
            workspaceIdentity: target.workspaceIdentity,
            taskId: target.taskId,
            reason,
            ...(taskMeta ? { taskMeta } : {}),
            ...(options?.unreadSignal ? { unreadSignal: options.unreadSignal } : {}),
        });
        try {
            onGlobalTaskActivity?.({
                workspacePath: target.workspacePath,
                ...(target.workspaceIdentity ? { workspaceIdentity: target.workspaceIdentity } : {}),
                ...(target.taskId ? { taskId: target.taskId } : {}),
                reason,
                ...(taskMeta?.status ? { status: taskMeta.status } : {}),
            });
        }
        catch {
        }
    }
    async function resyncTaskIndexRowFromAgent(target: LCodeAgentSessionTarget, reason: string, options?: { moveGroupedTaskToTop?: boolean; unreadSignal?: LCodeWorkspaceTaskListChanged["unreadSignal"]; }): Promise<void> {
        try {
            const snapshot = await agentService.readSession({ ...target, runtimePolicy: "existing-only", });
            await syncSnapshotAndBroadcast(snapshot, {
                ...(options?.unreadSignal ? { unreadSignal: options.unreadSignal } : {}),
                broadcastReason: "task_status_changed",
                moveGroupedTaskToTop: options?.moveGroupedTaskToTop,
            });
        }
        catch (error) {
            logger.warn(undefined, `回源同步 task index 行失败 reason=${reason} taskId=${target.sessionId}`, error);
        }
    }
    function sessionTargetFrom(workspace: LCodeAgentWorkspaceTarget, sessionId: string): LCodeAgentSessionTarget {
        return { workspacePath: workspace.workspacePath, workspaceIdentity: workspace.workspaceIdentity, sessionId, };
    }
    function broadcastTargetFrom(target: LCodeAgentSessionTarget): WorkspaceBroadcastTarget {
        return { workspacePath: target.workspacePath, workspaceIdentity: target.workspaceIdentity, taskId: target.sessionId, };
    }
    function emitTerminalAndReady(target: LCodeAgentSessionTarget, summary: SessionSummary): void {
        const phase = summary.phase;
        const failed = phase === "error";
        terminalEventEmitter.fire({ target, kind: failed ? "turn.failed" : "turn.completed", });
        readyEventEmitter.fire({ target, reason: failed ? "prompt_failed" : "prompt_completed", });
    }
    function applyTerminalTransition(target: LCodeAgentSessionTarget, summary: SessionSummary, options?: { moveGroupedTaskToTop?: boolean; }): void {
        emitTerminalAndReady(target, summary);
        const failed = summary.phase === "error";
        const unreadSignal = resolveTerminalUnreadSignal(summary);
        logger.debug(undefined, "task \u7EC8\u6001\u672A\u8BFB\u88C1\u51B3", {
            goalStatus: summary.goalStatus ?? null,
            phase: summary.phase,
            taskId: target.sessionId,
            unreadSignal: unreadSignal ?? null,
        });
        const updatedAt = Date.now();
        void taskIndexRepo
            .applyAgentPatch({
            workspacePath: target.workspacePath,
            workspaceIdentity: target.workspaceIdentity,
            taskId: target.sessionId,
            patch: failed
                ? { status: "error", updatedAt }
                : { status: "completed", lastError: undefined, updatedAt },
        })
            .then((meta) => {
            if (meta) {
                emitWorkspaceTaskListChanged(broadcastTargetFrom(target), meta, "task_status_changed", unreadSignal ? { unreadSignal } : undefined);
            }
            void resyncTaskIndexRowFromAgent(target, failed ? "phase.error" : "phase.completed", { moveGroupedTaskToTop: options?.moveGroupedTaskToTop, ...(meta || !unreadSignal ? {} : { unreadSignal }), });
        })
            .catch((error) => {
            logger.warn(undefined, `同步 v4 phase 终态到 task index 失败 taskId=${target.sessionId}`, error);
        });
    }
    function applyTitleChange(target: LCodeAgentSessionTarget, title: string): void {
        const updatedAt = Date.now();
        void taskIndexRepo
            .applyAgentPatch({
            workspacePath: target.workspacePath,
            workspaceIdentity: target.workspaceIdentity,
            taskId: target.sessionId,
            patch: { title, updatedAt },
        })
            .then((meta) => {
            if (meta) {
                emitWorkspaceTaskListChanged(broadcastTargetFrom(target), meta, "task_title_changed");
            }
            else {
                void resyncTaskIndexRowFromAgent(target, "meta.titleUpdated", { moveGroupedTaskToTop: true, });
            }
        })
            .catch((error) => {
            logger.warn(undefined, `同步 v4 标题变更到 task index 失败 taskId=${target.sessionId}`, error);
        });
    }
    function processSummary(state: WorkspaceIngestState, previous: SessionSummary | undefined, next: SessionSummary, _deliveryKind: TopicDeliveryKind): void {
        state.summaries.set(next.sessionId, next);
        if (next.phase === "draft") {
            return;
        }
        const target = sessionTargetFrom(state.target, next.sessionId);
        const becameVisibleTask = previous === undefined || previous.phase === "draft";
        const becameTerminal = previous !== undefined && !isTerminalPhase(previous.phase) && isTerminalPhase(next.phase);
        if (becameTerminal) {
            applyTerminalTransition(target, next, { moveGroupedTaskToTop: becameVisibleTask, });
            return;
        }
        if (becameVisibleTask) {
            void resyncTaskIndexRowFromAgent(target, "session.became-visible", { moveGroupedTaskToTop: true, });
            return;
        }
        const title = next.title.trim();
        if (title && (previous === undefined || previous.title !== next.title)) {
            applyTitleChange(target, title);
        }
    }
    async function seedMissingRowsFromInitialSnapshot(state: WorkspaceIngestState, summaries: Iterable<SessionSummary>): Promise<void> {
        const candidates = [...summaries].filter((summary) => summary.phase !== "draft");
        if (candidates.length === 0)
            return;
        let failedCount = 0;
        let firstError: unknown;
        for (let offset = 0; offset < candidates.length; offset += INITIAL_BASELINE_SEED_BATCH_SIZE) {
            const batch = candidates.slice(offset, offset + INITIAL_BASELINE_SEED_BATCH_SIZE);
            const results = await Promise.allSettled(batch.map((summary) => taskIndexRepo.seedTaskMetaIfMissing(buildBaselineMetaFromSummary(state.target, summary))));
            for (const result of results) {
                if (result.status === "rejected") {
                    failedCount += 1;
                    firstError ??= result.reason;
                }
            }
        }
        if (failedCount > 0) {
            logger.warn(undefined, `首次 sessions-index 基线补齐 task index 失败 workspace=${resolveWorkspaceKey(state.target)} failed=${failedCount} total=${candidates.length}`, firstError);
        }
    }
    function deliveryKindOf(event: unknown): TopicDeliveryKind {
        const deliveryKind = (event as { deliveryKind?: unknown; }).deliveryKind;
        return deliveryKind === "initial" || deliveryKind === "recovery" ? deliveryKind : "online";
    }
    function faultDeliveryKindOf(event: unknown): TopicDeliveryKind | undefined {
        const deliveryKind = (event as { fault?: { deliveryKind?: unknown; }; }).fault?.deliveryKind;
        return deliveryKind === "initial" || deliveryKind === "online" || deliveryKind === "recovery"
            ? deliveryKind
            : undefined;
    }
    function isLiveState(state: WorkspaceIngestState): boolean {
        return !disposed && workspaceIngests.get(resolveWorkspaceKey(state.target)) === state;
    }
    function clearRecoveryDeadline(recovery: TopicRecoveryState | null): void {
        if (!recovery?.frameDeadline)
            return;
        clearTimeout(recovery.frameDeadline);
        recovery.frameDeadline = null;
    }
    function discardIndexRecovery(state: WorkspaceIngestState): void {
        clearRecoveryDeadline(state.indexRecovery);
        state.indexRecovery = null;
    }
    function discardConfigRecovery(state: WorkspaceIngestState): void {
        clearRecoveryDeadline(state.configRecovery);
        state.configRecovery = null;
    }
    function settleIndexRecovery(state: WorkspaceIngestState, recovery: TopicRecoveryState): void {
        if (state.indexRecovery !== recovery || !recovery.ackReceived)
            return;
        if (recovery.upgradeToSnapshot) {
            discardIndexRecovery(state);
            if (recovery.forceSnapshot)
                void subscribeIndexTopic(state, "snapshot-recovery-gap", true);
            else
                requestIndexRecovery(state, true);
            return;
        }
        if (recovery.frameApplied) {
            const followup = recovery.postRecoveryGapPending;
            discardIndexRecovery(state);
            if (followup)
                requestIndexRecovery(state, false);
            return;
        }
        if (recovery.frameDeadline)
            return;
        recovery.frameDeadline = setTimeout(() => {
            recovery.frameDeadline = null;
            if (!isLiveState(state) || state.indexRecovery !== recovery || recovery.frameApplied)
                return;
            discardIndexRecovery(state);
            if (!recovery.forceSnapshot)
                requestIndexRecovery(state, true);
            else
                void subscribeIndexTopic(state, "recovery-frame-timeout", true);
        }, PROTOCOL_V4_LIMITS.logicalFrameAssemblyTimeoutMs);
        recovery.frameDeadline.unref?.();
    }
    function settleConfigRecovery(state: WorkspaceIngestState, recovery: TopicRecoveryState): void {
        if (state.configRecovery !== recovery || !recovery.ackReceived)
            return;
        if (recovery.upgradeToSnapshot) {
            discardConfigRecovery(state);
            if (recovery.forceSnapshot)
                void subscribeConfigTopic(state, "snapshot-recovery-gap", true);
            else
                requestConfigRecovery(state, true);
            return;
        }
        if (recovery.frameApplied) {
            const followup = recovery.postRecoveryGapPending;
            discardConfigRecovery(state);
            if (followup)
                requestConfigRecovery(state, false);
            return;
        }
        if (recovery.frameDeadline)
            return;
        recovery.frameDeadline = setTimeout(() => {
            recovery.frameDeadline = null;
            if (!isLiveState(state) || state.configRecovery !== recovery || recovery.frameApplied)
                return;
            discardConfigRecovery(state);
            if (!recovery.forceSnapshot)
                requestConfigRecovery(state, true);
            else
                void subscribeConfigTopic(state, "recovery-frame-timeout", true);
        }, PROTOCOL_V4_LIMITS.logicalFrameAssemblyTimeoutMs);
        recovery.frameDeadline.unref?.();
    }
    function completeIndexRecoveryFrame(state: WorkspaceIngestState, deliveryKind: TopicDeliveryKind): void {
        if (deliveryKind !== "recovery" || !state.indexRecovery)
            return;
        state.indexRecovery.frameApplied = true;
        settleIndexRecovery(state, state.indexRecovery);
    }
    function completeConfigRecoveryFrame(state: WorkspaceIngestState, deliveryKind: TopicDeliveryKind): void {
        if (deliveryKind !== "recovery" || !state.configRecovery)
            return;
        state.configRecovery.frameApplied = true;
        settleConfigRecovery(state, state.configRecovery);
    }
    function requestIndexRecovery(state: WorkspaceIngestState, forceSnapshot = false): void {
        const subscriptionId = state.indexSubscriptionId;
        if (!subscriptionId || !isLiveState(state))
            return;
        const active = state.indexRecovery;
        if (active) {
            if (forceSnapshot && !active.forceSnapshot) {
                active.upgradeToSnapshot = true;
                settleIndexRecovery(state, active);
            }
            return;
        }
        const effectiveForceSnapshot = forceSnapshot || !state.indexHasAppliedBase || state.indexLogEpoch === null;
        const recovery: TopicRecoveryState = {
            generation: ++state.indexRecoveryGeneration,
            subscriptionId,
            forceSnapshot: effectiveForceSnapshot,
            ackReceived: false,
            frameApplied: false,
            upgradeToSnapshot: false,
            postRecoveryGapPending: false,
            frameDeadline: null,
        };
        state.indexRecovery = recovery;
        const base = effectiveForceSnapshot
            ? null
            : { logEpoch: state.indexLogEpoch!, seq: state.indexSeq };
        void agentService
            .resyncSessionsIndexV4({
            ...state.target,
            subscriptionId,
            base,
            runtimePolicy: "existing-only",
            ...(effectiveForceSnapshot ? { forceSnapshot: true } : {}),
        })
            .then((result) => {
            if (!isLiveState(state) || state.indexRecovery !== recovery)
                return;
            if (state.indexSubscriptionId !== subscriptionId ||
                result.ack.subscriptionId !== subscriptionId) {
                discardIndexRecovery(state);
                void subscribeIndexTopic(state, "resync-ack-mismatch", true);
                return;
            }
            recovery.ackReceived = true;
            recovery.forceSnapshot ||= result.ack.mode === "snapshot";
            settleIndexRecovery(state, recovery);
        })
            .catch((error) => {
            if (!isLiveState(state) || state.indexRecovery !== recovery)
                return;
            discardIndexRecovery(state);
            logger.warn(undefined, `task index sessions-index resync 失败，改用新鲜订阅 workspace=${state.target.workspacePath}`, error);
            void subscribeIndexTopic(state, "resync-failed", true);
        });
    }
    function requestConfigRecovery(state: WorkspaceIngestState, forceSnapshot = false): void {
        const subscriptionId = state.configSubscriptionId;
        if (!subscriptionId || !isLiveState(state))
            return;
        const active = state.configRecovery;
        if (active) {
            if (forceSnapshot && !active.forceSnapshot) {
                active.upgradeToSnapshot = true;
                settleConfigRecovery(state, active);
            }
            return;
        }
        const effectiveForceSnapshot = forceSnapshot || !state.configHasAppliedBase || state.configLogEpoch === null;
        const recovery: TopicRecoveryState = {
            generation: ++state.configRecoveryGeneration,
            subscriptionId,
            forceSnapshot: effectiveForceSnapshot,
            ackReceived: false,
            frameApplied: false,
            upgradeToSnapshot: false,
            postRecoveryGapPending: false,
            frameDeadline: null,
        };
        state.configRecovery = recovery;
        const base = effectiveForceSnapshot
            ? null
            : { logEpoch: state.configLogEpoch!, seq: state.configSeq };
        void agentService
            .resyncWorkspaceConfigV4({
            ...state.target,
            subscriptionId,
            base,
            runtimePolicy: "existing-only",
            ...(effectiveForceSnapshot ? { forceSnapshot: true } : {}),
        })
            .then((result) => {
            if (!isLiveState(state) || state.configRecovery !== recovery)
                return;
            if (state.configSubscriptionId !== subscriptionId ||
                result.ack.subscriptionId !== subscriptionId) {
                discardConfigRecovery(state);
                void subscribeConfigTopic(state, "resync-ack-mismatch", true);
                return;
            }
            recovery.ackReceived = true;
            recovery.forceSnapshot ||= result.ack.mode === "snapshot";
            settleConfigRecovery(state, recovery);
        })
            .catch((error) => {
            if (!isLiveState(state) || state.configRecovery !== recovery)
                return;
            discardConfigRecovery(state);
            logger.warn(undefined, `task index workspace-config resync 失败，改用新鲜订阅 workspace=${state.target.workspacePath}`, error);
            void subscribeConfigTopic(state, "resync-failed", true);
        });
    }
    function handleIndexGap(state: WorkspaceIngestState, deliveryKind: TopicDeliveryKind): void {
        if (deliveryKind === "recovery") {
            const recovery = state.indexRecovery;
            if (!recovery)
                return;
            if (recovery.forceSnapshot) {
                discardIndexRecovery(state);
                void subscribeIndexTopic(state, "force-recovery-gap", true);
            }
            else {
                requestIndexRecovery(state, true);
            }
            return;
        }
        requestIndexRecovery(state);
    }
    function handleConfigGap(state: WorkspaceIngestState, deliveryKind: TopicDeliveryKind): void {
        if (deliveryKind === "recovery") {
            const recovery = state.configRecovery;
            if (!recovery)
                return;
            if (recovery.forceSnapshot) {
                discardConfigRecovery(state);
                void subscribeConfigTopic(state, "force-recovery-gap", true);
            }
            else {
                requestConfigRecovery(state, true);
            }
            return;
        }
        requestConfigRecovery(state);
    }
    function applySessionsIndexFrame(state: WorkspaceIngestState, frame: SessionsIndexTopicFrame, deliveryKind: TopicDeliveryKind): void {
        if (disposed)
            return;
        if (deliveryKind === "online" && state.indexRecovery && frame.payload.kind === "deltas") {
            if (state.indexRecovery.frameApplied && frame.toSeq > state.indexSeq) {
                state.indexRecovery.postRecoveryGapPending = true;
            }
            return;
        }
        if (frame.payload.kind === "snapshot") {
            if (deliveryKind === "online" && state.indexHasAppliedBase && frame.toSeq <= state.indexSeq) {
                return;
            }
            state.indexLogEpoch = frame.payload.snapshot.logEpoch;
            state.indexSeq = frame.toSeq;
            state.indexHasAppliedBase = true;
            const nextSummaries = new Map<string, SessionSummary>();
            for (const summary of frame.payload.snapshot.sessions) {
                nextSummaries.set(summary.sessionId, summary);
            }
            if (!state.seeded) {
                state.summaries = nextSummaries;
                state.seeded = true;
                void seedMissingRowsFromInitialSnapshot(state, nextSummaries.values());
                const generation = state.indexSubscriptionGeneration;
                void repairSubagentTaskIndex({
                    target: state.target,
                    visibleSessionIds: new Set(nextSummaries.keys()),
                    agentService,
                    taskIndexRepo,
                    isCurrent: () => isLiveState(state) && state.indexSubscriptionGeneration === generation,
                    onRemoved: () => emitWorkspaceTaskListChanged(state.target, undefined, "task_meta_changed"),
                }).catch((error) => {
                    logger.warn(undefined, `子代理历史列表索引修复失败 workspace=${resolveWorkspaceKey(state.target)}`, error);
                });
                completeIndexRecoveryFrame(state, deliveryKind);
                return;
            }
            const previousSummaries = state.summaries;
            state.summaries = new Map();
            for (const summary of nextSummaries.values()) {
                processSummary(state, previousSummaries.get(summary.sessionId), summary, deliveryKind);
            }
            completeIndexRecoveryFrame(state, deliveryKind);
            return;
        }
        if (!state.indexHasAppliedBase) {
            handleIndexGap(state, deliveryKind === "recovery" ? "recovery" : "online");
            return;
        }
        if (frame.toSeq <= state.indexSeq) {
            if (deliveryKind === "recovery" && state.indexHasAppliedBase) {
                completeIndexRecoveryFrame(state, deliveryKind);
            }
            return;
        }
        if (frame.fromSeq !== state.indexSeq) {
            handleIndexGap(state, deliveryKind);
            return;
        }
        for (const delta of frame.payload.deltas) {
            if (delta.op === "session.upserted") {
                processSummary(state, state.summaries.get(delta.session.sessionId), delta.session, deliveryKind);
                continue;
            }
            state.summaries.delete(delta.sessionId);
        }
        state.indexSeq = frame.toSeq;
        state.indexHasAppliedBase = true;
        completeIndexRecoveryFrame(state, deliveryKind);
    }
    function applyWorkspaceConfigFrame(state: WorkspaceIngestState, frame: WorkspaceConfigTopicFrame, deliveryKind: TopicDeliveryKind): void {
        if (disposed)
            return;
        if (deliveryKind === "online" && state.configRecovery && frame.payload.kind === "deltas") {
            if (state.configRecovery.frameApplied && frame.toSeq > state.configSeq) {
                state.configRecovery.postRecoveryGapPending = true;
            }
            return;
        }
        if (frame.payload.kind === "snapshot") {
            if (deliveryKind === "online" &&
                state.configHasAppliedBase &&
                frame.toSeq <= state.configSeq) {
                return;
            }
            state.configLogEpoch = frame.payload.snapshot.logEpoch;
            state.configSeq = frame.toSeq;
            state.configHasAppliedBase = true;
        }
        else {
            if (!state.configHasAppliedBase) {
                handleConfigGap(state, deliveryKind === "recovery" ? "recovery" : "online");
                return;
            }
            if (frame.toSeq <= state.configSeq) {
                if (deliveryKind === "recovery" && state.configHasAppliedBase) {
                    completeConfigRecoveryFrame(state, deliveryKind);
                }
                return;
            }
            if (frame.fromSeq !== state.configSeq) {
                handleConfigGap(state, deliveryKind);
                return;
            }
            state.configSeq = frame.toSeq;
            state.configHasAppliedBase = true;
        }
        const config = frame.payload.kind === "snapshot"
            ? frame.payload.snapshot.config
            : frame.payload.deltas.at(-1)?.config;
        if (!config || config.configOptions.length === 0) {
            completeConfigRecoveryFrame(state, deliveryKind);
            return;
        }
        getWorkspaceEmitter({ workspacePath: state.target.workspacePath, workspaceIdentity: state.target.workspaceIdentity, }).fire({
            type: "workspace_config_options_update",
            workspacePath: state.target.workspacePath,
            workspaceIdentity: state.target.workspaceIdentity,
            configOptions: config.configOptions,
        });
        completeConfigRecoveryFrame(state, deliveryKind);
    }
    function markAssemblyFault(state: WorkspaceIngestState, kind: "sessions-index" | "workspace-config", reasonCode: string, deliveryKind: TopicDeliveryKind | undefined): void {
        logger.warn(undefined, `task index ${kind} physical assembly failed reason=${reasonCode} workspace=${resolveWorkspaceKey(state.target)}`);
        if (kind === "sessions-index") {
            if (deliveryKind === "online" && state.indexRecovery) {
                state.indexRecovery.postRecoveryGapPending ||= state.indexRecovery.frameApplied;
                return;
            }
            handleIndexGap(state, deliveryKind ?? (state.indexRecovery ? "recovery" : "online"));
        }
        else {
            if (deliveryKind === "online" && state.configRecovery) {
                state.configRecovery.postRecoveryGapPending ||= state.configRecovery.frameApplied;
                return;
            }
            handleConfigGap(state, deliveryKind ?? (state.configRecovery ? "recovery" : "online"));
        }
    }
    function scheduleAssemblyExpiry(state: WorkspaceIngestState): void {
        if (state.assemblyTimer)
            clearTimeout(state.assemblyTimer);
        const expiries = [state.indexAssembler.nextExpiryAt, state.configAssembler.nextExpiryAt].filter((value): value is number => value !== null);
        if (expiries.length === 0) {
            state.assemblyTimer = null;
            return;
        }
        const nextExpiryAt = Math.min(...expiries);
        const timer = setTimeout(() => {
            state.assemblyTimer = null;
            const now = Date.now();
            for (const event of state.indexAssembler.expire(now)) {
                if (event.kind === "fault") {
                    markAssemblyFault(state, "sessions-index", event.fault.reasonCode, faultDeliveryKindOf(event));
                }
            }
            for (const event of state.configAssembler.expire(now)) {
                if (event.kind === "fault") {
                    markAssemblyFault(state, "workspace-config", event.fault.reasonCode, faultDeliveryKindOf(event));
                }
            }
            scheduleAssemblyExpiry(state);
        }, Math.max(0, nextExpiryAt - Date.now()));
        timer.unref?.();
        state.assemblyTimer = timer;
    }
    function handleSessionsIndexWire(state: WorkspaceIngestState, wire: SessionsIndexTopicWireCandidate): void {
        if (disposed || wire.topic !== indexTopicFor(state))
            return;
        if (state.indexSubscriptionId === null) {
            if (state.indexPending) {
                stagePendingFrame(state, "sessions-index", state.indexPending, wire);
            }
            return;
        }
        if (wire.subscriptionId !== state.indexSubscriptionId)
            return;
        const events = state.indexAssembler.accept(wire);
        const fault = events.find((event) => event.kind === "fault");
        if (fault?.kind === "fault") {
            state.indexAssembler.abort(wire.topic, wire.subscriptionId);
            markAssemblyFault(state, "sessions-index", fault.fault.reasonCode, faultDeliveryKindOf(fault));
        }
        else {
            for (const event of events) {
                if (event.kind === "complete") {
                    applySessionsIndexFrame(state, event.frame, deliveryKindOf(event));
                }
            }
        }
        scheduleAssemblyExpiry(state);
    }
    function handleWorkspaceConfigWire(state: WorkspaceIngestState, wire: WorkspaceConfigTopicWireCandidate): void {
        if (disposed || wire.topic !== configTopicFor(state))
            return;
        if (state.configSubscriptionId === null) {
            if (state.configPending) {
                stagePendingFrame(state, "workspace-config", state.configPending, wire);
            }
            return;
        }
        if (wire.subscriptionId !== state.configSubscriptionId)
            return;
        const events = state.configAssembler.accept(wire);
        const fault = events.find((event) => event.kind === "fault");
        if (fault?.kind === "fault") {
            state.configAssembler.abort(wire.topic, wire.subscriptionId);
            markAssemblyFault(state, "workspace-config", fault.fault.reasonCode, faultDeliveryKindOf(fault));
        }
        else {
            for (const event of events) {
                if (event.kind === "complete") {
                    applyWorkspaceConfigFrame(state, event.frame, deliveryKindOf(event));
                }
            }
        }
        scheduleAssemblyExpiry(state);
    }
    async function activateIndexSubscribe(state: WorkspaceIngestState, generation: number, pending: PendingTopicFrames<SessionsIndexTopicWireCandidate>, result: V4SessionsIndexSubscribeResult): Promise<void> {
        const stale = disposed ||
            generation !== state.indexSubscriptionGeneration ||
            pending.generation !== generation ||
            workspaceIngests.get(resolveWorkspaceKey(state.target)) !== state;
        if (stale) {
            discardPendingFrames(pending);
            if (state.indexSubscriptionId !== result.ack.subscriptionId) {
                await unsubscribeIndex(state, result.ack.subscriptionId);
            }
            return;
        }
        if (state.indexPending === pending)
            state.indexPending = null;
        if (pending.recoveryNeeded) {
            discardPendingFrames(pending);
            await unsubscribeIndex(state, result.ack.subscriptionId);
            if (generation === state.indexSubscriptionGeneration && isLiveState(state)) {
                void subscribeIndexTopic(state, "pre-ack-overflow", false);
            }
            return;
        }
        state.indexSubscriptionId = result.ack.subscriptionId;
        state.indexLogEpoch = result.ack.logEpoch;
        state.indexSeq = 0;
        state.indexHasAppliedBase = false;
        discardIndexRecovery(state);
        state.indexRetryAttempt = 0;
        state.indexLastWarnAt = null;
        const frames = pending.recoveryNeeded ? [] : [...pending.frames];
        discardPendingFrames(pending);
        for (const frame of frames) {
            if (frame.subscriptionId === result.ack.subscriptionId) {
                handleSessionsIndexWire(state, frame);
            }
        }
    }
    async function activateConfigSubscribe(state: WorkspaceIngestState, generation: number, pending: PendingTopicFrames<WorkspaceConfigTopicWireCandidate>, result: V4WorkspaceConfigSubscribeResult): Promise<void> {
        const stale = disposed ||
            generation !== state.configSubscriptionGeneration ||
            pending.generation !== generation ||
            workspaceIngests.get(resolveWorkspaceKey(state.target)) !== state;
        if (stale) {
            discardPendingFrames(pending);
            if (state.configSubscriptionId !== result.ack.subscriptionId) {
                await unsubscribeConfig(state, result.ack.subscriptionId);
            }
            return;
        }
        if (state.configPending === pending)
            state.configPending = null;
        if (pending.recoveryNeeded) {
            discardPendingFrames(pending);
            await unsubscribeConfig(state, result.ack.subscriptionId);
            if (generation === state.configSubscriptionGeneration && isLiveState(state)) {
                void subscribeConfigTopic(state, "pre-ack-overflow", false);
            }
            return;
        }
        state.configSubscriptionId = result.ack.subscriptionId;
        state.configLogEpoch = result.ack.logEpoch;
        state.configSeq = 0;
        state.configHasAppliedBase = false;
        discardConfigRecovery(state);
        state.configRetryAttempt = 0;
        state.configLastWarnAt = null;
        const frames = pending.recoveryNeeded ? [] : [...pending.frames];
        discardPendingFrames(pending);
        for (const frame of frames) {
            if (frame.subscriptionId === result.ack.subscriptionId) {
                handleWorkspaceConfigWire(state, frame);
            }
        }
    }
    function scheduleIndexRetry(state: WorkspaceIngestState, retryKind: TopicRetryKind): void {
        if (!isLiveState(state) || state.indexRetryTimer)
            return;
        const delay = retryKind === "provider-not-ready"
            ? PROVIDER_NOT_READY_RETRY_MS
            : Math.min(1000, 25 * 2 ** Math.min(state.indexRetryAttempt, 5));
        state.indexRetryAttempt += 1;
        const timer = setTimeout(() => {
            state.indexRetryTimer = null;
            if (isLiveState(state)) {
                void subscribeIndexTopic(state, retryKind === "provider-not-ready" ? "provider-not-ready-wait" : "retry", false);
            }
        }, delay);
        timer.unref?.();
        state.indexRetryTimer = timer;
    }
    function scheduleConfigRetry(state: WorkspaceIngestState, retryKind: TopicRetryKind): void {
        if (!isLiveState(state) || state.configRetryTimer)
            return;
        const delay = retryKind === "provider-not-ready"
            ? PROVIDER_NOT_READY_RETRY_MS
            : Math.min(1000, 25 * 2 ** Math.min(state.configRetryAttempt, 5));
        state.configRetryAttempt += 1;
        const timer = setTimeout(() => {
            state.configRetryTimer = null;
            if (isLiveState(state)) {
                void subscribeConfigTopic(state, retryKind === "provider-not-ready" ? "provider-not-ready-wait" : "retry", false);
            }
        }, delay);
        timer.unref?.();
        state.configRetryTimer = timer;
    }
    async function subscribeIndexTopic(state: WorkspaceIngestState, reason: TopicSubscribeReason, unsubscribeActive: boolean): Promise<void> {
        if (!isLiveState(state))
            return;
        if (state.indexRetryTimer)
            clearTimeout(state.indexRetryTimer);
        state.indexRetryTimer = null;
        const generation = ++state.indexSubscriptionGeneration;
        const previousSubscriptionId = state.indexSubscriptionId;
        state.indexSubscriptionId = null;
        discardIndexRecovery(state);
        clearIndexPendingState(state);
        if (unsubscribeActive && previousSubscriptionId) {
            await unsubscribeIndex(state, previousSubscriptionId);
            if (!isLiveState(state) || generation !== state.indexSubscriptionGeneration)
                return;
        }
        const indexPending = createPendingFrames<SessionsIndexTopicWireCandidate>(generation);
        state.indexPending = indexPending;
        try {
            const result = await agentService.subscribeSessionsIndexV4({
                ...state.target,
                visibility: "background",
                subscriberScope: TASK_INDEX_SUBSCRIBER_SCOPE,
                runtimePolicy: "existing-only",
            });
            await activateIndexSubscribe(state, generation, indexPending, result);
        }
        catch (error) {
            if (isLiveState(state) && state.indexSubscriptionGeneration === generation) {
                clearIndexPendingState(state);
                if (isRuntimeUnavailableError(error)) {
                    state.runtimeGeneration = null;
                    return;
                }
                const retryKind = isProviderNotReadyError(error) ? "provider-not-ready" : "transient";
                logTopicSubscribeFailure(state, "sessions-index", reason, error, retryKind);
                scheduleIndexRetry(state, retryKind);
            }
        }
    }
    async function subscribeConfigTopic(state: WorkspaceIngestState, reason: TopicSubscribeReason, unsubscribeActive: boolean): Promise<void> {
        if (!isLiveState(state))
            return;
        if (state.configRetryTimer)
            clearTimeout(state.configRetryTimer);
        state.configRetryTimer = null;
        const generation = ++state.configSubscriptionGeneration;
        const previousSubscriptionId = state.configSubscriptionId;
        state.configSubscriptionId = null;
        discardConfigRecovery(state);
        clearConfigPendingState(state);
        if (unsubscribeActive && previousSubscriptionId) {
            await unsubscribeConfig(state, previousSubscriptionId);
            if (!isLiveState(state) || generation !== state.configSubscriptionGeneration)
                return;
        }
        const configPending = createPendingFrames<WorkspaceConfigTopicWireCandidate>(generation);
        state.configPending = configPending;
        try {
            const result = await agentService.subscribeWorkspaceConfigV4({
                ...state.target,
                visibility: "background",
                subscriberScope: TASK_INDEX_SUBSCRIBER_SCOPE,
                runtimePolicy: "existing-only",
            });
            await activateConfigSubscribe(state, generation, configPending, result);
        }
        catch (error) {
            if (isLiveState(state) && state.configSubscriptionGeneration === generation) {
                clearConfigPendingState(state);
                if (isRuntimeUnavailableError(error)) {
                    state.runtimeGeneration = null;
                    return;
                }
                const retryKind = isProviderNotReadyError(error) ? "provider-not-ready" : "transient";
                logTopicSubscribeFailure(state, "workspace-config", reason, error, retryKind);
                scheduleConfigRetry(state, retryKind);
            }
        }
    }
    function ensureWorkspaceFrameListeners(state: WorkspaceIngestState): void {
        if (!isLiveState(state) || state.frameListenersInstalled)
            return;
        const workspace = state.target;
        state.disposables.push(agentService.onDynamicSessionsIndexFrame(workspace)((frame) => handleSessionsIndexWire(state, frame)), agentService.onDynamicWorkspaceConfigFrame(workspace)((frame) => handleWorkspaceConfigWire(state, frame)));
        state.frameListenersInstalled = true;
    }
    async function establishWorkspaceSubscriptions(state: WorkspaceIngestState): Promise<void> {
        ensureWorkspaceFrameListeners(state);
        await Promise.all([ subscribeIndexTopic(state, "initial", false), subscribeConfigTopic(state, "initial", false), ]);
    }
    function resubscribeWorkspaceAfterRuntimeRestart(workspaceKey: string): void {
        if (disposed)
            return;
        const state = workspaceIngests.get(workspaceKey);
        if (!state)
            return;
        ensureWorkspaceFrameListeners(state);
        void subscribeIndexTopic(state, "runtime-restart", false);
        void subscribeConfigTopic(state, "runtime-restart", false);
    }
    const availableRuntimeGenerationByWorkspaceKey = new Map<string, number>();
    const hasRuntimeLifecycle = Boolean(agentService.onAgentRuntimeLifecycle);
    function suspendWorkspaceAfterRuntimeUnavailable(workspaceKey: string, generation: number): void {
        const state = workspaceIngests.get(workspaceKey);
        if (!state || state.runtimeGeneration !== generation)
            return;
        state.runtimeGeneration = null;
        state.indexSubscriptionGeneration += 1;
        state.configSubscriptionGeneration += 1;
        state.indexRecoveryGeneration += 1;
        state.configRecoveryGeneration += 1;
        if (state.indexRetryTimer)
            clearTimeout(state.indexRetryTimer);
        if (state.configRetryTimer)
            clearTimeout(state.configRetryTimer);
        state.indexRetryTimer = null;
        state.configRetryTimer = null;
        discardIndexRecovery(state);
        discardConfigRecovery(state);
        clearPendingState(state);
        state.indexSubscriptionId = null;
        state.configSubscriptionId = null;
    }
    const runtimeLifecycleDisposable = agentService.onAgentRuntimeLifecycle?.((event) => {
        if (disposed)
            return;
        if (event.state === "unavailable") {
            if (availableRuntimeGenerationByWorkspaceKey.get(event.workspaceKey) ===
                event.runtimeIdentity.generation) {
                availableRuntimeGenerationByWorkspaceKey.delete(event.workspaceKey);
            }
            suspendWorkspaceAfterRuntimeUnavailable(event.workspaceKey, event.runtimeIdentity.generation);
            return;
        }
        availableRuntimeGenerationByWorkspaceKey.set(event.workspaceKey, event.runtimeIdentity.generation);
        const existing = workspaceIngests.get(event.workspaceKey);
        if (!existing) {
            ensureWorkspaceSubscription({ workspacePath: event.workspacePath, workspaceIdentity: event.workspaceIdentity, });
            return;
        }
        if (existing.runtimeGeneration === event.runtimeIdentity.generation)
            return;
        existing.runtimeGeneration = event.runtimeIdentity.generation;
        resubscribeWorkspaceAfterRuntimeRestart(event.workspaceKey);
    });
    const runtimeRestartedDisposable = hasRuntimeLifecycle
        ? undefined
        : agentService.onAgentRuntimeRestarted?.((event) => resubscribeWorkspaceAfterRuntimeRestart(event.workspaceKey));
    function ensureWorkspaceSubscription(target: LCodeAgentWorkspaceTarget): void {
        if (disposed) {
            return;
        }
        if (!target.workspacePath) {
            return;
        }
        const key = resolveWorkspaceKey(target);
        if (workspaceIngests.has(key)) {
            return;
        }
        const state: WorkspaceIngestState = {
            target: { workspacePath: target.workspacePath, workspaceIdentity: target.workspaceIdentity, },
            runtimeGeneration: availableRuntimeGenerationByWorkspaceKey.get(key) ?? null,
            indexSubscriptionId: null,
            configSubscriptionId: null,
            indexSubscriptionGeneration: 0,
            configSubscriptionGeneration: 0,
            indexPending: null,
            configPending: null,
            indexLogEpoch: null,
            indexSeq: 0,
            configLogEpoch: null,
            configSeq: 0,
            indexHasAppliedBase: false,
            configHasAppliedBase: false,
            indexRecovery: null,
            configRecovery: null,
            indexRecoveryGeneration: 0,
            configRecoveryGeneration: 0,
            indexRetryTimer: null,
            configRetryTimer: null,
            indexRetryAttempt: 0,
            configRetryAttempt: 0,
            indexLastWarnAt: null,
            configLastWarnAt: null,
            summaries: new Map(),
            seeded: false,
            frameListenersInstalled: false,
            disposables: [],
            indexAssembler: new TopicWireFrameAssembler(sessionsIndexTopicFrameSchema),
            configAssembler: new TopicWireFrameAssembler(workspaceConfigTopicFrameSchema),
            assemblyTimer: null,
        };
        workspaceIngests.set(key, state);
        if (!hasRuntimeLifecycle || state.runtimeGeneration !== null) {
            void establishWorkspaceSubscriptions(state);
        }
    }
    async function syncSnapshotAndBroadcast(snapshot: LCodeSessionStateSnapshot, options: {
        modelOverride?: string;
        thoughtLevelOverride?: string;
        moveGroupedTaskToTop?: boolean;
        unreadSignal?: LCodeWorkspaceTaskListChanged["unreadSignal"];
        broadcastReason: LCodeWorkspaceTaskListChanged["reason"];
    }): Promise<LCodeTaskMeta> {
        const meta = buildMetaFromSnapshot(snapshot, options);
        if (snapshot.session.sessionKind === "subagent_child")
            return meta;
        const workspace = snapshot.session.workspace;
        const reconciledWorktreeScope = Boolean(workspace.executionBindingId &&
            workspace.originWorkspacePath &&
            (await taskIndexRepo.reconcileWorktreeTaskScope({ taskId: meta.taskId, workspace })));
        const searchableText = buildSearchableTextFromSnapshot(snapshot);
        const { meta: persisted, initializedGroupedOrder } = options?.moveGroupedTaskToTop
            ? await taskIndexRepo.syncTaskMetaAtGroupedTop({ meta, searchableText })
            : { meta: await taskIndexRepo.syncTaskMeta({ meta, searchableText }), initializedGroupedOrder: false, };
        if (!hasUserVisibleContent(snapshot)) {
            if (initializedGroupedOrder || reconciledWorktreeScope) {
                emitWorkspaceTaskListChanged({
                    workspacePath: persisted.workspacePath,
                    workspaceIdentity: persisted.workspaceIdentity,
                    taskId: persisted.taskId,
                }, undefined, "task_created");
            }
            return persisted;
        }
        emitWorkspaceTaskListChanged({
            workspacePath: persisted.workspacePath,
            workspaceIdentity: persisted.workspaceIdentity,
            taskId: persisted.taskId,
        }, persisted, initializedGroupedOrder || reconciledWorktreeScope ? "task_created" : options.broadcastReason, options.unreadSignal ? { unreadSignal: options.unreadSignal } : undefined);
        return persisted;
    }
    async function syncTaskModel(target: LCodeAgentSessionTarget, model: string): Promise<LCodeTaskMeta | null> {
        const normalizedModel = model.trim();
        if (!normalizedModel) {
            return null;
        }
        try {
            return await taskIndexRepo.updateTaskState({
                workspacePath: target.workspacePath,
                workspaceIdentity: target.workspaceIdentity,
                taskId: target.sessionId,
                patch: { model: normalizedModel },
            });
        }
        catch (error) {
            logger.warn(undefined, `同步 task 模型到 task index 失败 taskId=${target.sessionId}`, error);
            return null;
        }
    }
    return {
        ensureWorkspaceSubscription,
        ensureSessionSubscription(target: LCodeAgentSessionTarget, _options?: { includeSnapshot?: boolean; }): void {
            if (!target.sessionId || !target.workspacePath) {
                return;
            }
            ensureWorkspaceSubscription({ workspacePath: target.workspacePath, workspaceIdentity: target.workspaceIdentity, });
        },
        syncSnapshotAndBroadcast,
        syncTaskModel,
        emitWorkspaceTaskListChanged,
        getWorkspaceEmitter,
        onDynamicWorkspaceEvent(workspace: WorkspaceEventInput) {
            return getWorkspaceEmitter(workspace).event;
        },
        onSessionTerminalEvent: terminalEventEmitter.event,
        onSessionReadyEvent: readyEventEmitter.event,
        disposeAll(): void {
            disposed = true;
            for (const state of workspaceIngests.values()) {
                state.indexSubscriptionGeneration += 1;
                state.configSubscriptionGeneration += 1;
                state.indexRecoveryGeneration += 1;
                state.configRecoveryGeneration += 1;
                if (state.indexRetryTimer)
                    clearTimeout(state.indexRetryTimer);
                if (state.configRetryTimer)
                    clearTimeout(state.configRetryTimer);
                state.indexRetryTimer = null;
                state.configRetryTimer = null;
                discardIndexRecovery(state);
                discardConfigRecovery(state);
                clearPendingState(state);
                clearActiveSubscriptions(state);
                for (const disposable of state.disposables) {
                    try {
                        disposable.dispose();
                    }
                    catch {
                    }
                }
            }
            workspaceIngests.clear();
            for (const emitter of workspaceEmitters.values()) {
                emitter.dispose();
            }
            workspaceEmitters.clear();
            terminalEventEmitter.dispose();
            readyEventEmitter.dispose();
            runtimeLifecycleDisposable?.dispose();
            runtimeRestartedDisposable?.dispose();
            availableRuntimeGenerationByWorkspaceKey.clear();
        },
    };
}
function buildMetaFromSnapshot(snapshot: LCodeSessionStateSnapshot, options?: { modelOverride?: string; thoughtLevelOverride?: string; }): LCodeTaskMeta {
    const modelOverride = options?.modelOverride?.trim();
    const thoughtLevelOverride = options?.thoughtLevelOverride?.trim();
    const meta: LCodeTaskMeta = {
        taskId: snapshot.session.sessionId,
        traceId: snapshot.session.traceId ?? generateTraceId(snapshot.session.sessionId),
        title: deriveTitleFromSnapshot(snapshot),
        ...resolveWorktreeProjectScope(snapshot.session.workspace),
        createdAt: snapshot.session.createdAt,
        updatedAt: snapshot.session.updatedAt,
        mode: fromLCodeMode(snapshot.session.mode),
        model: modelOverride || formatTaskMetaModelSelectionFromSnapshot(snapshot),
        thoughtLevel: thoughtLevelOverride || snapshot.settings.thoughtLevel.current,
        provider: LCODE_AGENT_PROVIDER,
        status: deriveLCodeTaskStatusFromSessionSnapshot(snapshot),
        lastError: snapshot.projection.lastError
            ? {
                code: snapshot.projection.lastError.code ?? snapshot.projection.lastError.type,
                ...(snapshot.projection.lastError.detail
                    ? { detail: snapshot.projection.lastError.detail }
                    : {}),
                ...(snapshot.projection.lastError.attribution
                    ? { attribution: snapshot.projection.lastError.attribution }
                    : {}),
                message: snapshot.projection.lastError.message,
            }
            : undefined,
    };
    if (Object.prototype.hasOwnProperty.call(snapshot.projection, "target")) {
        meta.target = snapshot.projection.target
            ? fromLCodeGoal(snapshot.projection.target)
            : snapshot.projection.target;
    }
    return meta;
}
function deriveTitleFromSnapshot(snapshot: LCodeSessionStateSnapshot): string {
    return resolveLCodeVisibleSessionTitle({ title: snapshot.session.title, messages: snapshot.messages, target: snapshot.projection.target, });
}
function hasUserVisibleContent(snapshot: LCodeSessionStateSnapshot): boolean {
    const title = snapshot.session.title?.trim() ?? "";
    if (title && !isLCodeGoalContinuationReminderText(title)) {
        return true;
    }
    if (snapshot.projection.target?.objective.trim()) {
        return true;
    }
    return snapshot.messages.some((message) => {
        if (message.info.role !== "user")
            return false;
        if (isLCodeModelOnlySyntheticUserMessage(message))
            return false;
        return message.parts.some((part) => part.type === "text" && part.text.trim().length > 0);
    });
}
const TASK_SEARCH_TEXT_MAX_CHARS = 200000;
function buildSearchableTextFromSnapshot(snapshot: LCodeSessionStateSnapshot): string {
    const parts: string[] = [];
    let total = 0;
    for (const message of getLCodeUserVisibleMessages(snapshot.messages, { target: snapshot.projection.target, })) {
        const textParts = message.parts.filter((part): part is Extract<LCodeMessagePart, { type: "text"; }> => part.type === "text");
        if (textParts.length === 0) {
            continue;
        }
        const chosen = message.info.role === "assistant" ? textParts.slice(-1) : textParts;
        for (const part of chosen) {
            const content = part.text.trim();
            if (!content) {
                continue;
            }
            parts.push(content);
            total += content.length;
            if (total >= TASK_SEARCH_TEXT_MAX_CHARS) {
                break;
            }
        }
        if (total >= TASK_SEARCH_TEXT_MAX_CHARS) {
            break;
        }
    }
    return parts.join("\n").slice(0, TASK_SEARCH_TEXT_MAX_CHARS);
}
function fromLCodeMode(mode: LCodeSessionMode): LCodeTaskMode {
    return mode === "build" ? "build" : mode;
}
function fromLCodeGoal(goal: NonNullable<LCodeSessionStateSnapshot["projection"]["target"]>): LCodeTaskGoal {
    return {
        sessionID: goal.sessionId,
        targetID: goal.targetId,
        objective: goal.objective,
        summaryTitle: goal.summaryTitle,
        status: goal.status,
        tokenBudget: goal.tokenBudget,
        tokensUsed: goal.tokensUsed,
        timeUsedSeconds: goal.timeUsedSeconds,
        time: { created: goal.createdAt, updated: goal.updatedAt, },
    };
}
