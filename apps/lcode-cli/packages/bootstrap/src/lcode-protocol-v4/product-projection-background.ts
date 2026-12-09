import type { ProductProjectionState } from "./product-projection-state.js";
import type { CanonicalUserIntentFact } from "./event-normalizer.js";
import type { ConversationDelta, ToolCallRow, BackgroundWorkSummary } from "@lcode/shared/lcode-protocol-v4";
import { parseLCodeBackgroundTaskNotificationText, lcodeBackgroundTaskNotificationToolUpdateStatus, lcodeBackgroundTaskResultConsumedPayloadSchema, resolveLCodeBackgroundTaskControlKind } from "@lcode/shared";
import { findToolRow, ms } from "./product-projection-rows.js";
import { buildToolOutput } from "./projection-rows.js";
import { type SessionEvent, SessionEventType } from "@lcode/contracts";
type ApplyBackgroundTaskNotificationHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "toolRowIdByCallId">;
type BackgroundTaskResultConsumedHost = Pick<ProductProjectionState, "snapshot" | "backgroundLifecycleByWorkId" | "consumedBackgroundLifecycles">;
export function applyBackgroundTaskNotification(host: ApplyBackgroundTaskNotificationHost, fact: CanonicalUserIntentFact): ConversationDelta[] {
    const parsed = parseLCodeBackgroundTaskNotificationText(fact.input);
    if (!parsed)
        return [];
    const row = findToolRow(host, parsed.toolUseId);
    if (!row)
        return [];
    const notificationStatus = lcodeBackgroundTaskNotificationToolUpdateStatus(parsed.notification.status);
    const status: ToolCallRow["status"] = notificationStatus === "failed"
        ? "error"
        : notificationStatus === "stopped"
            ? "cancelled"
            : "success";
    const content = parsed.notification.result ?? parsed.notification.summary ?? parsed.notification.error;
    const next: ToolCallRow = {
        ...row,
        status,
        ...(content
            ? { output: buildToolOutput({ success: status === "success", content }, parsed.toolUseId), }
            : {}),
        endedAt: ms(fact.event),
    };
    if (status === "error") {
        next.error = { code: "fault.runtime.backgroundTaskFailed", message: parsed.notification.error ?? content ?? "Background task failed.", };
    }
    else {
        delete next.error;
    }
    return [{ op: "row.upserted", row: next }];
}
export function onBackgroundTaskResultConsumed(host: BackgroundTaskResultConsumedHost, event: SessionEvent): ConversationDelta[] {
    const parsed = lcodeBackgroundTaskResultConsumedPayloadSchema.safeParse(event.payload);
    if (!parsed.success)
        return [];
    const { workId, lifecycleId } = parsed.data;
    host.consumedBackgroundLifecycles.add(lifecycleId);
    if (parsed.data.delivery === "continuation")
        return [];
    const currentLifecycle = host.backgroundLifecycleByWorkId.get(workId);
    if (currentLifecycle && currentLifecycle !== lifecycleId)
        return [];
    const previous = host.snapshot.backgroundWorks;
    const backgroundWorks = previous.filter((work) => work.workId !== workId);
    return backgroundWorks.length === previous.length
        ? []
        : [{ op: "state.updated", patch: { backgroundWorks } }];
}
export function removeConsumedBackgroundWorks(host: BackgroundTaskResultConsumedHost): ConversationDelta[] {
    const previous = host.snapshot.backgroundWorks;
    const backgroundWorks = previous.filter((work) => {
        const lifecycleId = host.backgroundLifecycleByWorkId.get(work.workId);
        return !lifecycleId || !host.consumedBackgroundLifecycles.has(lifecycleId);
    });
    return backgroundWorks.length === previous.length
        ? []
        : [{ op: "state.updated", patch: { backgroundWorks } }];
}
export function onBackgroundTaskLifecycle(host: BackgroundTaskResultConsumedHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as {
        taskId?: string;
        lifecycleId?: string;
        toolName?: string;
        taskKind?: string;
        command?: string;
        description?: string;
        status?: string;
        cancellable?: boolean;
        blocked?: boolean;
        childSessionId?: string;
    };
    const workId = payload.taskId;
    if (!workId)
        return [];
    if (payload.lifecycleId) {
        const previousLifecycle = host.backgroundLifecycleByWorkId.get(workId);
        if (event.type !== SessionEventType.BackgroundTaskStarted &&
            previousLifecycle &&
            previousLifecycle !== payload.lifecycleId)
            return [];
        host.backgroundLifecycleByWorkId.set(workId, payload.lifecycleId);
        if (host.consumedBackgroundLifecycles.has(payload.lifecycleId))
            return [];
    }
    const prev = host.snapshot.backgroundWorks;
    const existing = prev.find((work) => work.workId === workId);
    const legacyKind = resolveLCodeBackgroundTaskControlKind(payload);
    const kind: BackgroundWorkSummary["kind"] = payload.taskKind === "subagent"
        ? "subagent"
        : payload.taskKind === "bash"
            ? "bash"
            : payload.taskKind === "workflow"
                ? "workflow"
                : legacyKind === "agent"
                    ? "subagent"
                    : legacyKind === "bash"
                        ? "bash"
                        : (existing?.kind ?? "bash");
    const rawStatus = payload.status ?? "running";
    const status: "running" | "resultPending" | "failed" | "cancelled" = rawStatus === "running"
        ? "running"
        : rawStatus === "cancelled"
            ? "cancelled"
            : rawStatus === "completed"
                ? "resultPending"
                : "failed";
    const title = payload.description?.trim() ||
        payload.command?.trim() ||
        existing?.title ||
        payload.toolName ||
        workId;
    const next: BackgroundWorkSummary = {
        workId,
        kind,
        title,
        status,
        startedAt: event.type === SessionEventType.BackgroundTaskStarted
            ? ms(event)
            : (existing?.startedAt ?? ms(event)),
        ...(status === "running" ? {} : { endedAt: ms(event) }),
        ...(typeof payload.cancellable === "boolean"
            ? { cancellable: payload.cancellable }
            : existing?.cancellable !== undefined
                ? { cancellable: existing.cancellable }
                : {}),
        ...(typeof payload.blocked === "boolean"
            ? { blocked: payload.blocked }
            : existing?.blocked !== undefined
                ? { blocked: existing.blocked }
                : {}),
        anchorRowId: existing?.anchorRowId ?? null,
        ...(payload.childSessionId
            ? { childSessionId: payload.childSessionId }
            : existing?.childSessionId
                ? { childSessionId: existing.childSessionId }
                : {}),
    };
    if (existing &&
        existing.status === next.status &&
        existing.title === next.title &&
        existing.kind === next.kind &&
        existing.cancellable === next.cancellable &&
        existing.blocked === next.blocked &&
        existing.childSessionId === next.childSessionId) {
        return [];
    }
    const backgroundWorks = existing
        ? prev.map((work) => (work.workId === workId ? next : work))
        : [...prev, next];
    return [{ op: "state.updated", patch: { backgroundWorks } }];
}
