import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Emitter, Event, emitNetworkTelemetryObservation, type NetworkObservation } from "@lcode/rpc";
import { coalesceConsecutiveLCodeAssistants, createSessionTraceId, decodeCustomModelValue, deriveLCodeTaskStatusFromSessionSnapshot, extractPlanStepsFromToolInput, extractPlanStepsFromToolOutput, generateTraceId, getLCodeGoalActiveIterationCount, getLCodeGoalIterationByAssistantMessageId, getLCodeUserVisibleMessages, isMainAgentToolProjectionSource, normalizeLCodeApiRetryStatus, attachLCodeBackgroundTaskNotificationToRaw, collectLCodeBackgroundTaskNotificationsByToolUseId, mergeLCodeBackgroundTaskControlItems, parseLCodeBackgroundTaskControlItems, parseLCodeBackgroundTaskNotificationText, parseModelPickerValue as parseSharedModelSelection, resolveWorkspaceKey, resolveWorktreeProjectScope, resolveLCodeVisibleSessionTitle, textFromLCodeMessageParts, LCODE_AGENT_PROVIDER, lcodeBackgroundTaskNotificationToolUpdateStatus, appendLCodeStreamingToolInputDelta, buildLCodeStreamingToolInputPreview, createLCodeToolProjectionMemory, finalizeLCodeToolProjectionInput, forgetLCodeToolProjectionMetadata, isLCodeModelRetryRecoveryProgressPayload, markLCodeStreamingToolInputPreviewMaterialized, resolveLCodeToolProjectionMetadata, lcodeApiRetryFromModelNetworkStatusPayload, lcodeApiRetryFromStreamRecoveryPayload, lcodeTaskNetworkDebugStatusFromPayload, shouldMaterializeLCodeStreamingToolInputPreview, type LCodeApiRetryStatus, type LCodeAssistantMessageFeedback, type LCodeBackgroundTaskNotificationInfo, type LCodeBackgroundTaskControlItem, type LCodeBackgroundTurnAttribution, type LCodeCancelTaskCommandResult, type LCodeConfigOption, type LCodeEnqueueTaskCommandResult, type LCodeError, type LCodeGoalVerificationTimelineMeta, type LCodeImportSessionsResult, type LCodeImportableSessionCandidate, type LCodeUsage, type LCodePersistedMessage, type LCodePersistedMessagePart, type LCodePersistedToolCall, type LCodePromptAttachment, type LCodeProvider, type LCodeSessionFile, type LCodeTaskGoal, type LCodeTaskGoalStats, type LCodeTaskMode, type LCodePlanStep, type LCodeSlashCommand, type LCodeStreamEvent, type LCodeTaskCreateResult, type LCodeTaskMeta, type LCodeTaskClientMode, type LCodeTaskRuntimeCommand, type LCodeTaskSnapshot, type LCodeTaskSnapshotBody, type LCodeTaskSnapshotRefContent, type LCodeTaskSnapshotToolCallsSlice, type LCodeTaskTokenUsageResult, type LCodeTodoGroup, type LCodeTurnSteerCommandKind, type LCodeTurnSteerSource, type LCodeWorkspaceEvent, type LCodeWorkspaceTaskListChanged, type InputId, type TraceId, lcodeContextUsageBreakdownSchema, lcodeSessionSettingsStateSchema, type LCodeDeliveryKind, type LCodeMessagePart, type LCodeMessageWithParts, type ModelSelection, type LCodePermissionOption, type LCodePermissionRequestParams, type LCodePermissionRequest, type LCodeSessionEvent, type LCodeSessionMode, type LCodeSessionSettingsState, type LCodeSessionStateSnapshot, type LCodeStateUpdatedNotification, type LCodeContextCompactionTimelineMeta, type LCodeTimelineMeta, type LCodeTimelineStatus, type LCodeTimelineTrigger, type LCodeToolProjectionMemory, type LCodeUserInputRequestParams, type LCodeUserInputResponse, type LCodeAgentMcpServer } from "@lcode/shared";
import type { LCodeTaskListQuery, LCodeTaskListResult, LCodeWorkspaceEventSubscriptionParams, ILCodeTaskService, LCodeArchivedTaskDeletionResult, LCodeTaskReadyOutcome, LCodeTaskTerminalOutcome } from "../session/lcodeTaskService.js";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import { AUTOMATION_MUTATION_TOOL_NAMES, OFF_PEAK_MUTATION_TOOL_NAMES } from "#src/lcode-agent/automationToolPolicy.js";
import type { ISettingService } from "#src/setting/setting.js";
import type { SessionMessageDeliveryResult, SessionMessageSendRequested } from "#src/session/sessionMailbox.js";
import { TaskIndexRepo } from "#src/session/taskIndexRepo.js";
import type { ILCodeAgentService, LCodeAgentServiceEvent, LCodeAgentWorkspaceTarget } from "./lcodeAgent.js";
import type { LCodeTaskIndexReadyEvent, LCodeTaskIndexSyncer, LCodeTaskIndexTerminalEvent } from "./lcodeTaskIndexSyncer.js";
import { readModelTrajectory } from "./modelTrajectory.js";
import { errorAttributionSchema, type CommandPayloadMap } from "@lcode/shared/lcode-protocol-v4";
import { assertV4CommandAckOk, createHostCommandEnvelope, sendHostCasCommandV4 } from "./lcodeV4HostCommand.js";
import { claudeNativeSessionImportRepo } from "#src/session/claude-native/claudeNativeSessionImportRepo.js";
import { importClaudeNativeSessions } from "#src/session/claude-native/claudeNativeSessionImportService.js";
import { buildImportedClaudeTaskId } from "#src/session/claude-native/buildImportedClaudeTaskFile.js";
import { readLegacyImportedClaudeHistory, repairImportedClaudeSessionSnapshot } from "#src/session/claude-native/importedClaudeHistoryRepair.js";
import { MODEL_CONFIG_ID, MODE_CONFIG_ID, THOUGHT_LEVEL_CONFIG_ID, formatTaskMetaModelSelectionFromSnapshot, formatModelPickerValue, getLCodeAgentAvailableModes, normalizeAvailableLCodeMode, settingsToConfigOptions } from "./lcodeConfigOptions.js";
import type { CuaProductMcpServerResolver } from "#src/cua-permission-broker/index.js";
import { registerMemoryDiagnosticsProvider } from "#src/memoryDiagnostics.js";
import { appendWorkspaceToFilesystemMcpServers } from "#src/session/mcpWorkspaceScope.js";
interface TaskOverlay { archived?: boolean; deleted?: boolean; pinned?: boolean; title?: string; unreadAt?: number; }
interface CreateLCodeTaskServiceAdapterOptions {
    lcodeAgentService: ILCodeAgentService;
    taskIndexRepo?: TaskIndexRepo;
    taskIndexSyncer: LCodeTaskIndexSyncer;
    settingService?: Pick<ISettingService, "get">;
    cuaProductMcpServerResolver?: CuaProductMcpServerResolver;
    resolveWorkspaceSourceFolders?: (workspacePath: string, workspaceIdentity?: string) => Promise<readonly string[]>;
}
interface TaskTarget {
    taskId: string;
    workspacePath: string;
    workspaceIdentity?: string;
    cronAutomationId?: string;
    remoteSessionId?: string;
}
interface TaskTargetWithMcpServers extends TaskTarget {
    model?: string;
    thoughtLevel?: string;
    mcpServers?: LCodeAgentMcpServer[];
    toolDenylist?: string[];
}
type WorkspaceEventInput = string | LCodeWorkspaceEventSubscriptionParams;
type LCodeSendPromptRuntimeCommand = Extract<LCodeTaskRuntimeCommand, { type: "send_prompt"; }>;
type LCodeTerminalStreamEvent = Extract<LCodeStreamEvent, { type: "task_complete"; }> | Extract<LCodeStreamEvent, { type: "task_error"; }>;
const GLM_PROVIDER: LCodeProvider = LCODE_AGENT_PROVIDER;
const EMPTY_SLASH_COMMANDS: LCodeSlashCommand[] = [];
const logger = createServiceLogger("lcode-task-service");
const ASK_USER_QUESTION_TOOL_NAME = "AskUserQuestion";
const EXIT_PLAN_MODE_TOOL_NAME = "ExitPlanMode";
const EXIT_PLAN_MODE_APPROVAL_QUESTION = "Review this implementation plan.";
const EXIT_PLAN_MODE_APPROVAL_APPROVE = "approve";
function sameModelSelection(left: ModelSelection | undefined, right: ModelSelection | undefined): boolean {
    return (left?.providerId === right?.providerId &&
        left?.modelId === right?.modelId &&
        left?.options?.reasoningLevel === right?.options?.reasoningLevel);
}
const MAX_LIVE_TOOL_PROJECTION_TASKS = 128;
const MAX_LIVE_TOOL_PROJECTION_TOOLS_PER_TASK = 2000;
interface LiveToolProjection { order: number; parentToolUseId: string | null; tool: LCodePersistedToolCall; toolId: string; }
function padDatePart(value: number): string {
    return value.toString().padStart(2, "0");
}
function formatLCodeAgentLogDate(now: Date): string {
    return [now.getFullYear(), padDatePart(now.getMonth() + 1), padDatePart(now.getDate())].join("-");
}
function resolveLCodeAgentCurrentLogFilePath(now = new Date()): string {
    const configuredLogDir = process.env.LCODE_LOG_DIR?.trim();
    const logDir = configuredLogDir || join(homedir(), ".lcode", "cli", "log");
    return join(logDir, `lcode-${formatLCodeAgentLogDate(now)}.jsonl`);
}
export function createLCodeTaskServiceAdapter(options: CreateLCodeTaskServiceAdapterOptions): ILCodeTaskService {
    const errorEmitter = new Emitter<LCodeError>();
    const taskEmitters = new Map<string, Emitter<LCodeStreamEvent>>();
    const globalTaskEmitters = new Map<string, Emitter<LCodeStreamEvent>>();
    const overlays = new Map<string, TaskOverlay>();
    const taskTargets = new Map<string, TaskTarget>();
    const runtimeCommands = new Map<string, LCodeTaskRuntimeCommand[]>();
    const runtimeCommandDrains = new Map<string, Promise<void>>();
    const apiRetryByTaskKey = new Map<string, LCodeApiRetryStatus | null>();
    const backgroundTaskControlsByTaskKey = new Map<string, LCodeBackgroundTaskControlItem[]>();
    const streamedTurnKeys = new Set<string>();
    const activePromptInputIds = new Map<string, InputId>();
    const toolProjectionMemoryByTaskKey = new Map<string, LCodeToolProjectionMemory>();
    const liveToolProjectionsByTaskKey = new Map<string, Map<string, LiveToolProjection>>();
    let liveToolProjectionOrder = 0;
    const memoryDiagnostics = registerMemoryDiagnosticsProvider("task", () => ({
        runtimeCommands: runtimeCommands.size,
        toolMemoryTasks: toolProjectionMemoryByTaskKey.size,
        taskEmitters: taskEmitters.size,
        overlays: overlays.size,
    }));
    const taskIndexRepo = options.taskIndexRepo ?? new TaskIndexRepo();
    const taskIndexSyncer = options.taskIndexSyncer;
    function notifySyncerSession(target: TaskTarget): void {
        taskIndexSyncer.ensureSessionSubscription({ workspacePath: target.workspacePath, workspaceIdentity: target.workspaceIdentity, sessionId: target.taskId, });
    }
    function unsupported(name: string): never {
        throw Object.assign(new Error(`LCode task service adapter does not support ILCodeTaskService.${name} yet.`), { code: "LCODE_AGENT_UNSUPPORTED_LEGACY_TASK_METHOD", });
    }
    function resolvePromptToolDenylist(params: { automationId?: string; offPeakTaskId?: string; toolDenylist?: string[]; }): string[] | undefined {
        const toolDenylist = new Set(params.toolDenylist);
        if (params.automationId) {
            for (const toolName of AUTOMATION_MUTATION_TOOL_NAMES) {
                toolDenylist.add(toolName);
            }
        }
        if (params.offPeakTaskId) {
            for (const toolName of OFF_PEAK_MUTATION_TOOL_NAMES) {
                toolDenylist.add(toolName);
            }
        }
        return toolDenylist.size > 0 ? [...toolDenylist] : undefined;
    }
    function turnAttributionOf(params: LCodeBackgroundTurnAttribution): LCodeBackgroundTurnAttribution {
        if (params.automationId)
            return { automationId: params.automationId };
        if (params.offPeakTaskId) {
            return {
                offPeakTaskId: params.offPeakTaskId,
                ...(params.offPeakRunType ? { offPeakRunType: params.offPeakRunType } : {}),
            };
        }
        return {};
    }
    async function resolveProductMcpServers(servers: LCodeAgentMcpServer[] | undefined, workspacePath: string, workspaceIdentity?: string): Promise<LCodeAgentMcpServer[] | undefined> {
        const sourceFolderPaths = options.resolveWorkspaceSourceFolders
            ? await options.resolveWorkspaceSourceFolders(workspacePath, workspaceIdentity)
            : [workspacePath];
        const scopedServers = appendWorkspaceToFilesystemMcpServers(servers, [ workspacePath, ...sourceFolderPaths, ]);
        const configuredServers = (scopedServers?.length ?? 0) > 0 ? scopedServers : undefined;
        if (!configuredServers || !options.cuaProductMcpServerResolver) {
            return configuredServers;
        }
        return options.cuaProductMcpServerResolver.resolveMcpServers(configuredServers);
    }
    function workspaceKey(params: { workspacePath: string; workspaceIdentity?: string; }): string {
        return resolveWorkspaceKey(params);
    }
    function taskKey(params: { workspacePath: string; workspaceIdentity?: string; taskId: string; }) {
        return `${workspaceKey(params)}\u0000${params.taskId}`;
    }
    function createTaskOwnerCommandError(message: string, code: "NO_ACTIVE_TASK_OWNER" | "STALE_TASK_OWNER_COMMAND"): Error & { code: "NO_ACTIVE_TASK_OWNER" | "STALE_TASK_OWNER_COMMAND"; } {
        return Object.assign(new Error(message), { code });
    }
    function assertCurrentOwnerRun(params: TaskTarget, ownerRunId: TraceId | undefined): void {
        if (!ownerRunId) {
            return;
        }
        const key = taskKey(params);
        const activeRunId = activePromptInputIds.get(key);
        if (!activeRunId) {
            throw createTaskOwnerCommandError("No active task owner.", "NO_ACTIVE_TASK_OWNER");
        }
        if (activeRunId !== ownerRunId) {
            throw createTaskOwnerCommandError("Stale task owner command.", "STALE_TASK_OWNER_COMMAND");
        }
    }
    async function sendPromptToAgent(target: TaskTarget, params: {
        traceId: TraceId;
        queryId?: string;
        messageId?: string;
        content: string;
        attachments?: LCodePromptAttachment[];
        toolDenylist?: string[];
        clientId?: string;
        clientMode?: LCodeTaskClientMode;
        logReason?: string;
        modelSelection?: CommandPayloadMap["sendText"]["modelSelection"];
        modelExecution?: CommandPayloadMap["sendText"]["modelExecution"];
    } & LCodeBackgroundTurnAttribution): Promise<void> {
        const startedAt = Date.now();
        notifySyncerSession(target);
        clearLiveToolProjection(target);
        clearStreamingToolInputCache(target);
        activePromptInputIds.set(taskKey(target), params.traceId);
        logger.info(params.traceId, "LCode task facade sendPrompt \u5F00\u59CB", {
            attachmentCount: params.attachments?.length ?? 0,
            queryId: params.queryId ?? null,
            reason: params.logReason ?? "direct",
            taskId: target.taskId,
            textLength: params.content.length,
            workspaceIdentity: target.workspaceIdentity ?? null,
            workspaceKey: resolveWorkspaceKey(target),
            workspacePath: target.workspacePath,
        });
        try {
            const promptToolDenylist = resolvePromptToolDenylist(params);
            if (params.attachments?.length) {
                await options.lcodeAgentService.sendPrompt({
                    workspacePath: target.workspacePath,
                    workspaceIdentity: target.workspaceIdentity,
                    ...(target.remoteSessionId ? { remoteSessionId: target.remoteSessionId } : {}),
                    sessionId: target.taskId,
                    inputId: params.traceId,
                    queryId: params.queryId,
                    messageId: params.messageId,
                    content: params.content,
                    attachments: params.attachments.map((attachment) => ({ ...attachment, })),
                    modelSelection: params.modelSelection,
                    modelExecution: params.modelExecution,
                    ...turnAttributionOf(params),
                    toolDenylist: promptToolDenylist,
                    ...(params.clientMode ? { clientMode: params.clientMode } : {}),
                });
            }
            else {
                const ack = await options.lcodeAgentService.sendConversationCommandV4({
                    workspacePath: target.workspacePath,
                    workspaceIdentity: target.workspaceIdentity,
                    ...(target.remoteSessionId ? { remoteSessionId: target.remoteSessionId } : {}),
                    ...(params.clientMode ? { clientMode: params.clientMode } : {}),
                    envelope: createHostCommandEnvelope({
                        type: "sendText",
                        payload: {
                            text: params.content,
                            heldQueueDisposition: "keepQueueAndSend",
                            ...(params.modelSelection ? { modelSelection: params.modelSelection } : {}),
                            ...(params.modelExecution ? { modelExecution: params.modelExecution } : {}),
                            ...turnAttributionOf(params),
                            ...(promptToolDenylist ? { toolDisallowlist: promptToolDenylist } : {}),
                        },
                        sessionId: target.taskId,
                        commandId: params.traceId,
                        clientId: params.clientId,
                    }),
                });
                assertV4CommandAckOk("sendText", ack, `session=${target.taskId}`);
            }
            logger.info(params.traceId, "LCode task facade sendPrompt ACK", {
                durationMs: Date.now() - startedAt,
                queryId: params.queryId ?? null,
                reason: params.logReason ?? "direct",
                taskId: target.taskId,
                workspaceIdentity: target.workspaceIdentity ?? null,
                workspaceKey: resolveWorkspaceKey(target),
                workspacePath: target.workspacePath,
            });
        }
        catch (error) {
            activePromptInputIds.delete(taskKey(target));
            logger.warn(params.traceId, "LCode task facade sendPrompt \u5931\u8D25", {
                durationMs: Date.now() - startedAt,
                error: error instanceof Error ? error.message : String(error),
                queryId: params.queryId ?? null,
                reason: params.logReason ?? "direct",
                taskId: target.taskId,
                workspaceIdentity: target.workspaceIdentity ?? null,
                workspaceKey: resolveWorkspaceKey(target),
                workspacePath: target.workspacePath,
            });
            throw error;
        }
    }
    function setRuntimeCommands(params: TaskTarget, commands: LCodeTaskRuntimeCommand[]): void {
        const key = taskKey(params);
        if (commands.length === 0) {
            runtimeCommands.delete(key);
            return;
        }
        runtimeCommands.set(key, commands);
    }
    function markRuntimeCommandRunning(params: TaskTarget, command: LCodeSendPromptRuntimeCommand): LCodeSendPromptRuntimeCommand {
        const key = taskKey(params);
        const runningCommand: LCodeSendPromptRuntimeCommand = { ...command, status: "running", updatedAt: Date.now(), };
        runtimeCommands.set(key, (runtimeCommands.get(key) ?? []).map((item) => item.commandId === command.commandId ? runningCommand : item));
        return runningCommand;
    }
    function markRuntimeCommandFailed(params: TaskTarget, command: LCodeSendPromptRuntimeCommand, error: unknown): void {
        const key = taskKey(params);
        const failedCommand: LCodeSendPromptRuntimeCommand = {
            ...command,
            status: "failed",
            updatedAt: Date.now(),
            error: error instanceof Error ? error.message : String(error),
        };
        runtimeCommands.set(key, (runtimeCommands.get(key) ?? []).map((item) => item.commandId === command.commandId ? failedCommand : item));
    }
    function removeRuntimeCommand(params: TaskTarget, commandId: string): void {
        setRuntimeCommands(params, (runtimeCommands.get(taskKey(params)) ?? []).filter((command) => command.commandId !== commandId));
    }
    function emitRuntimeCommandSnapshotUpdated(params: TaskTarget, traceId?: TraceId): void {
        emitTaskEvent(params, {
            type: "task_snapshot_updated",
            workspacePath: params.workspacePath,
            workspaceIdentity: params.workspaceIdentity,
            workspaceKey: workspaceKey(params),
            taskId: params.taskId,
            traceId: traceId ?? generateTraceId(params.taskId),
            reason: "task_status_changed",
        });
    }
    function completeRuntimeCommandByInputId(params: TaskTarget, terminalInputId: string | undefined, terminalType: string): void {
        if (!terminalInputId) {
            return;
        }
        const command = (runtimeCommands.get(taskKey(params)) ?? []).find((candidate) => candidate.type === "send_prompt" &&
            candidate.status === "running" &&
            candidate.traceId === terminalInputId);
        if (!command) {
            return;
        }
        removeRuntimeCommand(params, command.commandId);
        logger.info(command.traceId, "LCode task command \u7EC8\u6001\u6536\u53E3", {
            commandId: command.commandId,
            terminalType,
            taskId: params.taskId,
            workspaceIdentity: params.workspaceIdentity ?? null,
            workspaceKey: resolveWorkspaceKey(params),
            workspacePath: params.workspacePath,
        });
    }
    function completeRuntimeCommandForTerminalEvent(params: TaskTarget, event: LCodeTerminalStreamEvent): void {
        completeRuntimeCommandByInputId(params, event.inputId ?? event.traceId, event.type);
    }
    async function drainRuntimeCommands(params: TaskTarget, reason: string): Promise<void> {
        const key = taskKey(params);
        if (activePromptInputIds.has(key)) {
            return;
        }
        const commands = runtimeCommands.get(key) ?? [];
        if (commands.some((command) => command.status === "running")) {
            return;
        }
        const command = commands.find((candidate): candidate is LCodeSendPromptRuntimeCommand => candidate.type === "send_prompt" && candidate.status === "accepted");
        if (!command) {
            return;
        }
        const runningCommand = markRuntimeCommandRunning(params, command);
        logger.info(runningCommand.traceId, "LCode task command drain \u5F00\u59CB", {
            commandId: runningCommand.commandId,
            queryId: runningCommand.queryId ?? null,
            reason,
            taskId: params.taskId,
            workspaceIdentity: params.workspaceIdentity ?? null,
            workspaceKey: resolveWorkspaceKey(params),
            workspacePath: params.workspacePath,
        });
        try {
            await sendPromptToAgent(params, {
                traceId: runningCommand.traceId,
                queryId: runningCommand.queryId,
                messageId: runningCommand.commandId,
                content: runningCommand.content,
                attachments: runningCommand.attachments,
                ...turnAttributionOf(runningCommand.automationId ? { automationId: runningCommand.automationId } : {}),
                clientId: runningCommand.clientId,
                logReason: "host-command-drain",
            });
        }
        catch (error) {
            markRuntimeCommandFailed(params, runningCommand, error);
            logger.warn(runningCommand.traceId, "LCode task command drain \u5931\u8D25", {
                commandId: runningCommand.commandId,
                error: error instanceof Error ? error.message : String(error),
                reason,
                taskId: params.taskId,
                workspaceIdentity: params.workspaceIdentity ?? null,
                workspaceKey: resolveWorkspaceKey(params),
                workspacePath: params.workspacePath,
            });
        }
    }
    async function drainRuntimeCommandsSafely(params: TaskTarget, reason: string): Promise<void> {
        try {
            await drainRuntimeCommands(params, reason);
        }
        catch (error) {
            logger.warn(undefined, "LCode task command drain \u8C03\u5EA6\u5931\u8D25", {
                error: error instanceof Error ? error.message : String(error),
                reason,
                taskId: params.taskId,
                workspaceIdentity: params.workspaceIdentity ?? null,
                workspaceKey: resolveWorkspaceKey(params),
                workspacePath: params.workspacePath,
            });
        }
    }
    function scheduleRuntimeCommandDrain(params: TaskTarget, reason: string): void {
        const key = taskKey(params);
        const existingDrain = runtimeCommandDrains.get(key);
        if (existingDrain) {
            const nextDrainPromise = existingDrain
                .finally(() => drainRuntimeCommandsSafely(params, reason))
                .finally(() => {
                if (runtimeCommandDrains.get(key) === nextDrainPromise) {
                    runtimeCommandDrains.delete(key);
                }
            });
            runtimeCommandDrains.set(key, nextDrainPromise);
            return;
        }
        const drainPromise = (async () => {
            await drainRuntimeCommandsSafely(params, reason);
        })().finally(() => {
            if (runtimeCommandDrains.get(key) === drainPromise) {
                runtimeCommandDrains.delete(key);
            }
        });
        runtimeCommandDrains.set(key, drainPromise);
    }
    function getLiveToolProjectionMap(params: TaskTarget): Map<string, LiveToolProjection> {
        const key = taskKey(params);
        let projection = liveToolProjectionsByTaskKey.get(key);
        if (!projection) {
            projection = new Map<string, LiveToolProjection>();
            liveToolProjectionsByTaskKey.set(key, projection);
            while (liveToolProjectionsByTaskKey.size > MAX_LIVE_TOOL_PROJECTION_TASKS) {
                const oldestKey = liveToolProjectionsByTaskKey.keys().next().value;
                if (typeof oldestKey !== "string")
                    break;
                liveToolProjectionsByTaskKey.delete(oldestKey);
            }
        }
        return projection;
    }
    function trimLiveToolProjectionMap(projection: Map<string, LiveToolProjection>): void {
        while (projection.size > MAX_LIVE_TOOL_PROJECTION_TOOLS_PER_TASK) {
            let oldestKey: string | undefined;
            let oldestOrder = Number.POSITIVE_INFINITY;
            for (const [toolId, item] of projection) {
                if (item.order < oldestOrder) {
                    oldestOrder = item.order;
                    oldestKey = toolId;
                }
            }
            if (!oldestKey)
                return;
            projection.delete(oldestKey);
        }
    }
    function clearLiveToolProjection(params: { workspacePath: string; workspaceIdentity?: string; taskId: string; }): void {
        liveToolProjectionsByTaskKey.delete(taskKey(params));
    }
    function normalizeLiveToolRaw(raw: unknown, toolId: string, parentToolUseId: string | null | undefined): unknown {
        const rawRecord = asRecord(raw);
        const rawBase = Object.keys(rawRecord).length > 0 ? rawRecord : raw === undefined ? {} : { raw };
        const parentFromRaw = stringValue(rawRecord.parentToolUseId) ??
            stringValue(rawRecord.parentToolCallId) ??
            parentToolUseId ??
            null;
        return {
            ...rawBase,
            toolCallId: stringValue(rawRecord.toolCallId) ?? toolId,
            ...(parentFromRaw
                ? { parentToolCallId: stringValue(rawRecord.parentToolCallId) ?? parentFromRaw, }
                : {}),
        };
    }
    function persistedStatusFromToolUpdate(status: Extract<LCodeStreamEvent, { type: "tool_call_update"; }>["status"]): LCodePersistedToolCall["status"] | undefined {
        return status === "completed" ||
            status === "failed" ||
            status === "denied" ||
            status === "stopped"
            ? status
            : undefined;
    }
    function rememberLiveToolProjection(params: TaskTarget, event: LCodeStreamEvent): void {
        if (event.type !== "tool_call" && event.type !== "tool_call_update") {
            return;
        }
        const projection = getLiveToolProjectionMap(params);
        const existing = projection.get(event.toolId);
        const parentToolUseId = event.parentToolUseId ?? existing?.parentToolUseId ?? null;
        const raw = normalizeLiveToolRaw(event.raw, event.toolId, parentToolUseId);
        const nextTool: LCodePersistedToolCall = event.type === "tool_call"
            ? {
                ...existing?.tool,
                toolName: event.toolName ?? existing?.tool.toolName,
                title: event.title ?? existing?.tool.title ?? event.toolName,
                kind: event.kind ?? existing?.tool.kind ?? event.toolName,
                input: event.input,
                raw,
            }
            : {
                ...existing?.tool,
                toolName: event.toolName ?? existing?.tool.toolName,
                title: event.title ?? existing?.tool.title ?? event.toolName ?? event.kind,
                kind: event.kind ?? existing?.tool.kind ?? event.toolName ?? existing?.tool.toolName,
                input: event.input !== undefined ? event.input : existing?.tool.input,
                output: event.content !== undefined ? event.content : existing?.tool.output,
                error: event.error ?? existing?.tool.error,
                raw,
                status: persistedStatusFromToolUpdate(event.status) ?? existing?.tool.status,
            };
        projection.set(event.toolId, {
            order: existing?.order ?? ++liveToolProjectionOrder,
            parentToolUseId,
            tool: nextTool,
            toolId: event.toolId,
        });
        trimLiveToolProjectionMap(projection);
    }
    function persistedToolId(tool: LCodePersistedToolCall): string | undefined {
        return stringValue(asRecord(tool.raw).toolCallId);
    }
    function mergeToolRaw(snapshotRaw: unknown, liveRaw: unknown): unknown {
        const snapshotRecord = asRecord(snapshotRaw);
        const liveRecord = asRecord(liveRaw);
        if (Object.keys(snapshotRecord).length === 0) {
            return liveRaw;
        }
        if (Object.keys(liveRecord).length === 0) {
            return snapshotRaw;
        }
        return {
            ...liveRecord,
            ...snapshotRecord,
            parentToolCallId: stringValue(snapshotRecord.parentToolCallId) ?? stringValue(liveRecord.parentToolCallId),
            toolCallId: stringValue(snapshotRecord.toolCallId) ?? stringValue(liveRecord.toolCallId),
        };
    }
    function mergePersistedToolCall(snapshotTool: LCodePersistedToolCall | undefined, liveTool: LCodePersistedToolCall): LCodePersistedToolCall {
        if (!snapshotTool) {
            return liveTool;
        }
        return {
            ...liveTool,
            ...snapshotTool,
            input: snapshotTool.input ?? liveTool.input,
            output: snapshotTool.output ?? liveTool.output,
            raw: mergeToolRaw(snapshotTool.raw, liveTool.raw),
            error: snapshotTool.error ?? liveTool.error,
            status: snapshotTool.status ?? liveTool.status,
            snapshotRefs: snapshotTool.snapshotRefs ?? liveTool.snapshotRefs,
        };
    }
    function findToolLocation(messages: readonly LCodePersistedMessage[], toolId: string): { messageIndex: number; toolIndex: number; } | null {
        for (let messageIndex = 0; messageIndex < messages.length; messageIndex += 1) {
            const message = messages[messageIndex];
            if (!message?.tools)
                continue;
            const toolIndex = message.tools.findIndex((tool) => persistedToolId(tool) === toolId);
            if (toolIndex >= 0) {
                return { messageIndex, toolIndex };
            }
        }
        return null;
    }
    function latestAssistantMessageIndex(messages: readonly LCodePersistedMessage[]): number {
        for (let index = messages.length - 1; index >= 0; index -= 1) {
            if (messages[index]?.role === "assistant") {
                return index;
            }
        }
        return -1;
    }
    function upsertPersistedToolPart(parts: readonly LCodePersistedMessagePart[] | undefined, toolIndex: number): LCodePersistedMessagePart[] {
        if (parts?.some((part) => part.type === "tool-call" && part.toolIndex === toolIndex)) {
            return [...parts];
        }
        return [...(parts ?? []), { type: "tool-call", toolIndex }];
    }
    function updateSnapshotMessageTool(message: LCodePersistedMessage, toolIndex: number, tool: LCodePersistedToolCall): LCodePersistedMessage {
        const tools = [...(message.tools ?? [])];
        tools[toolIndex] = mergePersistedToolCall(tools[toolIndex], tool);
        return {
            ...message,
            tools,
            parts: message.role === "assistant"
                ? upsertPersistedToolPart(message.parts, toolIndex)
                : message.parts,
        };
    }
    function appendSnapshotMessageTool(message: LCodePersistedMessage, tool: LCodePersistedToolCall): LCodePersistedMessage {
        const tools = [...(message.tools ?? []), tool];
        const toolIndex = tools.length - 1;
        return {
            ...message,
            tools,
            parts: message.role === "assistant"
                ? upsertPersistedToolPart(message.parts, toolIndex)
                : message.parts,
        };
    }
    function mergeLiveToolProjectionIntoSnapshotMessages(meta: LCodeTaskMeta, messages: LCodePersistedMessage[]): LCodePersistedMessage[] {
        const projection = liveToolProjectionsByTaskKey.get(taskKey(meta));
        if (!projection || projection.size === 0 || messages.length === 0) {
            return messages;
        }
        let nextMessages = messages;
        let changed = false;
        let mergedToolCount = 0;
        const liveTools = [...projection.values()].sort((a, b) => a.order - b.order);
        for (const liveTool of liveTools) {
            const existingLocation = findToolLocation(nextMessages, liveTool.toolId);
            if (existingLocation) {
                nextMessages = nextMessages.map((message, index) => index === existingLocation.messageIndex
                    ? updateSnapshotMessageTool(message, existingLocation.toolIndex, liveTool.tool)
                    : message);
                changed = true;
                mergedToolCount += 1;
                continue;
            }
            const parentLocation = liveTool.parentToolUseId
                ? findToolLocation(nextMessages, liveTool.parentToolUseId)
                : null;
            const targetMessageIndex = parentLocation?.messageIndex ?? latestAssistantMessageIndex(nextMessages);
            if (targetMessageIndex < 0) {
                continue;
            }
            nextMessages = nextMessages.map((message, index) => index === targetMessageIndex ? appendSnapshotMessageTool(message, liveTool.tool) : message);
            changed = true;
            mergedToolCount += 1;
        }
        if (changed) {
            logger.debug(undefined, "LCode snapshot \u5408\u5E76 live tool projection", {
                event: "lcode_task.snapshot.live_tool_projection.merged",
                liveToolCount: liveTools.length,
                mergedToolCount,
                taskId: meta.taskId,
                workspaceIdentity: meta.workspaceIdentity,
                workspacePath: meta.workspacePath,
            });
        }
        return changed ? nextMessages : messages;
    }
    function rememberTaskTarget(params: TaskTarget): void {
        const existing = taskTargets.get(params.taskId);
        taskTargets.set(params.taskId, { ...params, cronAutomationId: params.cronAutomationId ?? existing?.cronAutomationId, });
    }
    function getTaskTarget(taskId: string): TaskTarget {
        const target = taskTargets.get(taskId);
        if (!target) {
            throw Object.assign(new Error(`LCode session target is not loaded: ${taskId}`), { code: "LCODE_SESSION_TARGET_NOT_FOUND", });
        }
        return target;
    }
    function getOverlay(params: { workspacePath: string; workspaceIdentity?: string; taskId: string; }) {
        return overlays.get(taskKey(params)) ?? {};
    }
    function getToolProjectionMemory(params: TaskTarget): LCodeToolProjectionMemory {
        const key = taskKey(params);
        let memory = toolProjectionMemoryByTaskKey.get(key);
        if (!memory) {
            memory = createLCodeToolProjectionMemory();
            toolProjectionMemoryByTaskKey.set(key, memory);
        }
        return memory;
    }
    function clearStreamingToolInputCache(params: TaskTarget): void {
        toolProjectionMemoryByTaskKey.get(taskKey(params))?.streamingToolInputById?.clear();
    }
    function setOverlay(params: { workspacePath: string; workspaceIdentity?: string; taskId: string; }, patch: Partial<TaskOverlay>) {
        const key = taskKey(params);
        overlays.set(key, { ...overlays.get(key), ...patch });
    }
    function getWorkspaceEmitter(workspace: WorkspaceEventInput): Emitter<LCodeWorkspaceEvent> {
        return taskIndexSyncer.getWorkspaceEmitter(workspace);
    }
    function getTaskEmitter(params: TaskTarget): Emitter<LCodeStreamEvent> {
        const key = taskKey(params);
        let emitter = taskEmitters.get(key);
        if (!emitter) {
            emitter = new Emitter<LCodeStreamEvent>();
            taskEmitters.set(key, emitter);
        }
        return emitter;
    }
    function getGlobalTaskEmitter(taskId: string): Emitter<LCodeStreamEvent> {
        let emitter = globalTaskEmitters.get(taskId);
        if (!emitter) {
            emitter = new Emitter<LCodeStreamEvent>();
            globalTaskEmitters.set(taskId, emitter);
        }
        return emitter;
    }
    function emitTaskEvent(params: TaskTarget, event: LCodeStreamEvent): void {
        getTaskEmitter(params).fire(event);
        getGlobalTaskEmitter(params.taskId).fire(event);
    }
    function emitWorkspaceTaskListChanged(params: { workspacePath: string; workspaceIdentity?: string; taskId?: string; }, taskMeta: LCodeTaskMeta | undefined, reason: LCodeWorkspaceTaskListChanged["reason"]) {
        taskIndexSyncer.emitWorkspaceTaskListChanged(params, taskMeta, reason);
    }
    function emitWorkspaceConfig(params: LCodeAgentWorkspaceTarget, settings: LCodeSessionSettingsState) {
        getWorkspaceEmitter(params).fire({
            type: "workspace_config_options_update",
            workspacePath: params.workspacePath,
            workspaceIdentity: params.workspaceIdentity,
            configOptions: settingsToConfigOptions(settings),
        });
    }
    async function readTaskAutoArchiveConfig(): Promise<{ olderThanDays: number; } | null> {
        if (!options.settingService) {
            return null;
        }
        try {
            const settings = await options.settingService.get();
            if (!settings.taskAutoArchiveEnabled) {
                return null;
            }
            return { olderThanDays: settings.taskAutoArchiveOlderThanDays ?? 7, };
        }
        catch (error) {
            logger.warn(undefined, "\u8BFB\u53D6 task \u81EA\u52A8\u5F52\u6863\u8BBE\u7F6E\u5931\u8D25\uFF0C\u8DF3\u8FC7\u672C\u8F6E\u81EA\u52A8\u5F52\u6863", error);
            return null;
        }
    }
    async function runWorkspaceTaskAutoArchive(scopes: Array<{ workspacePath: string; workspaceIdentity?: string; }>): Promise<void> {
        if (scopes.length === 0) {
            return;
        }
        const config = await readTaskAutoArchiveConfig();
        if (!config) {
            return;
        }
        const seenWorkspaceKeys = new Set<string>();
        let archivedCount = 0;
        for (const scope of scopes) {
            const key = resolveWorkspaceKey(scope);
            if (seenWorkspaceKeys.has(key)) {
                continue;
            }
            seenWorkspaceKeys.add(key);
            const archivedTasks = await taskIndexRepo.archiveStaleTasks({
                workspacePath: scope.workspacePath,
                workspaceIdentity: scope.workspaceIdentity,
                olderThanDays: config.olderThanDays,
            });
            archivedCount += archivedTasks.length;
            for (const task of archivedTasks) {
                setOverlay(task, { archived: true });
                rememberIndexedTaskMeta(task);
                emitWorkspaceTaskListChanged(task, task, "task_meta_changed");
            }
        }
        if (archivedCount > 0) {
            logger.info(undefined, `按设置自动归档旧 task 数量=${archivedCount} olderThanDays=${config.olderThanDays}`);
        }
    }
    async function resumeSnapshot(params: TaskTargetWithMcpServers): Promise<LCodeSessionStateSnapshot> {
        rememberTaskTarget(params);
        const thoughtLevel = params.thoughtLevel?.trim();
        const mcpServers = await resolveProductMcpServers(params.mcpServers, params.workspacePath, params.workspaceIdentity);
        return options.lcodeAgentService.resumeSession({
            workspacePath: params.workspacePath,
            workspaceIdentity: params.workspaceIdentity,
            sessionId: params.taskId,
            model: params.model ? parseModelPickerValue(params.model) : undefined,
            ...(thoughtLevel ? { thoughtLevel } : {}),
            ...(mcpServers ? { mcpServers } : {}),
            ...(params.toolDenylist ? { toolDenylist: params.toolDenylist } : {}),
        });
    }
    async function sendConfigCasCommandV4<T extends "switchModelConfig" | "switchCollaborationMode">(target: TaskTarget, type: T, payload: CommandPayloadMap[T], contextMessage: string): Promise<void> {
        await sendHostCasCommandV4({
            send: (envelope) => options.lcodeAgentService.sendConversationCommandV4({ workspacePath: target.workspacePath, workspaceIdentity: target.workspaceIdentity, envelope, }),
            type,
            payload,
            sessionId: target.taskId,
            contextMessage,
        });
    }
    async function switchCollaborationModeViaProtocol(target: TaskTarget, mode: LCodeSessionMode): Promise<void> {
        if (mode === "auto") {
            await options.lcodeAgentService.setMode({
                workspacePath: target.workspacePath,
                workspaceIdentity: target.workspaceIdentity,
                sessionId: target.taskId,
                mode,
            });
            return;
        }
        await sendConfigCasCommandV4(target, "switchCollaborationMode", { mode }, `session=${target.taskId} mode=${mode}`);
    }
    async function repairEmptyImportedClaudeSnapshot(params: TaskTargetWithMcpServers, snapshot: LCodeSessionStateSnapshot): Promise<LCodeSessionStateSnapshot> {
        const repaired = await repairImportedClaudeSessionSnapshot({
            snapshot,
            target: params,
            createSession: (input) => options.lcodeAgentService.createSession(input),
            onRepair: (history) => {
                logger.warn(undefined, `Claude 导入 protocol session 历史异常，按 ${history.source} 回填 taskId=${params.taskId}`);
            },
        });
        if (!repaired) {
            return snapshot;
        }
        const meta = await syncTaskIndexSnapshot(repaired);
        await syncTaskIndexMeta({ ...meta, migrationSource: "claudeCode" });
        return repaired;
    }
    function isSessionMissingError(error: unknown): boolean {
        const message = error instanceof Error ? error.message : String(error ?? "");
        return /\bSession (not found|is not active):/i.test(message);
    }
    async function resumeTaskSnapshot(params: TaskTargetWithMcpServers): Promise<LCodeSessionStateSnapshot> {
        let snapshot: LCodeSessionStateSnapshot;
        try {
            snapshot = await resumeSnapshot(params);
        }
        catch (error) {
            if (!isSessionMissingError(error))
                throw error;
            const history = await readLegacyImportedClaudeHistory(params);
            if (!history)
                throw error;
            const mcpServers = await resolveProductMcpServers(params.mcpServers, params.workspacePath, params.workspaceIdentity);
            const restored = await options.lcodeAgentService.createSession({
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                sessionId: params.taskId,
                sessionTraceId: history.traceId ?? createSessionTraceId(),
                persistence: "immediate",
                model: params.model ? parseModelPickerValue(params.model) : undefined,
                ...(mcpServers ? { mcpServers } : {}),
                ...(params.toolDenylist ? { toolDenylist: params.toolDenylist } : {}),
                importedHistory: {
                    source: "claudeCode",
                    title: history.title,
                    createdAt: history.createdAt,
                    updatedAt: history.updatedAt,
                    messages: history.messages,
                },
            });
            const meta = await syncTaskIndexSnapshot(restored);
            await syncTaskIndexMeta({ ...meta, migrationSource: "claudeCode" });
            return restored;
        }
        return repairEmptyImportedClaudeSnapshot(params, snapshot);
    }
    function snapshotToMeta(snapshot: LCodeSessionStateSnapshot): LCodeTaskMeta {
        const target = { taskId: snapshot.session.sessionId, ...resolveWorktreeProjectScope(snapshot.session.workspace), };
        rememberTaskTarget(target);
        return applyOverlayToMeta({
            taskId: snapshot.session.sessionId,
            traceId: snapshot.session.traceId ?? generateTraceId(snapshot.session.sessionId),
            title: deriveTitleFromSnapshot(snapshot),
            ...resolveWorktreeProjectScope(snapshot.session.workspace),
            createdAt: snapshot.session.createdAt,
            updatedAt: snapshot.session.updatedAt,
            mode: fromLCodeMode(snapshot.session.mode),
            model: formatTaskMetaModelSelectionFromSnapshot(snapshot),
            thoughtLevel: snapshot.settings.thoughtLevel.current,
            provider: GLM_PROVIDER,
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
            target: snapshot.projection.target
                ? fromLCodeGoal(snapshot.projection.target)
                : snapshot.projection.target,
        }, getOverlay(target));
    }
    function rememberIndexedTaskMeta(meta: LCodeTaskMeta): LCodeTaskMeta {
        const existing = taskTargets.get(meta.taskId);
        taskTargets.set(meta.taskId, {
            ...existing,
            taskId: meta.taskId,
            workspacePath: meta.workspacePath,
            workspaceIdentity: meta.workspaceIdentity,
            cronAutomationId: meta.cronAutomationId,
        });
        return meta;
    }
    async function resolveTaskIndexResumeHints(params: TaskTarget, reason: "replayable_snapshot" | "resume_task"): Promise<{ model?: string; thoughtLevel?: string; }> {
        const meta = await taskIndexRepo.getTaskMeta(params).catch((error) => {
            logger.warn(undefined, "\u8BFB\u53D6 task index resume hint \u5931\u8D25\uFF0C\u7EE7\u7EED\u4E0D\u5E26\u5386\u53F2\u914D\u7F6E\u6062\u590D", {
                error: error instanceof Error ? error.message : String(error),
                reason,
                taskId: params.taskId,
                workspaceIdentity: params.workspaceIdentity ?? null,
                workspacePath: params.workspacePath,
            });
            return null;
        });
        const model = meta?.model?.trim();
        const thoughtLevel = meta?.thoughtLevel?.trim();
        if (model || thoughtLevel) {
            logger.info(undefined, "\u4ECE task index \u56DE\u586B LCode session resume \u914D\u7F6E", {
                model: model || null,
                thoughtLevel: thoughtLevel || null,
                reason,
                taskId: params.taskId,
                workspaceIdentity: params.workspaceIdentity ?? null,
                workspacePath: params.workspacePath,
            });
        }
        return { ...(model ? { model } : {}), ...(thoughtLevel ? { thoughtLevel } : {}), };
    }
    async function syncTaskIndexMeta(meta: LCodeTaskMeta): Promise<LCodeTaskMeta> {
        const indexedMeta = await taskIndexRepo.syncTaskMeta({ meta });
        return rememberIndexedTaskMeta(indexedMeta);
    }
    async function syncTaskIndexSnapshot(snapshot: LCodeSessionStateSnapshot): Promise<LCodeTaskMeta> {
        const meta = snapshotToMeta(snapshot);
        if (snapshot.session.sessionKind === "subagent_child")
            return meta;
        const workspace = snapshot.session.workspace;
        const reconciled = Boolean(workspace.executionBindingId &&
            workspace.originWorkspacePath &&
            (await taskIndexRepo.reconcileWorktreeTaskScope({ taskId: meta.taskId, workspace })));
        const indexed = await syncTaskIndexMeta(meta);
        if (reconciled) {
            emitWorkspaceTaskListChanged(indexed, indexed, "task_created");
        }
        return indexed;
    }
    async function updateIndexedTaskState(params: TaskTarget, patch: {
        pinned?: boolean;
        archived?: boolean;
        deleted?: boolean;
        title?: string;
        titleOverridden?: boolean;
        updatedAt?: number;
        unreadAt?: number;
    }): Promise<LCodeTaskMeta> {
        try {
            return await taskIndexRepo.updateTaskState({
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                taskId: params.taskId,
                patch,
            });
        }
        catch (error) {
            logger.warn(undefined, "task index \u7F3A\u5931\uFF0C\u6309\u9700\u4ECE agent seed \u5F53\u524D task", error);
            await syncTaskIndexSnapshot(await resumeSnapshot(params));
            return taskIndexRepo.updateTaskState({
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                taskId: params.taskId,
                patch,
            });
        }
    }
    function updateTaskIndexFromStreamEvent(params: TaskTarget, event: LCodeStreamEvent): void {
        if (event.type === "session_info_update") {
            const patch: Parameters<typeof taskIndexRepo.applyAgentPatch>[0]["patch"] = { title: typeof event.title === "string" ? event.title : undefined, updatedAt: Date.now(), };
            if (event.target) {
                patch.target = event.target.target;
            }
            void taskIndexRepo
                .applyAgentPatch({
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                taskId: params.taskId,
                patch,
            })
                .catch((error) => {
                logger.warn(undefined, "\u540C\u6B65 session_info_update \u5230 task index \u5931\u8D25", error);
            });
            return;
        }
        if (event.type === "task_complete") {
            void taskIndexRepo
                .applyAgentPatch({
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                taskId: params.taskId,
                patch: { status: "completed", lastError: undefined, updatedAt: Date.now(), },
            })
                .catch((error) => {
                logger.warn(undefined, "\u540C\u6B65 task_complete \u5230 task index \u5931\u8D25", error);
            });
            return;
        }
        if (event.type === "task_error") {
            void taskIndexRepo
                .applyAgentPatch({
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                taskId: params.taskId,
                patch: {
                    status: "error",
                    lastError: {
                        code: event.code,
                        ...(event.detail ? { detail: event.detail } : {}),
                        message: event.error,
                        traceId: event.traceId,
                        taskId: params.taskId,
                        ...(event.attribution ? { attribution: event.attribution } : {}),
                    },
                    updatedAt: Date.now(),
                },
            })
                .catch((error) => {
                logger.warn(undefined, "\u540C\u6B65 task_error \u5230 task index \u5931\u8D25", error);
            });
        }
    }
    function updateTaskApiRetryFromStreamEvent(params: TaskTarget, event: LCodeStreamEvent): void {
        const key = taskKey(params);
        if (event.type === "session_info_update" && event.apiRetry !== undefined) {
            apiRetryByTaskKey.set(key, event.apiRetry ?? null);
            return;
        }
        if (event.type === "task_complete" || event.type === "task_error") {
            apiRetryByTaskKey.set(key, null);
        }
    }
    function hasActiveTaskApiRetry(params: TaskTarget): boolean {
        return apiRetryByTaskKey.get(taskKey(params)) != null;
    }
    function snapshotToLCode(snapshot: LCodeSessionStateSnapshot, options?: { includeEmptyPendingElicitations?: boolean; }): LCodeTaskSnapshot {
        const meta = snapshotToMeta(snapshot);
        const activeGoalIterationCount = getSnapshotGoalActiveIterationCount(snapshot);
        const goalIterationByAssistantMessageId = getLCodeGoalIterationByAssistantMessageId(snapshot.messages, { ...(activeGoalIterationCount > 0 ? { maxGoalIteration: activeGoalIterationCount } : {}), target: snapshot.projection.target, });
        const backgroundTaskNotifications = collectLCodeBackgroundTaskNotificationsByToolUseId(snapshot.messages);
        const messages = mergeLiveToolProjectionIntoSnapshotMessages(meta, normalizeGoalVerificationTimelineMessageOrder(addGoalVerificationTimelineSnapshotFallback(addSessionForkSnapshotFallback(coalesceConsecutiveLCodeAssistants(getLCodeUserVisibleMessages(snapshot.messages, { target: snapshot.projection.target, }).map((message) => mapMessage(message, message.info.role === "assistant"
            ? goalIterationByAssistantMessageId.get(message.info.messageId)
            : undefined, backgroundTaskNotifications))), snapshot), snapshot)));
        const pendingPermissions: LCodePermissionRequest[] = snapshot.projection.pendingPermissions
            .filter((permission) => !isUserInputBackedPermissionToolName(permission.toolName))
            .map((permission) => pendingPermissionToStreamEvent(snapshot.session.sessionId, permission));
        const pendingElicitations = snapshot.projection.pendingPermissions
            .filter((permission) => isUserInputBackedPermissionToolName(permission.toolName))
            .map((permission) => pendingUserInputBackedPermissionToElicitationEvent(snapshot.session.sessionId, permission))
            .filter((event): event is Extract<LCodeStreamEvent, { type: "elicitation_request"; }> => event !== null);
        const backgroundTaskControls = parseLCodeBackgroundTaskControlItems(snapshot.projection.backgroundJobs);
        setTaskBackgroundTaskControlCache(backgroundTaskControlsByTaskKey, taskKey(meta), backgroundTaskControls);
        return {
            meta,
            messages,
            fileChanges: [],
            configOptions: settingsToConfigOptions(snapshot.settings),
            slashCommands: snapshot.slashCommands ?? EMPTY_SLASH_COMMANDS,
            runtime: {
                activeTurnKind: snapshot.runtime.activeTurnKind,
                apiRetry: apiRetryByTaskKey.get(taskKey(meta)) ?? null,
                contextUsage: contextUsageFromRuntime(snapshot.runtime.contextUsage) ??
                    contextUsageFromProjection(snapshot.projection) ??
                    undefined,
                pendingPermissions,
                backgroundBashJobs: backgroundTaskControls,
                ...(pendingElicitations.length > 0 || options?.includeEmptyPendingElicitations
                    ? { pendingElicitations }
                    : {}),
                pendingCommands: runtimeCommands.get(taskKey(meta)) ?? [],
                plan: sessionTodosToPlanSteps(snapshot.todos),
                goalStats: sessionGoalStatsToRuntime(snapshot.goalStats),
                goalVerifications: snapshot.runtime.goalVerifications ?? null,
                goalVerificationTimeline: snapshot.runtime.goalVerificationTimeline ?? null,
                todoGroups: sessionTodoGroupsToRuntime(snapshot.todoGroups),
            },
        };
    }
    function mapServiceEvent(params: TaskTarget, event: LCodeAgentServiceEvent): void {
        if (event.type === "snapshot") {
            void syncTaskIndexSnapshot(event.snapshot).catch((error) => {
                logger.warn(undefined, "\u540C\u6B65 LCode snapshot \u5230 task index \u5931\u8D25", error);
            });
            const snapshotEvent: LCodeStreamEvent = {
                type: "task_snapshot_updated",
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                workspaceKey: workspaceKey(params),
                taskId: params.taskId,
                traceId: generateTraceId(params.taskId),
            };
            emitTaskEvent(params, snapshotEvent);
            emitWorkspaceConfig(params, event.snapshot.settings);
            return;
        }
        if (event.type === "state.updated") {
            for (const streamEvent of mapStateUpdated(params, event.notification)) {
                emitTaskEvent(params, streamEvent);
            }
            return;
        }
        if (event.type === "permission.request") {
            emitTaskEvent(params, permissionRequestToStreamEvent(params.taskId, event.request));
            return;
        }
        if (event.type === "userInput.request") {
            emitTaskEvent(params, userInputRequestToElicitationStreamEvent(params.taskId, event.request));
            return;
        }
        if (event.type === "userInput.response") {
            emitTaskEvent(params, userInputResponseToElicitationStreamEvent(params.taskId, event.requestId, event.response));
            return;
        }
        if (event.type === "session.event") {
            recordAgentModelNetworkTelemetry(event.event);
            if (event.event.type === "turn.started") {
                const payload = asRecord(event.event.payload);
                const inputId = stringValue(payload.inputId);
                if (inputId) {
                    activePromptInputIds.set(taskKey(params), inputId);
                }
            }
        }
        const activePromptInputId = activePromptInputIds.get(taskKey(params));
        const streamEvents = mapSessionEvent(params, event.event, streamedTurnKeys, activePromptInputId, getToolProjectionMemory(params), backgroundTaskControlsByTaskKey, hasActiveTaskApiRetry(params));
        for (const streamEvent of streamEvents) {
            rememberLiveToolProjection(params, streamEvent);
            updateTaskApiRetryFromStreamEvent(params, streamEvent);
            updateTaskIndexFromStreamEvent(params, streamEvent);
            emitTaskEvent(params, streamEvent);
            if (streamEvent.type === "task_complete" || streamEvent.type === "task_error") {
                completeRuntimeCommandForTerminalEvent(params, streamEvent);
            }
        }
        if (event.event.type === "turn.completed" || event.event.type === "turn.failed") {
            activePromptInputIds.delete(taskKey(params));
        }
    }
    let disposed = false;
    function handleTaskIndexTerminalEvent(event: LCodeTaskIndexTerminalEvent): void {
        const params: TaskTarget = {
            taskId: event.target.sessionId,
            workspacePath: event.target.workspacePath,
            workspaceIdentity: event.target.workspaceIdentity,
        };
        const key = taskKey(params);
        if (!activePromptInputIds.has(key) && !runtimeCommands.has(key)) {
            return;
        }
        const terminalInputId = activePromptInputIds.get(key);
        completeRuntimeCommandByInputId(params, terminalInputId, event.kind);
        activePromptInputIds.delete(key);
    }
    const taskIndexTerminalDisposable = taskIndexSyncer.onSessionTerminalEvent((event) => {
        queueMicrotask(() => {
            if (!disposed) {
                handleTaskIndexTerminalEvent(event);
            }
        });
    });
    function handleTaskIndexReadyEvent(event: LCodeTaskIndexReadyEvent): void {
        const params: TaskTarget = {
            taskId: event.target.sessionId,
            workspacePath: event.target.workspacePath,
            workspaceIdentity: event.target.workspaceIdentity,
        };
        const key = taskKey(params);
        if (!activePromptInputIds.has(key) && !runtimeCommands.has(key)) {
            return;
        }
        const activeInputId = activePromptInputIds.get(key);
        completeRuntimeCommandByInputId(params, activeInputId, event.reason);
        activePromptInputIds.delete(key);
        scheduleRuntimeCommandDrain(params, "session-ready");
    }
    const taskIndexReadyDisposable = taskIndexSyncer.onSessionReadyEvent((event) => {
        queueMicrotask(() => {
            if (!disposed) {
                handleTaskIndexReadyEvent(event);
            }
        });
    });
    function disposeLocalTaskState(): void {
        taskIndexTerminalDisposable.dispose();
        taskIndexReadyDisposable.dispose();
        taskIndexRepo.close();
        for (const emitter of taskEmitters.values())
            emitter.dispose();
        for (const emitter of globalTaskEmitters.values())
            emitter.dispose();
        errorEmitter.dispose();
        taskEmitters.clear();
        globalTaskEmitters.clear();
        runtimeCommandDrains.clear();
    }
    async function disposeLCodeAgentServiceAndWait(): Promise<void> {
        const agentService = options.lcodeAgentService as ILCodeAgentService & { disposeAllAndWait?: () => Promise<void>; };
        if (agentService.disposeAllAndWait) {
            await agentService.disposeAllAndWait();
            return;
        }
        agentService.disposeAll();
    }
    const service: ILCodeTaskService & { disposeAll(): void; disposeAllAndWait(): Promise<void>; } = {
        async initialize(params) {
            const result = await options.lcodeAgentService.initialize(params);
            return {
                available: result.available,
                version: result.protocolName
                    ? `${result.protocolName}/${result.protocolVersion ?? 1}`
                    : undefined,
            };
        },
        async releaseWorkspacePreparation(params): Promise<void> {
            await options.lcodeAgentService.disposeWorkspace(normalizeWorkspaceParams(params));
        },
        async createTask(params): Promise<LCodeTaskCreateResult> {
            const target = normalizeWorkspaceParams(params);
            const requestedSelection = params.modelSelection ??
                (params.model
                    ? {
                        ...parseModelPickerValue(params.model),
                        ...(params.thoughtLevel ? { options: { reasoningLevel: params.thoughtLevel } } : {}),
                    }
                    : undefined);
            const draftSessionId = params.draftSessionId?.trim();
            const mcpServers = await resolveProductMcpServers(params.mcpServers, params.workspacePath, params.workspaceIdentity);
            let snapshot: LCodeSessionStateSnapshot | null = null;
            if (draftSessionId && !mcpServers) {
                try {
                    snapshot = await options.lcodeAgentService.readSession({ ...target, sessionId: draftSessionId, });
                    if (requestedSelection) {
                        if (!sameModelSelection(snapshot.settings.model.current, requestedSelection)) {
                            snapshot = await options.lcodeAgentService.setModel({
                                ...target,
                                sessionId: draftSessionId,
                                model: requestedSelection,
                            });
                        }
                    }
                    if (requestedSelection?.options?.reasoningLevel &&
                        snapshot.settings.thoughtLevel.current !== requestedSelection.options.reasoningLevel) {
                        snapshot = await options.lcodeAgentService.setThoughtLevel({
                            ...target,
                            sessionId: draftSessionId,
                            thoughtLevel: requestedSelection.options.reasoningLevel,
                        });
                    }
                }
                catch (error) {
                    if (!isSessionMissingError(error)) {
                        throw error;
                    }
                    logger.warn(undefined, "\u624B\u673A replayable draft session \u5DF2\u5931\u6548\uFF0C\u964D\u7EA7\u521B\u5EFA\u65B0 task", {
                        draftSessionId,
                        workspaceIdentity: target.workspaceIdentity ?? null,
                        workspacePath: target.workspacePath,
                    });
                }
            }
            if (!snapshot) {
                snapshot = await options.lcodeAgentService.createSession({
                    ...target,
                    sessionTraceId: createSessionTraceId(),
                    mode: toLCodeMode(params.mode),
                    model: requestedSelection,
                    thoughtLevel: requestedSelection?.options?.reasoningLevel,
                    ...(params.automationId || params.deferPersistenceUntilFirstPrompt
                        ? { persistence: "deferred" as const, }
                        : {}),
                    ...(params.automationId
                        ? { titleGenerationEnabled: false, }
                        : {}),
                    mcpServers,
                });
            }
            const baseMeta = snapshotToMeta(snapshot);
            const meta = await syncTaskIndexMeta({
                ...baseMeta,
                ...(params.automationId ? { cronAutomationId: params.automationId } : {}),
                ...(params.offPeakTaskId ? { offPeakTaskId: params.offPeakTaskId } : {}),
            });
            await taskIndexRepo.initializeGroupedTaskAtTop({
                workspacePath: meta.workspacePath,
                workspaceIdentity: meta.workspaceIdentity,
                taskId: meta.taskId,
            });
            notifySyncerSession({
                taskId: meta.taskId,
                workspacePath: meta.workspacePath,
                workspaceIdentity: meta.workspaceIdentity,
            });
            emitWorkspaceConfig(target, snapshot.settings);
            emitWorkspaceTaskListChanged(target, meta, "task_created");
            return { ...meta, initialSlashCommands: snapshot.slashCommands ?? EMPTY_SLASH_COMMANDS, };
        },
        async sendPrompt(params): Promise<void> {
            const storedTarget = getTaskTarget(params.taskId);
            const target = { ...storedTarget, ...(params.remoteSessionId ? { remoteSessionId: params.remoteSessionId } : {}), };
            await sendPromptToAgent(target, {
                traceId: params.traceId,
                queryId: params.queryId,
                messageId: params.messageId,
                content: params.content,
                attachments: params.attachments,
                ...turnAttributionOf(params),
                toolDenylist: params.toolDenylist,
                clientId: params.clientId,
                clientMode: params.clientMode,
                modelSelection: params.modelSelection,
                modelExecution: params.modelExecution,
            });
        },
        async deliverSessionMessage(_request: SessionMessageSendRequested): Promise<SessionMessageDeliveryResult> {
            unsupported("deliverSessionMessage");
        },
        async sendSessionMessageDeliveryResult(): Promise<void> {
            unsupported("sendSessionMessageDeliveryResult");
        },
        async enqueueTaskCommand(params): Promise<LCodeEnqueueTaskCommandResult> {
            assertCurrentOwnerRun(params, params.ownerRunId);
            const workspaceKeyValue = workspaceKey(params);
            const command: LCodeTaskRuntimeCommand = {
                commandId: params.commandId,
                taskId: params.taskId,
                traceId: params.traceId,
                queryId: params.queryId,
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                workspaceKey: workspaceKeyValue,
                status: "accepted",
                createdAt: Date.now(),
                updatedAt: Date.now(),
                clientId: params.clientId,
                clientLabel: params.clientLabel,
                type: "send_prompt",
                content: params.content,
                attachments: params.attachments,
                automationId: params.automationId,
            };
            const key = taskKey(params);
            runtimeCommands.set(key, [...(runtimeCommands.get(key) ?? []), command]);
            scheduleRuntimeCommandDrain(params, "enqueue");
            return { accepted: true, command };
        },
        async promoteTaskCommand(params): Promise<LCodeEnqueueTaskCommandResult> {
            assertCurrentOwnerRun(params, params.ownerRunId);
            const key = taskKey(params);
            const commands = runtimeCommands.get(key) ?? [];
            const command = commands.find((candidate) => candidate.commandId === params.commandId);
            if (!command) {
                throw Object.assign(new Error("Task command not found."), { code: "OWNER_COMMAND_FAILED", });
            }
            if (command.status === "running") {
                return { accepted: true, command };
            }
            const nextCommand = { ...command, status: "accepted" as const, updatedAt: Date.now(), };
            runtimeCommands.set(key, [nextCommand, ...commands.filter((item) => item !== command)]);
            scheduleRuntimeCommandDrain(params, "promote");
            return { accepted: true, command: nextCommand };
        },
        async cancelTaskCommand(params): Promise<LCodeCancelTaskCommandResult> {
            assertCurrentOwnerRun(params, params.ownerRunId);
            const key = taskKey(params);
            const commands = runtimeCommands.get(key) ?? [];
            const command = commands.find((candidate) => candidate.commandId === params.commandId);
            if (!command) {
                logger.info(undefined, "LCode task command \u53D6\u6D88\u65F6\u5DF2\u4E0D\u5B58\u5728", {
                    commandId: params.commandId,
                    taskId: params.taskId,
                    workspaceIdentity: params.workspaceIdentity ?? null,
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                });
                return { canceled: true, commandId: params.commandId, reason: "not_found", };
            }
            if (command.status === "running") {
                logger.info(command.traceId, "LCode task command \u5DF2\u5F00\u59CB\u8FD0\u884C\uFF0C\u8DF3\u8FC7\u53D6\u6D88", {
                    commandId: command.commandId,
                    taskId: params.taskId,
                    workspaceIdentity: params.workspaceIdentity ?? null,
                    workspaceKey: resolveWorkspaceKey(params),
                    workspacePath: params.workspacePath,
                });
                return {
                    canceled: false,
                    commandId: command.commandId,
                    reason: "already_running",
                    status: command.status,
                };
            }
            setRuntimeCommands(params, commands.filter((item) => item.commandId !== command.commandId));
            emitRuntimeCommandSnapshotUpdated(params, command.traceId);
            logger.info(command.traceId, "LCode task command \u5DF2\u53D6\u6D88", {
                commandId: command.commandId,
                status: command.status,
                taskId: params.taskId,
                workspaceIdentity: params.workspaceIdentity ?? null,
                workspaceKey: resolveWorkspaceKey(params),
                workspacePath: params.workspacePath,
            });
            return { canceled: true, commandId: command.commandId, status: command.status, };
        },
        async stopGeneration(params): Promise<void> {
            const startedAt = Date.now();
            const target = params.workspacePath
                ? {
                    taskId: params.taskId,
                    workspacePath: params.workspacePath,
                    workspaceIdentity: params.workspaceIdentity,
                }
                : getTaskTarget(params.taskId);
            logger.info(params.runId, "LCode task facade stopGeneration \u5F00\u59CB", {
                hasRunId: Boolean(params.runId),
                taskId: params.taskId,
                workspaceIdentity: target.workspaceIdentity ?? null,
                workspaceKey: resolveWorkspaceKey(target),
                workspacePath: target.workspacePath,
            });
            const ack = await options.lcodeAgentService.sendConversationCommandV4({
                workspacePath: target.workspacePath,
                workspaceIdentity: target.workspaceIdentity,
                envelope: createHostCommandEnvelope({ type: "stop", payload: {}, sessionId: params.taskId, }),
            });
            assertV4CommandAckOk("stop", ack, `session=${params.taskId}`);
            logger.info(params.runId, "LCode task facade stopGeneration ACK", {
                durationMs: Date.now() - startedAt,
                taskId: params.taskId,
                workspaceIdentity: target.workspaceIdentity ?? null,
                workspaceKey: resolveWorkspaceKey(target),
                workspacePath: target.workspacePath,
            });
        },
        async compactSession(params) {
            const target = params.workspacePath
                ? {
                    taskId: params.taskId,
                    workspacePath: params.workspacePath,
                    workspaceIdentity: params.workspaceIdentity,
                }
                : getTaskTarget(params.taskId);
            notifySyncerSession(target);
            if (params.inputId) {
                activePromptInputIds.set(taskKey(target), params.inputId);
            }
            try {
                const result = await options.lcodeAgentService.compactSession({
                    workspacePath: target.workspacePath,
                    workspaceIdentity: target.workspaceIdentity,
                    sessionId: params.taskId,
                    inputId: params.inputId,
                    instructions: params.instructions,
                    expectedRevision: params.expectedRevision,
                });
                if (result.compact?.state === "accepted") {
                    return result;
                }
                const meta = await syncTaskIndexSnapshot(result.snapshot);
                emitWorkspaceTaskListChanged(target, meta, "task_status_changed");
                activePromptInputIds.delete(taskKey(target));
                return result;
            }
            catch (error) {
                activePromptInputIds.delete(taskKey(target));
                throw error;
            }
        },
        async goalSession(params) {
            const startedAt = Date.now();
            const target = params.workspacePath
                ? {
                    taskId: params.taskId,
                    workspacePath: params.workspacePath,
                    workspaceIdentity: params.workspaceIdentity,
                }
                : getTaskTarget(params.taskId);
            notifySyncerSession(target);
            const mayStartContinuation = params.action === "set" || params.action === "replace" || params.action === "resume";
            if (mayStartContinuation) {
                clearLiveToolProjection(target);
                clearStreamingToolInputCache(target);
            }
            if (params.inputId && mayStartContinuation) {
                activePromptInputIds.set(taskKey(target), params.inputId);
            }
            logger.info(params.inputId, "[lcode-task-service] goalSession start", {
                action: params.action,
                hasObjective: Boolean(params.objective?.trim()),
                mayStartContinuation,
                taskId: params.taskId,
                workspaceIdentity: target.workspaceIdentity,
                workspacePath: target.workspacePath,
            });
            const result = await options.lcodeAgentService.goalSession({
                workspacePath: target.workspacePath,
                workspaceIdentity: target.workspaceIdentity,
                sessionId: params.taskId,
                inputId: params.inputId,
                action: params.action,
                objective: params.objective,
                expectedRevision: params.expectedRevision,
            });
            logger.info(params.inputId, "[lcode-task-service] goalSession agent \u8FD4\u56DE", {
                action: params.action,
                durationMs: Date.now() - startedAt,
                responseLength: result.response?.length ?? 0,
                startedTurn: result.startedTurn,
                status: result.snapshot.session.status,
                taskId: params.taskId,
                workspaceIdentity: target.workspaceIdentity,
                workspacePath: target.workspacePath,
            });
            const syncStartedAt = Date.now();
            const meta = await syncTaskIndexSnapshot(result.snapshot);
            emitWorkspaceTaskListChanged(target, meta, "task_status_changed");
            logger.info(params.inputId, "[lcode-task-service] goalSession task index \u540C\u6B65\u5B8C\u6210", {
                action: params.action,
                durationMs: Date.now() - startedAt,
                startedTurn: result.startedTurn,
                status: result.snapshot.session.status,
                syncDurationMs: Date.now() - syncStartedAt,
                taskId: params.taskId,
                workspaceIdentity: target.workspaceIdentity,
                workspacePath: target.workspacePath,
            });
            if (!mayStartContinuation || result.snapshot.session.status !== "running") {
                activePromptInputIds.delete(taskKey(target));
            }
            return result;
        },
        async respondPermission(params): Promise<boolean> {
            const target = params.workspacePath
                ? {
                    taskId: params.taskId,
                    workspacePath: params.workspacePath,
                    workspaceIdentity: params.workspaceIdentity,
                }
                : getTaskTarget(params.taskId);
            const ack = await options.lcodeAgentService.sendConversationCommandV4({
                workspacePath: target.workspacePath,
                workspaceIdentity: target.workspaceIdentity,
                envelope: createHostCommandEnvelope({
                    type: "resolveInteraction",
                    payload: { interactionId: params.requestId, answer: { optionId: params.optionId }, },
                    sessionId: params.taskId,
                }),
            });
            assertV4CommandAckOk("resolveInteraction", ack, `permission ${params.requestId}`);
            return true;
        },
        async respondElicitation(params): Promise<boolean> {
            const target = params.workspacePath
                ? {
                    taskId: params.taskId,
                    workspacePath: params.workspacePath,
                    workspaceIdentity: params.workspaceIdentity,
                }
                : getTaskTarget(params.taskId);
            const ack = await options.lcodeAgentService.sendConversationCommandV4({
                workspacePath: target.workspacePath,
                workspaceIdentity: target.workspaceIdentity,
                envelope: createHostCommandEnvelope({
                    type: "resolveInteraction",
                    payload: {
                        interactionId: params.requestId,
                        answer: {
                            action: params.action,
                            ...(params.content ? { content: params.content } : {}),
                        },
                    },
                    sessionId: params.taskId,
                }),
            });
            assertV4CommandAckOk("resolveInteraction", ack, `elicitation ${params.requestId}`);
            if (params.clientMode === "web-remote-replayable") {
                emitTaskEvent(target, userInputResponseToElicitationStreamEvent(params.taskId, params.requestId, { action: params.action, content: params.content, }));
            }
            return true;
        },
        async closeTask(params): Promise<void> {
            const target = getTaskTarget(params.taskId);
            await options.lcodeAgentService.closeSession({
                workspacePath: target.workspacePath,
                workspaceIdentity: target.workspaceIdentity,
                sessionId: params.taskId,
            });
            setOverlay(target, { deleted: true });
            await updateIndexedTaskState(target, { deleted: true });
            clearLiveToolProjection(target);
            clearStreamingToolInputCache(target);
            emitWorkspaceTaskListChanged(target, undefined, "task_meta_changed");
        },
        async resumeTask(params): Promise<LCodeTaskMeta> {
            const explicitModel = params.model?.trim();
            const explicitThoughtLevel = params.thoughtLevel?.trim();
            const indexHints = explicitModel && explicitThoughtLevel
                ? {}
                : await resolveTaskIndexResumeHints(params, "resume_task");
            const model = explicitModel || indexHints.model;
            const thoughtLevel = explicitThoughtLevel || indexHints.thoughtLevel;
            const snapshot = await resumeTaskSnapshot({
                taskId: params.taskId,
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                model,
                thoughtLevel,
                mcpServers: params.mcpServers,
            });
            emitWorkspaceConfig(params, snapshot.settings);
            const snapshotMeta = await syncTaskIndexSnapshot(snapshot);
            const meta = params.automationId || params.offPeakTaskId
                ? await syncTaskIndexMeta({
                    ...snapshotMeta,
                    ...(params.automationId ? { cronAutomationId: params.automationId } : {}),
                    ...(params.offPeakTaskId ? { offPeakTaskId: params.offPeakTaskId } : {}),
                })
                : snapshotMeta;
            notifySyncerSession({
                taskId: meta.taskId,
                workspacePath: meta.workspacePath,
                workspaceIdentity: meta.workspaceIdentity,
            });
            return meta;
        },
        async listTasks(params): Promise<LCodeTaskMeta[]> {
            const tasks = await taskIndexRepo.listTaskMetas({
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                provider: GLM_PROVIDER,
                pinned: false,
                archived: false,
            });
            return tasks.map(rememberIndexedTaskMeta);
        },
        async listPinnedTaskIds(): Promise<string[]> {
            const tasks = await taskIndexRepo.listTaskMetas({ provider: GLM_PROVIDER, pinned: true, archived: false, });
            return tasks.map((task) => task.taskId);
        },
        async listPinnedTasks(params): Promise<LCodeTaskMeta[]> {
            const tasks = await taskIndexRepo.listTaskMetas({
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                provider: GLM_PROVIDER,
                pinned: true,
                archived: false,
            });
            return tasks.map(rememberIndexedTaskMeta);
        },
        async listDeletedTaskIds(params): Promise<string[]> {
            return taskIndexRepo.listDeletedTaskIds({
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                provider: GLM_PROVIDER,
            });
        },
        async listTaskList(params: LCodeTaskListQuery): Promise<LCodeTaskListResult> {
            const result = await taskIndexRepo.queryTaskList({ ...params, provider: GLM_PROVIDER, });
            return { ...result, items: result.items.map(rememberIndexedTaskMeta), };
        },
        async createTaskGroup(params) {
            const group = await taskIndexRepo.createTaskGroup(params);
            return group;
        },
        async renameTaskGroup(params) {
            const group = await taskIndexRepo.renameTaskGroup(params);
            for (const scope of params.workspaceScopes ?? []) {
                emitWorkspaceTaskListChanged(scope, undefined, "task_meta_changed");
            }
            return group;
        },
        async updateTaskGroupColor(params) {
            const group = await taskIndexRepo.updateTaskGroupColor(params);
            for (const scope of params.workspaceScopes ?? []) {
                emitWorkspaceTaskListChanged(scope, undefined, "task_meta_changed");
            }
            return group;
        },
        async deleteTaskGroup(params) {
            await taskIndexRepo.deleteTaskGroup(params);
            for (const scope of params.workspaceScopes ?? []) {
                emitWorkspaceTaskListChanged(scope, undefined, "task_meta_changed");
            }
        },
        async listGroupedTaskViewStructure(params) {
            await runWorkspaceTaskAutoArchive(params.workspaceScopes);
            return taskIndexRepo.queryGroupedTaskViewStructure(params);
        },
        async applyGroupedTaskViewOrder(params) {
            const result = await taskIndexRepo.applyGroupedTaskViewOrder({ ...params, provider: GLM_PROVIDER, });
            for (const scope of params.workspaceScopes) {
                emitWorkspaceTaskListChanged(scope, undefined, "task_meta_changed");
            }
            return {
                nodes: result.nodes.map((node) => node.type === "task"
                    ? { ...node, task: rememberIndexedTaskMeta(node.task) }
                    : { ...node, tasks: node.tasks.map(rememberIndexedTaskMeta), }),
            };
        },
        async listArchivedTasks(params): Promise<LCodeTaskMeta[]> {
            const tasks = await taskIndexRepo.listTaskMetas({
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                provider: GLM_PROVIDER,
                archived: true,
            });
            return tasks.map(rememberIndexedTaskMeta);
        },
        async archiveStaleTasks(params): Promise<LCodeTaskMeta[]> {
            const archivedTasks = await taskIndexRepo.archiveStaleTasks({ ...params, });
            for (const task of archivedTasks) {
                setOverlay(task, { archived: true });
                rememberIndexedTaskMeta(task);
                emitWorkspaceTaskListChanged(task, task, "task_meta_changed");
            }
            return archivedTasks;
        },
        async archiveWorkspaceTasks(params): Promise<LCodeTaskMeta[]> {
            const tasks = await taskIndexRepo.listTaskMetas({
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                provider: GLM_PROVIDER,
                archived: false,
            });
            for (const task of tasks) {
                setOverlay(task, { archived: true });
                await taskIndexRepo.updateTaskState({
                    workspacePath: task.workspacePath,
                    workspaceIdentity: task.workspaceIdentity,
                    taskId: task.taskId,
                    patch: { archived: true },
                });
            }
            emitWorkspaceTaskListChanged(params, undefined, "task_meta_changed");
            return taskIndexRepo.listTaskMetas({
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                provider: GLM_PROVIDER,
                archived: true,
            });
        },
        async getTaskSnapshot(params): Promise<LCodeTaskSnapshot | null> {
            const startedAt = Date.now();
            const resumeStartedAt = Date.now();
            const explicitModel = params.model?.trim();
            const explicitThoughtLevel = params.thoughtLevel?.trim();
            const shouldBackfillTaskIndexResumeHints = params.clientMode === "web-remote-replayable" &&
                params.resumeModelPolicy !== "ui-resolved-only" &&
                (!explicitModel || !explicitThoughtLevel);
            const indexHints = shouldBackfillTaskIndexResumeHints
                ? await resolveTaskIndexResumeHints(params, "replayable_snapshot")
                : {};
            const model = explicitModel || indexHints.model;
            const thoughtLevel = explicitThoughtLevel || indexHints.thoughtLevel;
            const snapshot = await resumeTaskSnapshot({
                taskId: params.taskId,
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                model,
                thoughtLevel,
            });
            const resumeDurationMs = Date.now() - resumeStartedAt;
            const projectionStartedAt = Date.now();
            const lcodeSnapshot = limitTaskSnapshotMessages(snapshotToLCode(snapshot, { includeEmptyPendingElicitations: params.clientMode === "web-remote-replayable", }), params.messageLimit);
            const projectionDurationMs = Date.now() - projectionStartedAt;
            const indexStartedAt = Date.now();
            const indexedMeta = await syncTaskIndexSnapshot(snapshot);
            const indexDurationMs = Date.now() - indexStartedAt;
            logger.info(undefined, "[lcode-task-service] \u5386\u53F2\u5FEB\u7167\u8BFB\u53D6\u5B8C\u6210", {
                clientMode: params.clientMode ?? "unknown",
                durationMs: Date.now() - startedAt,
                indexDurationMs,
                messageLimit: params.messageLimit ?? null,
                projectionDurationMs,
                resumeDurationMs,
                snapshotKind: "session",
                stats: getTaskSnapshotMessageDiagnostics(lcodeSnapshot),
                taskId: params.taskId,
                workspaceIdentity: params.workspaceIdentity ?? null,
                workspacePath: params.workspacePath,
            });
            return { ...lcodeSnapshot, meta: indexedMeta };
        },
        async getTaskSnapshotWithEtag(params) {
            const startedAt = Date.now();
            const snapshot = await service.getTaskSnapshot(params);
            if (!snapshot) {
                logger.info(undefined, "[lcode-task-service] \u5386\u53F2\u5FEB\u7167 ETag \u8BFB\u53D6\u4E3A\u7A7A", {
                    clientMode: params.clientMode ?? "unknown",
                    durationMs: Date.now() - startedAt,
                    messageLimit: params.messageLimit ?? null,
                    taskId: params.taskId,
                    workspaceIdentity: params.workspaceIdentity ?? null,
                    workspacePath: params.workspacePath,
                });
                return { snapshot: null };
            }
            const etagStartedAt = Date.now();
            const etag = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
            const etagDurationMs = Date.now() - etagStartedAt;
            if (params.ifNoneMatch && params.ifNoneMatch === etag) {
                logger.info(undefined, "[lcode-task-service] \u5386\u53F2\u5FEB\u7167 ETag \u547D\u4E2D\u7F13\u5B58", {
                    clientMode: params.clientMode ?? "unknown",
                    durationMs: Date.now() - startedAt,
                    etagDurationMs,
                    messageLimit: params.messageLimit ?? null,
                    stats: getTaskSnapshotMessageDiagnostics(snapshot),
                    taskId: params.taskId,
                    workspaceIdentity: params.workspaceIdentity ?? null,
                    workspacePath: params.workspacePath,
                });
                return { snapshot: null, etag, notModified: true };
            }
            logger.info(undefined, "[lcode-task-service] \u5386\u53F2\u5FEB\u7167 ETag \u751F\u6210\u5B8C\u6210", {
                clientMode: params.clientMode ?? "unknown",
                durationMs: Date.now() - startedAt,
                etagDurationMs,
                messageLimit: params.messageLimit ?? null,
                stats: getTaskSnapshotMessageDiagnostics(snapshot),
                taskId: params.taskId,
                workspaceIdentity: params.workspaceIdentity ?? null,
                workspacePath: params.workspacePath,
            });
            return { snapshot, etag };
        },
        async getTaskSnapshotBody(): Promise<LCodeTaskSnapshotBody | null> {
            return null;
        },
        async getTaskSnapshotRef(): Promise<LCodeTaskSnapshotRefContent | null> {
            return null;
        },
        async getTaskSnapshotToolCallsSlice(): Promise<LCodeTaskSnapshotToolCallsSlice | null> {
            return null;
        },
        async getTaskMeta(params): Promise<LCodeTaskMeta | null> {
            const meta = await taskIndexRepo.getTaskMeta(params);
            return meta ? rememberIndexedTaskMeta(meta) : null;
        },
        async getTaskConfigOptions(params): Promise<LCodeConfigOption[]> {
            const snapshot = await resumeSnapshot(getTaskTarget(params.taskId));
            return settingsToConfigOptions(snapshot.settings);
        },
        async getTaskModelSelection(params): Promise<ModelSelection | null> {
            const target = getTaskTarget(params.taskId);
            const snapshot = await options.lcodeAgentService.readSession({
                workspacePath: target.workspacePath,
                workspaceIdentity: target.workspaceIdentity,
                sessionId: params.taskId,
            });
            return snapshot.settings.model.current ?? null;
        },
        async setAssistantMessageFeedback(params): Promise<LCodeSessionFile> {
            const snapshot = await service.getTaskSnapshot(params);
            if (!snapshot) {
                unsupported("setAssistantMessageFeedback");
            }
            const assistantMessages = snapshot.messages.filter((message) => message.role === "assistant");
            const targetMessage = assistantMessages[params.turnIndex];
            if (targetMessage) {
                targetMessage.feedback = params.feedback as LCodeAssistantMessageFeedback | undefined;
            }
            return snapshot;
        },
        async scanImportableClaudeSessions(params: { workspacePath?: string; workspaceIdentity?: string; modifiedSince?: number; limit?: number; }): Promise<LCodeImportableSessionCandidate[]> {
            void params.workspaceIdentity;
            return claudeNativeSessionImportRepo.scanImportableSessions({ workspacePath: params.workspacePath, modifiedSince: params.modifiedSince, limit: params.limit, });
        },
        async importClaudeSessions(params: { workspacePath?: string; workspaceIdentity?: string; sessionIds: string[]; }): Promise<LCodeImportSessionsResult> {
            return importClaudeNativeSessions({
                taskIndexRepo,
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                sessionIds: params.sessionIds,
                createImportedSession: async (source) => {
                    const targetWorkspaceIdentity = params.workspacePath
                        ? params.workspaceIdentity
                        : undefined;
                    const snapshot = await options.lcodeAgentService.createSession({
                        workspacePath: source.workspacePath,
                        workspaceIdentity: targetWorkspaceIdentity,
                        sessionId: buildImportedClaudeTaskId(source.workspacePath, source.sessionId),
                        sessionTraceId: createSessionTraceId(),
                        persistence: "immediate",
                        importedHistory: {
                            source: "claudeCode",
                            title: source.title,
                            createdAt: source.createdAt,
                            updatedAt: source.updatedAt,
                            messages: source.messages.map((message) => ({
                                role: message.role,
                                content: message.content,
                                timestamp: message.timestamp,
                            })),
                        },
                    });
                    const meta = await syncTaskIndexSnapshot(snapshot);
                    return syncTaskIndexMeta({ ...meta, migrationSource: "claudeCode" });
                },
                onTaskImported: (meta) => {
                    rememberIndexedTaskMeta(meta);
                    emitWorkspaceTaskListChanged({
                        workspacePath: meta.workspacePath,
                        workspaceIdentity: meta.workspaceIdentity,
                        taskId: meta.taskId,
                    }, meta, "task_meta_changed");
                },
            });
        },
        async setMode(params): Promise<void> {
            const target = getTaskTarget(params.taskId);
            await switchCollaborationModeViaProtocol(target, toLCodeMode(params.mode) ?? "build");
            const snapshot = await resumeSnapshot(target);
            await syncTaskIndexSnapshot(snapshot);
        },
        async setConfigOption(params): Promise<LCodeConfigOption[]> {
            const target = getTaskTarget(params.taskId);
            if (params.configId === MODEL_CONFIG_ID) {
                return service.setModel({
                    taskId: params.taskId,
                    traceId: params.traceId,
                    modelSelection: parseModelPickerValue(params.value),
                });
            }
            if (params.configId === THOUGHT_LEVEL_CONFIG_ID) {
                const current = await options.lcodeAgentService.readSession({
                    workspacePath: target.workspacePath,
                    workspaceIdentity: target.workspaceIdentity,
                    sessionId: params.taskId,
                });
                const model = current.settings.model.current;
                if (!model)
                    throw new Error("\u8BF7\u5148\u9009\u62E9\u6A21\u578B\uFF0C\u518D\u8BBE\u7F6E\u601D\u8003\u6863\u4F4D");
                await sendConfigCasCommandV4(target, "switchModelConfig", { provider: model.providerId, model: model.modelId, thought: params.value, }, `session=${params.taskId} thought=${params.value}`);
            }
            else if (params.configId === MODE_CONFIG_ID) {
                await switchCollaborationModeViaProtocol(target, toLCodeMode(params.value as LCodeTaskMode) ?? "build");
            }
            const snapshot = await resumeSnapshot(target);
            await syncTaskIndexSnapshot(snapshot);
            return settingsToConfigOptions(snapshot.settings);
        },
        async setModel(params): Promise<LCodeConfigOption[]> {
            const target = getTaskTarget(params.taskId);
            await options.lcodeAgentService.setModel({
                workspacePath: target.workspacePath,
                workspaceIdentity: target.workspaceIdentity,
                sessionId: params.taskId,
                model: params.modelSelection,
            });
            const snapshot = await resumeSnapshot(target);
            await syncTaskIndexSnapshot(snapshot);
            return settingsToConfigOptions(snapshot.settings);
        },
        async setAutomationSessionConfig(params): Promise<LCodeConfigOption[]> {
            const target = getTaskTarget(params.taskId);
            const model = params.modelSelection;
            const thoughtLevel = params.thoughtLevel?.trim() ?? "";
            await sendConfigCasCommandV4(target, "switchModelConfig", { provider: model.providerId, model: model.modelId, thought: thoughtLevel, }, `automation session=${params.taskId} model=${model.providerId}/${model.modelId} thought=${thoughtLevel}`);
            if (thoughtLevel) {
                await sendConfigCasCommandV4(target, "switchModelConfig", { provider: model.providerId, model: model.modelId, thought: thoughtLevel, }, `automation session=${params.taskId} thought=${thoughtLevel}`);
            }
            if (params.mode?.trim()) {
                await switchCollaborationModeViaProtocol(target, toLCodeMode(params.mode) ?? "build");
            }
            const snapshot = await resumeSnapshot(target);
            await syncTaskIndexSnapshot(snapshot);
            return settingsToConfigOptions(snapshot.settings);
        },
        async getTaskNativeSessionLogFile() {
            const path = resolveLCodeAgentCurrentLogFilePath();
            return { provider: GLM_PROVIDER, path, exists: existsSync(path) };
        },
        async getModelTrajectory(params) {
            const trajectory = await readModelTrajectory(params.taskId, params.limit);
            logger.info(`[LCodeTaskService] getModelTrajectory taskId=${params.taskId} records=${trajectory.records.length} files=${trajectory.sourceFiles.length} truncated=${trajectory.truncated}`);
            return trajectory;
        },
        async getTaskTokenUsage(params): Promise<LCodeTaskTokenUsageResult> {
            return options.lcodeAgentService.getTaskTokenUsage({
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                sessionId: params.taskId,
            });
        },
        async getTaskSessionFilePath(params) {
            return { path: `${params.workspacePath}/${params.taskId}.lcode-session`, exists: false, };
        },
        async restartWorkspaceProcess(params): Promise<void> {
            await options.lcodeAgentService.disposeWorkspace(normalizeWorkspaceParams(params));
        },
        async deleteTask(params): Promise<void> {
            const meta = params.purgeHistory
                ? await taskIndexRepo.purgeTaskHistory(params)
                : await updateIndexedTaskState(params, { deleted: true });
            setOverlay(params, { deleted: true });
            emitWorkspaceTaskListChanged(params, meta, "task_deleted");
        },
        async deleteArchivedTask(params): Promise<boolean> {
            const meta = await taskIndexRepo.deleteArchivedTask(params);
            if (!meta)
                return false;
            setOverlay(params, { deleted: true });
            emitWorkspaceTaskListChanged(params, meta, "task_deleted");
            return true;
        },
        async deleteArchivedTasks(params): Promise<LCodeArchivedTaskDeletionResult> {
            const result: LCodeArchivedTaskDeletionResult = { deletedTaskIds: [], skippedTaskIds: [], failedTaskIds: [], };
            const taskIds = [...new Set(params.taskIds)];
            if (taskIds.length === 0)
                return result;
            const startedAt = Date.now();
            for (const taskId of taskIds) {
                const target = {
                    workspacePath: params.workspacePath,
                    workspaceIdentity: params.workspaceIdentity,
                    taskId,
                };
                try {
                    const meta = await taskIndexRepo.deleteArchivedTask(target);
                    if (!meta) {
                        result.skippedTaskIds.push(taskId);
                        continue;
                    }
                    setOverlay(target, { deleted: true });
                    result.deletedTaskIds.push(taskId);
                }
                catch (error) {
                    result.failedTaskIds.push(taskId);
                    logger.warn(undefined, "[ArchivedTaskDeletion] \u6279\u6B21\u76EE\u6807\u5220\u9664\u5931\u8D25", { ...target, error });
                }
            }
            if (result.deletedTaskIds.length > 0) {
                emitWorkspaceTaskListChanged(params, undefined, "task_deleted");
            }
            logger.info(undefined, "[ArchivedTaskDeletion] batch completed", {
                workspaceKey: resolveWorkspaceKey(params),
                requested: taskIds.length,
                deleted: result.deletedTaskIds.length,
                skipped: result.skippedTaskIds.length,
                failed: result.failedTaskIds.length,
                durationMs: Date.now() - startedAt,
            });
            return result;
        },
        async renameTask(params): Promise<LCodeTaskMeta> {
            const renamedAt = Date.now();
            logger.info(undefined, "[LCodeTaskService] renameTask start", {
                taskId: params.taskId,
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
                workspaceKey: resolveWorkspaceKey(params),
                titleLength: params.title.length,
            });
            try {
                setOverlay(params, { title: params.title });
                logger.info(undefined, "[LCodeTaskService] renameTask overlay set", { taskId: params.taskId, workspaceKey: resolveWorkspaceKey(params), });
                const meta = await updateIndexedTaskState(params, { title: params.title, updatedAt: renamedAt, titleOverridden: true, });
                logger.info(undefined, "[LCodeTaskService] renameTask index updated", {
                    taskId: params.taskId,
                    workspaceKey: resolveWorkspaceKey(params),
                    updatedAt: meta.updatedAt,
                    titleLength: meta.title.length,
                });
                try {
                    const ack = await options.lcodeAgentService.sendConversationCommandV4({
                        workspacePath: params.workspacePath,
                        workspaceIdentity: params.workspaceIdentity,
                        envelope: createHostCommandEnvelope({
                            type: "renameSession",
                            sessionId: params.taskId,
                            payload: { title: params.title },
                        }),
                    });
                    assertV4CommandAckOk("renameSession", ack, `session=${params.taskId}`);
                }
                catch (error) {
                    logger.warn(undefined, "\u540C\u6B65 task rename \u5230 v4 session store \u5931\u8D25\uFF0C\u4FDD\u7559 task-index \u6807\u9898", {
                        taskId: params.taskId,
                        workspacePath: params.workspacePath,
                        workspaceIdentity: params.workspaceIdentity,
                        message: error instanceof Error ? error.message : String(error),
                    });
                }
                emitWorkspaceTaskListChanged(params, meta, "task_title_changed");
                logger.info(undefined, "[LCodeTaskService] renameTask event emitted", { taskId: params.taskId, workspaceKey: resolveWorkspaceKey(params), });
                return meta;
            }
            catch (error) {
                logger.error(undefined, "[LCodeTaskService] renameTask failed", {
                    taskId: params.taskId,
                    workspacePath: params.workspacePath,
                    workspaceIdentity: params.workspaceIdentity,
                    workspaceKey: resolveWorkspaceKey(params),
                    message: error instanceof Error ? error.message : String(error),
                });
                throw error;
            }
        },
        async setTaskPinned(params): Promise<LCodeTaskMeta> {
            setOverlay(params, { pinned: params.pinned });
            const meta = await updateIndexedTaskState(params, { pinned: params.pinned, });
            emitWorkspaceTaskListChanged(params, meta, params.pinned ? "task_pinned" : "task_unpinned");
            return meta;
        },
        async setTaskUnread(params): Promise<LCodeTaskMeta> {
            if (!params.unread && typeof params.expectedUnreadAt === "number") {
                const result = await taskIndexRepo.clearTaskUnreadIfMatches({
                    taskId: params.taskId,
                    workspacePath: params.workspacePath,
                    workspaceIdentity: params.workspaceIdentity,
                    expectedUnreadAt: params.expectedUnreadAt,
                });
                setOverlay(params, { unreadAt: result.meta.unreadAt });
                if (result.cleared) {
                    emitWorkspaceTaskListChanged(params, result.meta, "task_meta_changed");
                }
                return result.meta;
            }
            const unreadAt = params.unread ? Date.now() : undefined;
            setOverlay(params, { unreadAt });
            const meta = await updateIndexedTaskState(params, { unreadAt });
            setOverlay(params, { unreadAt: meta.unreadAt });
            emitWorkspaceTaskListChanged(params, meta, "task_meta_changed");
            return meta;
        },
        async archiveTask(params): Promise<LCodeTaskMeta> {
            setOverlay(params, { archived: true });
            const meta = await updateIndexedTaskState(params, { archived: true });
            emitWorkspaceTaskListChanged(params, meta, "task_archived");
            return meta;
        },
        async unarchiveTask(params): Promise<LCodeTaskMeta> {
            setOverlay(params, { archived: false });
            const meta = await updateIndexedTaskState(params, { archived: false });
            emitWorkspaceTaskListChanged(params, meta, "task_unarchived");
            return meta;
        },
        async branchTaskFromPrompt(): Promise<LCodeTaskCreateResult> {
            unsupported("branchTaskFromPrompt");
        },
        onDynamicStreamEvent(taskId: string): Event<LCodeStreamEvent> {
            return getGlobalTaskEmitter(taskId).event;
        },
        onDynamicTaskTerminalOutcome(taskId: string): Event<LCodeTaskTerminalOutcome> {
            return (listener) => taskIndexSyncer.onSessionTerminalEvent((terminal) => {
                if (terminal.target.sessionId !== taskId) {
                    return;
                }
                const target = {
                    taskId,
                    workspacePath: terminal.target.workspacePath,
                    workspaceIdentity: terminal.target.workspaceIdentity,
                };
                const inputId = activePromptInputIds.get(taskKey(target));
                listener({
                    taskId,
                    ...(inputId ? { inputId } : {}),
                    outcome: terminal.kind === "turn.failed" ? "failed" : "succeeded",
                });
            });
        },
        onDynamicTaskReady(taskId: string): Event<LCodeTaskReadyOutcome> {
            return (listener) => taskIndexSyncer.onSessionReadyEvent((ready) => {
                if (ready.target.sessionId !== taskId) {
                    return;
                }
                listener({ taskId, reason: ready.reason });
            });
        },
        onDynamicTaskEvent(params): Event<LCodeStreamEvent> {
            const target = {
                taskId: params.taskId,
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
            };
            rememberTaskTarget(target);
            return (listener) => {
                const localDisposable = getTaskEmitter(target).event(listener);
                const upstreamDisposable = options.lcodeAgentService.onDynamicSessionEvent({
                    workspacePath: params.workspacePath,
                    workspaceIdentity: params.workspaceIdentity,
                    sessionId: params.taskId,
                    deliveryKind: toLCodeDeliveryKind(params.deliveryKind),
                    includeSnapshot: params.deliveryKind === "replayable",
                })((event) => mapServiceEvent(target, event));
                return {
                    dispose() {
                        upstreamDisposable.dispose();
                        localDisposable.dispose();
                    },
                };
            };
        },
        onDynamicWorkspaceEvent(workspace): Event<LCodeWorkspaceEvent> {
            return taskIndexSyncer.onDynamicWorkspaceEvent(workspace);
        },
        onError: errorEmitter.event,
        disposeAll(): void {
            if (disposed) {
                return;
            }
            disposed = true;
            memoryDiagnostics.dispose();
            taskIndexSyncer.disposeAll();
            options.lcodeAgentService.disposeAll();
            disposeLocalTaskState();
        },
        async disposeAllAndWait(): Promise<void> {
            if (disposed) {
                return;
            }
            disposed = true;
            taskIndexSyncer.disposeAll();
            await disposeLCodeAgentServiceAndWait();
            disposeLocalTaskState();
        },
    };
    return service;
}
function normalizeWorkspaceParams(params: { workspacePath: string; workspaceIdentity?: string; }): LCodeAgentWorkspaceTarget {
    return { workspacePath: params.workspacePath, workspaceIdentity: params.workspaceIdentity, };
}
function applyOverlayToMeta(meta: LCodeTaskMeta, overlay: TaskOverlay): LCodeTaskMeta {
    return { ...meta, title: overlay.title ?? meta.title, unreadAt: overlay.unreadAt, };
}
function deriveTitleFromSnapshot(snapshot: LCodeSessionStateSnapshot): string {
    return resolveLCodeVisibleSessionTitle({ title: snapshot.session.title, messages: snapshot.messages, target: snapshot.projection.target, });
}
function normalizeSnapshotMessageLimit(messageLimit: number | undefined): number | undefined {
    if (!messageLimit || !Number.isFinite(messageLimit) || messageLimit <= 0) {
        return undefined;
    }
    return Math.floor(messageLimit);
}
function buildSnapshotHistory(totalMessages: number, messageLimit: number): NonNullable<LCodeTaskSnapshot["history"]> {
    return { truncatedBefore: totalMessages > messageLimit, totalMessages, };
}
function getTaskSnapshotMessageDiagnostics(snapshot: LCodeTaskSnapshot) {
    let assistantMessages = 0;
    let userMessages = 0;
    let toolCalls = 0;
    let bodyRefs = 0;
    let toolSliceMessages = 0;
    let contentChars = 0;
    let thoughtChars = 0;
    for (const message of snapshot.messages) {
        if (message.role === "assistant") {
            assistantMessages += 1;
        }
        else {
            userMessages += 1;
        }
        toolCalls += message.tools?.length ?? 0;
        bodyRefs += message.bodyRefs?.length ?? 0;
        if (message.toolSlice) {
            toolSliceMessages += 1;
        }
        contentChars += message.content.length;
        thoughtChars += message.thought?.length ?? 0;
    }
    return {
        assistantMessages,
        bodyRefs,
        contentChars,
        fileChanges: snapshot.fileChanges?.length ?? 0,
        historyTotalMessages: snapshot.history?.totalMessages ?? snapshot.messages.length,
        messages: snapshot.messages.length,
        slashCommands: snapshot.slashCommands?.length ?? 0,
        thoughtChars,
        toolCalls,
        toolSliceMessages,
        truncatedBefore: snapshot.history?.truncatedBefore ?? false,
        userMessages,
    };
}
function limitTaskSnapshotMessages(snapshot: LCodeTaskSnapshot, messageLimit: number | undefined): LCodeTaskSnapshot {
    const limit = normalizeSnapshotMessageLimit(messageLimit);
    if (!limit) {
        return snapshot;
    }
    const history = buildSnapshotHistory(snapshot.messages.length, limit);
    return { ...snapshot, messages: history.truncatedBefore ? snapshot.messages.slice(-limit) : snapshot.messages, history, };
}
function parseModelPickerValue(value: string): ModelSelection {
    const customModel = decodeCustomModelValue(value);
    if (customModel?.providerId && customModel.modelName) {
        return { providerId: customModel.providerId, modelId: customModel.modelName, };
    }
    return parseSharedModelSelection(value);
}
function toLCodeMode(mode: LCodeTaskMode | undefined): LCodeSessionMode | undefined {
    switch (mode) {
        case "plan":
            return "plan";
        case "edit":
            return "edit";
        case "yolo":
            return "yolo";
        case "auto":
            return "auto";
        case "build":
        case "autoEdit":
            return "build";
        default:
            return undefined;
    }
}
function fromLCodeMode(mode: LCodeSessionMode): LCodeTaskMode {
    return mode === "build" ? "build" : mode;
}
function addSessionForkSnapshotFallback(messages: LCodePersistedMessage[], snapshot: LCodeSessionStateSnapshot): LCodePersistedMessage[] {
    const parentSessionId = snapshot.session.parentSessionId;
    if (!parentSessionId ||
        messages.some((message) => message.syntheticTimeline?.type === "session_fork")) {
        return messages;
    }
    return [
        ...messages,
        {
            id: `lcode-timeline-fork-${parentSessionId}-`,
            role: "user",
            content: "",
            timestamp: snapshot.session.createdAt,
            syntheticTimeline: {
                version: 1,
                kind: "synthetic",
                type: "session_fork",
                display: "separator",
                parentSessionId,
                targetMessageId: "",
            },
        },
    ];
}
function addGoalVerificationTimelineSnapshotFallback(messages: LCodePersistedMessage[], snapshot: LCodeSessionStateSnapshot): LCodePersistedMessage[] {
    const timeline = snapshot.runtime.goalVerificationTimeline ?? [];
    if (timeline.length === 0) {
        return messages;
    }
    const existingIds = new Set(messages
        .map((message) => message.syntheticTimeline?.type === "goal_verification"
        ? goalVerificationTimelineIdentityKey(message.syntheticTimeline)
        : null)
        .filter((id): id is string => Boolean(id)));
    const timelineMessages = timeline
        .filter((item) => !existingIds.has(goalVerificationTimelineIdentityKey(item)))
        .map<LCodePersistedMessage>((item) => ({
        id: goalVerificationTimelineMessageId(item),
        role: "assistant",
        content: "",
        timestamp: item.startedAt ?? item.updatedAt,
        syntheticTimeline: item,
    }));
    if (timelineMessages.length === 0) {
        return messages;
    }
    return insertGoalVerificationTimelineMessages(messages, timelineMessages);
}
function goalVerificationTimelineIdentityKey(item: Extract<LCodeGoalVerificationTimelineMeta, { type: "goal_verification"; }>): string {
    if (typeof item.goalIteration === "number") {
        return `${item.targetId}:${item.goalIteration}`;
    }
    return `verification:${item.verificationId}`;
}
function goalVerificationTimelineMessageId(item: Extract<LCodeGoalVerificationTimelineMeta, { type: "goal_verification"; }>): string {
    if (typeof item.goalIteration === "number") {
        return `lcode-goal-verification-${item.targetId}-${item.goalIteration}`;
    }
    return `lcode-goal-verification-${item.verificationId}`;
}
function insertGoalVerificationTimelineMessages(messages: LCodePersistedMessage[], timelineMessages: LCodePersistedMessage[]): LCodePersistedMessage[] {
    const result = [...messages];
    for (const message of [...timelineMessages].sort((left, right) => left.timestamp - right.timestamp)) {
        const timeline = message.syntheticTimeline;
        const anchorIndex = timeline?.type === "goal_verification" && timeline.anchorAssistantMessageId
            ? findPersistedMessageIndexById(result, timeline.anchorAssistantMessageId)
            : -1;
        if (anchorIndex >= 0) {
            result.splice(goalVerificationAnchorInsertIndex(result, anchorIndex), 0, message);
            continue;
        }
        result.splice(timestampInsertIndex(result, message.timestamp), 0, message);
    }
    return result;
}
function normalizeGoalVerificationTimelineMessageOrder(messages: LCodePersistedMessage[]): LCodePersistedMessage[] {
    const timelineMessages = messages.filter((message) => message.syntheticTimeline?.type === "goal_verification");
    if (timelineMessages.length === 0) {
        return messages;
    }
    return insertGoalVerificationTimelineMessages(messages.filter((message) => message.syntheticTimeline?.type !== "goal_verification"), timelineMessages);
}
function goalVerificationAnchorInsertIndex(messages: readonly LCodePersistedMessage[], anchorIndex: number): number {
    let index = anchorIndex + 1;
    while (index < messages.length &&
        messages[index]?.syntheticTimeline?.type === "goal_verification") {
        index += 1;
    }
    return index;
}
function timestampInsertIndex(messages: readonly LCodePersistedMessage[], timestamp: number): number {
    const index = messages.findIndex((message) => message.timestamp > timestamp);
    return index >= 0 ? index : messages.length;
}
function findPersistedMessageIndexById(messages: readonly LCodePersistedMessage[], messageId: string): number {
    return messages.findIndex((message) => message.id === messageId || message.mergedMessageIds?.includes(messageId) === true);
}
function getSnapshotGoalActiveIterationCount(snapshot: LCodeSessionStateSnapshot): number {
    const targetId = snapshot.projection.target?.targetId;
    const timeline = snapshot.runtime.goalVerificationTimeline?.filter((item) => !targetId || item.targetId === targetId) ?? [];
    return getLCodeGoalActiveIterationCount({ targetStatus: snapshot.projection.target?.status ?? null, timeline, });
}
function toLCodeDeliveryKind(deliveryKind: "continuous" | "replayable" | "mixed" | undefined): LCodeDeliveryKind {
    return deliveryKind === "replayable" ? "web-remote-replayable" : "desktop-continuous";
}
function backgroundTaskNotificationToolUpdateFromInput(params: { input: string | undefined; inputId: InputId | undefined; taskId: string; traceId: TraceId; }): Extract<LCodeStreamEvent, { type: "tool_call_update"; }> | null {
    const parsed = parseLCodeBackgroundTaskNotificationText(params.input);
    if (!parsed) {
        return null;
    }
    const status = lcodeBackgroundTaskNotificationToolUpdateStatus(parsed.notification.status);
    return {
        type: "tool_call_update",
        taskId: params.taskId,
        traceId: params.traceId,
        ...(params.inputId ? { inputId: params.inputId } : {}),
        toolId: parsed.toolUseId,
        status,
        content: parsed.notification.result ?? parsed.notification.summary,
        ...(status === "failed" && parsed.notification.error
            ? { error: parsed.notification.error }
            : {}),
        raw: attachLCodeBackgroundTaskNotificationToRaw({ toolCallId: parsed.toolUseId }, parsed.notification),
    };
}
function mapMessage(message: LCodeMessageWithParts, goalIteration?: number, backgroundTaskNotifications?: ReadonlyMap<string, LCodeBackgroundTaskNotificationInfo>): LCodePersistedMessage {
    const tools: LCodePersistedToolCall[] = [];
    const parts: LCodePersistedMessagePart[] = [];
    const attachments = message.info.role === "user" ? mapPromptAttachmentsFromParts(message.parts) : undefined;
    let syntheticTimeline: LCodeTimelineMeta | undefined;
    for (const part of message.parts) {
        if (part.type === "text") {
            if (!syntheticTimeline) {
                const fromText = extractSyntheticTimelineFromTextPart(part);
                if (fromText) {
                    syntheticTimeline = fromText;
                }
            }
        }
        else if (part.type === "compaction" && !syntheticTimeline) {
            syntheticTimeline = synthesizeCompactionTimeline(part);
        }
    }
    for (const part of message.parts) {
        if (part.type === "text") {
            parts.push({ type: "content", content: part.text });
        }
        else if (part.type === "reasoning") {
            parts.push({ type: "thought", content: part.text });
        }
        else if (part.type === "tool") {
            const toolIndex = tools.length;
            tools.push(mapToolPart(part, backgroundTaskNotifications));
            parts.push({ type: "tool-call", toolIndex });
        }
    }
    return {
        id: message.info.messageId,
        role: message.info.role,
        content: textFromParts(message.parts),
        timestamp: message.info.time.created,
        model: message.info.model ? formatModelPickerValue(message.info.model) : undefined,
        ...(syntheticTimeline ? { syntheticTimeline } : {}),
        ...(attachments ? { attachments } : {}),
        ...(message.info.role === "assistant"
            ? {
                ...(goalIteration ? { goalIteration } : {}),
                durationMs: message.info.time.completed
                    ? message.info.time.completed - message.info.time.created
                    : undefined,
                thought: reasoningFromParts(message.parts),
                tools: tools.length > 0 ? tools : undefined,
                parts: parts.length > 0 ? parts : undefined,
            }
            : {}),
    };
}
function mapPromptAttachmentsFromParts(parts: readonly LCodeMessagePart[]): LCodePromptAttachment[] | undefined {
    const attachments = parts
        .filter((part): part is Extract<LCodeMessagePart, { type: "file"; }> => part.type === "file")
        .map(mapPromptAttachmentFromFilePart)
        .filter((attachment): attachment is LCodePromptAttachment => attachment !== undefined);
    return attachments.length > 0 ? attachments : undefined;
}
function mapPromptAttachmentFromFilePart(part: Extract<LCodeMessagePart, { type: "file"; }>): LCodePromptAttachment | undefined {
    const mimeType = part.mime || "application/octet-stream";
    const metadata = asRecord(part.metadata);
    const filename = part.filename?.trim() || filenameFromPathLike(part.url) || "attachment";
    const sizeBytes = numberValue(metadata.sizeBytes);
    const dataBase64 = dataBase64FromDataUrl(part.url);
    const localPath = localPathFromAttachmentPart(part.url, metadata);
    if (mimeType.startsWith("image/")) {
        return {
            kind: "image",
            filename,
            mimeType,
            ...(sizeBytes !== undefined ? { sizeBytes } : {}),
            ...(dataBase64 ? { dataBase64 } : {}),
            ...(localPath ? { localPath } : {}),
        };
    }
    if (mimeType.startsWith("audio/")) {
        return {
            kind: "audio",
            filename,
            mimeType,
            ...(dataBase64 ? { dataBase64 } : {}),
            ...(localPath ? { localPath } : {}),
        };
    }
    if (mimeType.startsWith("video/")) {
        return {
            kind: "video",
            filename,
            mimeType,
            ...(sizeBytes !== undefined ? { sizeBytes } : {}),
            ...(dataBase64 ? { dataBase64 } : {}),
            ...(localPath ? { localPath } : {}),
        };
    }
    const preview = asRecord(metadata.preview);
    const textContent = !localPath ? stringValue(preview.text) : undefined;
    return {
        kind: "file",
        filename,
        mimeType,
        sizeBytes: sizeBytes ?? 0,
        ...(dataBase64 ? { dataBase64 } : {}),
        ...(textContent !== undefined ? { textContent } : {}),
        ...(localPath ? { localPath } : {}),
    };
}
function dataBase64FromDataUrl(value: string): string | undefined {
    const match = /^data:[^;,]+;base64,(.*)$/i.exec(value);
    return match?.[1] || undefined;
}
function localPathFromAttachmentPart(url: string, metadata: Record<string, unknown>): string | undefined {
    const originalUrl = stringValue(metadata.originalUrl);
    if (originalUrl && isAbsolutePathLike(originalUrl)) {
        return originalUrl;
    }
    return isAbsolutePathLike(url) ? url : undefined;
}
function isAbsolutePathLike(value: string): boolean {
    return value.startsWith("/") || /^[A-Za-z]:[\\/]/u.test(value) || value.startsWith("\\\\");
}
function filenameFromPathLike(value: string): string | undefined {
    if (value.startsWith("data:")) {
        return undefined;
    }
    const pathPart = value.split(/[?#]/u)[0] ?? "";
    const segments = pathPart.split(/[\\/]/u).filter(Boolean);
    const filename = segments.at(-1)?.trim();
    return filename && !filename.includes("://") ? filename : undefined;
}
function extractSyntheticTimelineFromTextPart(part: Extract<LCodeMessagePart, { type: "text"; }>): LCodeTimelineMeta | undefined {
    const metadata = part.metadata;
    if (!metadata || typeof metadata !== "object")
        return undefined;
    const forkContext = (metadata as Record<string, unknown>)["forkContext"];
    if (!forkContext || typeof forkContext !== "object")
        return undefined;
    const ctx = forkContext as Record<string, unknown>;
    if (ctx["kind"] !== "session_fork")
        return undefined;
    const parentSessionId = typeof ctx["parentSessionId"] === "string" ? ctx["parentSessionId"] : "";
    const targetMessageId = typeof ctx["targetMessageId"] === "string" ? ctx["targetMessageId"] : "";
    const targetCheckpointId = typeof ctx["targetCheckpointId"] === "string" ? ctx["targetCheckpointId"] : undefined;
    if (!parentSessionId || !targetMessageId)
        return undefined;
    return {
        version: 1,
        kind: "synthetic",
        type: "session_fork",
        display: "separator",
        parentSessionId,
        targetMessageId,
        ...(targetCheckpointId ? { targetCheckpointId } : {}),
        ...(typeof ctx["restoredFileCount"] === "number"
            ? { restoredFileCount: ctx["restoredFileCount"] }
            : {}),
    };
}
function synthesizeCompactionTimeline(part: Extract<LCodeMessagePart, { type: "compaction"; }>): LCodeTimelineMeta | undefined {
    const metadata = asRecord(part.metadata);
    const operationId = stringValue(metadata.operationId) ?? part.partId;
    const status = timelineStatusValue(metadata.timelineStatus);
    if (!status && !part.summaryMessageId) {
        return undefined;
    }
    const trigger = timelineTriggerValue(metadata.trigger) ?? (part.auto ? "auto" : "manual");
    const replace = booleanValue(metadata.replace);
    const reason = part.reason ?? stringValue(metadata.reason);
    const boundaryId = stringValue(metadata.boundaryId) ?? part.summaryMessageId;
    const summaryMessageId = part.summaryMessageId ?? stringValue(metadata.summaryMessageId);
    const preCompactTokenCount = numberValue(metadata.preCompactTokenCount);
    const postCompactTokenCount = numberValue(metadata.postCompactTokenCount);
    const truePostCompactTokenCount = numberValue(metadata.truePostCompactTokenCount);
    const attempt = numberValue(metadata.attempt);
    const maxAttempts = numberValue(metadata.maxAttempts);
    const startedAt = numberValue(metadata.startedAt);
    const endedAt = numberValue(metadata.endedAt);
    return {
        version: 1,
        kind: "synthetic",
        type: "context_compaction",
        operationId,
        status: status ?? "completed",
        trigger,
        display: "separator",
        ...(replace !== undefined ? { replace } : {}),
        ...(reason ? { reason } : {}),
        ...(boundaryId ? { boundaryId } : {}),
        ...(summaryMessageId ? { summaryMessageId } : {}),
        ...(preCompactTokenCount !== undefined ? { preCompactTokenCount } : {}),
        ...(postCompactTokenCount !== undefined ? { postCompactTokenCount } : {}),
        ...(truePostCompactTokenCount !== undefined ? { truePostCompactTokenCount } : {}),
        ...(attempt !== undefined ? { attempt } : {}),
        ...(maxAttempts !== undefined ? { maxAttempts } : {}),
        ...(startedAt !== undefined ? { startedAt } : {}),
        ...(endedAt !== undefined ? { endedAt } : {}),
    };
}
function mapToolPart(part: Extract<LCodeMessagePart, { type: "tool"; }>, backgroundTaskNotifications?: ReadonlyMap<string, LCodeBackgroundTaskNotificationInfo>): LCodePersistedToolCall {
    const state = part.state;
    const taskNotification = backgroundTaskNotifications?.get(part.callId);
    const raw = attachLCodeBackgroundTaskNotificationToRaw(attachToolCallIdToRaw("metadata" in state ? (state.metadata ?? state) : state, part.callId), taskNotification);
    if (state.status === "completed") {
        const notificationStatus = taskNotification?.status
            ? lcodeBackgroundTaskNotificationToolUpdateStatus(taskNotification.status)
            : undefined;
        const notificationFailed = notificationStatus === "failed";
        return {
            toolName: part.tool,
            title: state.title || part.tool,
            kind: part.tool,
            status: notificationFailed ? "failed" : "completed",
            input: state.input,
            output: state.output,
            ...(notificationFailed && taskNotification?.error ? { error: taskNotification.error } : {}),
            raw,
        };
    }
    if (state.status === "error") {
        return {
            toolName: part.tool,
            title: part.tool,
            kind: part.tool,
            status: "failed",
            input: state.input,
            error: state.error,
            raw,
        };
    }
    return {
        toolName: part.tool,
        title: "title" in state && state.title ? state.title : part.tool,
        kind: part.tool,
        input: state.input,
        raw,
    };
}
function attachToolCallIdToRaw(raw: unknown, toolCallId: string): unknown {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
        return { toolCallId, raw };
    }
    return {
        ...raw,
        toolCallId: typeof (raw as Record<string, unknown>).toolCallId === "string"
            ? (raw as Record<string, unknown>).toolCallId
            : toolCallId,
    };
}
function textFromParts(parts: readonly LCodeMessagePart[]): string {
    return textFromLCodeMessageParts(parts);
}
function reasoningFromParts(parts: readonly LCodeMessagePart[]): string | undefined {
    const text = parts
        .filter((part): part is Extract<LCodeMessagePart, { type: "reasoning"; }> => part.type === "reasoning")
        .map((part) => part.text)
        .join("");
    return text || undefined;
}
function fromLCodeGoal(goal: unknown): LCodeTaskGoal {
    const record = asRecord(goal);
    const time = asRecord(record.time);
    const status = stringValue(record.status);
    return {
        sessionID: stringValue(record.sessionID) ?? stringValue(record.sessionId) ?? "",
        targetID: stringValue(record.targetID) ?? stringValue(record.targetId) ?? "",
        objective: stringValue(record.objective) ?? "",
        summaryTitle: stringValue(record.summaryTitle) ?? null,
        status: isLCodeTaskGoalStatus(status) ? status : "active",
        tokenBudget: typeof record.tokenBudget === "number" ? record.tokenBudget : null,
        tokensUsed: numberValue(record.tokensUsed) ?? 0,
        timeUsedSeconds: numberValue(record.timeUsedSeconds) ?? 0,
        time: {
            created: numberValue(time.created) ?? numberValue(record.createdAt) ?? 0,
            updated: numberValue(time.updated) ?? numberValue(record.updatedAt) ?? 0,
        },
    };
}
function isLCodeTaskGoalStatus(status: string | undefined): status is LCodeTaskGoal["status"] {
    return (status === "active" ||
        status === "paused" ||
        status === "budget_limited" ||
        status === "complete");
}
function sessionTodosToPlanSteps(todos: LCodeSessionStateSnapshot["todos"]): LCodePlanStep[] | null {
    if (!todos || todos.length === 0) {
        return null;
    }
    return todos.map((todo, index) => ({ id: `todo-${index}`, status: todo.status, title: todo.content, }));
}
function sessionGoalStatsToRuntime(stats: LCodeSessionStateSnapshot["goalStats"]): LCodeTaskGoalStats | null {
    return stats ? { ...stats } : null;
}
function sessionTodoGroupsToRuntime(groups: LCodeSessionStateSnapshot["todoGroups"]): LCodeTodoGroup[] | null {
    if (!groups || groups.length === 0) {
        return null;
    }
    return groups.map((group) => ({
        id: group.id,
        source: group.source,
        ...(group.goalIteration ? { goalIteration: group.goalIteration } : {}),
        ...(group.targetId ? { targetId: group.targetId } : {}),
        ...(group.startedAt ? { startedAt: group.startedAt } : {}),
        ...(group.updatedAt ? { updatedAt: group.updatedAt } : {}),
        todos: group.todos.map((todo, index) => ({ id: `${group.id}-todo-${index}`, status: todo.status, title: todo.content, })),
    }));
}
function mapStateUpdated(params: TaskTarget, notification: LCodeStateUpdatedNotification): LCodeStreamEvent[] {
    const parsedSettings = lcodeSessionSettingsStateSchema.safeParse(notification.patch);
    if (!parsedSettings.success) {
        return [];
    }
    const traceId = generateTraceId(params.taskId);
    return [
        {
            type: "mode_update",
            taskId: params.taskId,
            traceId,
            currentModeId: normalizeAvailableLCodeMode(parsedSettings.data.mode.current),
            availableModes: getLCodeAgentAvailableModes(),
        },
        {
            type: "glm_agent_model_state_update",
            taskId: params.taskId,
            traceId,
            version: 1,
            sessionId: params.taskId,
            reason: notification.reason === "thought_level_changed"
                ? "thought_level_changed"
                : notification.reason === "model_changed"
                    ? "model_changed"
                    : "session_initialized",
            model: { currentValue: formatModelPickerValue(parsedSettings.data.model.current), },
            thoughtLevel: {
                enabled: parsedSettings.data.thoughtLevel.enabled,
                currentValue: parsedSettings.data.thoughtLevel.current,
                options: parsedSettings.data.thoughtLevel.available.map((option) => ({ value: option.value, name: option.label, })),
            },
            contextWindow: {
                tokens: parsedSettings.data.model.available.find((option) => formatModelPickerValue(option.ref) ===
                    formatModelPickerValue(parsedSettings.data.model.current))?.contextWindow ?? 0,
            },
        },
    ];
}
function mapSessionEvent(params: TaskTarget, event: LCodeSessionEvent, streamedTurnKeys: Set<string>, activePromptInputId?: InputId, toolProjectionMemory?: LCodeToolProjectionMemory, backgroundTaskControlsByTaskKey?: Map<string, LCodeBackgroundTaskControlItem[]>, hasActiveApiRetry = false): LCodeStreamEvent[] {
    const protocolTraceId = event.traceId ?? generateTraceId(params.taskId);
    const payload = asRecord(event.payload);
    const inputId = stringValue(payload.inputId);
    const queryId = stringValue(payload.queryId);
    const eventInputId = inputId ?? activePromptInputId;
    const traceId = eventInputId ?? protocolTraceId;
    if (eventInputId && eventInputId !== protocolTraceId) {
        logger.debug(eventInputId, `对齐 LCode prompt inputId eventType=${event.type} protocolTrace=${protocolTraceId}`);
    }
    const turnKey = `${event.sessionId}:${event.turnId ?? eventInputId ?? traceId}`;
    if (event.type === "turn.started") {
        streamedTurnKeys.delete(turnKey);
        const runStartedEvent: LCodeStreamEvent = {
            type: "task_run_started",
            taskId: params.taskId,
            traceId,
            ...(eventInputId ? { inputId: eventInputId } : {}),
            ...(event.turnId ? { turnId: event.turnId } : {}),
            startedAt: event.timestamp,
        };
        const taskNotificationToolUpdate = backgroundTaskNotificationToolUpdateFromInput({ input: stringValue(payload.input), taskId: params.taskId, traceId, inputId: eventInputId, });
        if (taskNotificationToolUpdate) {
            return [runStartedEvent, taskNotificationToolUpdate];
        }
        if (stringValue(payload.inputSource) === "goal-continuation" &&
            stringValue(payload.inputVisibility) === "model-only") {
            return [
                runStartedEvent,
                {
                    type: "goal_iteration_started",
                    taskId: params.taskId,
                    traceId,
                    ...(eventInputId ? { inputId: eventInputId } : {}),
                    ...(stringValue(payload.targetId) ? { targetId: stringValue(payload.targetId) } : {}),
                    startedAt: event.timestamp,
                },
            ];
        }
        return [runStartedEvent];
    }
    const compactTimeline = mapCompactTimelinePayload(params.taskId, traceId, eventInputId, payload);
    if (compactTimeline) {
        streamedTurnKeys.add(turnKey);
        return [compactTimeline];
    }
    const partTimeline = mapSyntheticTimelinePartPayload(params.taskId, traceId, eventInputId, payload);
    if (partTimeline) {
        streamedTurnKeys.add(turnKey);
        return [partTimeline];
    }
    const modelStreaming = mapModelStreaming(params.taskId, traceId, eventInputId, payload, toolProjectionMemory);
    const apiRetryClearEvent = maybeBuildApiRetryClearOnModelProgress(hasActiveApiRetry, params.taskId, traceId, eventInputId, payload);
    if (modelStreaming) {
        if (modelStreaming.type === "agent_message_chunk") {
            streamedTurnKeys.add(turnKey);
        }
        return apiRetryClearEvent ? [apiRetryClearEvent, modelStreaming] : [modelStreaming];
    }
    if (apiRetryClearEvent) {
        return [apiRetryClearEvent];
    }
    if (event.type === "tool.updated") {
        return mapToolUpdated(params.taskId, traceId, eventInputId, payload, toolProjectionMemory);
    }
    if (event.type === "permission.requested") {
        const toolCallId = stringValue(payload.toolCallId);
        const toolName = stringValue(payload.toolName);
        if (toolCallId && toolName) {
            toolProjectionMemory?.toolNameById?.set(toolCallId, toolName);
        }
        if (isUserInputBackedPermissionToolName(toolName)) {
            return [];
        }
        return [permissionPayloadToStreamEvent(params.taskId, traceId, eventInputId, payload)];
    }
    if (event.type === "permission.resolved") {
        return permissionResolvedPayloadToStreamEvents(params.taskId, traceId, eventInputId, payload, toolProjectionMemory?.toolNameById);
    }
    if (event.type === "turn.steerQueued") {
        const source = turnSteerSourceValue(payload.source);
        return [
            {
                type: "turn_steer_queued",
                taskId: params.taskId,
                traceId,
                ...(eventInputId ? { inputId: eventInputId } : {}),
                ...(queryId ? { queryId } : {}),
                pendingInputId: stringValue(payload.pendingInputId) ?? event.eventId,
                messageId: eventInputId,
                ...(turnSteerCommandKindValue(payload.commandKind)
                    ? { commandKind: turnSteerCommandKindValue(payload.commandKind) }
                    : {}),
                ...(source ? { source } : {}),
                targetTurnId: stringValue(payload.targetTurnId),
                content: stringValue(payload.input) ?? "",
                raw: payload,
            },
        ];
    }
    if (event.type === "turn.steerDrained") {
        return [
            {
                type: "turn_steer_status",
                taskId: params.taskId,
                traceId,
                ...(eventInputId ? { inputId: eventInputId } : {}),
                ...(stringArray(payload.queryIds).length > 0
                    ? { queryIds: stringArray(payload.queryIds) }
                    : {}),
                status: "drained",
                pendingInputIds: stringArray(payload.pendingInputIds),
                injectedMessageIds: stringArray(payload.injectedMessageIds),
                targetTurnId: stringValue(payload.targetTurnId),
                raw: payload,
            },
        ];
    }
    if (event.type === "turn.completed") {
        const events: LCodeStreamEvent[] = [];
        const response = stringValue(payload.response);
        if (response && !streamedTurnKeys.has(turnKey)) {
            events.push({
                type: "agent_message_chunk",
                taskId: params.taskId,
                traceId,
                ...(eventInputId ? { inputId: eventInputId } : {}),
                content: response,
            });
        }
        events.push({
            type: "task_complete",
            taskId: params.taskId,
            traceId,
            ...(eventInputId ? { inputId: eventInputId } : {}),
            stopReason: stringValue(payload.resultType) ?? "complete",
            usage: usageFromPayload(payload.usage),
        });
        toolProjectionMemory?.streamingToolInputById?.clear();
        streamedTurnKeys.delete(turnKey);
        return events;
    }
    if (event.type === "turn.failed") {
        toolProjectionMemory?.streamingToolInputById?.clear();
        streamedTurnKeys.delete(turnKey);
        const errorPayload = asRecord(payload.error);
        if (stringValue(payload.turnPhase) === "compact") {
            return [
                compactFailureToTimelineEvent(params.taskId, traceId, eventInputId, stringValue(errorPayload.message) ?? "LCode compact failed"),
            ];
        }
        const attribution = errorAttributionSchema.safeParse(errorPayload.attribution);
        return [
            {
                type: "task_error",
                taskId: params.taskId,
                traceId,
                ...(eventInputId ? { inputId: eventInputId } : {}),
                error: stringValue(errorPayload.message) ?? "LCode session failed",
                code: stringValue(errorPayload.code) ?? stringValue(errorPayload.type),
                detail: stringValue(errorPayload.detail),
                ...(attribution.success ? { attribution: attribution.data } : {}),
            },
        ];
    }
    return mapSessionInfoLikePayload(params.taskId, traceId, eventInputId, event.eventId, payload, backgroundTaskControlsByTaskKey, `${resolveWorkspaceKey(params)}\u0000${params.taskId}`);
}
function maybeBuildApiRetryClearOnModelProgress(hasActiveApiRetry: boolean, taskId: string, traceId: TraceId, inputId: InputId | undefined, payload: Record<string, unknown>): Extract<LCodeStreamEvent, { type: "session_info_update"; }> | null {
    if (!hasActiveApiRetry || !isLCodeModelRetryRecoveryProgressPayload(payload)) {
        return null;
    }
    return { type: "session_info_update", taskId, traceId, ...(inputId ? { inputId } : {}), apiRetry: null, };
}
function mapModelStreaming(taskId: string, traceId: TraceId, inputId: InputId | undefined, payload: Record<string, unknown>, toolProjectionMemory?: LCodeToolProjectionMemory): LCodeStreamEvent | null {
    const kind = stringValue(payload.kind);
    const delta = stringValue(payload.delta);
    const parentToolUseId = parentToolUseIdFromToolPayload(payload);
    if (kind === "text_delta") {
        if (!delta) {
            return null;
        }
        return {
            type: "agent_message_chunk",
            taskId,
            traceId,
            ...(inputId ? { inputId } : {}),
            ...(parentToolUseId ? { parentToolUseId } : {}),
            messageId: stringValue(payload.assistantMessageId),
            content: delta,
        };
    }
    if (kind === "reasoning_delta") {
        if (!delta) {
            return null;
        }
        return {
            type: "agent_thought_chunk",
            taskId,
            traceId,
            ...(inputId ? { inputId } : {}),
            ...(parentToolUseId ? { parentToolUseId } : {}),
            content: delta,
        };
    }
    return mapToolInputStreaming(taskId, traceId, inputId, payload, toolProjectionMemory);
}
function mapToolInputStreaming(taskId: string, traceId: TraceId, inputId: InputId | undefined, payload: Record<string, unknown>, toolProjectionMemory?: LCodeToolProjectionMemory): LCodeStreamEvent | null {
    const streamingToolInputById = toolProjectionMemory?.streamingToolInputById;
    const toolNameById = toolProjectionMemory?.toolNameById;
    const kind = stringValue(payload.kind);
    const toolId = stringValue(payload.toolCallId);
    if (!toolId) {
        return null;
    }
    const toolName = stringValue(payload.toolName) ?? toolNameById?.get(toolId);
    if (toolName) {
        toolNameById?.set(toolId, toolName);
    }
    const title = toolName ?? "tool";
    const parentToolUseId = parentToolUseIdFromToolPayload(payload);
    const buildRaw = (input: unknown, rawInput: string | undefined) => ({ ...payload, ...(input !== undefined ? { input } : {}), ...(rawInput ? { streamingRawInputLength: rawInput.length } : {}), });
    if (kind === "tool_input_start") {
        streamingToolInputById?.set(toolId, { rawInput: "" });
        logStreamingToolInputProjection(traceId, {
            inputKeys: [],
            kind,
            projectedType: "tool_call",
            rawInputLength: 0,
            taskId,
            toolId,
            toolName,
        });
        return {
            type: "tool_call",
            taskId,
            traceId,
            ...(inputId ? { inputId } : {}),
            toolId,
            parentToolUseId,
            input: {},
            toolName,
            kind: title,
            title,
            raw: buildRaw({}, undefined),
        };
    }
    if (kind === "tool_input_delta") {
        const state = appendLCodeStreamingToolInputDelta(streamingToolInputById?.get(toolId), stringValue(payload.delta) ?? "");
        streamingToolInputById?.set(toolId, state);
        if (!shouldMaterializeLCodeStreamingToolInputPreview(state, { toolName })) {
            return null;
        }
        const preview = buildLCodeStreamingToolInputPreview(state.rawInput);
        markLCodeStreamingToolInputPreviewMaterialized(state);
        const previewToolName = toolName ?? inferStreamingToolInputToolName(preview.input);
        const previewTitle = previewToolName ?? title;
        if (previewToolName && !toolName) {
            toolNameById?.set(toolId, previewToolName);
        }
        logStreamingToolInputProjection(traceId, {
            inputKeys: inputPreviewKeys(preview.input),
            kind,
            projectedType: "tool_call_update",
            rawInputLength: state.rawInput.length,
            taskId,
            toolId,
            toolName: previewToolName,
        });
        return {
            type: "tool_call_update",
            taskId,
            traceId,
            ...(inputId ? { inputId } : {}),
            toolId,
            parentToolUseId,
            status: "pending",
            title: previewTitle,
            toolName: previewToolName,
            kind: previewTitle,
            input: preview.input,
            raw: buildRaw(preview.input, preview.rawInput),
        };
    }
    if (kind === "tool_input_end") {
        const state = streamingToolInputById?.get(toolId) ?? { rawInput: "" };
        const previewToolName = toolName ?? title;
        const previewTitle = previewToolName ?? title;
        logStreamingToolInputProjection(traceId, {
            inputKeys: [],
            kind,
            projectedType: "tool_call_update",
            rawInputLength: state.rawInput.length,
            taskId,
            toolId,
            toolName: previewToolName,
        });
        return {
            type: "tool_call_update",
            taskId,
            traceId,
            ...(inputId ? { inputId } : {}),
            toolId,
            parentToolUseId,
            status: "pending",
            title: previewTitle,
            toolName: previewToolName,
            kind: previewTitle,
            raw: buildRaw(undefined, state.rawInput),
        };
    }
    if (kind === "tool_call") {
        const state = streamingToolInputById?.get(toolId);
        const rawInput = state?.rawInput ?? "";
        const hasCompleteInput = "input" in payload;
        const completeInput = hasCompleteInput ? payload.input : undefined;
        const preview = buildLCodeStreamingToolInputPreview(rawInput, hasCompleteInput ? completeInput : undefined);
        const previewToolName = toolName ?? inferStreamingToolInputToolName(preview.input);
        const previewTitle = previewToolName ?? title;
        if (previewToolName && !toolName) {
            toolNameById?.set(toolId, previewToolName);
        }
        if ((hasCompleteInput || preview.complete) && toolProjectionMemory) {
            finalizeLCodeToolProjectionInput(toolId, preview.input, toolProjectionMemory);
        }
        streamingToolInputById?.set(toolId, {
            rawInput: "",
            deltaCount: state?.deltaCount,
            lastPreviewAt: Date.now(),
            lastPreviewRawInputLength: rawInput.length,
        });
        logStreamingToolInputProjection(traceId, {
            inputKeys: inputPreviewKeys(preview.input),
            kind,
            projectedType: "tool_call_update",
            rawInputLength: rawInput.length,
            taskId,
            toolId,
            toolName: previewToolName,
        });
        return {
            type: "tool_call_update",
            taskId,
            traceId,
            ...(inputId ? { inputId } : {}),
            toolId,
            parentToolUseId,
            status: "pending",
            title: previewTitle,
            toolName: previewToolName,
            kind: previewTitle,
            input: preview.input,
            raw: buildRaw(preview.input, preview.rawInput),
        };
    }
    return null;
}
function logStreamingToolInputProjection(traceId: TraceId, details: {
    inputKeys: string[];
    kind: string;
    projectedType: "tool_call" | "tool_call_update";
    rawInputLength: number;
    taskId: string;
    toolId: string;
    toolName?: string;
}): void {
    logger.debug(traceId, "LCode streaming tool input projected", { ...details, event: "lcode.task.streaming_tool_input.projected", });
}
function inputPreviewKeys(input: unknown): string[] {
    return Object.keys(asRecord(input));
}
function inferStreamingToolInputToolName(input: unknown): string | undefined {
    const record = asRecord(input);
    const filePath = readStreamingToolInputStringField(record, [ "file_path", "filePath", "path", "target_path", "targetPath", "filename", "file", ]);
    if (!filePath) {
        return undefined;
    }
    if (readStreamingToolInputStringField(record, ["old_string", "oldString", "old_text", "oldText"])) {
        return "Edit";
    }
    if (readStreamingToolInputStringField(record, [ "content", "new_string", "newString", "new_text", "newText", ]) !== undefined) {
        return "Write";
    }
    return undefined;
}
function readStreamingToolInputStringField(record: Record<string, unknown>, keys: readonly string[]): string | undefined {
    for (const key of keys) {
        const value = record[key];
        if (typeof value === "string") {
            return value;
        }
    }
    return undefined;
}
function mapCompactTimelinePayload(taskId: string, traceId: TraceId, inputId: InputId | undefined, payload: Record<string, unknown>): Extract<LCodeStreamEvent, { type: "agent_message_chunk"; }> | null {
    const timeline = compactTimelineMetaFromPayload(payload, inputId);
    if (!timeline) {
        return null;
    }
    const messageId = stringValue(payload.messageId);
    return {
        type: "agent_message_chunk",
        taskId,
        traceId,
        ...(inputId ? { inputId } : {}),
        ...(messageId ? { messageId } : {}),
        content: "",
        lcodeTimeline: timeline,
    };
}
function mapSyntheticTimelinePartPayload(taskId: string, traceId: TraceId, inputId: InputId | undefined, payload: Record<string, unknown>): Extract<LCodeStreamEvent, { type: "agent_message_chunk"; }> | null {
    const part = asRecord(payload.part);
    if (part.type !== "text") {
        return null;
    }
    const timeline = extractSyntheticTimelineFromTextPart(part as Extract<LCodeMessagePart, { type: "text"; }>);
    if (!timeline) {
        return null;
    }
    const messageId = stringValue(part.messageId) ?? stringValue(payload.messageId);
    return {
        type: "agent_message_chunk",
        taskId,
        traceId,
        ...(inputId ? { inputId } : {}),
        ...(messageId ? { messageId } : {}),
        content: stringValue(part.text) ?? "",
        lcodeTimeline: timeline,
    };
}
function compactTimelineMetaFromPayload(payload: Record<string, unknown>, inputId: InputId | undefined): LCodeContextCompactionTimelineMeta | null {
    const operationId = stringValue(payload.operationId);
    const status = timelineStatusValue(payload.status ?? payload.timelineStatus);
    if (!operationId || !status) {
        return null;
    }
    const trigger = timelineTriggerValue(payload.trigger) ?? "manual";
    const replace = booleanValue(payload.replace);
    const reason = stringValue(payload.reason);
    const boundaryId = stringValue(payload.boundaryId);
    const summaryMessageId = stringValue(payload.summaryMessageId);
    const preCompactTokenCount = numberValue(payload.preCompactTokenCount);
    const postCompactTokenCount = numberValue(payload.postCompactTokenCount);
    const truePostCompactTokenCount = numberValue(payload.truePostCompactTokenCount);
    const attempt = numberValue(payload.attempt);
    const maxAttempts = numberValue(payload.maxAttempts);
    const startedAt = numberValue(payload.startedAt);
    const endedAt = numberValue(payload.endedAt);
    return {
        version: 1,
        kind: "synthetic",
        type: "context_compaction",
        operationId,
        status,
        trigger,
        display: "separator",
        ...(inputId ? { inputId } : {}),
        ...(replace !== undefined ? { replace } : {}),
        ...(reason ? { reason } : {}),
        ...(boundaryId ? { boundaryId } : {}),
        ...(summaryMessageId ? { summaryMessageId } : {}),
        ...(preCompactTokenCount !== undefined ? { preCompactTokenCount } : {}),
        ...(postCompactTokenCount !== undefined ? { postCompactTokenCount } : {}),
        ...(truePostCompactTokenCount !== undefined ? { truePostCompactTokenCount } : {}),
        ...(attempt !== undefined ? { attempt } : {}),
        ...(maxAttempts !== undefined ? { maxAttempts } : {}),
        ...(startedAt !== undefined ? { startedAt } : {}),
        ...(endedAt !== undefined ? { endedAt } : {}),
    };
}
function compactFailureToTimelineEvent(taskId: string, traceId: TraceId, inputId: InputId | undefined, reason: string): Extract<LCodeStreamEvent, { type: "agent_message_chunk"; }> {
    return {
        type: "agent_message_chunk",
        taskId,
        traceId,
        ...(inputId ? { inputId } : {}),
        content: "",
        lcodeTimeline: {
            version: 1,
            kind: "synthetic",
            type: "context_compaction",
            operationId: `compact-failed-${inputId ?? traceId}`,
            status: /abort|cancel|interrupt|stop/i.test(reason) ? "interrupted" : "failed",
            trigger: "manual",
            display: "separator",
            ...(inputId ? { inputId } : {}),
            reason,
            endedAt: Date.now(),
        },
    };
}
function mapToolUpdated(taskId: string, traceId: TraceId, inputId: InputId | undefined, payload: Record<string, unknown>, toolProjectionMemory?: LCodeToolProjectionMemory): LCodeStreamEvent[] {
    const toolId = stringValue(payload.toolCallId);
    if (!toolId) {
        return [];
    }
    const parentToolUseId = parentToolUseIdFromToolPayload(payload);
    const memory = toolProjectionMemory ?? {};
    const toolNameById = memory.toolNameById;
    const rememberedTool = resolveLCodeToolProjectionMetadata(payload, toolId, memory);
    const rememberedToolName = rememberedTool.toolName;
    const rememberedInput = rememberedTool.hasInput ? rememberedTool.input : undefined;
    if ("input" in payload && "toolName" in payload) {
        const toolName = rememberedToolName ?? "tool";
        toolNameById?.set(toolId, toolName);
        finalizeLCodeToolProjectionInput(toolId, payload.input, memory);
        const toolEvent: LCodeStreamEvent = {
            type: "tool_call",
            taskId,
            traceId,
            ...(inputId ? { inputId } : {}),
            toolId,
            parentToolUseId,
            input: payload.input,
            toolName,
            kind: toolName,
            title: toolName,
            raw: payload,
        };
        const planSteps = isMainAgentToolProjectionSource(payload)
            ? extractPlanStepsFromToolInput({ title: toolName, kind: toolName, input: payload.input, })
            : null;
        if (!planSteps) {
            return [toolEvent];
        }
        return [
            toolEvent,
            {
                type: "plan",
                taskId,
                traceId,
                ...(inputId ? { inputId } : {}),
                steps: planSteps,
            },
        ];
    }
    if ("result" in payload) {
        const result = asRecord(payload.result);
        const toolName = rememberedToolName;
        const content = normalizeToolResultContent(toolName, result);
        const status = toolResultStatus(toolName, result);
        const toolEvent: LCodeStreamEvent = {
            type: "tool_call_update",
            taskId,
            traceId,
            ...(inputId ? { inputId } : {}),
            toolId,
            parentToolUseId,
            toolName,
            kind: toolName,
            title: toolName,
            ...(rememberedInput !== undefined ? { input: rememberedInput } : {}),
            status,
            content,
            error: stringValue(asRecord(result.error).message),
            raw: payload,
        };
        if (status !== "in_progress") {
            forgetLCodeToolProjectionMetadata(toolId, memory);
        }
        const planSteps = isMainAgentToolProjectionSource(payload)
            ? extractPlanStepsFromToolOutput({ title: toolName, kind: toolName, output: content ?? result, })
            : null;
        if (!planSteps) {
            return [toolEvent];
        }
        return [
            toolEvent,
            {
                type: "plan",
                taskId,
                traceId,
                ...(inputId ? { inputId } : {}),
                steps: planSteps,
            },
        ];
    }
    if ("error" in payload) {
        forgetLCodeToolProjectionMetadata(toolId, memory);
        return [
            {
                type: "tool_call_update",
                taskId,
                traceId,
                ...(inputId ? { inputId } : {}),
                toolId,
                parentToolUseId,
                toolName: rememberedToolName,
                kind: rememberedToolName,
                title: rememberedToolName,
                ...(rememberedInput !== undefined ? { input: rememberedInput } : {}),
                status: "failed",
                error: stringValue(asRecord(payload.error).message) ?? "Tool failed",
                raw: payload,
            },
        ];
    }
    return [
        {
            type: "tool_call_update",
            taskId,
            traceId,
            ...(inputId ? { inputId } : {}),
            toolId,
            parentToolUseId,
            toolName: rememberedToolName,
            kind: rememberedToolName,
            title: rememberedToolName,
            ...(rememberedInput !== undefined && payload.inputOmitted !== true
                ? { input: rememberedInput }
                : {}),
            status: "in_progress",
            raw: payload,
        },
    ];
}
function toolResultStatus(toolName: string | undefined, result: Record<string, unknown>): Extract<LCodeStreamEvent, { type: "tool_call_update"; }>["status"] {
    if (result.success === false) {
        return "failed";
    }
    if (isBackgroundAgentLaunchResult(toolName, result)) {
        return "in_progress";
    }
    return "completed";
}
function isBackgroundAgentLaunchResult(toolName: string | undefined, result: Record<string, unknown>): boolean {
    const content = stringValue(result.content);
    if (!content) {
        return false;
    }
    if ((isSubagentDispatchToolName(toolName) || toolName === undefined) &&
        isBackgroundAgentLaunchAcknowledgement(content)) {
        return true;
    }
    const parsed = parseJsonRecord(content);
    const parsedStatus = stringValue(parsed?.status);
    return (parsed !== null &&
        (isSubagentDispatchToolName(toolName) || stringValue(parsed.agentId) !== undefined) &&
        ((parsedStatus === "backgrounded" && stringValue(parsed.backgroundTaskId) !== undefined) ||
            (parsedStatus === "async_launched" &&
                stringValue(parsed.agentId) !== undefined &&
                stringValue(parsed.outputFile) !== undefined)));
}
function isBackgroundAgentLaunchAcknowledgement(content: string): boolean {
    return (isLegacyBackgroundAgentLaunchAcknowledgement(content) ||
        isPreviousBackgroundAgentLaunchAcknowledgement(content) ||
        isCurrentBackgroundAgentLaunchAcknowledgement(content));
}
function isLegacyBackgroundAgentLaunchAcknowledgement(content: string): boolean {
    return (content.includes("backgroundTaskId:") &&
        content.includes("Runtime will wait for this background Agent"));
}
function isPreviousBackgroundAgentLaunchAcknowledgement(content: string): boolean {
    return (content.startsWith("Agent ") &&
        content.includes(" started in background.") &&
        content.includes("agentId:") &&
        content.includes("outputFile:") &&
        content.includes("You will be notified when the Agent completes."));
}
function isCurrentBackgroundAgentLaunchAcknowledgement(content: string): boolean {
    return (content.startsWith("Async agent launched successfully.") &&
        content.includes("agentId:") &&
        content.includes("The agent is working in the background.") &&
        content.includes("notified automatically when it completes"));
}
function isSubagentDispatchToolName(toolName: string | undefined): boolean {
    return toolName === "Agent" || toolName === "Task";
}
function parentToolUseIdFromToolPayload(payload: Record<string, unknown>): string | null {
    return stringValue(payload.parentToolUseId) ?? stringValue(payload.parentToolCallId) ?? null;
}
function normalizeToolResultContent(toolName: string | undefined, result: Record<string, unknown>): unknown {
    const content = result.content;
    const agentActivity = parseAgentActivityResultContent(toolName, content);
    return agentActivity ?? stringValue(content);
}
function parseAgentActivityResultContent(toolName: string | undefined, content: unknown): { kind: "agent_activity"; content: string; thought?: string; } | null {
    if (typeof content !== "string" || content.trim().length === 0) {
        return null;
    }
    const parsed = parseJsonRecord(content);
    if (!parsed) {
        return null;
    }
    const isAgentResult = toolName === "Agent" ||
        toolName === "Task" ||
        stringValue(parsed.agentId) !== undefined ||
        stringValue(parsed.agentType) !== undefined;
    if (!isAgentResult) {
        return null;
    }
    const output = agentTextFromContentField(parsed.content);
    if (!output) {
        return null;
    }
    const thought = stringValue(parsed.thought);
    return { kind: "agent_activity", content: output, ...(thought ? { thought } : {}), };
}
function parseJsonRecord(value: string): Record<string, unknown> | null {
    try {
        return asRecord(JSON.parse(value));
    }
    catch {
        return null;
    }
}
function agentTextFromContentField(value: unknown): string | undefined {
    if (typeof value === "string" && value.trim().length > 0) {
        return value;
    }
    if (!Array.isArray(value)) {
        return undefined;
    }
    const text = value
        .map((item) => stringValue(asRecord(item).text))
        .filter((item): item is string => Boolean(item))
        .join("\n");
    return text || undefined;
}
function permissionRequestToStreamEvent(taskId: string, request: LCodePermissionRequestParams): LCodePermissionRequest {
    return {
        type: "permission_request",
        taskId,
        traceId: generateTraceId(taskId),
        requestId: request.requestId,
        description: request.reason || request.toolName,
        kind: request.toolName,
        title: request.toolName,
        options: request.options,
        ...(request.origin ? { origin: request.origin } : {}),
        raw: request,
    };
}
function pendingPermissionToStreamEvent(taskId: string, permission: LCodeSessionStateSnapshot["projection"]["pendingPermissions"][number]): LCodePermissionRequest {
    return {
        type: "permission_request",
        taskId,
        traceId: generateTraceId(taskId),
        requestId: permission.requestId,
        description: permission.reason || permission.toolName,
        kind: permission.toolName,
        title: permission.toolName,
        options: permission.options,
        ...(permission.origin ? { origin: permission.origin } : {}),
        raw: permission,
    };
}
function userInputRequestToElicitationStreamEvent(taskId: string, request: LCodeUserInputRequestParams): LCodeStreamEvent {
    const questions = request.questions?.map((question) => ({
        question: question.question,
        header: question.header,
        options: question.options.map((option) => ({ value: option.value, label: option.label, description: option.description, })),
        ...(question.multiSelect ? { multiSelect: true } : {}),
    })) ?? [];
    const firstQuestion = questions[0];
    const requestSchema = asRecord(request.schema);
    const requestInput = asRecord(request.input);
    const plan = requestSchema.interaction === "plan_approval" &&
        typeof requestInput.plan === "string" &&
        requestInput.plan.trim()
        ? requestInput.plan.trim()
        : undefined;
    return {
        type: "elicitation_request",
        taskId,
        traceId: generateTraceId(taskId),
        requestId: request.requestId,
        message: firstQuestion?.question ?? request.prompt ?? "Input required",
        header: firstQuestion?.header,
        options: firstQuestion?.options ?? [],
        ...(firstQuestion?.multiSelect ? { multiSelect: true } : {}),
        ...(questions.length > 0 ? { questions } : {}),
        ...(request.origin ? { origin: request.origin } : {}),
        schema: plan ? { ...requestSchema, plan } : (request.schema ?? request.input),
    };
}
function userInputResponseToElicitationStreamEvent(taskId: string, requestId: string, response: LCodeUserInputResponse): Extract<LCodeStreamEvent, { type: "elicitation_response"; }> {
    return {
        type: "elicitation_response",
        taskId,
        traceId: generateTraceId(taskId),
        requestId,
        action: response.action,
        ...(response.content ? { content: response.content } : {}),
    };
}
type PendingElicitationQuestion = {
    question: string;
    header: string;
    options: Array<{ value: string; label: string; description?: string; }>;
    multiSelect?: boolean;
};
function pendingUserInputBackedPermissionToElicitationEvent(taskId: string, permission: LCodeSessionStateSnapshot["projection"]["pendingPermissions"][number]): Extract<LCodeStreamEvent, { type: "elicitation_request"; }> | null {
    if (isAskUserQuestionToolName(permission.toolName)) {
        return pendingAskUserQuestionToElicitationEvent(taskId, permission);
    }
    if (isExitPlanModeToolName(permission.toolName)) {
        return pendingExitPlanModeToElicitationEvent(taskId, permission);
    }
    return null;
}
function pendingAskUserQuestionToElicitationEvent(taskId: string, permission: LCodeSessionStateSnapshot["projection"]["pendingPermissions"][number]): Extract<LCodeStreamEvent, { type: "elicitation_request"; }> | null {
    const questions = askUserQuestionInputToElicitationQuestions(permission.input);
    if (questions.length === 0) {
        return null;
    }
    const firstQuestion = questions[0];
    return {
        type: "elicitation_request",
        taskId,
        traceId: generateTraceId(taskId),
        requestId: permission.requestId,
        message: firstQuestion?.question ?? permission.reason,
        header: firstQuestion?.header,
        options: firstQuestion?.options ?? [],
        ...(firstQuestion?.multiSelect ? { multiSelect: true } : {}),
        questions,
        ...(permission.origin ? { origin: permission.origin } : {}),
        schema: permission.input,
    };
}
function pendingExitPlanModeToElicitationEvent(taskId: string, permission: LCodeSessionStateSnapshot["projection"]["pendingPermissions"][number]): Extract<LCodeStreamEvent, { type: "elicitation_request"; }> {
    const questions = createExitPlanModeApprovalQuestions();
    const firstQuestion = questions[0];
    const input = asRecord(permission.input);
    const plan = typeof input.plan === "string" && input.plan.trim() ? input.plan.trim() : undefined;
    return {
        type: "elicitation_request",
        taskId,
        traceId: generateTraceId(taskId),
        requestId: permission.requestId,
        message: firstQuestion.question,
        header: firstQuestion.header,
        options: firstQuestion.options,
        questions,
        ...(permission.origin ? { origin: permission.origin } : {}),
        schema: { interaction: "plan_approval", toolName: permission.toolName, ...(plan ? { plan } : {}), },
    };
}
function setTaskBackgroundTaskControlCache(cache: Map<string, LCodeBackgroundTaskControlItem[]> | undefined, cacheKey: string, jobs: LCodeBackgroundTaskControlItem[]) {
    cache?.set(cacheKey, jobs);
}
function updateTaskBackgroundTaskControlCacheFromPayload(cache: Map<string, LCodeBackgroundTaskControlItem[]> | undefined, cacheKey: string, payload: Record<string, unknown>): LCodeBackgroundTaskControlItem[] | null {
    const parsedJobs = parseLCodeBackgroundTaskControlItems([payload]);
    if (parsedJobs.length === 0) {
        return null;
    }
    if (!cache) {
        return parsedJobs;
    }
    const nextJobs = mergeLCodeBackgroundTaskControlItems(cache.get(cacheKey) ?? [], parsedJobs);
    cache.set(cacheKey, nextJobs);
    return nextJobs;
}
function createExitPlanModeApprovalQuestions(): [
    PendingElicitationQuestion
] {
    return [
        {
            header: "Plan",
            options: [
                {
                    description: "Exit plan mode and start implementation.",
                    label: "Approve",
                    value: EXIT_PLAN_MODE_APPROVAL_APPROVE,
                },
            ],
            question: EXIT_PLAN_MODE_APPROVAL_QUESTION,
        },
    ];
}
function askUserQuestionInputToElicitationQuestions(input: unknown): PendingElicitationQuestion[] {
    type ElicitationOption = PendingElicitationQuestion["options"][number];
    const questions = asRecord(input).questions;
    if (!Array.isArray(questions)) {
        return [];
    }
    return questions
        .map((question) => {
        const record = asRecord(question);
        const questionText = stringValue(record.question);
        const header = stringValue(record.header) ?? questionText;
        const rawOptions = Array.isArray(record.options) ? record.options : [];
        const options: ElicitationOption[] = rawOptions
            .map((option) => {
            const optionRecord = asRecord(option);
            const label = stringValue(optionRecord.label);
            if (!label) {
                return null;
            }
            const description = stringValue(optionRecord.description);
            const parsedOption: ElicitationOption = { value: label, label, ...(description ? { description } : {}), };
            return parsedOption;
        })
            .filter((option): option is ElicitationOption => option !== null);
        if (!questionText || !header || options.length === 0) {
            return null;
        }
        const parsedQuestion: PendingElicitationQuestion = {
            question: questionText,
            header,
            options,
            ...(record.multiSelect === true ? { multiSelect: true } : {}),
        };
        return parsedQuestion;
    })
        .filter((question): question is PendingElicitationQuestion => question !== null);
}
function permissionPayloadToStreamEvent(taskId: string, traceId: TraceId, inputId: InputId | undefined, payload: Record<string, unknown>): LCodeStreamEvent {
    return {
        type: "permission_request",
        taskId,
        traceId,
        ...(inputId ? { inputId } : {}),
        requestId: stringValue(payload.requestId) ?? stringValue(payload.toolCallId) ?? "unknown",
        description: stringValue(payload.reason) ?? stringValue(payload.toolName) ?? "Permission required",
        kind: stringValue(payload.toolName) ?? "tool",
        title: stringValue(payload.toolName),
        options: permissionOptionsFromPayload(payload),
        raw: payload,
    };
}
function permissionOptionsFromPayload(payload: Record<string, unknown>): LCodePermissionOption[] {
    return Array.isArray(payload.options) ? (payload.options as LCodePermissionOption[]) : [];
}
function permissionResolvedPayloadToStreamEvents(taskId: string, traceId: TraceId, inputId: InputId | undefined, payload: Record<string, unknown>, toolNameById?: Map<string, string>): LCodeStreamEvent[] {
    const toolCallId = stringValue(payload.toolCallId);
    const toolName = stringValue(payload.toolName) ?? (toolCallId ? toolNameById?.get(toolCallId) : undefined);
    const decision = stringValue(payload.decision);
    const requestId = stringValue(payload.requestId) ?? toolCallId ?? "unknown";
    if (isUserInputBackedPermissionToolName(toolName)) {
        return [
            {
                type: "elicitation_response",
                taskId,
                traceId,
                ...(inputId ? { inputId } : {}),
                requestId,
                action: decision === "deny" ? "decline" : "accept",
            },
        ];
    }
    const permissionResponse = {
        type: "permission_response",
        taskId,
        traceId,
        ...(inputId ? { inputId } : {}),
        requestId,
        optionId: decision ?? "allow",
        response: { decision: decision === "deny" ? "deny" : "allow", },
    } as Extract<LCodeStreamEvent, { type: "permission_response"; }>;
    if (decision !== "deny" || !toolCallId) {
        return [permissionResponse];
    }
    return [
        permissionResponse,
        {
            type: "tool_call_update",
            taskId,
            traceId,
            ...(inputId ? { inputId } : {}),
            toolId: toolCallId,
            parentToolUseId: parentToolUseIdFromToolPayload(payload),
            status: "failed",
            toolName,
            kind: toolName,
            title: toolName,
            error: stringValue(payload.reason) ?? "Permission denied",
            raw: payload,
        },
    ];
}
function mapSessionInfoLikePayload(taskId: string, traceId: TraceId, inputId: InputId | undefined, eventId: string | undefined, payload: Record<string, unknown>, backgroundTaskControlsByTaskKey?: Map<string, LCodeBackgroundTaskControlItem[]>, cacheKey = taskId): LCodeStreamEvent[] {
    const events: LCodeStreamEvent[] = [];
    const backgroundTaskControlCacheKey = cacheKey;
    const tokenUsageDelta = taskTokenUsageDeltaFromPayload(taskId, traceId, inputId, eventId, payload);
    if (tokenUsageDelta) {
        events.push(tokenUsageDelta);
    }
    const networkDebugStatus = lcodeTaskNetworkDebugStatusFromPayload({ taskId, traceId, ...(inputId ? { inputId } : {}), ...(eventId ? { eventId } : {}), payload, });
    if (networkDebugStatus) {
        events.push(networkDebugStatus);
    }
    const contextUsage = contextUsageFromPayload(payload);
    if (contextUsage) {
        events.push({
            type: "usage_update",
            taskId,
            traceId,
            ...(inputId ? { inputId } : {}),
            used: contextUsage.used,
            size: contextUsage.size,
            cost: contextUsage.cost ?? null,
            ...(contextUsage.cache ? { cache: contextUsage.cache } : {}),
            ...(contextUsage.breakdown ? { breakdown: contextUsage.breakdown } : {}),
        });
    }
    const title = stringValue(payload.title);
    if (title) {
        events.push({ type: "session_info_update", taskId, traceId, ...(inputId ? { inputId } : {}), title, });
    }
    const apiRetry = apiRetryFromSessionInfoPayload(payload);
    if (apiRetry !== undefined) {
        events.push({ type: "session_info_update", taskId, traceId, ...(inputId ? { inputId } : {}), apiRetry, });
    }
    if ("target" in payload && ("action" in payload || "source" in payload)) {
        events.push({
            type: "session_info_update",
            taskId,
            traceId,
            ...(inputId ? { inputId } : {}),
            target: {
                action: stringValue(payload.action) === "cleared" ? "cleared" : "set",
                source: stringValue(payload.source) === "tool" ? "tool" : "runtime",
                target: payload.target ? fromLCodeGoal(payload.target as never) : null,
                previousTarget: payload.previousTarget
                    ? fromLCodeGoal(payload.previousTarget as never)
                    : undefined,
            },
        });
    }
    const projection = asRecord(payload.projection);
    if (Array.isArray(projection.backgroundJobs)) {
        const jobs = parseLCodeBackgroundTaskControlItems(projection.backgroundJobs);
        setTaskBackgroundTaskControlCache(backgroundTaskControlsByTaskKey, backgroundTaskControlCacheKey, jobs);
        events.push({
            type: "background_bash_jobs_update",
            taskId,
            traceId,
            ...(inputId ? { inputId } : {}),
            jobs,
        });
    }
    const backgroundJobUpdate = updateTaskBackgroundTaskControlCacheFromPayload(backgroundTaskControlsByTaskKey, backgroundTaskControlCacheKey, payload);
    if (backgroundJobUpdate) {
        events.push({
            type: "background_bash_jobs_update",
            taskId,
            traceId,
            ...(inputId ? { inputId } : {}),
            jobs: backgroundJobUpdate,
        });
    }
    return events;
}
function taskTokenUsageDeltaFromPayload(taskId: string, traceId: TraceId, inputId: InputId | undefined, eventId: string | undefined, payload: Record<string, unknown>): Extract<LCodeStreamEvent, { type: "task_token_usage_delta"; }> | null {
    if (!isModelCompleteUsagePayload(payload)) {
        return null;
    }
    const usage = usageFromPayload(payload.usage);
    if (!usage || usage.totalTokens <= 0) {
        return null;
    }
    const querySource = stringValue(payload.querySource);
    const queryId = stringValue(payload.queryId);
    const eventKey = eventId ??
        `${traceId}:${inputId ?? "no-input"}:${queryId ?? "no-query"}:${querySource ?? "unknown"}:${usage.inputTokens}:` +
            `${usage.outputTokens}:${usage.totalTokens}`;
    return {
        type: "task_token_usage_delta",
        taskId,
        traceId,
        ...(inputId ? { inputId } : {}),
        ...(queryId ? { queryId } : {}),
        eventKey,
        ...(eventId ? { eventId } : {}),
        ...(querySource ? { querySource } : {}),
        usage,
    };
}
function isModelCompleteUsagePayload(payload: Record<string, unknown>): boolean {
    if (!("usage" in payload)) {
        return false;
    }
    return (stringValue(payload.stopReason) !== undefined ||
        "contextWindow" in payload ||
        stringValue(payload.querySource) !== undefined);
}
function apiRetryFromSessionInfoPayload(payload: Record<string, unknown>): LCodeApiRetryStatus | null | undefined {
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
function recordAgentModelNetworkTelemetry(event: LCodeSessionEvent): void {
    const observation = agentModelNetworkObservationFromEvent(event);
    if (!observation) {
        return;
    }
    try {
        emitNetworkTelemetryObservation(observation);
    }
    catch (error) {
        logger.warn(undefined, "\u4E0A\u62A5 agent \u6A21\u578B\u7F51\u7EDC\u9065\u6D4B\u5931\u8D25", error);
    }
}
function agentModelNetworkObservationFromEvent(event: LCodeSessionEvent): NetworkObservation | null {
    const payload = asRecord(event.payload);
    const type = stringValue(payload.type);
    if (type !== "model_request_completed" && type !== "model_request_failed") {
        return null;
    }
    if (type === "model_request_failed" && booleanValue(payload.retryable) === true) {
        return null;
    }
    const durationMs = Math.max(0, Math.round(numberValue(payload.durationMs) ?? 0));
    const statusCode = nonNegativeIntegerValue(payload.statusCode);
    const ok = type === "model_request_completed";
    return {
        transport: "http",
        interface: buildAgentModelNetworkInterface(payload),
        durationMs,
        ok,
        ...(statusCode !== undefined ? { statusCode } : {}),
        ...(ok ? {} : { errorKind: classifyAgentModelNetworkError(payload, statusCode) }),
        attempt: positiveIntegerValue(payload.attempt) ?? 1,
    };
}
function buildAgentModelNetworkInterface(payload: Record<string, unknown>): string {
    const providerKind = safeNetworkDimension(stringValue(payload.providerKind)) ?? "unknown";
    const transport = safeNetworkDimension(stringValue(payload.transport)) ?? "unknown";
    const base = normalizeAgentModelBaseUrl(stringValue(payload.baseURL));
    return `lcode_agent.model.${providerKind}.${transport}.${base}`;
}
function normalizeAgentModelBaseUrl(value: string | undefined): string {
    if (!value) {
        return "unknown";
    }
    try {
        const parsed = new URL(value);
        const pathname = parsed.pathname.replace(/\/+$/u, "") || "/";
        const safePath = pathname.length > 80 ? `${pathname.slice(0, 80)}...` : pathname;
        return `${parsed.host}${safePath}`;
    }
    catch {
        return safeNetworkDimension(value, 120) ?? "unknown";
    }
}
function safeNetworkDimension(value: string | undefined, maxLength = 48): string | undefined {
    const trimmed = value?.trim();
    if (!trimmed) {
        return undefined;
    }
    const safe = trimmed.replace(/[?#[\]{}|\\^`"'<>\s]+/gu, "_");
    return safe.length > maxLength ? `${safe.slice(0, maxLength)}...` : safe;
}
function classifyAgentModelNetworkError(payload: Record<string, unknown>, statusCode: number | undefined): string {
    const reason = stringValue(payload.reason);
    switch (reason) {
        case "timeout":
        case "stream_idle_timeout":
            return "timeout";
        case "network_error":
        case "stale_connection":
            return "connection_reset";
        case "proxy_error":
            return "proxy_error";
        case "tls_error":
            return "tls_error";
        default:
            if (statusCode !== undefined && statusCode >= 500) {
                return "server_error";
            }
            if (statusCode !== undefined && statusCode >= 400) {
                return "client_error";
            }
            return "other";
    }
}
type ContextUsageUpdate = Pick<Extract<LCodeStreamEvent, { type: "usage_update"; }>, "used" | "size" | "cost" | "cache" | "breakdown">;
function contextUsageFromProjection(projection: LCodeSessionStateSnapshot["projection"]): ContextUsageUpdate | null {
    if (projection.contextWindow <= 0 || projection.contextUsed <= 0) {
        return null;
    }
    return { used: projection.contextUsed, size: projection.contextWindow, cost: null, };
}
function contextUsageFromRuntime(runtimeUsage: LCodeSessionStateSnapshot["runtime"]["contextUsage"] | undefined): ContextUsageUpdate | null {
    if (!runtimeUsage || runtimeUsage.size <= 0 || runtimeUsage.used <= 0) {
        return null;
    }
    return {
        used: runtimeUsage.used,
        size: runtimeUsage.size,
        cost: runtimeUsage.cost ?? null,
        ...(runtimeUsage.cache ? { cache: runtimeUsage.cache } : {}),
        ...(runtimeUsage.breakdown ? { breakdown: runtimeUsage.breakdown } : {}),
    };
}
function contextUsageFromPayload(payload: Record<string, unknown>): ContextUsageUpdate | null {
    const projection = asRecord(payload.projection);
    const usage = asRecord(payload.usage);
    const size = numberValue(payload.contextWindow ?? projection.contextWindow);
    const explicitUsed = numberValue(payload.contextUsed ?? projection.contextUsed);
    const useModelUsageForContext = shouldUseModelUsageForContext(payload);
    const modelUsageUsed = useModelUsageForContext ? contextUsageTokensFromPayload(usage) : undefined;
    const used = modelUsageUsed ??
        explicitUsed;
    if (size === undefined || size <= 0) {
        return null;
    }
    if (used === undefined || used <= 0) {
        return null;
    }
    return {
        used,
        size,
        cost: null,
        ...(useModelUsageForContext ? optionalContextCacheUsageFromPayload(payload, usage) : {}),
        ...(useModelUsageForContext ? optionalContextUsageBreakdownFromPayload(payload) : {}),
    };
}
function optionalContextUsageBreakdownFromPayload(payload: Record<string, unknown>): Pick<ContextUsageUpdate, "breakdown"> {
    const parsed = lcodeContextUsageBreakdownSchema.safeParse(payload.contextUsageBreakdown);
    return parsed.success && parsed.data.length > 0 ? { breakdown: parsed.data } : {};
}
function contextUsageTokensFromPayload(usage: Record<string, unknown>): number | undefined {
    const inputTokens = positiveIntegerValue(usage.inputTokens ?? usage.input);
    if (inputTokens !== undefined) {
        return inputTokens + (nonNegativeIntegerValue(usage.outputTokens ?? usage.output) ?? 0);
    }
    const totalTokens = positiveIntegerValue(usage.totalTokens ?? usage.total);
    if (totalTokens !== undefined) {
        return totalTokens;
    }
    const cacheTokens = (nonNegativeIntegerValue(usage.cachedReadTokens ?? usage.cacheReadTokens) ?? 0) +
        (nonNegativeIntegerValue(usage.cachedWriteTokens ?? usage.cacheWriteTokens) ?? 0);
    return cacheTokens > 0
        ? cacheTokens + (nonNegativeIntegerValue(usage.outputTokens ?? usage.output) ?? 0)
        : undefined;
}
function optionalContextCacheUsageFromPayload(payload: Record<string, unknown>, usage: Record<string, unknown>): Pick<ContextUsageUpdate, "cache"> {
    const cache = contextCacheUsageFromPayload(payload, usage);
    return cache ? { cache } : {};
}
function shouldUseModelUsageForContext(payload: Record<string, unknown>): boolean {
    const querySource = stringValue(payload.querySource);
    return querySource === undefined || querySource === "main_turn";
}
function contextCacheUsageFromPayload(payload: Record<string, unknown>, usage: Record<string, unknown>): ContextUsageUpdate["cache"] {
    const aggregate = asRecord(payload.cacheHit);
    if (Object.keys(aggregate).length > 0) {
        const inputTokens = nonNegativeIntegerValue(aggregate.inputTokens) ?? 0;
        const cacheReadTokens = nonNegativeIntegerValue(aggregate.cacheReadTokens) ?? 0;
        const cacheWriteTokens = nonNegativeIntegerValue(aggregate.cacheWriteTokens) ?? 0;
        const latestHitRate = numberValue(aggregate.latestHitRate);
        const hitRate = numberValue(aggregate.hitRate);
        const hitRateRequestCount = nonNegativeIntegerValue(aggregate.hitRateRequestCount);
        const totalInputTokens = nonNegativeIntegerValue(aggregate.totalInputTokens);
        const totalCacheReadTokens = nonNegativeIntegerValue(aggregate.totalCacheReadTokens);
        const totalCacheWriteTokens = nonNegativeIntegerValue(aggregate.totalCacheWriteTokens);
        return {
            inputTokens,
            cacheReadTokens,
            cacheWriteTokens,
            ...(latestHitRate !== undefined ? { latestHitRate: Math.max(0, latestHitRate) } : {}),
            ...(hitRateRequestCount !== undefined ? { hitRateRequestCount } : {}),
            ...(totalInputTokens !== undefined ? { totalInputTokens } : {}),
            ...(totalCacheReadTokens !== undefined ? { totalCacheReadTokens } : {}),
            ...(totalCacheWriteTokens !== undefined ? { totalCacheWriteTokens } : {}),
            hitRate: hitRate !== undefined ? Math.max(0, hitRate) : null,
        };
    }
    const hasCacheRead = "cachedReadTokens" in usage || "cacheReadTokens" in usage;
    const hasCacheWrite = "cachedWriteTokens" in usage || "cacheWriteTokens" in usage;
    const hasHitRate = "cacheHitRate" in usage || "hitRate" in usage;
    if (!hasCacheRead && !hasCacheWrite && !hasHitRate) {
        return undefined;
    }
    const inputTokens = nonNegativeIntegerValue(usage.inputTokens ?? usage.input) ?? 0;
    const cacheReadTokens = nonNegativeIntegerValue(usage.cachedReadTokens ?? usage.cacheReadTokens) ?? 0;
    const cacheWriteTokens = nonNegativeIntegerValue(usage.cachedWriteTokens ?? usage.cacheWriteTokens) ?? 0;
    const explicitHitRate = numberValue(usage.cacheHitRate ?? usage.hitRate);
    return {
        inputTokens,
        cacheReadTokens,
        cacheWriteTokens,
        latestHitRate: explicitHitRate !== undefined
            ? Math.max(0, explicitHitRate)
            : inputTokens > 0
                ? cacheReadTokens / inputTokens
                : null,
        hitRate: explicitHitRate !== undefined
            ? Math.max(0, explicitHitRate)
            : inputTokens > 0
                ? cacheReadTokens / inputTokens
                : null,
    };
}
function usageFromPayload(value: unknown): LCodeUsage | undefined {
    const usage = asRecord(value);
    if (Object.keys(usage).length === 0) {
        return undefined;
    }
    const inputTokens = numberValue(usage.inputTokens ?? usage.input) ?? 0;
    const outputTokens = numberValue(usage.outputTokens ?? usage.output) ?? 0;
    const reasoningTokens = numberValue(usage.reasoningTokens ?? usage.reasoning);
    const cachedInputTokens = numberValue(usage.cachedReadTokens ?? usage.cacheReadTokens);
    const cachedWriteInputTokens = numberValue(usage.cachedWriteTokens ?? usage.cacheWriteTokens);
    const inputSideTokens = inputTokens > 0 ? inputTokens : (cachedInputTokens ?? 0) + (cachedWriteInputTokens ?? 0);
    const totalTokens = numberValue(usage.totalTokens ?? usage.total) ?? inputSideTokens + outputTokens;
    return { inputTokens, outputTokens, totalTokens, reasoningTokens, cachedInputTokens, cachedWriteInputTokens, };
}
function asRecord(value: unknown): Record<string, unknown> {
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}
function stringValue(value: unknown): string | undefined {
    return typeof value === "string" && value.length > 0 ? value : undefined;
}
function isAskUserQuestionToolName(value: string | undefined): boolean {
    return value === ASK_USER_QUESTION_TOOL_NAME;
}
function isExitPlanModeToolName(value: string | undefined): boolean {
    return value === EXIT_PLAN_MODE_TOOL_NAME;
}
function isUserInputBackedPermissionToolName(value: string | undefined): boolean {
    return isAskUserQuestionToolName(value) || isExitPlanModeToolName(value);
}
function numberValue(value: unknown): number | undefined {
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
function nonNegativeIntegerValue(value: unknown): number | undefined {
    return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
}
function positiveIntegerValue(value: unknown): number | undefined {
    return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined;
}
function booleanValue(value: unknown): boolean | undefined {
    return typeof value === "boolean" ? value : undefined;
}
function timelineStatusValue(value: unknown): LCodeTimelineStatus | undefined {
    return value === "started" ||
        value === "retrying" ||
        value === "skipped" ||
        value === "completed" ||
        value === "failed" ||
        value === "interrupted"
        ? value
        : undefined;
}
function timelineTriggerValue(value: unknown): LCodeTimelineTrigger | undefined {
    return value === "manual" ||
        value === "auto" ||
        value === "reactive" ||
        value === "partial" ||
        value === "session_memory"
        ? value
        : undefined;
}
function stringArray(value: unknown): string[] {
    return Array.isArray(value)
        ? value.filter((item): item is string => typeof item === "string")
        : [];
}
function turnSteerSourceValue(value: unknown): LCodeTurnSteerSource | undefined {
    return value === "plan_approval_feedback" || value === "workflow_refine_feedback"
        ? value
        : undefined;
}
function turnSteerCommandKindValue(value: unknown): LCodeTurnSteerCommandKind | undefined {
    return value === "sendGoalCommand" || value === "sendText" || value === "compact"
        ? value
        : undefined;
}
