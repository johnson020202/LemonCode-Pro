import type { ProductProjectionState } from "./product-projection-state.js";
import type { SessionEvent } from "@lcode/contracts";
import type { ConversationDelta, SubagentRow, BackgroundWorkSummary } from "@lcode/shared/lcode-protocol-v4";
import { ms, rowBase, turnIdOf, findSubagentRow } from "./product-projection-rows.js";
type SubagentSpawnedHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "nextRowId" | "subagentRowIdByAgentId" | "backgroundLifecycleByWorkId" | "consumedBackgroundLifecycles" | "entityIdByRowId" | "productTurnIdByRuntimeTurnId" | "currentTurnId">;
type ResumedSubagentBackgroundWorkDeltaHost = Pick<ProductProjectionState, "snapshot" | "backgroundLifecycleByWorkId" | "consumedBackgroundLifecycles">;
type SubagentMessageHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "subagentRowIdByAgentId">;
type SubagentStoppedHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "nextRowId" | "subagentRowIdByAgentId" | "entityIdByRowId" | "productTurnIdByRuntimeTurnId" | "currentTurnId">;
type FindSubagentLifecycleRowHost = Pick<ProductProjectionState, "snapshot" | "rowIndexById" | "subagentRowIdByAgentId" | "productTurnIdByRuntimeTurnId" | "currentTurnId">;
export function onSubagentSpawned(host: SubagentSpawnedHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as Record<string, unknown>;
    const agentId = subagentAgentId(payload, event);
    const existing = findSubagentLifecycleRow(host, agentId, payload, event);
    if (existing)
        host.subagentRowIdByAgentId.set(agentId, existing.rowId);
    const childSessionId = stringPayload(payload, "childSessionId");
    const parentToolCallId = stringPayload(payload, "parentToolCallId");
    const resumedBackgroundWork = resumedSubagentBackgroundWorkDelta(host, event, payload, agentId, childSessionId);
    if (existing?.status === "running" &&
        (!childSessionId || childSessionId === existing.childSessionId) &&
        (!parentToolCallId || parentToolCallId === existing.parentToolCallId) &&
        (payload.background !== true || existing.backgrounded === true)) {
        return resumedBackgroundWork ? [resumedBackgroundWork] : [];
    }
    if (existing) {
        const row: SubagentRow = {
            ...existing,
            status: "running",
            summaryText: stringPayload(payload, "description") ??
                stringPayload(payload, "prompt") ??
                existing.summaryText,
            ...(!existing.parentToolCallId && parentToolCallId ? { parentToolCallId } : {}),
            ...(childSessionId ? { childSessionId } : {}),
            ...(payload.background === true ? { backgrounded: true as const } : {}),
            ...(payload.background === true ? { workId: agentId } : {}),
            startedAt: ms(event),
        };
        delete row.endedAt;
        return [{ op: "row.upserted", row }, ...(resumedBackgroundWork ? [resumedBackgroundWork] : [])];
    }
    const row: SubagentRow = {
        ...rowBase(host, event, turnIdOf(host, event), agentId),
        kind: "subagent",
        ...(stringPayload(payload, "parentToolCallId")
            ? { parentToolCallId: stringPayload(payload, "parentToolCallId") }
            : {}),
        subagentType: stringPayload(payload, "agentType") ?? "subagent",
        status: "running",
        summaryText: stringPayload(payload, "description") ??
            stringPayload(payload, "summaryText") ??
            stringPayload(payload, "prompt") ??
            "",
        ...(stringPayload(payload, "childSessionId")
            ? { childSessionId: stringPayload(payload, "childSessionId") }
            : {}),
        ...(payload.background === true ? { backgrounded: true as const } : {}),
        ...(payload.background === true ? { workId: agentId } : {}),
        startedAt: ms(event),
    };
    host.subagentRowIdByAgentId.set(agentId, row.rowId);
    return [{ op: "row.appended", row }, ...(resumedBackgroundWork ? [resumedBackgroundWork] : [])];
}
function resumedSubagentBackgroundWorkDelta(host: ResumedSubagentBackgroundWorkDeltaHost, event: SessionEvent, payload: Record<string, unknown>, agentId: string, childSessionId: string | undefined): ConversationDelta | undefined {
    if (payload.background !== true || payload.resumed !== true || !childSessionId) {
        return undefined;
    }
    const previous = host.snapshot.backgroundWorks;
    const lifecycleId = stringPayload(payload, "lifecycleId");
    if (lifecycleId) {
        host.backgroundLifecycleByWorkId.set(agentId, lifecycleId);
        if (host.consumedBackgroundLifecycles.has(lifecycleId))
            return undefined;
    }
    const existing = previous.find((work) => work.workId === agentId);
    const title = stringPayload(payload, "description") ??
        stringPayload(payload, "prompt") ??
        existing?.title ??
        agentId;
    if (existing?.status === "running" &&
        existing.kind === "subagent" &&
        existing.title === title &&
        existing.childSessionId === childSessionId &&
        existing.cancellable === true) {
        return undefined;
    }
    const next: BackgroundWorkSummary = {
        workId: agentId,
        kind: "subagent",
        title,
        status: "running",
        startedAt: ms(event),
        cancellable: true,
        anchorRowId: existing?.anchorRowId ?? null,
        childSessionId,
    };
    const backgroundWorks = existing
        ? previous.map((work) => (work.workId === agentId ? next : work))
        : [...previous, next];
    return { op: "state.updated", patch: { backgroundWorks } };
}
export function onSubagentMessage(host: SubagentMessageHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as Record<string, unknown>;
    const row = findSubagentRow(host, subagentAgentId(payload, event));
    const append = stringPayload(payload, "summaryText") ??
        stringPayload(payload, "text") ??
        stringPayload(payload, "message");
    if (!row || !append)
        return [];
    return [{ op: "row.delta", rowId: row.rowId, path: "summaryText", append }];
}
export function onSubagentStopped(host: SubagentStoppedHost, event: SessionEvent): ConversationDelta[] {
    const payload = event.payload as Record<string, unknown>;
    const agentId = subagentAgentId(payload, event);
    const existing = findSubagentLifecycleRow(host, agentId, payload, event);
    const parentToolCallId = stringPayload(payload, "parentToolCallId");
    const status = mapSubagentStatus(stringPayload(payload, "status"));
    const summaryText = stringPayload(payload, "summaryText") ??
        stringPayload(payload, "result") ??
        stringPayload(payload, "error") ??
        stringPayload(payload, "description") ??
        existing?.summaryText ??
        "";
    const row: SubagentRow = existing
        ? {
            ...existing,
            status,
            summaryText,
            endedAt: ms(event),
            ...(!existing.parentToolCallId && parentToolCallId ? { parentToolCallId } : {}),
            ...(stringPayload(payload, "childSessionId")
                ? { childSessionId: stringPayload(payload, "childSessionId") }
                : {}),
        }
        : {
            ...rowBase(host, event, turnIdOf(host, event), agentId),
            kind: "subagent",
            ...(stringPayload(payload, "parentToolCallId")
                ? { parentToolCallId: stringPayload(payload, "parentToolCallId"), }
                : {}),
            subagentType: stringPayload(payload, "agentType") ?? "subagent",
            status,
            summaryText,
            ...(stringPayload(payload, "childSessionId")
                ? { childSessionId: stringPayload(payload, "childSessionId") }
                : {}),
            ...(payload.background === true ? { backgrounded: true as const } : {}),
            ...(payload.background === true ? { workId: agentId } : {}),
            endedAt: ms(event),
        };
    host.subagentRowIdByAgentId.set(agentId, row.rowId);
    return [{ op: existing ? "row.upserted" : "row.appended", row }];
}
function findSubagentLifecycleRow(host: FindSubagentLifecycleRowHost, agentId: string, payload: Record<string, unknown>, event: SessionEvent): SubagentRow | undefined {
    const exact = findSubagentRow(host, agentId);
    if (exact)
        return exact;
    const parentToolCallId = stringPayload(payload, "parentToolCallId");
    if (!parentToolCallId)
        return undefined;
    const turnId = turnIdOf(host, event);
    return host.snapshot.rows.window.find((row): row is SubagentRow => row.kind === "subagent" && row.turnId === turnId && row.parentToolCallId === parentToolCallId);
}
function subagentAgentId(payload: Record<string, unknown>, event: SessionEvent): string {
    return (stringPayload(payload, "agentId") ??
        stringPayload(payload, "childSessionId") ??
        stringPayload(payload, "parentToolCallId") ??
        `subagent-${event.sequenceNumber}`);
}
export function stringPayload(payload: Record<string, unknown>, key: string): string | undefined {
    const value = payload[key];
    return typeof value === "string" && value.length > 0 ? value : undefined;
}
function mapSubagentStatus(status: string | undefined): SubagentRow["status"] {
    switch (status) {
        case "completed":
        case "success":
            return "success";
        case "cancelled":
        case "stopped":
            return "cancelled";
        default:
            return "failed";
    }
}
