import type { CompactTimelineStatus, CompactTrigger, GoalStatus, SyntheticUserMessageSource, ToolResultPayload, TurnResultType, TurnStartedPayload } from "@lcode/contracts";
import type { GoalState, TimelineMarkerPayload, ToolOutput, TurnHeaderRow, UserInputRow } from "@lcode/shared/lcode-protocol-v4";
import { PROTOCOL_V4_LIMITS } from "@lcode/shared/lcode-protocol-v4";
interface RowBaseInput { rowId: number; turnId: string; createdAt: number; createdAtSeq: number; }
function mapTurnHeaderOrigin(source: SyntheticUserMessageSource | undefined): TurnHeaderRow["origin"] {
    switch (source) {
        case "background_task":
            return "backgroundResult";
        case "goal-continuation":
            return "goalContinuation";
        case "rewind":
            return "editRerun";
        default:
            return "userInput";
    }
}
function mapUserInputOrigin(source: SyntheticUserMessageSource | undefined): UserInputRow["origin"] {
    switch (source) {
        case "background_task":
            return "backgroundResult";
        case "goal-continuation":
            return "goalContinuation";
        case "subagent":
        case "subagent_message":
            return "mailbox";
        case "fork":
        case "plugin_reference":
        case "rewind":
        case "todo_reminder":
            return "synthetic";
        default:
            return "realUser";
    }
}
export function buildTurnHeaderRow(base: RowBaseInput, payload: TurnStartedPayload): TurnHeaderRow {
    return {
        ...base,
        kind: "turnHeader",
        origin: mapTurnHeaderOrigin(payload.inputSource),
        executionKind: payload.executionKind ?? "agent",
        ...(payload.originMeta ? { originMeta: payload.originMeta } : {}),
        state: "running",
        startedAt: base.createdAt,
    };
}
export function buildUserInputRow(base: RowBaseInput, payload: TurnStartedPayload): UserInputRow {
    const attachments = payload.intent?.attachmentRefs ??
        payload.attachments?.map((meta, index) => ({
            ref: meta.ref ?? `turn-attachment/${base.rowId}/${index}`,
            fileName: meta.fileName,
            mime: meta.mime,
            bytes: meta.bytes,
        }));
    const sourceCommandId = payload.intent?.sourceCommandId ?? payload.inputId;
    const rootSourceCommandId = payload.intent?.provenance?.sourceCommandId ?? sourceCommandId;
    return {
        ...base,
        kind: "userInput",
        text: payload.input,
        origin: mapUserInputOrigin(payload.inputSource),
        ...(sourceCommandId ? { sourceCommandId } : {}),
        ...(rootSourceCommandId ? { rootSourceCommandId } : {}),
        ...(payload.intent?.clientId ? { clientId: payload.intent.clientId } : {}),
        ...(payload.epilogueStart === undefined ? {} : { epilogueStart: payload.epilogueStart }),
        ...(attachments && attachments.length > 0 ? { attachments } : {}),
    };
}
export function mapTurnResultToHeaderState(resultType: TurnResultType): Exclude<TurnHeaderRow["state"], "running"> {
    switch (resultType) {
        case "success":
            return "completedSuccess";
        case "cancelled":
            return "completedInterrupted";
        default:
            return "failed";
    }
}
export function mapCompactMarkerStatus(status: CompactTimelineStatus): Extract<TimelineMarkerPayload, { type: "compact"; }>["status"] {
    switch (status) {
        case "started":
        case "retrying":
            return "running";
        case "completed":
            return "success";
        case "skipped":
            return "noop";
        case "interrupted":
            return "cancelled";
        default:
            return "failed";
    }
}
export function mapCompactMarkerOrigin(trigger: CompactTrigger): Extract<TimelineMarkerPayload, { type: "compact"; }>["origin"] {
    return trigger === "manual" ? "manual" : "auto";
}
export function mapGoalStatus(status: GoalStatus): GoalState["status"] {
    switch (status) {
        case "active":
            return "active";
        case "complete":
            return "verified";
        default:
            return "paused";
    }
}
export function buildToolOutput(result: ToolResultPayload, toolCallId: string): ToolOutput {
    const text = result.content;
    const display = result.display?.kind === "node_repl_images" ? undefined : result.display;
    const headBytes = PROTOCOL_V4_LIMITS.toolOutputFinalHeadBytes;
    const tailBytes = PROTOCOL_V4_LIMITS.toolOutputFinalTailBytes;
    const totalBytes = Buffer.byteLength(text, "utf8");
    if (totalBytes <= headBytes + tailBytes) {
        return { text, ...(display ? { display } : {}) };
    }
    const buffer = Buffer.from(text, "utf8");
    const head = buffer.subarray(0, headBytes).toString("utf8");
    const tail = buffer.subarray(buffer.length - tailBytes).toString("utf8");
    return { text: `${head}\n…\n${tail}`, ...(display ? { display } : {}), truncated: { totalBytes, ref: `tool-output/${toolCallId}` }, };
}
