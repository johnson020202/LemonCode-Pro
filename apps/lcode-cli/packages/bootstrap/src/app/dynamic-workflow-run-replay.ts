import type { DwfRunSessionListItem } from "@lcode/adapters/storage";
import type { DynamicWorkflowRunProgressPayload } from "@lcode/contracts";
import type { JournalStorePort, RunEvent, StoredEvent } from "@lcode/dynamic-workflow";
import { toProgressPayload } from "./dynamic-workflow-run-launch.js";
import { TERMINAL_RUN_STATUSES } from "./dynamic-workflow-run-observation.js";
export function replayRunProgress(row: DwfRunSessionListItem, journal: Pick<JournalStorePort, "listEvents">, concurrencyCeiling: number): DynamicWorkflowRunProgressPayload[] {
    return replayRunProgressFromEvents(row, journal.listEvents(row.runId, {}), concurrencyCeiling);
}
export function replayRunProgressFromEvents(row: DwfRunSessionListItem, stored: readonly StoredEvent[], concurrencyCeiling: number): DynamicWorkflowRunProgressPayload[] {
    const toolCallId = row.toolCallId === undefined ? {} : { toolCallId: row.toolCallId };
    const launched = stored.find((entry) => entry.event.type === "run-launched")?.event;
    const launchInputId = launched?.type === "run-launched" ? { launchInputId: launched.inputId } : {};
    const resumedFrom = row.resumedFrom === undefined ? {} : { resumedFrom: row.resumedFrom };
    const subagentModel = launched?.type === "run-launched" && launched.subagentModel !== undefined
        ? { subagentModel: launched.subagentModel }
        : {};
    const subagentSelection = launched?.type === "run-launched" && launched.subagentSelection !== undefined
        ? { subagentSelection: launched.subagentSelection }
        : {};
    const sessionSelection = launched?.type === "run-launched" && launched.sessionSelection !== undefined
        ? { sessionSelection: launched.sessionSelection } : {};
    const terminal = TERMINAL_RUN_STATUSES.has(row.status);
    const last = stored.at(-1);
    const trailingSettle = terminal && last?.event.type === "run-settled" ? last : undefined;
    const replayable = trailingSettle === undefined ? stored : stored.slice(0, -1);
    const payloads = replayable.map((entry) => toProgressPayload({
        event: entry.event,
        runId: row.runId,
        sequence: entry.sequence,
        occurredAt: entry.timeCreated,
        ...toolCallId,
        ...launchInputId,
        ...resumedFrom,
        ...subagentModel,
        ...subagentSelection,
        ...sessionSelection,
        concurrencyCeiling,
    }));
    if (!terminal)
        return payloads;
    const settled: RunEvent = {
        type: "run-settled",
        status: row.status,
        ...(row.status === "stopped" ? { stopReason: row.stopReason ?? "user" } : {}),
        ...(row.status === "stopped" && row.supersededBy !== undefined
            ? { supersededBy: row.supersededBy }
            : {}),
        ...(row.failure === undefined ? {} : { error: row.failure }),
    };
    payloads.push(toProgressPayload({
        event: settled,
        runId: row.runId,
        sequence: trailingSettle?.sequence ?? (last?.sequence ?? 0) + 1,
        occurredAt: trailingSettle?.timeCreated,
        ...toolCallId,
        ...launchInputId,
        ...resumedFrom,
        ...subagentModel,
        ...subagentSelection,
        ...sessionSelection,
        concurrencyCeiling,
    }));
    return payloads;
}
