import type { ProductProjectionState } from "./product-projection-state.js";
import { type SessionEvent, type ToolCallScheduledPayload, type ToolCallStartedPayload, type ToolCallResultPayload, type ToolCallErrorPayload, CoreErrorType } from "@lcode/contracts";
import type { ConversationDelta, ToolCallRow } from "@lcode/shared/lcode-protocol-v4";
import { isRunning } from "./product-projection-session.js";
import { shouldHideInvalidToolCallFromProduct } from "../tool-call-product-visibility.js";
import { stringifyToolInput, toProtocolToolCallDisplay } from "./product-projection-tool-payloads.js";
import { readOfficialCuaAction, resolveCuaAppIdentity, parseListAppsSnapshot } from "./cua-app-snapshot.js";
import { findToolRow, rowBase, turnIdOf, ms } from "./product-projection-rows.js";
import { extractPlanStepsFromToolInput, extractPlanStepsFromToolOutput } from "@lcode/shared";
import { projectToolActivity } from "./product-projection-bash-progress.js";
import { buildToolOutput } from "./projection-rows.js";
type ToolCallScheduledHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "nextRowId" | "toolRowIdByCallId" | "latestListAppsSnapshot" | "fileToolInputPreviewByCallId" | "entityIdByRowId" | "productTurnIdByRuntimeTurnId" | "currentTurnId">;
type ToolCallActivityHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "toolRowIdByCallId">;
type ToolCallResultHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "toolRowIdByCallId" | "latestListAppsSnapshot">;
type TodoPlanDeltasHost = Pick<ProductProjectionState, "snapshot">;
export function onToolCallScheduled(host: ToolCallScheduledHost, event: SessionEvent): ConversationDelta[] {
    if (isMirroredSubagentToolEvent(event) || !isRunning(host))
        return [];
    const payload = event.payload as ToolCallScheduledPayload;
    const toolCallId = String(payload.toolCallId);
    host.fileToolInputPreviewByCallId.delete(toolCallId);
    if (shouldHideInvalidToolCallFromProduct(payload.toolName))
        return [];
    const inputText = stringifyToolInput(payload.input);
    const cuaAction = readOfficialCuaAction(payload.toolName);
    const cuaApp = cuaAction && cuaAction !== "list_apps"
        ? resolveCuaAppIdentity(payload.input, host.latestListAppsSnapshot)
        : undefined;
    const existing = findToolRow(host, toolCallId);
    const planDeltas = todoPlanDeltas(host, event, extractPlanStepsFromToolInput({ title: payload.toolName, kind: payload.toolName, input: payload.input, }));
    if (existing) {
        return [
            {
                op: "row.upserted",
                row: {
                    ...existing,
                    ...(payload.assistantMessageId
                        ? { assistantResponseId: String(payload.assistantMessageId) }
                        : {}),
                    inputText,
                    input: payload.input,
                    ...(cuaApp ? { cuaApp } : {}),
                    ...(payload.display?.kind === "mcp_tool" ? { display: payload.display } : {}),
                },
            },
            ...planDeltas,
        ];
    }
    const row: ToolCallRow = {
        ...rowBase(host, event, turnIdOf(host, event), toolCallId),
        kind: "toolCall",
        ...(payload.assistantMessageId
            ? { assistantResponseId: String(payload.assistantMessageId) }
            : {}),
        toolCallId,
        toolName: payload.toolName,
        status: "inputStreaming",
        inputText,
        input: payload.input,
        ...(cuaApp ? { cuaApp } : {}),
        ...(payload.display?.kind === "mcp_tool" ? { display: payload.display } : {}),
    };
    host.toolRowIdByCallId.set(toolCallId, row.rowId);
    return [{ op: "row.appended", row }, ...planDeltas];
}
export function onToolCallActivity(host: ToolCallActivityHost, event: SessionEvent): ConversationDelta[] {
    if (isMirroredSubagentToolEvent(event) || !isRunning(host))
        return [];
    const payload = event.payload as ToolCallStartedPayload;
    const row = findToolRow(host, String(payload.toolCallId));
    if (!row)
        return [];
    return projectToolActivity(event, row);
}
export function onToolCallResult(host: ToolCallResultHost, event: SessionEvent): ConversationDelta[] {
    if (isMirroredSubagentToolEvent(event) || !isRunning(host))
        return [];
    const payload = event.payload as ToolCallResultPayload;
    const toolCallId = String(payload.toolCallId);
    const row = findToolRow(host, toolCallId);
    if (!row)
        return [];
    const success = payload.result.success;
    if (success && readOfficialCuaAction(row.toolName) === "list_apps") {
        const snapshot = parseListAppsSnapshot(payload.result.content, payload.result.display);
        if (snapshot)
            host.latestListAppsSnapshot = snapshot;
    }
    const display = toProtocolToolCallDisplay(payload.result.display);
    const next: ToolCallRow = {
        ...row,
        status: success ? "success" : "error",
        output: buildToolOutput(payload.result, toolCallId),
        ...(display ? { display } : {}),
        endedAt: ms(event),
    };
    if (!success) {
        next.error = {
            code: payload.result.error?.type ?? "fault.runtime.toolFailed",
            message: payload.result.error?.message ?? "Tool execution failed.",
        };
    }
    const planDeltas = success
        ? todoPlanDeltas(host, event, extractPlanStepsFromToolOutput({ title: row.toolName, kind: row.toolName, output: payload.result.content, }))
        : [];
    return [{ op: "row.upserted", row: next }, ...planDeltas];
}
function todoPlanDeltas(host: TodoPlanDeltasHost, event: SessionEvent, steps: ReturnType<typeof extractPlanStepsFromToolInput>): ConversationDelta[] {
    if (!steps)
        return [];
    const items = steps.map((step, index) => ({
        id: step.id || `todo-${index + 1}`,
        content: step.title,
        status: step.status === "in_progress"
            ? ("inProgress" as const)
            : step.status === "completed"
                ? ("completed" as const)
                : ("pending" as const),
    }));
    const updatedAt = ms(event);
    const goal = host.snapshot.goal;
    if (!goal) {
        return [{ op: "state.updated", patch: { plan: { items, updatedAt } } }];
    }
    const iteration = goal.status === "verifying" || goal.status === "verified" || goal.status === "failed"
        ? Math.max(1, goal.iteration)
        : Math.max(1, goal.iteration + 1);
    const iterations = [ ...goal.iterations.filter((entry) => entry.iteration !== iteration), { iteration, items, updatedAt }, ].sort((left, right) => left.iteration - right.iteration);
    return [
        {
            op: "state.updated",
            patch: { goal: { ...goal, iterations }, plan: { items, updatedAt }, },
        },
    ];
}
export function onToolCallError(host: ToolCallActivityHost, event: SessionEvent): ConversationDelta[] {
    if (isMirroredSubagentToolEvent(event) || !isRunning(host))
        return [];
    const payload = event.payload as ToolCallErrorPayload;
    const row = findToolRow(host, String(payload.toolCallId));
    if (!row)
        return [];
    const cancelled = payload.error.type === CoreErrorType.ToolCancelled || payload.error.code === "TOOL_CANCELLED";
    return [
        {
            op: "row.upserted",
            row: {
                ...row,
                status: cancelled ? "cancelled" : "error",
                ...(cancelled
                    ? { error: undefined }
                    : { error: { code: payload.error.type, message: payload.error.message } }),
                endedAt: ms(event),
            },
        },
    ];
}
function isMirroredSubagentToolEvent(event: SessionEvent): boolean {
    const payload = event.payload as unknown as Record<string, unknown>;
    return payload.source === "subagent";
}
