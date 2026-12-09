import { observeSessionDebug } from "./session-debug.js";
import type { LCodeAgentMcpServer } from "@lcode/shared";
import { TASK_LIST_SESSION_TYPES, isTaskListSessionType } from "../lcode-protocol-v4/task-list-session-membership.js";
import { resolveEffectiveBashShellSelection } from "@lcode/adapters/exec";
import { inputIntentMetadata } from "../lcode-protocol-v4/commands/input-intent.js";
import { createModelExecutionContext } from "./model-execution.js";
import type { SendInputOptions } from "../app/types.js";
import { repairPersistedRemoteSessionPaths, type TurnAttachment } from "@lcode/core";
import { CoreErrorType, SESSION_ENTRY_TARGET_COMPLETION_VERIFICATION, createMessageId, createPartId, createSessionId, createCoreError, parseRewindTriggeredPayload, RewindScope, RewindStrategy, type EventId, type ExecutionShellSelection, type MessageWithParts, type ModelSelection, type MessageId, type ModelId, type ModelProviderId, type QueryId, type SessionEvent, SessionEventType, type SessionId, type SessionInfo, type SessionTaskType, type CollaborationMode, type TargetCompletionVerificationPayload, type TraceId, type TurnBackgroundAttribution, type TurnId, type UsageStorePort, type WorkspaceId } from "@lcode/contracts";
import { DEFAULT_LCODE_MODEL_CONTEXT_BUDGET_STRATEGY, LCODE_SESSION_RUNTIME_PREFERENCES_REQUEST_TIMEOUT_MS, lcodeProtocolErrorCodes, lcodeProtocolMethods, lcodeWorkspaceRefSchema, lcodeSessionCancelBackgroundTaskParamsSchema, lcodeSessionCompactParamsSchema, lcodeSessionCloseParamsSchema, lcodeSessionCreateParamsSchema, lcodeSessionEventsParamsSchema, lcodeSessionForkParamsSchema, lcodeSessionGoalParamsSchema, lcodeSessionImportDeviceSyncParamsSchema, lcodeSessionListParamsSchema, lcodeSessionMessagesParamsSchema, lcodeSessionReadParamsSchema, lcodeSessionRuntimePreferencesResultSchema, lcodeSessionResumeParamsSchema, lcodeSessionSendParamsSchema, lcodeSessionSetModeParamsSchema, lcodeSessionSetModelParamsSchema, lcodeSessionSetThoughtLevelParamsSchema, lcodeSessionStopParamsSchema, lcodeSessionSubscribeParamsSchema, lcodeSessionSubagentsParamsSchema, lcodeTaskTokenUsageParamsSchema, lcodeUsageStatsParamsSchema, lcodeWorkspaceGenerateTextParamsSchema, getConversationMessageProjectionPolicy, parseRemoteWorkspaceIdentity, type LCodeSessionCreateParams, type WorktreeRepairContext, type LCodeDeliveryKind, type IntegratedTerminalShellSelection, type LCodeSessionRuntimePreferencesScope, type LCodeSessionRuntimePreferencesResult, type LCodeModelContextBudgetStrategy, type LCodeProtocolTrace, type LCodeSessionEvent, type LCodeSessionHistoryTarget, type LCodeSessionResumeParams, type LCodeSessionPersistence, type LCodeStateUpdatedNotification } from "@lcode/shared";
import { buildSessionSnapshot, buildWorkspaceRef, formatProtocolModelSelection, mapSessionEventForProtocol, mapSessionInfo, resolveSessionContextUsage, shouldExposeSessionEventToProtocol } from "./mapper.js";
import { buildDeviceSyncBundle } from "./device-sync-import.js";
import { optionalModelSelectionFromString } from "./model-mapper.js";
import { ProtocolRequestError, assertExpectedRevision, createProtocolRootTraceContext, parseParams, requireSession, type LCodeProtocolAgentServerContext, type LCodeProtocolSessionRecord, type LCodeProtocolToolInputTransmissionState } from "./server-types.js";
import { createWorkspaceLCodeApp, ensureSessionModelAvailable } from "./workspace-model-runtime.js";
import { buildAppUsageSnapshot, resolveTzOffsetMs } from "./usage-stats-builder.js";
import { createProtocolInteractionBroker } from "./interaction-broker.js";
import { createProtocolAutomationPort } from "./automation-port.js";
import { createProtocolOffPeakPort } from "./offpeak-port.js";
import { createProtocolBrowserControlBroker } from "./browser-control-broker.js";
import { mapComputerUseOperationEvent } from "./computer-use-operation-event.js";
import { protocolMcpServersToRuntimeMcpConfig } from "./protocol-mcp-config.js";
import { projectIdFromDirectory } from "../app/paths.js";
import { collectSubagentChildSessionIds, paginateEndedSubagents, projectSessionSubagents } from "./subagent-session-query.js";
import { runSessionModelConfigMutation } from "../lcode-protocol-v4/model-config-mutation.js";
import { runWithSessionResidencyFinalization } from "./session-residency.js";
import { prepareProtocolExecution, restoreProtocolExecution, WorktreePreparationError, WORKTREE_BINDING_ENTRY } from "./worktree-execution.js";
import { originWorkspaceRef } from "./workspace.js";
import { createProtocolCheckoutExecutionPort } from "./checkout-execution-port.js";
const PLAN_MODE_GOAL_CONTINUATION_SKIPPED_MESSAGE = "Plan mode \u4E0B\u5DF2\u8BB0\u5F55 goal\uFF0C\u4F46\u4E0D\u4F1A\u81EA\u52A8\u7EE7\u7EED\u3002";
const SLOW_SNAPSHOT_LOG_THRESHOLD_MS = 1000;
type ProtocolGoalTarget = NonNullable<Awaited<ReturnType<NonNullable<LCodeProtocolSessionRecord["app"]["readTarget"]>>>>;
type LCodeSessionRecordParams = (LCodeSessionCreateParams | (LCodeSessionResumeParams & {
    mode?: LCodeSessionCreateParams["mode"];
    model?: LCodeSessionCreateParams["model"];
    parentSessionId?: LCodeSessionCreateParams["parentSessionId"];
    thoughtLevel?: LCodeSessionCreateParams["thoughtLevel"];
    titleGenerationEnabled?: LCodeSessionCreateParams["titleGenerationEnabled"];
})) & { taskType?: SessionTaskType; worktreeRepair?: WorktreeRepairContext; };
interface SessionStartupPreferences {
    memoryEnabled: boolean;
    modelContextBudgetStrategy: LCodeModelContextBudgetStrategy;
    nativeSearchEnhancementsEnabled: boolean;
    sessionRecallEnabled: boolean;
    resolveInitialBashShellSelection: () => Promise<ExecutionShellSelection | undefined>;
}
type SessionStartupPreferencesSource = { kind: "host"; } | { kind: "inherit"; parent: LCodeProtocolSessionRecord; };
function resolveSupportedAppThoughtLevel(app: Pick<LCodeProtocolSessionRecord["app"], "listThoughtLevels">, thoughtLevel: string | undefined): string | undefined {
    const normalizedThoughtLevel = thoughtLevel?.trim();
    if (!normalizedThoughtLevel) {
        return undefined;
    }
    const supportedLevels = app.listThoughtLevels();
    return supportedLevels.includes(normalizedThoughtLevel) ? normalizedThoughtLevel : undefined;
}
const DEFAULT_PROTOCOL_EVENT_SEQUENCE_KEY = "__default__";
const PROTOCOL_TOOL_INPUT_DELTA_BATCH_MAX_CHARS = 4 * 1024;
const PROTOCOL_TOOL_INPUT_DELTA_BATCH_MAX_INTERVAL_MS = 750;
const PROTOCOL_TEXT_STREAMING_DELTA_BATCH_MAX_CHARS = 2 * 1024;
const PROTOCOL_TEXT_STREAMING_DELTA_BATCH_MAX_INTERVAL_MS = 250;
type ProtocolStreamingDeltaKind = "reasoning_delta" | "text_delta" | "tool_input_delta";
interface ProtocolStreamingDeltaBatchInfo {
    batchKey: string;
    delta: string;
    kind: ProtocolStreamingDeltaKind;
    maxChars: number;
    shouldFlushFirstDelta: boolean;
    timestampMs: number;
}
interface ProtocolStreamingDeltaBatch {
    batchKey: string;
    delta: string;
    event: SessionEvent;
    kind: ProtocolStreamingDeltaKind;
    maxChars: number;
    startedAtMs: number;
    updatedAtMs: number;
}
interface LiveProtocolStreamingDeltaBatch {
    batch?: ProtocolStreamingDeltaBatch;
    flushedFirstDeltaBatchKeys: Set<string>;
    lastFlushAtByBatchKey: Map<string, number>;
}
const liveProtocolStreamingDeltaBatches = new WeakMap<LCodeProtocolSessionRecord, Map<string, LiveProtocolStreamingDeltaBatch>>();
function protocolEventSequenceKey(deliveryKind?: LCodeDeliveryKind): string {
    return deliveryKind ?? DEFAULT_PROTOCOL_EVENT_SEQUENCE_KEY;
}
function getProtocolEventSequenceState(record: LCodeProtocolSessionRecord, deliveryKind?: LCodeDeliveryKind) {
    const key = protocolEventSequenceKey(deliveryKind);
    const existing = record.protocolEventSequences.get(key);
    if (existing) {
        return existing;
    }
    const created = { lastSeq: 0, seqBySourceEventKey: new Map<string, number>(), };
    record.protocolEventSequences.set(key, created);
    return created;
}
function getProtocolToolInputTransmissionState(record: LCodeProtocolSessionRecord, deliveryKind?: LCodeDeliveryKind): LCodeProtocolToolInputTransmissionState {
    const key = protocolEventSequenceKey(deliveryKind);
    const existing = record.protocolToolInputTransmissions.get(key);
    if (existing) {
        return existing;
    }
    const created: LCodeProtocolToolInputTransmissionState = { streamedToolCallIdsWithInput: new Set(), };
    record.protocolToolInputTransmissions.set(key, created);
    return created;
}
function protocolSourceEventKey(event: SessionEvent): string {
    return event.sequenceNumber > 0 ? `seq:${event.sequenceNumber}` : `event:${String(event.id)}`;
}
function assignProtocolEventSeq(record: LCodeProtocolSessionRecord, event: SessionEvent, deliveryKind?: LCodeDeliveryKind): number {
    const state = getProtocolEventSequenceState(record, deliveryKind);
    const sourceEventKey = protocolSourceEventKey(event);
    const existing = state.seqBySourceEventKey.get(sourceEventKey);
    if (existing !== undefined) {
        return existing;
    }
    const nextSeq = state.lastSeq + 1;
    state.lastSeq = nextSeq;
    state.seqBySourceEventKey.set(sourceEventKey, nextSeq);
    return nextSeq;
}
function asRecord(value: unknown): Record<string, unknown> {
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}
function stringValue(value: unknown): string | undefined {
    return typeof value === "string" ? value : undefined;
}
function numberValue(value: unknown): number | undefined {
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
function getLiveProtocolStreamingDeltaBatchState(record: LCodeProtocolSessionRecord, deliveryKind?: LCodeDeliveryKind): LiveProtocolStreamingDeltaBatch {
    let byDeliveryKind = liveProtocolStreamingDeltaBatches.get(record);
    if (!byDeliveryKind) {
        byDeliveryKind = new Map();
        liveProtocolStreamingDeltaBatches.set(record, byDeliveryKind);
    }
    const key = protocolEventSequenceKey(deliveryKind);
    const existing = byDeliveryKind.get(key);
    if (existing) {
        return existing;
    }
    const created: LiveProtocolStreamingDeltaBatch = { flushedFirstDeltaBatchKeys: new Set(), lastFlushAtByBatchKey: new Map(), };
    byDeliveryKind.set(key, created);
    return created;
}
function buildProtocolStreamingDeltaBatchKey(params: {
    assistantMessageId?: string;
    inputId?: string;
    kind: ProtocolStreamingDeltaKind;
    partId?: string;
    parentToolUseId?: string;
    toolCallId?: string;
}): string {
    return [
        params.kind,
        params.assistantMessageId ?? "",
        params.inputId ?? "",
        params.partId ?? "",
        params.parentToolUseId ?? "",
        params.toolCallId ?? "",
    ].join(":");
}
function readProtocolStreamingParentToolUseId(payload: Record<string, unknown>): string | undefined {
    const direct = stringValue(payload.parentToolUseId) ?? stringValue(payload.parentToolCallId);
    if (direct) {
        return direct;
    }
    const meta = asRecord(payload._meta);
    const lcode = asRecord(meta.lcode);
    return (stringValue(meta.parentToolUseId) ??
        stringValue(meta.parentToolCallId) ??
        stringValue(lcode.parentToolUseId) ??
        stringValue(lcode.parentToolCallId));
}
function timestampMsForProtocolEvent(event: SessionEvent): number {
    const timestampMs = event.timestamp.getTime();
    return Number.isFinite(timestampMs) ? timestampMs : 0;
}
function readStreamingDeltaBatchableEvent(event: SessionEvent): ProtocolStreamingDeltaBatchInfo | null {
    if (event.type !== SessionEventType.ModelStreaming) {
        return null;
    }
    const payload = asRecord(event.payload);
    const kind = stringValue(payload.kind) as ProtocolStreamingDeltaKind | undefined;
    if (kind !== "tool_input_delta" && kind !== "text_delta" && kind !== "reasoning_delta") {
        return null;
    }
    const delta = stringValue(payload.delta);
    if (!delta) {
        return null;
    }
    const assistantMessageId = stringValue(payload.assistantMessageId);
    const inputId = stringValue(payload.inputId);
    const partId = stringValue(payload.partId);
    const parentToolUseId = readProtocolStreamingParentToolUseId(payload);
    const toolCallId = stringValue(payload.toolCallId);
    if (kind === "tool_input_delta" && !toolCallId) {
        return null;
    }
    return {
        batchKey: buildProtocolStreamingDeltaBatchKey({ assistantMessageId, inputId, kind, partId, parentToolUseId, toolCallId, }),
        delta,
        kind,
        maxChars: kind === "tool_input_delta"
            ? PROTOCOL_TOOL_INPUT_DELTA_BATCH_MAX_CHARS
            : PROTOCOL_TEXT_STREAMING_DELTA_BATCH_MAX_CHARS,
        shouldFlushFirstDelta: kind === "text_delta" || kind === "reasoning_delta" || kind === "tool_input_delta",
        timestampMs: timestampMsForProtocolEvent(event),
    };
}
function mergeProtocolStreamingDeltaBatch(batch: ProtocolStreamingDeltaBatch | undefined, event: SessionEvent, deltaInfo: ProtocolStreamingDeltaBatchInfo): ProtocolStreamingDeltaBatch {
    if (!batch || batch.batchKey !== deltaInfo.batchKey) {
        return {
            batchKey: deltaInfo.batchKey,
            delta: deltaInfo.delta,
            event,
            kind: deltaInfo.kind,
            maxChars: deltaInfo.maxChars,
            startedAtMs: deltaInfo.timestampMs,
            updatedAtMs: deltaInfo.timestampMs,
        };
    }
    return {
        batchKey: deltaInfo.batchKey,
        delta: `${batch.delta}${deltaInfo.delta}`,
        event,
        kind: deltaInfo.kind,
        maxChars: deltaInfo.maxChars,
        startedAtMs: batch.startedAtMs,
        updatedAtMs: deltaInfo.timestampMs,
    };
}
function materializeProtocolStreamingDeltaBatch(batch: ProtocolStreamingDeltaBatch): SessionEvent {
    const payload = asRecord(batch.event.payload);
    return { ...batch.event, payload: { ...payload, delta: batch.delta, }, };
}
function rememberProtocolStreamingDeltaBatchFlush(lastFlushAtByBatchKey: Map<string, number>, batch: ProtocolStreamingDeltaBatch): void {
    lastFlushAtByBatchKey.set(batch.batchKey, batch.updatedAtMs);
}
function shouldFlushProtocolStreamingDeltaBatchForInterval(batch: ProtocolStreamingDeltaBatch, lastFlushAtByBatchKey: Map<string, number>): boolean {
    const lastFlushAt = lastFlushAtByBatchKey.get(batch.batchKey);
    if (lastFlushAt === undefined) {
        return false;
    }
    const maxIntervalMs = batch.kind === "tool_input_delta"
        ? PROTOCOL_TOOL_INPUT_DELTA_BATCH_MAX_INTERVAL_MS
        : PROTOCOL_TEXT_STREAMING_DELTA_BATCH_MAX_INTERVAL_MS;
    return batch.updatedAtMs - lastFlushAt >= maxIntervalMs;
}
function markStreamedToolInputIfPresent(mappedEvent: LCodeSessionEvent, toolInputTransmissions: LCodeProtocolToolInputTransmissionState): void {
    if (mappedEvent.type !== "model.streaming") {
        return;
    }
    const payload = asRecord(mappedEvent.payload);
    if (payload.kind !== "tool_call" || !("input" in payload)) {
        return;
    }
    const toolCallId = stringValue(payload.toolCallId);
    if (!toolCallId) {
        return;
    }
    toolInputTransmissions.streamedToolCallIdsWithInput.add(toolCallId);
}
function omitDuplicateScheduledToolInput(event: SessionEvent, mappedEvent: LCodeSessionEvent, toolInputTransmissions: LCodeProtocolToolInputTransmissionState): LCodeSessionEvent {
    markStreamedToolInputIfPresent(mappedEvent, toolInputTransmissions);
    if (event.type !== SessionEventType.ToolCallScheduled || mappedEvent.type !== "tool.updated") {
        return mappedEvent;
    }
    const payload = asRecord(mappedEvent.payload);
    if (payload.kind !== "scheduled" || !("input" in payload)) {
        return mappedEvent;
    }
    const toolCallId = stringValue(payload.toolCallId);
    if (!toolCallId || !toolInputTransmissions.streamedToolCallIdsWithInput.has(toolCallId)) {
        return mappedEvent;
    }
    const nextPayload: Record<string, unknown> = { ...payload };
    const input = nextPayload.input;
    delete nextPayload.input;
    nextPayload.inputByteLength = measureJsonBytes(input);
    nextPayload.inputOmitted = true;
    nextPayload.inputRef = "model_stream";
    return { ...mappedEvent, payload: nextPayload, };
}
function mapProtocolPromptAttachments(attachments: unknown[] | undefined): TurnAttachment[] | undefined {
    const mapped = (attachments ?? [])
        .map(mapProtocolPromptAttachment)
        .filter((attachment): attachment is TurnAttachment => attachment !== undefined);
    return mapped.length > 0 ? mapped : undefined;
}
function mapProtocolPromptAttachment(attachment: unknown): TurnAttachment | undefined {
    const record = asRecord(attachment);
    const kind = stringValue(record.kind);
    const filename = stringValue(record.filename) ?? "attachment";
    const localPath = stringValue(record.localPath);
    const mimeType = stringValue(record.mimeType);
    const isPdf = kind === "pdf" || mimeType?.split(";", 1)[0]?.trim().toLowerCase() === "application/pdf";
    const displayMeta = { filename, ...(mimeType ? { mimeType } : {}), ...(typeof record.sizeBytes === "number" ? { sizeBytes: record.sizeBytes } : {}), };
    if (isPdf) {
        if (localPath) {
            return { path: localPath, type: "pdf", ...displayMeta };
        }
        const dataBase64 = stringValue(record.dataBase64);
        return dataBase64
            ? {
                content: `data:application/pdf;base64,${dataBase64}`,
                path: filename,
                type: "pdf",
                ...displayMeta,
            }
            : undefined;
    }
    if (kind === "image") {
        if (localPath) {
            return { path: localPath, type: "image", ...displayMeta };
        }
        const dataBase64 = stringValue(record.dataBase64);
        const mimeType = stringValue(record.mimeType) ?? "image/*";
        return dataBase64
            ? {
                content: `data:${mimeType};base64,${dataBase64}`,
                path: filename,
                type: "image",
                ...displayMeta,
            }
            : undefined;
    }
    if (kind === "video") {
        if (localPath) {
            return { path: localPath, type: "video", ...displayMeta };
        }
        const dataBase64 = stringValue(record.dataBase64);
        const mimeType = stringValue(record.mimeType) ?? "video/mp4";
        return dataBase64
            ? {
                content: `data:${mimeType};base64,${dataBase64}`,
                path: filename,
                type: "video",
                ...displayMeta,
            }
            : undefined;
    }
    if (kind === "file" || kind === "audio") {
        if (localPath) {
            return {
                path: localPath,
                ...(kind === "file" && stringValue(record.sourceKind) === "clipboard-text"
                    ? { sourceKind: "clipboard-text" as const }
                    : {}),
                type: "file",
                ...displayMeta,
            };
        }
        const textContent = stringValue(record.textContent);
        if (textContent !== undefined) {
            return { content: textContent, path: filename, type: "file", ...displayMeta, };
        }
        const decoded = decodeTextProtocolAttachment(record);
        return decoded !== undefined
            ? { content: decoded, path: filename, type: "file", ...displayMeta }
            : undefined;
    }
    return undefined;
}
function decodeTextProtocolAttachment(record: Record<string, unknown>): string | undefined {
    const dataBase64 = stringValue(record.dataBase64);
    if (!dataBase64)
        return undefined;
    const sizeBytes = numberValue(record.sizeBytes);
    if (sizeBytes !== undefined && sizeBytes > 64 * 1024)
        return undefined;
    try {
        return Buffer.from(dataBase64, "base64").toString("utf8");
    }
    catch {
        return undefined;
    }
}
function shouldHideProtocolSessionEvent(record: LCodeProtocolSessionRecord, event: SessionEvent): boolean {
    const payload = asRecord(event.payload);
    const querySource = stringValue(payload.querySource);
    if (event.type === "model_request" && querySource === "session_title") {
        return true;
    }
    if (event.type === "model_network_status" && querySource === "session_title") {
        return true;
    }
    if (event.type === "model_complete" && querySource === "session_title") {
        return true;
    }
    return false;
}
function mapProtocolSessionEvent(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, event: SessionEvent, deliveryKind?: LCodeDeliveryKind, options: { toolInputTransmissions?: LCodeProtocolToolInputTransmissionState; } = {}): LCodeSessionEvent | null {
    if (shouldHideProtocolSessionEvent(record, event)) {
        return null;
    }
    if (!shouldExposeSessionEventToProtocol(event)) {
        const payload = asRecord(event.payload);
        context.logger?.debug("LCode Protocol session event filtered", {
            event: "lcode_protocol.session_event.filtered",
            eventId: String(event.id),
            module: "bootstrap.lcode_protocol",
            payloadKind: stringValue(payload.kind),
            sessionEventSequenceNumber: event.sequenceNumber,
            sessionEventType: event.type,
            sessionId: String(event.sessionId),
            turnId: event.turnId ? String(event.turnId) : undefined,
        });
        return null;
    }
    const protocolSeq = assignProtocolEventSeq(record, event, deliveryKind);
    const mappedEvent = mapSessionEventForProtocol(event, deliveryKind, { seq: protocolSeq, });
    if (!mappedEvent) {
        return null;
    }
    return omitDuplicateScheduledToolInput(event, mappedEvent, options.toolInputTransmissions ?? getProtocolToolInputTransmissionState(record, deliveryKind));
}
async function readProtocolSessionEvents(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, deliveryKind?: LCodeDeliveryKind, options: { afterSeq?: number; limit?: number; } = {}): Promise<LCodeSessionEvent[]> {
    const events = await record.eventStore.getEvents(record.app.sessionId as SessionId);
    const visibleEvents: LCodeSessionEvent[] = [];
    const toolInputTransmissions: LCodeProtocolToolInputTransmissionState = { streamedToolCallIdsWithInput: new Set(), };
    let pendingStreamingDeltaBatch: ProtocolStreamingDeltaBatch | undefined;
    const flushedFirstDeltaBatchKeys = new Set<string>();
    const lastFlushAtByBatchKey = new Map<string, number>();
    const pushMappedEvent = (event: SessionEvent): void => {
        const mappedEvent = mapProtocolSessionEvent(context, record, event, deliveryKind, { toolInputTransmissions, });
        if (!mappedEvent)
            return;
        if (options.afterSeq !== undefined && mappedEvent.seq <= options.afterSeq)
            return;
        visibleEvents.push(mappedEvent);
    };
    const flushPendingStreamingDeltaBatch = (): void => {
        if (!pendingStreamingDeltaBatch) {
            return;
        }
        rememberProtocolStreamingDeltaBatchFlush(lastFlushAtByBatchKey, pendingStreamingDeltaBatch);
        pushMappedEvent(materializeProtocolStreamingDeltaBatch(pendingStreamingDeltaBatch));
        pendingStreamingDeltaBatch = undefined;
    };
    const resetPendingStreamingDeltaBatch = (): void => {
        flushPendingStreamingDeltaBatch();
        flushedFirstDeltaBatchKeys.clear();
        lastFlushAtByBatchKey.clear();
    };
    for (const event of events) {
        if (shouldHideProtocolSessionEvent(record, event) ||
            !shouldExposeSessionEventToProtocol(event)) {
            resetPendingStreamingDeltaBatch();
            pushMappedEvent(event);
            continue;
        }
        const deltaInfo = readStreamingDeltaBatchableEvent(event);
        if (deltaInfo) {
            if (pendingStreamingDeltaBatch &&
                pendingStreamingDeltaBatch.batchKey !== deltaInfo.batchKey) {
                flushPendingStreamingDeltaBatch();
            }
            pendingStreamingDeltaBatch = mergeProtocolStreamingDeltaBatch(pendingStreamingDeltaBatch, event, deltaInfo);
            if (deltaInfo.shouldFlushFirstDelta && !flushedFirstDeltaBatchKeys.has(deltaInfo.batchKey)) {
                flushPendingStreamingDeltaBatch();
                flushedFirstDeltaBatchKeys.add(deltaInfo.batchKey);
                continue;
            }
            if (pendingStreamingDeltaBatch.delta.length >= pendingStreamingDeltaBatch.maxChars ||
                shouldFlushProtocolStreamingDeltaBatchForInterval(pendingStreamingDeltaBatch, lastFlushAtByBatchKey)) {
                flushPendingStreamingDeltaBatch();
            }
            continue;
        }
        resetPendingStreamingDeltaBatch();
        pushMappedEvent(event);
    }
    flushPendingStreamingDeltaBatch();
    return options.limit ? visibleEvents.slice(-options.limit) : visibleEvents;
}
async function getProtocolEventSeq(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, deliveryKind?: LCodeDeliveryKind): Promise<number> {
    await readProtocolSessionEvents(context, record, deliveryKind);
    return getProtocolEventSequenceState(record, deliveryKind).lastSeq;
}
function logProtocolSessionEventSent(context: LCodeProtocolAgentServerContext, sourceEvent: SessionEvent, mappedEvent: LCodeSessionEvent): void {
    const payload = typeof mappedEvent.payload === "object" && mappedEvent.payload !== null
        ? (mappedEvent.payload as Record<string, unknown>)
        : {};
    const protocolMessage = { method: "session/event", params: mappedEvent, };
    context.logger?.debug("LCode Protocol session event sent", {
        deliveryKind: mappedEvent.deliveryKind,
        event: "lcode_protocol.session_event.sent",
        eventId: mappedEvent.eventId,
        method: "session/event",
        module: "bootstrap.lcode_protocol",
        payloadKeys: Object.keys(payload).sort(),
        payloadKind: typeof payload.kind === "string" ? payload.kind : undefined,
        payloadSummary: summarizeProtocolPayload(payload),
        protocolMessageBytes: measureJsonBytes(protocolMessage),
        protocolPayloadBytes: measureJsonBytes(mappedEvent.payload),
        protocolEventType: mappedEvent.type,
        protocolSeq: mappedEvent.seq,
        sessionEventSequenceNumber: sourceEvent.sequenceNumber,
        sessionEventType: sourceEvent.type,
        sessionId: mappedEvent.sessionId,
        turnId: mappedEvent.turnId,
    });
}
function summarizeProtocolPayload(payload: Record<string, unknown>): Record<string, unknown> {
    const summary: Record<string, unknown> = {};
    copyStringFields(summary, payload, [
        "action",
        "anchorId",
        "assistantMessageId",
        "inputId",
        "kind",
        "queryId",
        "reason",
        "requestId",
        "resultPartId",
        "source",
        "status",
        "taskId",
        "terminalId",
        "toolCallId",
        "toolName",
    ]);
    copyBooleanFields(summary, payload, ["concurrentSafe", "destructive", "done", "readOnly"]);
    copyNumberFields(summary, payload, [
        "durationMs",
        "elapsedMs",
        "outputBytes",
        "stderrBytes",
        "stdoutBytes",
        "tokenCount",
        "toolCallCount",
    ]);
    copyByteLength(summary, payload, "content", "contentBytes");
    copyByteLength(summary, payload, "delta", "deltaBytes");
    copyByteLength(summary, payload, "input", "inputBytes");
    copyByteLength(summary, payload, "outputTail", "outputTailBytes");
    copyByteLength(summary, payload, "previousTarget", "previousTargetBytes");
    copyByteLength(summary, payload, "response", "responseBytes");
    copyByteLength(summary, payload, "result", "resultBytes");
    copyByteLength(summary, payload, "stderrTail", "stderrTailBytes");
    copyByteLength(summary, payload, "stdoutTail", "stdoutTailBytes");
    copyByteLength(summary, payload, "target", "targetBytes");
    copyObjectKeySummary(summary, payload, "input", "input");
    copyObjectKeySummary(summary, payload, "requestHeaders", "requestHeader");
    copyObjectKeySummary(summary, payload, "responseHeaders", "responseHeader");
    copyObjectKeySummary(summary, payload, "result", "result");
    copySmallObject(summary, payload, "usage");
    copyContextUsageBreakdownSummary(summary, payload);
    return summary;
}
function copyStringFields(target: Record<string, unknown>, source: Record<string, unknown>, keys: string[]): void {
    for (const key of keys) {
        const value = source[key];
        if (typeof value === "string" && value.length > 0) {
            target[key] = value;
        }
    }
}
function copyBooleanFields(target: Record<string, unknown>, source: Record<string, unknown>, keys: string[]): void {
    for (const key of keys) {
        const value = source[key];
        if (typeof value === "boolean") {
            target[key] = value;
        }
    }
}
function copyNumberFields(target: Record<string, unknown>, source: Record<string, unknown>, keys: string[]): void {
    for (const key of keys) {
        const value = source[key];
        if (typeof value === "number" && Number.isFinite(value)) {
            target[key] = value;
        }
    }
}
function copyByteLength(target: Record<string, unknown>, source: Record<string, unknown>, sourceKey: string, targetKey: string): void {
    if (source[sourceKey] !== undefined) {
        target[targetKey] = measureJsonBytes(source[sourceKey]);
    }
}
function copyObjectKeySummary(target: Record<string, unknown>, source: Record<string, unknown>, sourceKey: string, targetPrefix: string): void {
    const value = source[sourceKey];
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return;
    }
    const keys = Object.keys(value).sort();
    target[`${targetPrefix}KeyCount`] = keys.length;
    target[`${targetPrefix}Keys`] = keys.slice(0, 20);
}
function copySmallObject(target: Record<string, unknown>, source: Record<string, unknown>, sourceKey: string): void {
    const value = source[sourceKey];
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return;
    }
    if (measureJsonBytes(value) <= 1024) {
        target[sourceKey] = value;
    }
}
function copyContextUsageBreakdownSummary(target: Record<string, unknown>, source: Record<string, unknown>): void {
    const value = source.contextUsageBreakdown;
    if (!Array.isArray(value)) {
        return;
    }
    target.contextUsageBreakdownCount = value.length;
    target.contextUsageBreakdownSources = value
        .map((item) => asRecord(item).source)
        .filter((source): source is string => typeof source === "string")
        .slice(0, 20);
}
function measureJsonBytes(value: unknown): number {
    try {
        return Buffer.byteLength(JSON.stringify(value) ?? "null", "utf8");
    }
    catch {
        return 0;
    }
}
function slugifyImportedSession(value: string): string {
    const slug = value
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 120);
    return slug.length > 0 ? slug : "imported-session";
}
function isImportedHistoryMessage(message: MessageWithParts, source: NonNullable<LCodeSessionCreateParams["importedHistory"]>["source"]): boolean {
    const messageId = String(message.info.id);
    if (/^msg_import_\d+$/u.test(messageId) || messageId.startsWith("msg_claude-import-")) {
        return true;
    }
    const messageMetadata = asRecord((message.info as unknown as { metadata?: unknown; }).metadata);
    if (messageMetadata.migrationSource === source) {
        return true;
    }
    return message.parts.some((part) => {
        const partMetadata = asRecord((part as unknown as { metadata?: unknown; }).metadata);
        return partMetadata.migrationSource === source;
    });
}
async function removePreviousImportedSessionHistory(params: {
    sessionStore: NonNullable<LCodeProtocolAgentServerContext["deps"]["sessionStore"]>;
    sessionId: SessionId;
    source: NonNullable<LCodeSessionCreateParams["importedHistory"]>["source"];
}): Promise<number> {
    const existingMessages = await params.sessionStore.messages({ sessionID: params.sessionId, });
    let removedCount = 0;
    for (const message of existingMessages) {
        if (!isImportedHistoryMessage(message, params.source)) {
            continue;
        }
        await params.sessionStore.removeMessage({ sessionID: params.sessionId, messageID: message.info.id, });
        removedCount += 1;
    }
    return removedCount;
}
async function persistImportedSessionHistory(params: { context: LCodeProtocolAgentServerContext; record: LCodeProtocolSessionRecord; sessionId: SessionId; createParams: LCodeSessionCreateParams; }): Promise<void> {
    const importedHistory = params.createParams.importedHistory;
    const sessionStore = params.context.deps.sessionStore;
    if (!importedHistory)
        return;
    if (!sessionStore) {
        throw new ProtocolRequestError(-32003, "Cannot import session history without session store");
    }
    const workspace = params.record.workspace;
    const workspaceIdentity = workspace.workspaceIdentity?.trim();
    const now = Date.now();
    const createdAt = importedHistory.createdAt ??
        (importedHistory.source === "claudeCode"
            ? importedHistory.messages[0]?.timestamp
            : undefined) ??
        now;
    const updatedAt = importedHistory.source === "claudeCode"
        ? (importedHistory.updatedAt ?? importedHistory.messages.at(-1)?.timestamp ?? createdAt)
        : createdAt;
    const currentModel = optionalModelSelectionFromString(params.record.app.getModel());
    const providerId = currentModel?.providerId as ModelProviderId | undefined;
    const modelId = currentModel?.modelId as ModelId | undefined;
    if (importedHistory.source === "sharedContext") {
        if (!sessionStore.commitSharedContextImportBundle) {
            throw new ProtocolRequestError(-32003, "Shared context import requires atomic session storage");
        }
        const messageId = createMessageId(`${params.sessionId}_shared_context`);
        const importedAt = importedHistory.createdAt ?? now;
        const contextId = importedHistory.provenance.contextId ?? `legacy-shared-context-${params.sessionId}`;
        const contextStatus = importedHistory.provenance.status ?? "pending";
        await sessionStore.commitSharedContextImportBundle({
            session: {
                id: params.sessionId,
                projectID: projectIdFromDirectory(workspace.workspacePath),
                workspaceID: workspaceIdentity as WorkspaceId | undefined,
                traceID: params.record.traceContext.traceId,
                slug: slugifyImportedSession(params.sessionId),
                directory: workspace.workspacePath,
                path: workspace.workspacePath,
                title: importedHistory.title,
                titleSource: "custom",
                version: params.context.deps.version ?? "0.0.0",
                permission: { mode: params.record.app.getMode() },
                time: { created: importedAt, updated: importedAt },
            },
            contextMessage: {
                info: {
                    id: messageId,
                    sessionID: params.sessionId,
                    role: "user",
                    time: { created: importedAt },
                    agent: "lcode-agent",
                    ...(currentModel ? { modelSelection: currentModel } : {}),
                    synthetic: true,
                    source: "shared_context",
                    visibility: "model-only",
                    semantics: {
                        origin: "import",
                        kind: "shared_context",
                        source: "conversation_share",
                        uiVisibility: "hidden",
                        providerVisibility: "visible",
                        transcriptVisibility: "visible",
                    },
                    metadata: {
                        shareId: importedHistory.provenance.shareId,
                        contextId,
                        sharedContextStatus: contextStatus,
                    },
                },
                parts: [
                    {
                        id: createPartId(`${params.sessionId}_shared_context_text`),
                        sessionID: params.sessionId,
                        messageID: messageId,
                        type: "text",
                        text: importedHistory.markdown,
                        time: { start: importedAt, end: importedAt },
                        metadata: { sharedContext: true },
                    },
                ],
            },
            provenance: {
                id: `v4_shared_context_import:${params.sessionId}:${importedHistory.provenance.shareId}`,
                sessionID: params.sessionId,
                type: "v4/shared_context_import",
                time: { created: importedAt, updated: importedAt },
                data: { ...importedHistory.provenance, contextId, status: contextStatus, },
            },
        });
        return;
    }
    await sessionStore.createSession({
        id: params.sessionId,
        projectID: projectIdFromDirectory(workspace.workspacePath),
        workspaceID: workspaceIdentity as WorkspaceId | undefined,
        traceID: params.record.traceContext.traceId,
        slug: slugifyImportedSession(params.sessionId),
        directory: workspace.workspacePath,
        path: workspace.workspacePath,
        title: importedHistory.title?.trim() || "Imported session",
        titleSource: "custom",
        version: params.context.deps.version ?? "0.0.0",
        permission: { mode: params.record.app.getMode(), },
        time: { created: createdAt, updated: Math.max(createdAt, updatedAt), },
    });
    const removedMessageCount = await removePreviousImportedSessionHistory({ sessionStore, sessionId: params.sessionId, source: importedHistory.source, });
    let lastUserMessageId: MessageId | undefined;
    let lastImportedMessageTimestamp = createdAt - 1;
    for (const [index, message] of importedHistory.messages.entries()) {
        const rawTimestamp = message.timestamp ?? createdAt + index;
        const timestamp = rawTimestamp > lastImportedMessageTimestamp ? rawTimestamp : lastImportedMessageTimestamp + 1;
        lastImportedMessageTimestamp = timestamp;
        const messageId = createMessageId(`${params.sessionId}_import_${index}`);
        if (message.role === "user") {
            lastUserMessageId = messageId;
            await sessionStore.saveMessage({
                id: messageId,
                sessionID: params.sessionId,
                role: "user",
                time: { created: timestamp },
                agent: "lcode-agent",
                ...(currentModel ? { modelSelection: currentModel } : {}),
                metadata: { migrationSource: importedHistory.source },
            });
        }
        else {
            await sessionStore.saveMessage({
                id: messageId,
                sessionID: params.sessionId,
                role: "assistant",
                time: { created: timestamp, completed: timestamp },
                parentID: lastUserMessageId ?? createMessageId(`${params.sessionId}_import_parent_${index}`),
                ...(currentModel ? { modelId, providerId } : {}),
                mode: params.record.app.getMode(),
                agent: "lcode-agent",
                path: { cwd: workspace.workspacePath, root: workspace.workspacePath, },
                cost: 0,
                tokens: {
                    input: 0,
                    output: 0,
                    reasoning: 0,
                    cache: { read: 0, write: 0 },
                },
                finish: "stop",
            });
        }
        await sessionStore.savePart({
            id: createPartId(`${params.sessionId}_import_${index}_text`),
            sessionID: params.sessionId,
            messageID: messageId,
            type: "text",
            text: message.content,
            time: { start: timestamp, end: timestamp },
            metadata: { migrationSource: importedHistory.source },
        });
    }
    params.context.logger?.info("LCode Protocol imported history persisted", {
        event: "lcode_protocol.session_import.persisted",
        messageCount: importedHistory.messages.length,
        module: "bootstrap.lcode_protocol",
        removedMessageCount,
        sessionId: params.sessionId,
        source: importedHistory.source,
        workspaceKey: workspace.workspaceKey,
        workspacePath: workspace.workspacePath,
    });
}
export async function createSession(context: LCodeProtocolAgentServerContext, rawParams: unknown, trace?: LCodeProtocolTrace) {
    return createSessionWithProjection(context, rawParams, trace, async (record) => {
        const result = await snapshotWithDiagnostics(context, record);
        return {
            value: result.snapshot,
            phaseDurationsMs: result.phaseDurationsMs,
            messageCount: result.snapshot.messages.length,
        };
    });
}
export async function createSessionRecordForV4(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    return createSessionWithProjection(context, rawParams, undefined, async (record) => ({ value: { sessionId: record.app.sessionId }, }));
}
export async function createWorktreeRepairRecord(context: LCodeProtocolAgentServerContext, parent: LCodeProtocolSessionRecord, repair: WorktreeRepairContext, sessionId: SessionId): Promise<LCodeProtocolSessionRecord> {
    const existing = context.sessions.get(sessionId);
    if (existing)
        return existing;
    const selection = parent.app.runtime.getSessionModelSelection();
    if (!selection)
        throw new Error("Select an available model before repairing conflicts");
    const record = await materializeSessionRecord(context, {
        workspace: buildWorkspaceRef({ workspacePath: repair.workspacePath }),
        worktreeRepair: repair,
        parentSessionId: parent.app.sessionId,
        taskType: "worktree_repair",
        model: selection,
        mode: parent.app.getMode(),
        persistence: "deferred",
        titleGenerationEnabled: false,
        toolAllowlist: ["Read", "Write", "Edit", "Bash", "Grep", "Glob"],
        mcpServers: [],
    }, sessionId, false, { kind: "inherit", parent });
    context.assertServing?.();
    context.sessions.set(sessionId, record);
    return record;
}
async function createSessionWithProjection<T>(context: LCodeProtocolAgentServerContext, rawParams: unknown, trace: LCodeProtocolTrace | undefined, project: (record: LCodeProtocolSessionRecord) => Promise<{ value: T; phaseDurationsMs?: SnapshotPhaseDurationsMs; messageCount?: number; }>): Promise<T> {
    const params = parseParams(lcodeSessionCreateParamsSchema, rawParams);
    const startedAt = Date.now();
    if (params.sessionId && !params.importedHistory) {
        throw new ProtocolRequestError(-32602, "sessionId is only supported for imported history creates");
    }
    const sessionId = (params.sessionId ?? createSessionId(params.executionRequestId)) as SessionId;
    const existing = context.sessions.get(sessionId);
    if (existing) {
        if (originWorkspaceRef(existing.workspace).workspaceKey !== params.workspace.workspaceKey)
            throw new Error("Existing session creation belongs to a different workspace");
        return (await project(existing)).value;
    }
    const preparedExecution = await prepareProtocolExecution(context, {
        workspace: params.workspace,
        execution: params.execution,
        taskId: sessionId,
        requestId: params.executionRequestId ?? sessionId,
        mcpServers: params.mcpServers,
    }).catch((error: unknown) => {
        throw new WorktreePreparationError(error);
    });
    const workspace = preparedExecution.workspace;
    context.logger?.info("LCode Protocol session/create started", {
        event: "lcode_protocol.session_create.started",
        hasInitialModel: params.model !== undefined,
        hasInitialThoughtLevel: params.thoughtLevel !== undefined,
        inboundTraceId: trace?.traceId,
        module: "bootstrap.lcode_protocol",
        persistence: params.persistence,
        sessionId,
        status: "started",
        workspaceKey: workspace.workspaceKey,
        workspacePath: workspace.workspacePath,
    });
    const recordStartedAt = Date.now();
    const record = await materializeSessionRecord(context, { ...params, workspace, mcpServers: preparedExecution.mcpServers }, sessionId, false, { kind: "host" }, trace);
    const recordCreateDurationMs = Date.now() - recordStartedAt;
    context.assertServing?.();
    context.sessions.set(sessionId, record);
    let setInitialModelDurationMs: number | undefined;
    let setInitialThoughtLevelDurationMs: number | undefined;
    let snapshotDurationMs = 0;
    let snapshotPhaseDurationsMs: SnapshotPhaseDurationsMs | undefined;
    const initialModel = params.model;
    const initialThoughtLevel = params.thoughtLevel;
    try {
        await runSessionModelConfigMutation(record.app, async () => {
            if (initialModel) {
                const setInitialModelStartedAt = Date.now();
                await record.app.setModel(formatProtocolModelSelection(initialModel));
                setInitialModelDurationMs = Date.now() - setInitialModelStartedAt;
                record.stateRevision++;
            }
            const supportedInitialThoughtLevel = resolveSupportedAppThoughtLevel(record.app, initialThoughtLevel);
            if (supportedInitialThoughtLevel) {
                const setInitialThoughtLevelStartedAt = Date.now();
                await record.app.setThoughtLevel(supportedInitialThoughtLevel);
                setInitialThoughtLevelDurationMs = Date.now() - setInitialThoughtLevelStartedAt;
                record.stateRevision++;
            }
            else if (initialThoughtLevel) {
                context.logger?.warn("LCode Protocol session/create skipped unsupported thought level", {
                    event: "lcode_protocol.session_create.thought_level_skipped",
                    module: "bootstrap.lcode_protocol",
                    requestedThoughtLevel: initialThoughtLevel,
                    sessionId,
                    supportedThoughtLevels: record.app.listThoughtLevels(),
                    workspaceKey: workspace.workspaceKey,
                    workspacePath: workspace.workspacePath,
                });
            }
        });
        if (params.importedHistory) {
            await persistImportedSessionHistory({ context, record, sessionId, createParams: params, });
            await record.app.resume();
            record.stateRevision++;
        }
        const snapshotStartedAt = Date.now();
        const createdSnapshotResult = await project(record);
        const createdSnapshot = createdSnapshotResult.value;
        snapshotPhaseDurationsMs = createdSnapshotResult.phaseDurationsMs;
        snapshotDurationMs = Date.now() - snapshotStartedAt;
        context.logger?.info("LCode Protocol session/create completed", {
            durationMs: Date.now() - startedAt,
            event: "lcode_protocol.session_create.completed",
            hasInitialModel: initialModel !== undefined,
            hasInitialThoughtLevel: initialThoughtLevel !== undefined,
            messageCount: createdSnapshotResult.messageCount,
            module: "bootstrap.lcode_protocol",
            persistence: params.persistence,
            recordCreateDurationMs,
            rootTraceId: record.traceContext.traceId,
            sessionId,
            setInitialModelDurationMs,
            setInitialThoughtLevelDurationMs,
            snapshotPhaseDurationsMs,
            snapshotDurationMs,
            status: "completed",
            workspaceKey: workspace.workspaceKey,
            workspacePath: workspace.workspacePath,
        });
        return createdSnapshot;
    }
    catch (error) {
        context.logger?.warn("LCode Protocol session/create failed", {
            durationMs: Date.now() - startedAt,
            errorMessage: error instanceof Error ? error.message : String(error),
            event: "lcode_protocol.session_create.failed",
            module: "bootstrap.lcode_protocol",
            persistence: params.persistence,
            recordCreateDurationMs,
            rootTraceId: record.traceContext.traceId,
            sessionId,
            setInitialModelDurationMs,
            setInitialThoughtLevelDurationMs,
            snapshotPhaseDurationsMs,
            snapshotDurationMs,
            status: "failed",
            workspaceKey: workspace.workspaceKey,
            workspacePath: workspace.workspacePath,
        });
        record.unsubscribe?.();
        context.v4Gateway?.disposeSession(sessionId);
        context.sessions.delete(sessionId);
        try {
            await record.app.close?.();
        }
        catch {
        }
        await record.eventStore.deleteSession(sessionId as SessionId).catch(() => undefined);
        throw error;
    }
}
interface ActivatedSessionForResume { record: LCodeProtocolSessionRecord; knownSession?: SessionInfo; persistedMessages?: MessageWithParts[]; }
export async function activateSessionForResume(context: LCodeProtocolAgentServerContext, params: LCodeSessionResumeParams, options: { reusePersistedMessages?: boolean; } = {}): Promise<ActivatedSessionForResume> {
    const resumeStartedAt = Date.now();
    const activeBeforeWait = context.sessions.has(params.sessionId);
    context.logger?.debug("LCode Protocol session resume started", {
        activeBeforeWait,
        event: "lcode_protocol.session.resume_started",
        hasSessionStore: Boolean(context.deps.sessionStore),
        module: "bootstrap.lcode_protocol",
        sessionId: params.sessionId,
    });
    await context.sessionResidentPool?.waitForDeactivation(params.sessionId);
    const existing = context.sessions.get(params.sessionId);
    if (existing) {
        return { record: existing };
    }
    let session = await getPersistedSession(context, params.sessionId);
    if (!session) {
        context.logger?.warn("LCode Protocol session resume found no persisted record", {
            activeBeforeWait,
            activeSessionCount: context.sessions.size,
            durationMs: Math.max(0, Date.now() - resumeStartedAt),
            event: "lcode_protocol.session.resume_persisted_missing",
            hasSessionStore: Boolean(context.deps.sessionStore),
            module: "bootstrap.lcode_protocol",
            sessionId: params.sessionId,
        });
        throw new ProtocolRequestError(lcodeProtocolErrorCodes.sessionUnavailable, `Session not found: ${params.sessionId}`);
    }
    session = await repairLegacyRemoteSessionWorkspaceForResume(context, session);
    if (session.taskType === "worktree_repair") {
        throw new ProtocolRequestError(lcodeProtocolErrorCodes.sessionUnavailable, "Conflict repair was interrupted; start a new repair or continue manually in the integration checkout");
    }
    const requestedWorkspace = params.workspace ??
        buildWorkspaceRef({ workspaceIdentity: session.workspaceID, workspacePath: session.path ?? session.directory, });
    const restoredExecution = await restoreProtocolExecution(context, {
        taskId: params.sessionId,
        workspace: requestedWorkspace,
        mcpServers: params.mcpServers,
        persistedWorkspace: buildWorkspaceRef({ workspacePath: session.path ?? session.directory, workspaceIdentity: session.workspaceID, }),
    });
    const workspace = restoredExecution.workspace;
    let persistedMessages = await readPersistedSessionMessages(context, params.sessionId);
    const mode = derivePersistedSessionMode(persistedMessages);
    const record = await materializeSessionRecord(context, {
        ...params,
        mode,
        model: undefined,
        ...(session.parentID ? { parentSessionId: String(session.parentID) } : {}),
        taskType: session.taskType,
        workspace,
        mcpServers: restoredExecution.mcpServers,
    }, params.sessionId as SessionId, true, { kind: "host" }, session.traceID ? { traceId: session.traceID } : undefined);
    if (session.time?.created)
        record.createdAt = session.time.created;
    if (session.time?.updated)
        record.updatedAt = session.time.updated;
    context.assertServing?.();
    context.sessions.set(params.sessionId, record);
    const resumeResult = await runSessionModelConfigMutation(record.app, async () => {
        const result = options.reusePersistedMessages
            ? await record.app.resume({ persistedMessages })
            : await record.app.resume();
        record.restoredModelSelection = result.modelSelection;
        return result;
    });
    if (options.reusePersistedMessages && resumeResult.persistedMessagesReloadRequired) {
        persistedMessages = await readPersistedSessionMessages(context, params.sessionId);
    }
    context.logger?.info("LCode Protocol session resume completed", {
        activeSessionCount: context.sessions.size,
        durationMs: Math.max(0, Date.now() - resumeStartedAt),
        event: "lcode_protocol.session.resume_completed",
        module: "bootstrap.lcode_protocol",
        persistedMessageCount: persistedMessages.length,
        sessionId: params.sessionId,
        traceId: record.traceContext.traceId,
    });
    return { knownSession: session, record, ...(options.reusePersistedMessages ? { persistedMessages } : {}), };
}
export async function resumeSession(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeSessionResumeParamsSchema, rawParams);
    const activated = await activateSessionForResume(context, params);
    return await snapshot(context, activated.record, activated.knownSession);
}
async function repairLegacyRemoteSessionWorkspaceForResume(context: LCodeProtocolAgentServerContext, session: SessionInfo): Promise<SessionInfo> {
    if (session.workspaceID || !context.deps.sessionStore?.repairLegacyRemoteSessionWorkspace) {
        return session;
    }
    const legacyWorkspaceDirectory = session.path ?? session.directory;
    if (session.directory !== legacyWorkspaceDirectory)
        return session;
    const legacyRemote = resolveLegacyRemoteWorkspace(context, legacyWorkspaceDirectory);
    if (!legacyRemote)
        return session;
    const repaired = await context.deps.sessionStore.repairLegacyRemoteSessionWorkspace({
        sessionID: session.id,
        projectID: projectIdFromDirectory(legacyRemote.workspacePath),
        legacyWorkspaceDirectory,
        workspaceID: legacyRemote.workspaceIdentity,
        workspacePath: legacyRemote.workspacePath,
    });
    const refreshed = await context.deps.sessionStore.getSession(session.id);
    const repairPersisted = refreshed?.workspaceID === legacyRemote.workspaceIdentity &&
        refreshed.directory === legacyRemote.workspacePath &&
        refreshed.path === legacyRemote.workspacePath;
    if (!repairPersisted) {
        context.logger?.warn("legacy remote session workspace repair was not persisted", {
            event: "lcode_protocol.session_resume.legacy_remote_workspace_repair_rejected",
            legacyWorkspaceDirectory,
            legacyWorkspaceIdentity: legacyRemote.workspaceIdentity,
            module: "bootstrap.lcode_protocol",
            repaired,
            sessionId: session.id,
            workspacePath: legacyRemote.workspacePath,
        });
        throw createCoreError(CoreErrorType.SessionCorrupted, "Legacy remote session workspace repair was not persisted", {
            context: {
                directory: refreshed?.directory ?? session.directory,
                path: refreshed?.path ?? session.path,
                reason: "legacy_remote_session_workspace_repair_rejected",
                sessionId: session.id,
                workspaceIdentity: legacyRemote.workspaceIdentity,
            },
            recoverable: true,
        });
    }
    if (repaired) {
        context.logger?.info("legacy remote session workspace repaired", {
            event: "lcode_protocol.session_resume.legacy_remote_workspace_repaired",
            legacyWorkspaceDirectory,
            legacyWorkspaceIdentity: legacyRemote.workspaceIdentity,
            module: "bootstrap.lcode_protocol",
            sessionId: session.id,
            workspacePath: legacyRemote.workspacePath,
        });
    }
    return refreshed;
}
function resolveLegacyRemoteWorkspace(context: LCodeProtocolAgentServerContext, legacyWorkspaceDirectory: string): { workspaceIdentity: WorkspaceId; workspacePath: string; } | null {
    const currentWorkspacePath = context.deps.cwd ?? process.cwd();
    const direct = parseRemoteWorkspaceIdentity(legacyWorkspaceDirectory);
    if (direct?.kind === "wsl" && direct.workspacePath === currentWorkspacePath) {
        return { workspaceIdentity: legacyWorkspaceDirectory as WorkspaceId, workspacePath: direct.workspacePath, };
    }
    const identityPrefix = currentWorkspacePath === "/" ? "/" : `${currentWorkspacePath}/`;
    if (!legacyWorkspaceDirectory.startsWith(identityPrefix))
        return null;
    const embeddedIdentity = legacyWorkspaceDirectory.slice(identityPrefix.length);
    const embedded = parseRemoteWorkspaceIdentity(embeddedIdentity);
    if (embedded?.kind !== "wsl" ||
        `${identityPrefix}${embeddedIdentity}` !== legacyWorkspaceDirectory ||
        embedded.workspacePath !== currentWorkspacePath) {
        return null;
    }
    return { workspaceIdentity: embeddedIdentity as WorkspaceId, workspacePath: embedded.workspacePath, };
}
export async function listSessions(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeSessionListParamsSchema, rawParams ?? {});
    const store = context.deps.sessionStore;
    const stored = (params.sessionIds
        ? await Promise.all(params.sessionIds.map((id) => store?.getSession(id as SessionId) ?? null))
        : store
            ? await store.listSessions({
                directory: params.workspace?.workspacePath,
                workspaceID: params.workspace?.workspaceIdentity as WorkspaceId | undefined,
                includeWorktreeOrigins: true,
                includeArchived: params.includeArchived,
                limit: params.limit ?? 50,
                taskTypes: [...TASK_LIST_SESSION_TYPES],
            })
            : []).filter((session): session is SessionInfo => {
        if (!session)
            return false;
        return params.includeArchived || session.time.archived === undefined;
    });
    const storedIds = new Set(stored.map((session) => String(session.id)));
    const sessions = await Promise.all(stored.map(async (session) => {
        const entries = await store?.sessionEntries?.({ sessionID: session.id, type: WORKTREE_BINDING_ENTRY, });
        const reference = lcodeWorkspaceRefSchema.safeParse(entries?.at(-1)?.data);
        return mapSessionInfo({
            session,
            workspace: reference.success
                ? originWorkspaceRef(reference.data)
                : (params.workspace ??
                    buildWorkspaceRef({
                        workspacePath: session.path ?? session.directory,
                        workspaceIdentity: session.workspaceID,
                    })),
        });
    }));
    if (params.sessionIds)
        return { sessions: sessions.filter((session) => !params.workspace || session.workspace.workspaceKey === params.workspace.workspaceKey), };
    for (const record of context.sessions.values()) {
        if (record.persistence === "deferred")
            continue;
        if (!isTaskListSessionType(record.taskType))
            continue;
        if (storedIds.has(record.app.sessionId))
            continue;
        if (params.workspace &&
            params.workspace.workspaceKey !== originWorkspaceRef(record.workspace).workspaceKey)
            continue;
        sessions.push(mapSessionInfo({
            app: record.app,
            workspace: originWorkspaceRef(record.workspace),
            taskType: record.taskType,
            parentSessionId: record.parentSessionId,
        }));
    }
    return { sessions };
}
export async function listSessionSubagents(context: LCodeProtocolAgentServerContext, rawParams: unknown, persistedMessages?: MessageWithParts[]) {
    const params = parseParams(lcodeSessionSubagentsParamsSchema, rawParams ?? {});
    const store = context.deps.sessionStore;
    const liveParent = context.sessions.get(params.sessionId);
    if (!store) {
        return {
            revision: liveParent?.stateRevision ?? 0,
            childSessionIds: [],
            running: [],
            ended: { total: 0, items: [] },
        };
    }
    const parentSession = await store.getSession(params.sessionId as SessionId);
    if (!parentSession) {
        context.logger?.warn("LCode Protocol session subagents has no persisted parent", {
            activeSessionCount: context.sessions.size,
            activeSession: Boolean(liveParent),
            event: "lcode_protocol.session.persisted_missing",
            module: "bootstrap.lcode_protocol",
            operation: "session_subagents",
            sessionId: params.sessionId,
        });
        throw new ProtocolRequestError(lcodeProtocolErrorCodes.sessionUnavailable, `Session not found: ${params.sessionId}`);
    }
    const messages = persistedMessages ?? (await store.messages({ sessionID: parentSession.id }));
    const parentEvents = liveParent
        ? await liveParent.eventStore.getEvents(parentSession.id).catch(() => [])
        : [];
    const childSessionIds = collectSubagentChildSessionIds(parentSession, messages, parentEvents);
    const childEntries = await Promise.all(childSessionIds.map(async (childSessionId) => {
        const childSession = await store.getSession(childSessionId as SessionId);
        if (!childSession || childSession.taskType !== "subagent_child")
            return null;
        const childMessages = await store.messages({ sessionID: childSession.id, });
        const liveChild = context.sessions.get(childSessionId);
        const childProjection = liveChild
            ? await liveChild.app.runtime.getProjection().catch(() => undefined)
            : undefined;
        return { childMessages, childProjection, childSession, childSessionId };
    }));
    const persistedChildren = childEntries.filter((entry): entry is NonNullable<typeof entry> => entry !== null);
    const parentProjection = liveParent
        ? await liveParent.app.runtime.getProjection().catch(() => undefined)
        : undefined;
    const projection = projectSessionSubagents({
        revision: liveParent?.stateRevision ?? parentSession.time.updated,
        parentSession,
        messages,
        childSessionsById: new Map(persistedChildren.map((entry) => [entry.childSessionId, entry.childSession])),
        childMessagesById: new Map(persistedChildren.map((entry) => [entry.childSessionId, entry.childMessages])),
        childProjectionsById: new Map(persistedChildren.flatMap((entry) => entry.childProjection ? [[entry.childSessionId, entry.childProjection]] : [])),
        ...(parentProjection ? { parentProjection } : {}),
        ...(parentEvents.length > 0 ? { parentEvents } : {}),
    });
    const ended = paginateEndedSubagents(projection.ended, { cursor: params.endedCursor, limit: params.endedLimit, });
    return {
        revision: projection.revision,
        childSessionIds: persistedChildren.map((entry) => entry.childSessionId),
        running: projection.running,
        ended: {
            total: projection.ended.length,
            items: ended.items,
            ...(ended.nextCursor ? { nextCursor: ended.nextCursor } : {}),
        },
    };
}
const APP_USAGE_RANGE_DAYS: Record<string, number> = { "7d": 7, "30d": 30 };
export async function getUsageStats(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeUsageStatsParamsSchema, rawParams ?? {});
    const timeZone = params.timeZone ?? "UTC";
    const until = Date.now();
    const tzOffsetMs = resolveTzOffsetMs(timeZone, until);
    const rangeDays = APP_USAGE_RANGE_DAYS[params.range] ?? 30;
    const since = params.range === "all" ? 0 : until - rangeDays * 86400000;
    const buildOptions = { range: params.range, timeZone, tzOffsetMs, generatedAt: until, since, until, };
    const usageStore = context.deps.sessionStore as Partial<UsageStorePort> | undefined;
    if (!usageStore?.queryAppUsage) {
        return buildAppUsageSnapshot({
            totals: {
                totalTokens: 0,
                inputTokens: 0,
                outputTokens: 0,
                reasoningTokens: 0,
                cacheCreationTokens: 0,
                cacheReadTokens: 0,
                modelRequestCount: 0,
                modelErrorCount: 0,
                avgTimeToFirstTokenMs: null,
            },
            turnTotals: { totalSessions: 0, totalTurns: 0, avgTurnDurationMs: null, longestSessionMs: 0, },
            toolTotals: { toolCallCount: 0, toolErrorCount: 0 },
            models: [],
            tools: [],
            days: [],
            dayModels: [],
        }, buildOptions);
    }
    const result = await usageStore.queryAppUsage({ since, until, tzOffsetMs });
    return buildAppUsageSnapshot(result, buildOptions);
}
export async function readSession(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeSessionReadParamsSchema, rawParams);
    const record = requireSession(context, params.sessionId, { deliveryKind: params.deliveryKind, operation: "session_read", });
    record.deliveryKind = params.deliveryKind ?? record.deliveryKind;
    return await snapshot(context, record, undefined, { messageLimit: params.messageLimit, modelAvailability: "current", });
}
export async function readSessionContextUsage(context: LCodeProtocolAgentServerContext, sessionId: string, persistedMessages?: MessageWithParts[]) {
    const record = context.sessions.get(sessionId);
    if (!record)
        return undefined;
    const [resolvedPersistedMessages, session, events] = await Promise.all([
        persistedMessages ?? readSessionMessages(context, record),
        getPersistedSession(context, sessionId),
        record.eventStore.getEvents(sessionId as SessionId),
    ]);
    const projection = await record.app.runtime.getProjection();
    const messages = projectActiveSessionMessages(resolvedPersistedMessages, session, events.filter((event) => event.type === SessionEventType.RewindTriggered));
    return resolveSessionContextUsage({ messages, persistedContextUsageBreakdownEvents: events, projection, });
}
export async function readDeviceSyncSnapshot(context: LCodeProtocolAgentServerContext, sessionId: string): Promise<{ title: string; createdAt: number; updatedAt: number; messages: MessageWithParts[]; }> {
    const sessionStore = context.deps.sessionStore;
    if (!sessionStore) {
        throw new ProtocolRequestError(-32003, "Device sync requires session storage");
    }
    const session = await getPersistedSession(context, sessionId);
    if (!session) {
        throw new ProtocolRequestError(-32004, "Session has no persisted snapshot");
    }
    const active = context.sessions.get(sessionId);
    const messages = active
        ? await readActiveSessionMessages(context, active)
        : await sessionStore.messages({ sessionID: session.id });
    return { title: session.title, createdAt: session.time.created, updatedAt: session.time.updated, messages, };
}
export async function persistedSessionWorkspaceKey(context: LCodeProtocolAgentServerContext, sessionId: string): Promise<string | null> {
    const session = await getPersistedSession(context, sessionId);
    if (!session)
        return null;
    return session.workspaceID?.trim() || session.directory;
}
export async function importDeviceSyncSession(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeSessionImportDeviceSyncParamsSchema, rawParams);
    const sessionStore = context.deps.sessionStore;
    if (!sessionStore?.commitDeviceSyncBundle) {
        throw new ProtocolRequestError(-32003, "Device sync import requires atomic session storage");
    }
    const sessionId = createSessionId();
    const traceContext = createProtocolRootTraceContext(sessionId);
    const bundle = buildDeviceSyncBundle({
        snapshot: params.snapshot,
        workspacePath: params.workspace.workspacePath,
        workspaceIdentity: params.workspace.workspaceIdentity,
        version: context.deps.version ?? "0.0.0",
        traceId: traceContext.traceId,
    });
    const session = await sessionStore.commitDeviceSyncBundle(bundle);
    return { sessionId: String(session.id) };
}
export async function readMessages(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeSessionMessagesParamsSchema, rawParams);
    const record = requireSession(context, params.sessionId);
    const allMessages = await readActiveSessionMessages(context, record);
    const afterMessageIndex = params.afterMessageId
        ? allMessages.findIndex((message) => String(message.info.id) === params.afterMessageId)
        : -1;
    const messages = afterMessageIndex >= 0 ? allMessages.slice(afterMessageIndex + 1) : allMessages;
    return { messages: params.limit ? messages.slice(-params.limit) : messages, };
}
export async function readEvents(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeSessionEventsParamsSchema, rawParams);
    const record = requireSession(context, params.sessionId);
    return {
        events: await readProtocolSessionEvents(context, record, record.deliveryKind, { afterSeq: params.afterSeq, limit: params.limit, }),
    };
}
export async function subscribeSession(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeSessionSubscribeParamsSchema, rawParams);
    const record = requireSession(context, params.sessionId);
    record.deliveryKind = params.deliveryKind;
    record.legacyStreamSubscribed = true;
    const events = params.afterSeq === undefined
        ? []
        : await readProtocolSessionEvents(context, record, record.deliveryKind, { afterSeq: params.afterSeq, });
    return {
        eventSeq: await getProtocolEventSeq(context, record, record.deliveryKind),
        events,
        sessionId: params.sessionId,
        snapshot: params.includeSnapshot
            ? await snapshot(context, record, undefined, { modelAvailability: "current", })
            : undefined,
    };
}
export async function sendPrompt(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeSessionSendParamsSchema, rawParams);
    const record = requireSession(context, params.sessionId);
    if (record.taskType === "subagent_child") {
        throw new ProtocolRequestError(-32010, "Subagent sessions are read-only", { reasonCode: "guard.subagentReadOnly", });
    }
    assertExpectedRevision(record, params.expectedRevision);
    assertExpectedProviderRevision(context, record, params.expectedProviderRevision);
    if (record.activeAbortController) {
        context.logger?.warn("LCode Protocol session/send rejected: active prompt exists", {
            inputId: params.inputId,
            queryId: params.queryId,
            sessionId: params.sessionId,
            textLength: params.content.length,
            workspacePath: record.workspace.workspacePath,
        });
        throw new ProtocolRequestError(-32010, "A prompt is already running for this session");
    }
    if (record.restoreWarning) {
        throw new ProtocolRequestError(-32031, record.restoreWarning.message, { code: record.restoreWarning.type, sessionId: record.app.sessionId, workspace: record.workspace, });
    }
    await ensureSessionModelAvailableForNextTurn(context, record);
    if (record.persistence === "deferred") {
        record.persistence = "immediate";
    }
    const abortController = new AbortController();
    record.activeAbortController = abortController;
    context.logger?.info("LCode Protocol session/send accepted", {
        attachmentCount: params.attachments?.length ?? 0,
        inputId: params.inputId,
        queryId: params.queryId,
        sessionId: params.sessionId,
        textLength: params.content.length,
        workspacePath: record.workspace.workspacePath,
    });
    const inputId = params.inputId ?? (params.modelSelection ? crypto.randomUUID() : undefined);
    const intent = params.modelSelection && inputId
        ? inputIntentMetadata({
            commandId: inputId,
            clientId: "legacy-session-send",
            sessionId: params.sessionId,
            type: "sendText",
            payload: {},
            issuedAt: Date.now(),
        }, { text: params.content, requestedDelivery: "startNow", modelSelection: params.modelSelection, })
        : undefined;
    void runWithSessionResidencyFinalization(record, () => runPromptTurnInBackground(context, record, {
        abortController,
        attachments: params.attachments,
        browserAmbientContext: params.browserAmbientContext,
        inputId,
        intent,
        modelExecution: params.modelExecution
            ? createModelExecutionContext(params.modelExecution)
            : undefined,
        queryId: (params.queryId ?? inputId) as QueryId | undefined,
        content: params.content,
        ...(params.automationId
            ? { automationId: params.automationId }
            : params.offPeakTaskId
                ? {
                    offPeakTaskId: params.offPeakTaskId,
                    ...(params.offPeakRunType ? { offPeakRunType: params.offPeakRunType } : {}),
                }
                : {}),
        toolDenylist: params.toolDenylist,
    })).catch(() => {
    });
    return afterPromptAccepted(context, record, "prompt_started");
}
export async function compactSession(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeSessionCompactParamsSchema, rawParams);
    const record = requireSession(context, params.sessionId);
    assertExpectedRevision(record, params.expectedRevision);
    const activeTurn = record.app.runtime.getActiveTurnInfo();
    if (activeTurn?.kind === "compact") {
        return {
            response: "",
            snapshot: await snapshot(context, record, undefined, { modelAvailability: "current", }),
            compact: { state: "already_running" as const, ...(params.inputId ? { inputId: params.inputId } : {}), },
        };
    }
    ensureNoActiveTurn(record, "Cannot compact while a prompt is running");
    if (record.restoreWarning) {
        throw new ProtocolRequestError(-32031, record.restoreWarning.message, { code: record.restoreWarning.type, sessionId: record.app.sessionId, workspace: record.workspace, });
    }
    await ensureSessionModelAvailableForNextTurn(context, record);
    const instructions = params.instructions?.trim();
    const command = instructions ? `/compact ${instructions}` : "/compact";
    const abortController = new AbortController();
    record.activeAbortController = abortController;
    void runWithSessionResidencyFinalization(record, () => runCompactTurnInBackground(context, record, { abortController, command, inputId: params.inputId, })).catch(() => {
    });
    record.stateRevision++;
    record.updatedAt = Date.now();
    const acceptedSnapshot = await snapshot(context, record, undefined, { modelAvailability: "current", });
    emitStateUpdated(context, record, "compact_started", { status: "running" });
    return {
        response: "",
        snapshot: acceptedSnapshot,
        compact: { state: "accepted" as const, ...(params.inputId ? { inputId: params.inputId } : {}), },
    };
}
async function runCompactTurnInBackground(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, params: { abortController: AbortController; command: string; inputId?: string; }): Promise<void> {
    const startedAt = Date.now();
    let mutationReason = "session_compacted";
    context.logger?.info("LCode Protocol background compact started", { inputId: params.inputId, sessionId: record.app.sessionId, workspacePath: record.workspace.workspacePath, });
    try {
        await record.app.submitPrompt(params.command, { abortSignal: params.abortController.signal, inputId: params.inputId, });
        context.logger?.info("LCode Protocol background compact completed", {
            durationMs: Date.now() - startedAt,
            inputId: params.inputId,
            sessionId: record.app.sessionId,
            workspacePath: record.workspace.workspacePath,
        });
    }
    catch (error) {
        mutationReason = params.abortController.signal.aborted
            ? "session_compact_cancelled"
            : "session_compact_failed";
        context.logger?.warn("LCode Protocol background compact failed", {
            durationMs: Date.now() - startedAt,
            error: error instanceof Error ? error.message : String(error),
            inputId: params.inputId,
            sessionId: record.app.sessionId,
            workspacePath: record.workspace.workspacePath,
        });
    }
    finally {
        if (record.activeAbortController === params.abortController) {
            record.activeAbortController = undefined;
        }
    }
    await afterStateMutation(context, record, mutationReason);
}
export async function goalSession(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeSessionGoalParamsSchema, rawParams);
    const record = requireSession(context, params.sessionId);
    assertExpectedRevision(record, params.expectedRevision);
    const goalPauseMayInterruptActiveTurn = params.action === "pause";
    if (!goalPauseMayInterruptActiveTurn) {
        ensureNoActiveTurn(record, "Cannot manage goals while a prompt is running");
    }
    if (!record.app.readTarget ||
        !record.app.setTarget ||
        !record.app.updateTargetStatus ||
        !record.app.clearTarget) {
        return {
            response: "Goal management is not available in this client.",
            snapshot: await snapshot(context, record),
            startedTurn: false,
        };
    }
    if (params.action === "show") {
        return {
            response: formatGoalSummary(await record.app.readTarget()),
            snapshot: await snapshot(context, record),
            startedTurn: false,
        };
    }
    if (params.action === "pause") {
        const activeAbortController = record.activeAbortController;
        const target = await record.app.updateTargetStatus("paused");
        if (target && activeAbortController) {
            context.logger?.info("LCode Protocol goal pause aborting active turn", {
                inputId: params.inputId,
                sessionId: params.sessionId,
                targetId: target.targetID,
                workspacePath: record.workspace.workspacePath,
            });
            activeAbortController.abort(new Error("LCode Protocol goal paused"));
        }
        const snapshotAfterGoal = await afterStateMutation(context, record, "goal_paused");
        return { response: target ? "" : "No goal to pause.", snapshot: snapshotAfterGoal, startedTurn: false, };
    }
    if (params.action === "resume") {
        const target = await record.app.updateTargetStatus("active");
        if (!target) {
            return { response: "No goal to resume.", snapshot: await snapshot(context, record), startedTurn: false, };
        }
        return await continueGoalAfterChange(context, record, { inputId: params.inputId, reason: "goal_resumed", target, title: "Goal resumed", });
    }
    if (params.action === "clear") {
        const cleared = await record.app.clearTarget();
        const snapshotAfterGoal = await afterStateMutation(context, record, "goal_cleared");
        return { response: cleared ? "Goal cleared." : "No goal to clear.", snapshot: snapshotAfterGoal, startedTurn: false, };
    }
    const objective = params.objective?.trim() ?? "";
    if (objective.length === 0) {
        return {
            response: params.action === "replace"
                ? "Usage: /goal replace <objective>"
                : "Usage: /goal <objective>",
            snapshot: await snapshot(context, record),
            startedTurn: false,
        };
    }
    const replacesExistingGoal = params.action === "replace" || Boolean(await record.app.readTarget());
    const target = await record.app.setTarget({ objective, status: "active" });
    return await continueGoalAfterChange(context, record, { inputId: params.inputId, reason: replacesExistingGoal ? "goal_replaced" : "goal_set", target, title: "Goal active", });
}
export async function forkSession(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeSessionForkParamsSchema, rawParams);
    const record = requireSession(context, params.sessionId);
    assertExpectedRevision(record, params.expectedRevision);
    ensureNoActiveTurn(record, "Cannot fork while a prompt is running");
    const forkTarget = await resolveForkTarget(context, record, params.target);
    const parentMode = record.app.getMode();
    const parentModel = record.app.getModel();
    const parentThoughtLevel = record.app.getThoughtLevel();
    const fork = await record.app.forkFromCheckpoint({ targetCheckpointId: forkTarget.targetCheckpointId, targetMessageId: forkTarget.targetMessageId, });
    return await registerForkedSession(context, record, fork, {
        runtimeConfig: { mode: parentMode, model: parentModel, thoughtLevel: parentThoughtLevel, },
        inheritLatestTarget: true,
    });
}
export async function registerForkedSession(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, fork: Awaited<ReturnType<LCodeProtocolSessionRecord["app"]["forkFromCheckpoint"]>>, options: {
    runtimeConfig: { mode: CollaborationMode; model: string; thoughtLevel?: string; followupMode?: "queue" | "guide"; };
    inheritLatestTarget: boolean;
    mcpServers?: LCodeAgentMcpServer[];
}) {
    const parentMode = options.runtimeConfig.mode;
    const parentModel = options.runtimeConfig.model;
    const parentThoughtLevel = options.runtimeConfig.thoughtLevel;
    const parentFollowupMode = options.runtimeConfig.followupMode;
    const forkedSession = await getPersistedSession(context, fork.forkedSessionId);
    if (!forkedSession) {
        throw new Error(`Persisted child session not found: ${fork.forkedSessionId}`);
    }
    const inheritedExecution = await restoreProtocolExecution(context, {
        taskId: fork.forkedSessionId,
        workspace: record.workspace,
        mcpServers: options.mcpServers ?? record.executionMcpServers,
        persistedWorkspace: buildWorkspaceRef({ workspacePath: forkedSession.path ?? forkedSession.directory, workspaceIdentity: forkedSession.workspaceID, }),
    });
    const forkRecord = await materializeSessionRecord(context, {
        sessionId: fork.forkedSessionId,
        mode: parentMode,
        model: optionalModelSelectionFromString(parentModel),
        ...(fork.parentSessionId ? { parentSessionId: fork.parentSessionId } : {}),
        taskType: forkedSession.taskType,
        workspace: inheritedExecution.workspace,
        mcpServers: inheritedExecution.mcpServers,
    }, fork.forkedSessionId as SessionId, true, { kind: "inherit", parent: record });
    context.assertServing?.();
    context.sessions.set(fork.forkedSessionId, forkRecord);
    await runSessionModelConfigMutation(forkRecord.app, async () => {
        if (forkRecord.app.getMode() !== parentMode) {
            await forkRecord.app.setMode(parentMode);
            forkRecord.stateRevision++;
        }
        if (parentModel && forkRecord.app.getModel() !== parentModel) {
            await forkRecord.app.setModel(parentModel);
            forkRecord.stateRevision++;
        }
        if (parentThoughtLevel && forkRecord.app.getThoughtLevel() !== parentThoughtLevel) {
            await forkRecord.app.setThoughtLevel(parentThoughtLevel);
            forkRecord.stateRevision++;
        }
        if (parentFollowupMode && parentFollowupMode !== "queue") {
            await forkRecord.app.setFollowupMode(parentFollowupMode);
            forkRecord.stateRevision++;
        }
    });
    if (options.inheritLatestTarget) {
        await inheritForkedSessionTarget(context, record, forkRecord, fork.forkedSessionId);
    }
    await forkRecord.app.resume();
    return {
        forkedSessionId: fork.forkedSessionId,
        parentSessionId: fork.parentSessionId,
        targetMessageId: fork.targetMessageId,
        targetCheckpointId: fork.targetCheckpointId,
        response: fork.response,
        snapshot: await snapshot(context, forkRecord, forkedSession),
    };
}
async function inheritForkedSessionTarget(context: LCodeProtocolAgentServerContext, parentRecord: LCodeProtocolSessionRecord, forkRecord: LCodeProtocolSessionRecord, forkedSessionId: string) {
    const parentTarget = await parentRecord.app.readTarget();
    if (!parentTarget || !context.deps.sessionStore) {
        return;
    }
    const existingChildTarget = await context.deps.sessionStore.readTarget({ sessionID: forkedSessionId as SessionId, });
    if (existingChildTarget) {
        return;
    }
    if (!context.deps.sessionStore.cloneTargetForFork) {
        return;
    }
    await context.deps.sessionStore.cloneTargetForFork({ sessionID: forkedSessionId as SessionId, source: parentTarget, status: parentTarget.status, });
    forkRecord.stateRevision++;
    forkRecord.updatedAt = Date.now();
}
async function runPromptTurnInBackground(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, params: {
    abortController: AbortController;
    intent?: SendInputOptions["intent"];
    modelExecution?: SendInputOptions["modelExecution"];
    attachments?: unknown[];
    browserAmbientContext?: { tabCount: number; currentUrl?: string; };
    inputId?: string;
    queryId?: QueryId;
    content: string;
    toolDenylist?: readonly string[];
} & TurnBackgroundAttribution): Promise<void> {
    const startedAt = Date.now();
    context.logger?.info("LCode Protocol background turn started", {
        inputId: params.inputId,
        queryId: params.queryId,
        sessionId: record.app.sessionId,
        textLength: params.content.length,
        workspacePath: record.workspace.workspacePath,
    });
    let mutationReason = "prompt_completed";
    const previousAutomationId = record.activeAutomationId;
    const previousOffPeakTaskId = record.activeOffPeakTaskId;
    const activeAutomationId = resolvePromptTurnAutomationId(params);
    const activeOffPeakTaskId = resolvePromptTurnOffPeakTaskId(params);
    const turnToolDisallowlist = buildPromptTurnToolDisallowlist(params, activeAutomationId, activeOffPeakTaskId);
    if (activeAutomationId) {
        record.activeAutomationId = activeAutomationId;
    }
    if (activeOffPeakTaskId) {
        record.activeOffPeakTaskId = activeOffPeakTaskId;
    }
    try {
        const admission = await record.app.sendInput({ attachments: mapProtocolPromptAttachments(params.attachments), text: params.content, }, {
            abortSignal: params.abortController.signal,
            intent: params.intent,
            modelExecution: params.modelExecution,
            browserAmbientContext: params.browserAmbientContext,
            inputId: params.inputId,
            queryId: params.queryId,
            ...(params.automationId
                ? { automationId: params.automationId }
                : params.offPeakTaskId
                    ? {
                        offPeakTaskId: params.offPeakTaskId,
                        ...(params.offPeakRunType ? { offPeakRunType: params.offPeakRunType } : {}),
                    }
                    : {}),
            ...(turnToolDisallowlist ? { toolDisallowlist: turnToolDisallowlist } : {}),
        });
        if (admission.kind === "rejected") {
            throw new ProtocolRequestError(-32010, `Prompt admission rejected: ${admission.reason}`);
        }
        if (admission.kind === "started_turn")
            await admission.completion;
        context.logger?.info("LCode Protocol background turn completed", {
            durationMs: Date.now() - startedAt,
            inputId: params.inputId,
            queryId: params.queryId,
            sessionId: record.app.sessionId,
            workspacePath: record.workspace.workspacePath,
        });
    }
    catch (error) {
        mutationReason = "prompt_failed";
        context.logger?.warn("LCode Protocol background turn failed", {
            durationMs: Date.now() - startedAt,
            error: error instanceof Error ? error.message : String(error),
            inputId: params.inputId,
            sessionId: record.app.sessionId,
            workspacePath: record.workspace.workspacePath,
        });
    }
    finally {
        if (record.activeAbortController === params.abortController) {
            record.activeAbortController = undefined;
            context.logger?.info("LCode Protocol background turn cleared active controller", {
                durationMs: Date.now() - startedAt,
                inputId: params.inputId,
                sessionId: record.app.sessionId,
                workspacePath: record.workspace.workspacePath,
            });
        }
        record.activeAutomationId = previousAutomationId;
        record.activeOffPeakTaskId = previousOffPeakTaskId;
    }
    await afterStateMutation(context, record, mutationReason);
}
function buildPromptTurnToolDisallowlist(params: { automationId?: string; offPeakTaskId?: string; inputId?: string; toolDenylist?: readonly string[]; }, activeAutomationId = params.automationId, activeOffPeakTaskId = params.offPeakTaskId): readonly string[] | undefined {
    const tools = new Set(params.toolDenylist ?? []);
    if (activeAutomationId)
        tools.add("CronCreate");
    if (activeOffPeakTaskId) {
        for (const toolName of ["OffPeakCreate", "SendMessage", "Workflow"])
            tools.add(toolName);
    }
    return tools.size > 0 ? [...tools] : undefined;
}
function resolvePromptTurnAutomationId(params: { automationId?: string; inputId?: string; }): string | undefined {
    const explicit = params.automationId?.trim();
    if (explicit)
        return explicit;
    const inputId = params.inputId?.trim();
    if (!inputId?.startsWith("automation-"))
        return undefined;
    const separatorIndex = inputId.indexOf(":");
    const automationId = separatorIndex >= 0 ? inputId.slice(0, separatorIndex) : inputId;
    return automationId.length > "automation-".length ? automationId : undefined;
}
function resolvePromptTurnOffPeakTaskId(params: { offPeakTaskId?: string; inputId?: string; }): string | undefined {
    const explicit = params.offPeakTaskId?.trim();
    if (explicit)
        return explicit;
    const inputId = params.inputId?.trim();
    if (!inputId?.startsWith("offpeak-"))
        return undefined;
    const separatorIndex = inputId.indexOf(":");
    const offPeakTaskId = separatorIndex >= 0 ? inputId.slice(0, separatorIndex) : inputId;
    return offPeakTaskId.length > "offpeak-".length ? offPeakTaskId : undefined;
}
async function continueGoalAfterChange(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, params: { inputId?: string; reason: string; target: ProtocolGoalTarget; title: string; }) {
    const response = formatGoalChanged(params.title, params.target);
    const isPlanMode = record.app.runtime.getPlanEnabled?.() ?? record.app.getMode?.() === "plan";
    const canContinue = !isPlanMode && !record.activeAbortController;
    if (canContinue) {
        await ensureSessionModelAvailableForNextTurn(context, record);
        const abortController = new AbortController();
        record.activeAbortController = abortController;
        void runWithSessionResidencyFinalization(record, () => runGoalContinuationInBackground(context, record, { abortController, inputId: params.inputId, })).catch(() => {
        });
    }
    const snapshotAfterGoal = await afterStateMutation(context, record, params.reason);
    return {
        response: isPlanMode ? appendPlanModeGoalContinuationNote(response) : response,
        snapshot: snapshotAfterGoal,
        startedTurn: canContinue,
    };
}
async function runGoalContinuationInBackground(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, params: { abortController: AbortController; inputId?: string; }): Promise<void> {
    let mutationReason = "goal_continuation_completed";
    try {
        await record.app.continueActiveTarget?.({ abortSignal: params.abortController.signal, inputId: params.inputId, });
    }
    catch {
        mutationReason = "goal_continuation_failed";
    }
    finally {
        if (record.activeAbortController === params.abortController) {
            record.activeAbortController = undefined;
        }
    }
    await afterStateMutation(context, record, mutationReason);
}
export async function stopSession(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeSessionStopParamsSchema, rawParams);
    const record = requireSession(context, params.sessionId);
    const hadActivePrompt = Boolean(record.activeAbortController);
    let pausedTarget: ProtocolGoalTarget | null = null;
    context.logger?.info("LCode Protocol session/stop received", { hadActivePrompt, sessionId: params.sessionId, workspacePath: record.workspace.workspacePath, });
    if (hadActivePrompt) {
        pausedTarget = await pauseActiveGoalForSessionStop(context, record, { sessionId: params.sessionId, });
    }
    record.activeAbortController?.abort(new Error("LCode Protocol session stopped"));
    if (pausedTarget) {
        await afterStateMutation(context, record, "session_stop_goal_paused");
    }
    return {};
}
async function pauseActiveGoalForSessionStop(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, params: { sessionId: string; }): Promise<ProtocolGoalTarget | null> {
    if (!record.app.readTarget || !record.app.updateTargetStatus) {
        return null;
    }
    const target = await record.app.readTarget();
    if (!target || target.status !== "active") {
        return null;
    }
    try {
        const pausedTarget = await record.app.updateTargetStatus("paused");
        if (pausedTarget) {
            context.logger?.info("LCode Protocol session/stop paused active goal", {
                sessionId: params.sessionId,
                targetId: pausedTarget.targetID,
                workspacePath: record.workspace.workspacePath,
            });
        }
        return pausedTarget;
    }
    catch (error) {
        context.logger?.warn("LCode Protocol session/stop failed to pause active goal", {
            error: error instanceof Error ? error.message : String(error),
            sessionId: params.sessionId,
            targetId: target.targetID,
            workspacePath: record.workspace.workspacePath,
        });
        return null;
    }
}
export async function cancelBackgroundTask(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeSessionCancelBackgroundTaskParamsSchema, rawParams);
    const record = requireSession(context, params.sessionId);
    context.logger?.info("LCode Protocol session/cancelBackgroundTask received", { sessionId: params.sessionId, taskId: params.taskId, workspacePath: record.workspace.workspacePath, });
    if (!record.app.cancelBackgroundTask) {
        throw new ProtocolRequestError(-32031, "Background task cancellation is not supported by this session runtime", { sessionId: params.sessionId, taskId: params.taskId, });
    }
    const result = await record.app.cancelBackgroundTask(params.taskId);
    await afterStateMutation(context, record, "background_task_cancelled");
    return result;
}
export async function setModel(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeSessionSetModelParamsSchema, rawParams);
    const record = requireSession(context, params.sessionId);
    assertExpectedRevision(record, params.expectedRevision);
    await runSessionModelConfigMutation(record.app, async () => {
        await record.app.setModel(params.model);
    });
    return await afterStateMutation(context, record, "model_changed");
}
export async function setThoughtLevel(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeSessionSetThoughtLevelParamsSchema, rawParams);
    if (!params.thoughtLevel) {
        throw new ProtocolRequestError(-32602, "thoughtLevel is required");
    }
    const thoughtLevel = params.thoughtLevel;
    const record = requireSession(context, params.sessionId);
    assertExpectedRevision(record, params.expectedRevision);
    await runSessionModelConfigMutation(record.app, async () => {
        await record.app.setThoughtLevel(thoughtLevel);
    });
    return await afterStateMutation(context, record, "thought_level_changed");
}
export async function setMode(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeSessionSetModeParamsSchema, rawParams);
    const record = requireSession(context, params.sessionId);
    assertExpectedRevision(record, params.expectedRevision);
    await record.app.setMode(params.mode);
    return await afterStateMutation(context, record, "mode_changed");
}
export async function closeSession(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeSessionCloseParamsSchema, rawParams);
    const record = requireSession(context, params.sessionId);
    if (!shouldCloseSessionForExpectedPersistence(record.persistence, params.expectedPersistence)) {
        return { closed: false };
    }
    record.unsubscribe?.();
    await record.app.close?.();
    context.v4Gateway?.disposeSession(params.sessionId);
    context.sessions.delete(params.sessionId);
    await record.eventStore.deleteSession(params.sessionId as SessionId);
    return { closed: true };
}
function shouldCloseSessionForExpectedPersistence(currentPersistence: LCodeSessionPersistence, expectedPersistence?: LCodeSessionPersistence): boolean {
    return expectedPersistence === undefined || currentPersistence === expectedPersistence;
}
export async function generateWorkspaceText(context: LCodeProtocolAgentServerContext, rawParams: unknown, abortSignal?: AbortSignal) {
    const params = parseParams(lcodeWorkspaceGenerateTextParamsSchema, rawParams);
    const active = Array.from(context.sessions.values()).find((record) => record.workspace.workspaceKey === params.workspace.workspaceKey);
    const input = {
        selection: params.selection,
        ...(params.prompt ? { prompt: params.prompt } : {}),
        ...(params.messages ? { messages: params.messages } : {}),
        ...(params.tools
            ? {
                tools: params.tools.map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema, })),
            }
            : {}),
        querySource: params.querySource,
        ...(params.maxOutputTokens ? { maxOutputTokens: params.maxOutputTokens } : {}),
    };
    const app = active?.app ??
        (await createWorkspaceLCodeApp(context, params.workspace, {
            env: context.deps.env,
            eventStore: context.deps.createSessionEventStore("workspace-generate-text"),
            runtimeConfig: { workingDirectory: params.workspace.workspacePath, },
            sessionStore: context.deps.sessionStore,
            version: context.deps.version,
        }));
    try {
        const result = await app.generateWorkspaceText(input, { abortSignal });
        return {
            text: result.text,
            selection: result.selection,
            finishReason: result.finishReason,
            ...(result.usage ? { usage: result.usage } : {}),
            ...(result.toolCalls ? { toolCalls: result.toolCalls } : {}),
        };
    }
    finally {
        if (!active) {
            await app.close?.();
        }
    }
}
function ensureNoActiveTurn(record: LCodeProtocolSessionRecord, message: string): void {
    if (!record.activeAbortController) {
        return;
    }
    throw new ProtocolRequestError(-32010, message);
}
function appendPlanModeGoalContinuationNote(response: string): string {
    return `${response}\n\n${PLAN_MODE_GOAL_CONTINUATION_SKIPPED_MESSAGE}`;
}
function formatGoalSummary(target: ProtocolGoalTarget | null): string {
    if (!target) {
        return "No goal is set. Use /goal <objective> to set one.";
    }
    return formatGoalChanged(`Goal ${target.status}`, target);
}
function formatGoalChanged(title: string, target: ProtocolGoalTarget): string {
    const lines = [title, `Objective: ${target.objective}`];
    if (target.tokensUsed !== undefined || target.tokenBudget !== undefined) {
        const budget = target.tokenBudget === null || target.tokenBudget === undefined
            ? "none"
            : target.tokenBudget.toString();
        lines.push(`Usage: ${target.tokensUsed ?? 0} tokens / ${budget}`);
    }
    if (target.timeUsedSeconds !== undefined) {
        lines.push(`Time: ${target.timeUsedSeconds} seconds`);
    }
    return lines.join("\n");
}
function assertExpectedProviderRevision(_context: LCodeProtocolAgentServerContext, _record: LCodeProtocolSessionRecord, expectedProviderRevision: string | undefined): void {
    void expectedProviderRevision;
}
export async function ensureSessionModelAvailableForNextTurn(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord): Promise<void> {
    if (await ensureSessionModelAvailable(context, record)) {
        record.stateRevision++;
    }
}
async function resolveForkTarget(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, target: LCodeSessionHistoryTarget): Promise<{ targetCheckpointId?: string; targetMessageId?: string; }> {
    if (target.kind === "latestCheckpoint") {
        return {};
    }
    if (target.kind === "checkpoint") {
        return { targetCheckpointId: target.checkpointId };
    }
    if (target.kind === "message") {
        return { targetMessageId: target.messageId };
    }
    return { targetMessageId: await resolveTurnMessageId(context, record, target.turnIndex, "assistant"), };
}
async function resolveTurnMessageId(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, turnIndex: number, role: "assistant" | "user"): Promise<MessageId> {
    const messages = (await readActiveSessionMessages(context, record)).filter(isUserVisibleSessionMessage);
    let currentTurn = -1;
    let lastAssistantForTargetTurn: MessageId | undefined;
    for (const message of messages) {
        if (message.info.role === "user") {
            if (role === "assistant" && currentTurn === turnIndex && lastAssistantForTargetTurn) {
                return lastAssistantForTargetTurn;
            }
            currentTurn += 1;
            if (role === "user" && currentTurn === turnIndex) {
                return message.info.id as MessageId;
            }
            continue;
        }
        if (message.info.role === "assistant" && currentTurn === turnIndex) {
            lastAssistantForTargetTurn = message.info.id as MessageId;
        }
    }
    if (role === "assistant" && lastAssistantForTargetTurn) {
        return lastAssistantForTargetTurn;
    }
    throw new ProtocolRequestError(lcodeProtocolErrorCodes.sessionUnavailable, `Cannot resolve ${role} message for turnIndex=${turnIndex}`);
}
export async function getTaskTokenUsage(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeTaskTokenUsageParamsSchema, rawParams ?? {});
    const usageStore = context.deps.sessionStore as Partial<UsageStorePort> | undefined;
    if (!usageStore?.queryTaskUsage) {
        return {
            sessionId: params.sessionId,
            totalTokens: 0,
            inputTokens: 0,
            outputTokens: 0,
            reasoningTokens: 0,
            cacheCreationTokens: 0,
            cacheReadTokens: 0,
            modelRequestCount: 0,
            modelErrorCount: 0,
            inputBaselineBySource: {},
        };
    }
    const usage = await usageStore.queryTaskUsage({ sessionID: params.sessionId as SessionId, });
    return {
        sessionId: params.sessionId,
        totalTokens: usage.totalTokens,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        reasoningTokens: usage.reasoningTokens,
        cacheCreationTokens: usage.cacheCreationTokens,
        cacheReadTokens: usage.cacheReadTokens,
        modelRequestCount: usage.modelRequestCount,
        modelErrorCount: usage.modelErrorCount,
        inputBaselineBySource: usage.inputBaselineBySource,
    };
}
function isNonActivitySessionEvent(event: SessionEvent): boolean {
    return (event.type === SessionEventType.ModelSelected ||
        event.type === SessionEventType.SessionModeChanged ||
        event.type === SessionEventType.SessionTitleUpdated ||
        event.type === SessionEventType.SessionResumed ||
        event.type === SessionEventType.WorkspaceHookAdmissionUpdated ||
        event.type === SessionEventType.HookRunStarted ||
        event.type === SessionEventType.HookRunProgress ||
        event.type === SessionEventType.HookRunCompleted ||
        event.type === SessionEventType.HookRunFailed ||
        event.type === SessionEventType.HookRunBlocked);
}
function reconcileRecordPersistence(record: LCodeProtocolSessionRecord): void {
    if (record.persistence !== "deferred")
        return;
    if (record.app.runtime?.isSessionPersisted?.() === true)
        record.persistence = "immediate";
}
export function onSessionEvent(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, event: SessionEvent): void {
    const computerUseOperationEvent = mapComputerUseOperationEvent(event);
    if (computerUseOperationEvent) {
        try {
            context.notify({ method: lcodeProtocolMethods.computerUseOperationEvent, params: computerUseOperationEvent, });
            context.logger?.debug("Computer Use operation lifecycle notification sent", {
                event: "lcode_protocol.computer-use.operation-event.sent",
                eventId: computerUseOperationEvent.eventId,
                sessionId: computerUseOperationEvent.sessionId,
                kind: computerUseOperationEvent.kind,
                turnId: "turnId" in computerUseOperationEvent ? computerUseOperationEvent.turnId : undefined,
            });
        }
        catch (error) {
            context.logger?.warn("Computer Use operation lifecycle notification failed", {
                error: error instanceof Error ? error.message : String(error),
                event: "lcode_protocol.computer-use.operation-event.failed",
                eventId: computerUseOperationEvent.eventId,
                sessionId: computerUseOperationEvent.sessionId,
                turnId: "turnId" in computerUseOperationEvent ? computerUseOperationEvent.turnId : undefined,
            });
        }
    }
    if (String(event.sessionId) !== record.app.sessionId) {
        context.v4Gateway?.ingestDetachedLiveSession(String(event.sessionId), event, record.app.sessionId);
        return;
    }
    const nonActivityEvent = isNonActivitySessionEvent(event);
    if (event.type === SessionEventType.ModelSelected) {
        delete record.restoredModelSelection;
    }
    if (!nonActivityEvent) {
        record.updatedAt = Date.now();
    }
    reconcileRecordPersistence(record);
    observeSessionDebug(record, event);
    context.v4Gateway?.ingest(record.app.sessionId, event);
    if (!record.deliveryKind)
        return;
    const deltaInfo = readStreamingDeltaBatchableEvent(event);
    if (deltaInfo && !shouldHideProtocolSessionEvent(record, event)) {
        const batchState = getLiveProtocolStreamingDeltaBatchState(record, record.deliveryKind);
        if (batchState.batch && batchState.batch.batchKey !== deltaInfo.batchKey) {
            flushLiveProtocolStreamingDeltaBatch(context, record, record.deliveryKind);
        }
        batchState.batch = mergeProtocolStreamingDeltaBatch(batchState.batch, event, deltaInfo);
        if (deltaInfo.shouldFlushFirstDelta &&
            !batchState.flushedFirstDeltaBatchKeys.has(deltaInfo.batchKey)) {
            flushLiveProtocolStreamingDeltaBatch(context, record, record.deliveryKind);
            batchState.flushedFirstDeltaBatchKeys.add(deltaInfo.batchKey);
            return;
        }
        if (batchState.batch.delta.length >= batchState.batch.maxChars ||
            shouldFlushProtocolStreamingDeltaBatchForInterval(batchState.batch, batchState.lastFlushAtByBatchKey)) {
            flushLiveProtocolStreamingDeltaBatch(context, record, record.deliveryKind);
        }
        return;
    }
    resetLiveProtocolStreamingDeltaBatch(context, record, record.deliveryKind);
    sendProtocolSessionEvent(context, record, event, record.deliveryKind);
}
function flushLiveProtocolStreamingDeltaBatch(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, deliveryKind?: LCodeDeliveryKind): void {
    const batchState = getLiveProtocolStreamingDeltaBatchState(record, deliveryKind);
    if (!batchState.batch) {
        return;
    }
    rememberProtocolStreamingDeltaBatchFlush(batchState.lastFlushAtByBatchKey, batchState.batch);
    const event = materializeProtocolStreamingDeltaBatch(batchState.batch);
    batchState.batch = undefined;
    sendProtocolSessionEvent(context, record, event, deliveryKind);
}
function resetLiveProtocolStreamingDeltaBatch(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, deliveryKind?: LCodeDeliveryKind): void {
    const batchState = getLiveProtocolStreamingDeltaBatchState(record, deliveryKind);
    flushLiveProtocolStreamingDeltaBatch(context, record, deliveryKind);
    batchState.flushedFirstDeltaBatchKeys.clear();
    batchState.lastFlushAtByBatchKey.clear();
}
function sendProtocolSessionEvent(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, event: SessionEvent, deliveryKind?: LCodeDeliveryKind): void {
    const mappedEvent = mapProtocolSessionEvent(context, record, event, deliveryKind);
    if (!mappedEvent)
        return;
    context.notify({ method: "session/event", params: mappedEvent, });
    logProtocolSessionEventSent(context, event, mappedEvent);
}
function integratedTerminalShellToExecutionSelection(selection: IntegratedTerminalShellSelection | undefined): ExecutionShellSelection | undefined {
    if (!selection ||
        selection.mode === "auto" ||
        !["cmd", "git-bash", "posix"].includes(selection.dialect)) {
        return undefined;
    }
    return {
        display: { name: selection.label, },
        dialect: selection.dialect as ExecutionShellSelection["dialect"],
        id: selection.id,
        label: selection.label,
        path: selection.path,
        source: "user-config",
    };
}
function resolveProtocolBashShellSelection(context: LCodeProtocolAgentServerContext, selection: IntegratedTerminalShellSelection | undefined): ExecutionShellSelection {
    const configuredSelection = integratedTerminalShellToExecutionSelection(selection);
    return resolveEffectiveBashShellSelection({ env: context.deps.env ?? process.env, override: configuredSelection, platform: context.deps.platform ?? process.platform, }).selection;
}
async function requestSessionRuntimePreferences(context: LCodeProtocolAgentServerContext, sessionId: SessionId, scope: LCodeSessionRuntimePreferencesScope, trace?: LCodeProtocolTrace): Promise<LCodeSessionRuntimePreferencesResult> {
    const startedAt = Date.now();
    const traceId = trace?.traceId as TraceId | undefined;
    context.logger?.debug("LCode Protocol runtime preferences request started", {
        event: "lcode_protocol.runtime_preferences.request_started",
        module: "bootstrap.lcode_protocol",
        scope,
        sessionId,
        traceId,
    });
    try {
        const result = await context.requestClient(lcodeProtocolMethods.sessionRequestRuntimePreferences, { sessionId, scope }, lcodeSessionRuntimePreferencesResultSchema, { timeoutMs: LCODE_SESSION_RUNTIME_PREFERENCES_REQUEST_TIMEOUT_MS, ...(trace ? { trace } : {}), });
        context.logger?.debug("LCode Protocol runtime preferences response received", {
            durationMs: Math.max(0, Date.now() - startedAt),
            event: "lcode_protocol.runtime_preferences.response_received",
            module: "bootstrap.lcode_protocol",
            scope,
            sessionId,
            traceId,
        });
        return result;
    }
    catch (error) {
        const errorCode = error instanceof ProtocolRequestError ? error.code : undefined;
        const errorMessage = error instanceof Error ? error.message : String(error);
        const diagnostic = {
            durationMs: Math.max(0, Date.now() - startedAt),
            errorCode,
            errorMessage,
            event: "lcode_protocol.runtime_preferences.request_failed",
            module: "bootstrap.lcode_protocol",
            scope,
            sessionId,
            traceId,
        };
        if (errorCode === -32022) {
            context.logger?.warn("LCode Protocol runtime preferences request timed out", diagnostic);
        }
        else if (errorCode !== -32601 && errorCode !== -32020) {
            context.logger?.warn("LCode Protocol runtime preferences request failed", diagnostic);
        }
        else {
            context.logger?.debug("LCode Protocol runtime preferences compatibility fallback", diagnostic);
        }
        if (error instanceof ProtocolRequestError && (error.code === -32601 || error.code === -32020)) {
            return {
                askUserQuestionAutoResolutionEnabled: true,
                memoryEnabled: false,
                modelContextBudgetStrategy: DEFAULT_LCODE_MODEL_CONTEXT_BUDGET_STRATEGY,
                nativeSearchEnhancementsEnabled: true,
                sessionRecallEnabled: false,
            };
        }
        throw error;
    }
}
async function resolveSessionStartupPreferences(context: LCodeProtocolAgentServerContext, sessionId: SessionId, source: SessionStartupPreferencesSource, trace?: LCodeProtocolTrace): Promise<SessionStartupPreferences> {
    if (source.kind === "inherit") {
        const inheritedShellSelection = source.parent.app.runtime.getSessionShellSelection();
        return {
            memoryEnabled: source.parent.memoryEnabled,
            modelContextBudgetStrategy: DEFAULT_LCODE_MODEL_CONTEXT_BUDGET_STRATEGY,
            nativeSearchEnhancementsEnabled: source.parent.nativeSearchEnhancementsEnabled,
            sessionRecallEnabled: source.parent.sessionRecallEnabled,
            resolveInitialBashShellSelection: async () => inheritedShellSelection,
        };
    }
    const runtimePreferences = await requestSessionRuntimePreferences(context, sessionId, "runtime-materialization", trace);
    await context.v4Interactions.initializeAskUserQuestionAutoResolutionEnabled(runtimePreferences.askUserQuestionAutoResolutionEnabled);
    return {
        memoryEnabled: runtimePreferences.memoryEnabled,
        modelContextBudgetStrategy: DEFAULT_LCODE_MODEL_CONTEXT_BUDGET_STRATEGY,
        nativeSearchEnhancementsEnabled: runtimePreferences.nativeSearchEnhancementsEnabled,
        sessionRecallEnabled: runtimePreferences.sessionRecallEnabled,
        resolveInitialBashShellSelection: async () => {
            const executionPreferences = await requestSessionRuntimePreferences(context, sessionId, "user-execution", trace);
            return resolveProtocolBashShellSelection(context, executionPreferences.integratedTerminalShell);
        },
    };
}
async function materializeSessionRecord(context: LCodeProtocolAgentServerContext, params: LCodeSessionRecordParams, sessionId: SessionId, resume: boolean, source: SessionStartupPreferencesSource, trace?: LCodeProtocolTrace): Promise<LCodeProtocolSessionRecord> {
    const startupPreferences = await resolveSessionStartupPreferences(context, sessionId, source, trace);
    return createRecord(context, params, sessionId, resume, startupPreferences, trace);
}
async function createRecord(context: LCodeProtocolAgentServerContext, params: LCodeSessionRecordParams, sessionId: SessionId, resume: boolean, startupPreferences: SessionStartupPreferences, trace?: LCodeProtocolTrace): Promise<LCodeProtocolSessionRecord> {
    const workspace = "workspace" in params && params.workspace
        ? params.workspace
        : buildWorkspaceRef({ workspacePath: context.deps.cwd ?? process.cwd() });
    const eventStore = context.deps.createSessionEventStore(sessionId);
    const traceContext = createProtocolRootTraceContext(sessionId, trace);
    const initialModel = "model" in params ? params.model : undefined;
    const parentSessionId = "parentSessionId" in params && params.parentSessionId
        ? (params.parentSessionId as SessionId)
        : undefined;
    const taskType = params.taskType ?? "interactive";
    const runtimeMcp = protocolMcpServersToRuntimeMcpConfig(params.mcpServers);
    context.logger?.info("LCode Protocol createRecord MCP config", {
        event: "lcode_protocol.create_record.mcp_config",
        rootTraceId: traceContext.traceId,
        inboundTraceId: trace?.traceId,
        paramMcpServerCount: params.mcpServers?.length ?? 0,
        runtimeHasMcpConfig: Boolean(runtimeMcp),
        runtimeMcpServerCount: Object.keys(runtimeMcp?.servers ?? {}).length,
        sessionId,
        workspaceKey: workspace.workspaceKey,
        workspacePath: workspace.workspacePath,
    });
    let ownSessionRecord: LCodeProtocolSessionRecord | undefined;
    const app = await createWorkspaceLCodeApp(context, workspace, {
        env: context.deps.env,
        eventStore,
        resume,
        runtimeConfig: {
            mode: "mode" in params ? params.mode : undefined,
            modelSelection: "model" in params ? toRuntimeModelSelection(initialModel) : undefined,
            parentSessionId,
            taskType,
            dynamicWorkflowEnabled: ("dynamicWorkflowEnabled" in params && params.dynamicWorkflowEnabled === true) ||
                context.appRuntimePreferences.dynamicWorkflowEnabled === true,
            toolAllowlist: "toolAllowlist" in params ? params.toolAllowlist : undefined,
            toolDisallowlist: "toolDenylist" in params ? params.toolDenylist : undefined,
            nativeSearchEnhancementsEnabled: startupPreferences.nativeSearchEnhancementsEnabled,
            modelContextBudgetStrategy: startupPreferences.modelContextBudgetStrategy,
            ...(startupPreferences.memoryEnabled ? {} : { memory: { enabled: false } }),
            sessionRecall: { enabled: startupPreferences.sessionRecallEnabled },
            ...(runtimeMcp ? { mcp: runtimeMcp } : {}),
            ...(params.worktreeRepair ? { mcp: { enabled: false, servers: {} } } : {}),
            titleGeneration: params.titleGenerationEnabled === false ? { enabled: false } : {},
            workingDirectory: workspace.workspacePath,
            workspaceIdentity: workspace.workspaceIdentity as WorkspaceId | undefined,
            ...(workspace.executionBindingId ? { workspaceBinding: workspace } : {}),
        },
        permissionBroker: createProtocolInteractionBroker(context),
        checkoutExecutionPort: createProtocolCheckoutExecutionPort(context, workspace, params.worktreeRepair),
        automationPort: createProtocolAutomationPort(context, () => ownSessionRecord),
        ...(("offPeakToolEnabled" in params && params.offPeakToolEnabled === true) ||
            context.appRuntimePreferences.offPeakToolEnabled === true
            ? { offPeakPort: createProtocolOffPeakPort(context, () => ownSessionRecord) }
            : {}),
        resolveInitialBashShellSelection: startupPreferences.resolveInitialBashShellSelection,
        browserControlPort: createProtocolBrowserControlBroker(context),
        workspaceHookTrustEnabled: true,
        workspaceHookPolicyProvider: context.deps.workspaceHookPolicyProvider,
        workspaceHookReviewHost: {
            taskId: sessionId,
            runId: `workspace-hook-run:${sessionId}:${crypto.randomUUID()}`,
            workspaceLabel: workspace.workspacePath.split(/[\\/]/u).filter(Boolean).at(-1) ?? workspace.workspacePath,
            ...(workspace.remoteSessionId ? { remoteSessionId: workspace.remoteSessionId } : {}),
        },
        sessionId,
        sessionStore: context.deps.sessionStore,
        traceContext,
        version: context.deps.version,
        modelIoFullRetentionEnabled: context.appRuntimePreferences.modelIoFullRetentionEnabled,
    });
    const now = Date.now();
    const record: LCodeProtocolSessionRecord = {
        app,
        createdAt: now,
        eventStore,
        memoryEnabled: startupPreferences.memoryEnabled,
        modelContextBudgetStrategy: startupPreferences.modelContextBudgetStrategy,
        nativeSearchEnhancementsEnabled: startupPreferences.nativeSearchEnhancementsEnabled,
        sessionRecallEnabled: startupPreferences.sessionRecallEnabled,
        ...(parentSessionId ? { parentSessionId } : {}),
        persistence: "persistence" in params ? (params.persistence ?? "immediate") : "immediate",
        protocolEventSequences: new Map(),
        protocolToolInputTransmissions: new Map(),
        stateRevision: 0,
        taskType,
        traceContext,
        updatedAt: now,
        workspace,
        executionMcpServers: params.mcpServers,
    };
    const unsubscribeSessionEvents = app.runtime.subscribeEvents({ onSessionEvent: (event) => onSessionEvent(context, record, event), });
    record.unsubscribe = () => {
        unsubscribeSessionEvents();
    };
    ownSessionRecord = record;
    return record;
}
async function readPersistedSessionMessages(context: LCodeProtocolAgentServerContext, sessionId: string): Promise<MessageWithParts[]> {
    return await (context.deps.sessionStore?.messages({ sessionID: sessionId as SessionId, }) ?? []);
}
function derivePersistedSessionMode(messages: readonly MessageWithParts[]): LCodeSessionCreateParams["mode"] | undefined {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
        const info = messages[index]?.info;
        if (info?.role === "assistant" && isLCodeSessionMode(info.mode))
            return info.mode;
    }
    return undefined;
}
function isLCodeSessionMode(value: unknown): value is NonNullable<LCodeSessionCreateParams["mode"]> {
    return (value === "plan" ||
        value === "build" ||
        value === "edit" ||
        value === "yolo" ||
        value === "auto");
}
function toRuntimeModelSelection(model: LCodeSessionCreateParams["model"]): ModelSelection | undefined {
    if (!model)
        return undefined;
    return { modelId: model.modelId, providerId: model.providerId, ...(model.options ? { options: model.options } : {}), };
}
interface SnapshotPhaseDurationsMs {
    contextUsageBreakdownEvents: number;
    eventSeq: number;
    goalVerificationEvents: number;
    persistedMessages: number;
    persistedSession: number;
    rewindEvents: number;
    target: number;
    todos: number;
    buildSnapshot: number;
}
interface SnapshotWithDiagnostics { snapshot: Awaited<ReturnType<typeof buildSessionSnapshot>>; phaseDurationsMs: SnapshotPhaseDurationsMs; }
async function snapshot(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, knownSession?: SessionInfo | null, options: { messageLimit?: number; modelAvailability?: "all" | "current"; } = {}) {
    return (await snapshotWithDiagnostics(context, record, knownSession, options)).snapshot;
}
async function snapshotWithDiagnostics(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, knownSession?: SessionInfo | null, options: { messageLimit?: number; modelAvailability?: "all" | "current"; } = {}): Promise<SnapshotWithDiagnostics> {
    const snapshotStartedAt = Date.now();
    const phaseDurationsMs: SnapshotPhaseDurationsMs = {
        contextUsageBreakdownEvents: 0,
        eventSeq: 0,
        goalVerificationEvents: 0,
        persistedMessages: 0,
        persistedSession: 0,
        rewindEvents: 0,
        target: 0,
        todos: 0,
        buildSnapshot: 0,
    };
    const measureSnapshotPhase = async <T>(phase: keyof Omit<SnapshotPhaseDurationsMs, "buildSnapshot">, read: () => Promise<T>): Promise<T> => {
        const phaseStartedAt = Date.now();
        try {
            return await read();
        }
        finally {
            phaseDurationsMs[phase] = Date.now() - phaseStartedAt;
        }
    };
    const [eventSeq, persistedMessages, session, rewindEvents, persistedTarget, persistedTodos, persistedGoalVerificationEvents, persistedContextUsageBreakdownEvents,] = await Promise.all([
        measureSnapshotPhase("eventSeq", () => getProtocolEventSeq(context, record, record.deliveryKind)),
        measureSnapshotPhase("persistedMessages", () => readSessionMessages(context, record)),
        knownSession === undefined
            ? measureSnapshotPhase("persistedSession", () => getPersistedSession(context, record.app.sessionId))
            : knownSession,
        measureSnapshotPhase("rewindEvents", () => readSessionRewindEvents(record)),
        measureSnapshotPhase("target", () => readSnapshotTarget(context, record)),
        measureSnapshotPhase("todos", () => readSnapshotTodos(context, record)),
        measureSnapshotPhase("goalVerificationEvents", () => readSessionTargetCompletionVerificationEvents(context, record)),
        measureSnapshotPhase("contextUsageBreakdownEvents", () => readSessionContextUsageBreakdownEvents(record)),
    ]);
    const messages = projectActiveSessionMessages(persistedMessages, session, rewindEvents);
    const buildStartedAt = Date.now();
    const builtSnapshot = await buildSessionSnapshot({
        app: record.app,
        deliveryKind: record.deliveryKind,
        eventSeq,
        fallbackCreatedAt: record.createdAt,
        fallbackUpdatedAt: record.updatedAt,
        lastError: record.restoreWarning,
        messages: limitMessages(messages, options.messageLimit),
        modelAvailability: options.modelAvailability,
        persistedContextUsageBreakdownEvents,
        persistedGoalVerificationEvents,
        session,
        slashCommandOptions: {
            dynamicWorkflowEnabled: context.appRuntimePreferences.dynamicWorkflowEnabled,
            env: context.deps.env,
            logger: context.logger,
        },
        stateRevision: record.stateRevision,
        target: persistedTarget,
        todos: persistedTodos,
        workspace: record.workspace,
    });
    phaseDurationsMs.buildSnapshot = Date.now() - buildStartedAt;
    const totalDurationMs = Date.now() - snapshotStartedAt;
    if (totalDurationMs >= SLOW_SNAPSHOT_LOG_THRESHOLD_MS) {
        context.logger?.warn("LCode Protocol session snapshot slow", {
            durationMs: totalDurationMs,
            event: "lcode_protocol.session_snapshot.slow",
            messageCount: messages.length,
            module: "bootstrap.lcode_protocol",
            phaseDurationsMs,
            sessionId: record.app.sessionId,
            status: "completed",
            workspaceKey: record.workspace.workspaceKey,
            workspacePath: record.workspace.workspacePath,
        });
    }
    return { snapshot: builtSnapshot, phaseDurationsMs };
}
async function readSnapshotTarget(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord) {
    try {
        return await record.app.readTarget();
    }
    catch (error) {
        context.logger?.warn("Failed to read persisted session goal for protocol snapshot", {
            errorMessage: error instanceof Error ? error.message : String(error),
            event: "lcode_protocol.snapshot.target_read_failed",
            sessionId: record.app.sessionId,
        });
        return undefined;
    }
}
async function readSnapshotTodos(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord) {
    try {
        return await record.app.readTodos();
    }
    catch (error) {
        context.logger?.warn("Failed to read persisted session todos for protocol snapshot", {
            errorMessage: error instanceof Error ? error.message : String(error),
            event: "lcode_protocol.snapshot.todos_read_failed",
            sessionId: record.app.sessionId,
        });
        return [];
    }
}
async function readSessionTargetCompletionVerificationEvents(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord): Promise<SessionEvent[]> {
    const sessionStore = context.deps.sessionStore;
    if (!sessionStore?.sessionEntries) {
        return [];
    }
    try {
        const entries = await sessionStore.sessionEntries({ sessionID: record.app.sessionId as SessionId, type: SESSION_ENTRY_TARGET_COMPLETION_VERIFICATION, });
        return entries
            .map((entry, index) => sessionEntryToTargetCompletionVerificationEvent(entry, record.app.sessionId, index))
            .filter((event): event is SessionEvent => event !== null);
    }
    catch (error) {
        context.logger?.warn("Failed to read persisted goal verification entries", {
            errorMessage: error instanceof Error ? error.message : String(error),
            event: "lcode_protocol.snapshot.goal_verification_entries_read_failed",
            sessionId: record.app.sessionId,
        });
        return [];
    }
}
function sessionEntryToTargetCompletionVerificationEvent(entry: { id: string; sessionID: SessionId; time: { created: number; updated: number; }; data: unknown; }, fallbackSessionId: string, index: number): SessionEvent | null {
    const data = asRecord(entry.data);
    const payload = readTargetCompletionVerificationPayload(data.payload);
    if (!payload) {
        return null;
    }
    const eventId = stringValue(data.eventId) ?? entry.id;
    const traceId = stringValue(data.traceId) ?? "trace_restored_goal_verification";
    const turnId = stringValue(data.turnId);
    return {
        id: eventId as EventId,
        payload,
        sequenceNumber: numberValue(data.sequenceNumber) ?? index + 1,
        sessionId: (entry.sessionID ?? fallbackSessionId) as SessionId,
        timestamp: new Date(entry.time.updated || entry.time.created),
        traceId: traceId as TraceId,
        ...(turnId ? { turnId: turnId as TurnId } : {}),
        type: SessionEventType.TargetCompletionVerification,
    };
}
function readTargetCompletionVerificationPayload(value: unknown): TargetCompletionVerificationPayload | null {
    const record = asRecord(value);
    const targetId = stringValue(record.targetId);
    const verificationId = stringValue(record.verificationId);
    const status = stringValue(record.status);
    if (!targetId || !verificationId || !isTargetCompletionVerificationStatus(status)) {
        return null;
    }
    const verification = asGoalCompletionVerification(record.verification);
    const goalIteration = numberValue(record.goalIteration);
    const anchorAssistantMessageId = stringValue(record.anchorAssistantMessageId);
    const anchorTurnId = stringValue(record.anchorTurnId);
    return {
        targetId,
        verificationId,
        status,
        ...(verification ? { verification } : {}),
        ...(goalIteration ? { goalIteration } : {}),
        ...(anchorAssistantMessageId
            ? { anchorAssistantMessageId: anchorAssistantMessageId as MessageId }
            : {}),
        ...(anchorTurnId ? { anchorTurnId: anchorTurnId as TurnId } : {}),
    };
}
function isTargetCompletionVerificationStatus(status: string | undefined): status is TargetCompletionVerificationPayload["status"] {
    return (status === "started" ||
        status === "completed" ||
        status === "failed_closed" ||
        status === "cancelled");
}
function asGoalCompletionVerification(value: unknown): TargetCompletionVerificationPayload["verification"] | undefined {
    const record = asRecord(value);
    if (typeof record.passed !== "boolean") {
        return undefined;
    }
    const reason = stringValue(record.reason);
    if (!reason) {
        return undefined;
    }
    return { nextAction: stringValue(record.nextAction), passed: record.passed, reason, };
}
function limitMessages<T>(messages: T[], limit?: number): T[] {
    return limit && limit > 0 ? messages.slice(-limit) : messages;
}
async function readSessionMessages(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord) {
    if (!context.deps.sessionStore)
        return [];
    return await context.deps.sessionStore.messages({ sessionID: record.app.sessionId as SessionId, });
}
async function readSessionContextUsageBreakdownEvents(record: LCodeProtocolSessionRecord): Promise<SessionEvent[]> {
    const events = await record.eventStore.getEvents(record.app.sessionId as SessionId);
    return events.filter((event) => event.type === SessionEventType.ModelComplete);
}
async function readActiveSessionMessages(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord): Promise<MessageWithParts[]> {
    const [messages, session, rewindEvents] = await Promise.all([ readSessionMessages(context, record), getPersistedSession(context, record.app.sessionId), readSessionRewindEvents(record), ]);
    return projectActiveSessionMessages(messages, session, rewindEvents);
}
async function readSessionRewindEvents(record: LCodeProtocolSessionRecord): Promise<SessionEvent[]> {
    const events = await record.eventStore.getEvents(record.app.sessionId as SessionId);
    return events.filter((event) => event.type === SessionEventType.RewindTriggered);
}
function projectActiveSessionMessages(messages: MessageWithParts[], session: SessionInfo | null | undefined, rewindEvents: readonly SessionEvent[]): MessageWithParts[] {
    const activeConversationRewinds: ActiveConversationRewindPayload[] = [];
    const sessionRewindPayload = activeConversationRewindPayloadFromSession(session);
    if (sessionRewindPayload) {
        activeConversationRewinds.push(sessionRewindPayload);
    }
    let activeMessages = applyRewindBranch(messages, messages, {
        createdMessageId: sessionRewindPayload?.createdMessageId,
        keptMessageIds: session?.revert?.keptMessageIDs,
        targetMessageId: sessionRewindPayload?.targetMessageId,
    });
    for (const event of rewindEvents) {
        const payload = parseActiveConversationRewindPayload(event);
        if (!payload?.targetMessageId) {
            continue;
        }
        activeConversationRewinds.push(payload);
        activeMessages = applyRewindBranch(activeMessages, messages, payload);
    }
    return filterRewindCommandAckMessages(activeMessages, activeConversationRewinds);
}
type ActiveConversationRewindPayload = { createdMessageId: MessageId; targetMessageId: MessageId; };
function activeConversationRewindPayloadFromSession(session: SessionInfo | null | undefined): ActiveConversationRewindPayload | null {
    const createdMessageId = session?.revert?.createdMessageID;
    const targetMessageId = session?.revert?.targetMessageID;
    if (!createdMessageId || !targetMessageId) {
        return null;
    }
    return { createdMessageId, targetMessageId };
}
function parseActiveConversationRewindPayload(event: SessionEvent): ActiveConversationRewindPayload | null {
    try {
        const payload = parseRewindTriggeredPayload(event.payload);
        if (payload.strategy !== RewindStrategy.ActiveChain ||
            (payload.scope !== RewindScope.Conversation && payload.scope !== RewindScope.Both) ||
            !payload.createdMessageId ||
            !payload.targetMessageId) {
            return null;
        }
        return { createdMessageId: payload.createdMessageId, targetMessageId: payload.targetMessageId, };
    }
    catch {
        return null;
    }
}
function filterRewindCommandAckMessages(messages: MessageWithParts[], activeConversationRewinds: readonly ActiveConversationRewindPayload[]): MessageWithParts[] {
    if (activeConversationRewinds.length === 0) {
        return messages;
    }
    const targetByNoticeMessageId = new Map<MessageId, MessageId>();
    for (const rewind of activeConversationRewinds) {
        targetByNoticeMessageId.set(rewind.createdMessageId, rewind.targetMessageId);
    }
    return messages.filter((message) => !isRewindCommandAckMessage(message, targetByNoticeMessageId));
}
function isRewindCommandAckMessage(message: MessageWithParts, targetByNoticeMessageId: ReadonlyMap<MessageId, MessageId>): boolean {
    if (message.info.role !== "assistant") {
        return false;
    }
    const targetMessageId = targetByNoticeMessageId.get(message.info.parentID);
    if (!targetMessageId) {
        return false;
    }
    const text = message.parts
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("")
        .trim();
    const ackText = `Rewound conversation to before message ${targetMessageId}.`;
    return text === ackText || text.endsWith(`\n${ackText}`);
}
function isUserVisibleSessionMessage(message: MessageWithParts): boolean {
    if (message.info.role !== "user") {
        return true;
    }
    const policy = getConversationMessageProjectionPolicy(message);
    return policy === "realUserInput" || policy === "timelineOnly";
}
function applyRewindBranch(activeMessages: MessageWithParts[], allMessages: MessageWithParts[], options: { createdMessageId?: MessageId; keptMessageIds?: readonly MessageId[]; targetMessageId?: MessageId; }): MessageWithParts[] {
    if (!options.targetMessageId) {
        return activeMessages;
    }
    if (options.keptMessageIds) {
        const messagesById = new Map(allMessages.map((message) => [message.info.id, message]));
        const keptMessages = options.keptMessageIds
            .map((messageId) => messagesById.get(messageId))
            .filter((message): message is MessageWithParts => message !== undefined);
        if (!options.createdMessageId) {
            return keptMessages;
        }
        const createdIndex = allMessages.findIndex((message) => message.info.id === options.createdMessageId);
        return createdIndex >= 0 ? [...keptMessages, ...allMessages.slice(createdIndex)] : keptMessages;
    }
    const targetIndex = activeMessages.findIndex((message) => message.info.id === options.targetMessageId);
    if (targetIndex < 0) {
        return activeMessages;
    }
    const keptMessages = activeMessages.slice(0, targetIndex);
    if (!options.createdMessageId) {
        return keptMessages;
    }
    const createdIndex = allMessages.findIndex((message) => message.info.id === options.createdMessageId);
    if (createdIndex < 0) {
        return keptMessages;
    }
    return [...keptMessages, ...allMessages.slice(createdIndex)];
}
async function getPersistedSession(context: LCodeProtocolAgentServerContext, sessionId: string): Promise<SessionInfo | null> {
    const sessionStore = context.deps.sessionStore;
    if (!sessionStore)
        return null;
    const session = await sessionStore.getSession(sessionId as SessionId);
    if (!session)
        return null;
    return await repairPersistedRemoteSessionPaths(sessionStore, session, {
        onPersistenceFailure: (error) => {
            context.logger?.warn("Session path repair persistence failed; using in-memory repair", {
                errorMessage: error instanceof Error ? error.message : String(error),
                event: "lcode_protocol.session.path_repair.persist_failed",
                sessionId,
            });
        },
    });
}
const CONFIG_ONLY_MUTATION_REASONS = new Set([ "model_changed", "thought_level_changed", "mode_changed", ]);
export async function afterStateMutation(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, reason: string) {
    if (!record.activeAbortController) {
        await ensureSessionModelAvailable(context, record);
    }
    record.stateRevision++;
    const configOnlyMutation = CONFIG_ONLY_MUTATION_REASONS.has(reason);
    if (!configOnlyMutation) {
        record.updatedAt = Date.now();
    }
    const stateSnapshot = await snapshot(context, record, undefined, { modelAvailability: "current", });
    emitStateUpdated(context, record, reason, stateSnapshot.settings);
    return stateSnapshot;
}
function afterPromptAccepted(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, reason: string) {
    record.stateRevision++;
    record.updatedAt = Date.now();
    emitStateUpdated(context, record, reason, { status: "running" });
    return { accepted: true as const, sessionId: record.app.sessionId, stateRevision: record.stateRevision, };
}
function emitStateUpdated(context: LCodeProtocolAgentServerContext, record: LCodeProtocolSessionRecord, reason: string, patch: unknown): void {
    const notification: LCodeStateUpdatedNotification = {
        patch,
        reason,
        revision: record.stateRevision,
        scope: "session",
        sessionId: record.app.sessionId,
        type: "state.updated",
        workspace: record.workspace,
    };
    context.notify({ method: "state.updated", params: notification });
}
