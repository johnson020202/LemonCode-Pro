import { inputHash } from "./hash.js";
import { REPORT_CAPS } from "../facade/report-caps.js";
import { declaredPresetIds, isDeclaredPreset } from "./engine-artifacts.js";
import { hashMismatch } from "./scheduler.js";
import type { EngineState } from "./engine-state.js";
import type { InstanceRef } from "./types.js";
import { refToString, WorkflowError } from "./types.js";
export function publishReport(state: EngineState, siteId: string, item: unknown, artifactId?: string): void {
    if (state.isRunSettled())
        return;
    const ordinal = state.nextOrdinal(siteId);
    const instance: InstanceRef = { siteId, ordinal };
    const serialized = probeReportItem(state, instance, item);
    if (serialized === undefined)
        return;
    const hash = inputHash(item);
    const recorded = state.journal.getNode(state.runId, siteId, ordinal);
    if (recorded !== undefined) {
        if (recorded.inputHash !== hash) {
            state.failRun(hashMismatch(instance, recorded.inputHash, hash));
            return;
        }
        return;
    }
    if (artifactId !== undefined && !isDeclaredPreset(state, artifactId)) {
        state.failRun(new WorkflowError("ArtifactUndeclared", `report() tag "${artifactId}" is not a declared preset artifact ` +
            `(at ${refToString(instance)}). Declare it once at the top of the script, e.g. ` +
            `artifact.chart("${artifactId}", …), before tagging reports with it. Declared presets: ` +
            `${declaredPresetIds(state).join(", ") || "(none)"}.`));
        return;
    }
    if (!reserveReport(state, instance, serialized))
        return;
    state.journal.putNode({
        runId: state.runId,
        siteId,
        ordinal,
        kind: "report",
        inputHash: hash,
        status: "completed",
        result: item,
        ...(artifactId === undefined ? {} : { artifactId }),
    });
    state.record({ type: "report", instance, item, ...(artifactId === undefined ? {} : { artifactId }), });
}
function probeReportItem(state: EngineState, instance: InstanceRef, item: unknown): string | undefined {
    let serialized: string | undefined;
    try {
        serialized = JSON.stringify(item);
    }
    catch (cause) {
        state.failRun(new WorkflowError("DriverError", `report() item cannot be serialized to JSON (a cycle or a bigint) at ` +
            `${refToString(instance)}. Report a plain JSON value.`, { cause }));
        return undefined;
    }
    if (serialized === undefined) {
        state.failRun(new WorkflowError("DriverError", `report() item is not a JSON value (undefined, a function or a symbol) at ` +
            `${refToString(instance)}. Report a plain JSON value.`));
        return undefined;
    }
    return serialized;
}
function reserveReport(state: EngineState, instance: InstanceRef, serialized: string): boolean {
    const bytes = utf8ByteLength(serialized);
    if (bytes > REPORT_CAPS.maxItemSerializedBytes) {
        state.failRun(new WorkflowError("ReportCapExceeded", `report() item at ${refToString(instance)} is ${bytes} bytes, over the ` +
            `${REPORT_CAPS.maxItemSerializedBytes}-byte limit. Report a summary instead.`));
        return false;
    }
    if (state.reportCount() >= REPORT_CAPS.maxItemsPerRun) {
        state.failRun(new WorkflowError("ReportCapExceeded", `This run already reported ${REPORT_CAPS.maxItemsPerRun} items, the maximum. ` +
            `Report findings, not chatter.`));
        return false;
    }
    state.countReport();
    return true;
}
function utf8ByteLength(value: string): number {
    return new TextEncoder().encode(value).length;
}
