import { MAX_EXECUTION_FAILOVER_BACKGROUND_WORK_IDS, type ActiveWorkSummary, type BackgroundWorkSummary } from "@lcode/shared/lcode-protocol-v4";
import type { ModelSelection } from "@lcode/shared";
export interface ExecutionFailoverObservedTargets { foregroundExecutionId?: string; backgroundWorkIds: string[]; }
interface ExecutionFailoverActivitySnapshot {
    control: { activeWorks: readonly ActiveWorkSummary[]; };
    backgroundWorks: readonly BackgroundWorkSummary[];
    executionFailoverEligibleBackgroundWorkIds?: readonly string[];
}
export type ExecutionFailoverCommandPayload = { modelSelection: ModelSelection; observedTargets: ExecutionFailoverObservedTargets; };
type ExecutionSwitchTargetStatus = "waitingSafeBoundary" | "switching" | "active" | "blocked";
interface ExecutionSwitchProjection {
    modelSelection: ModelSelection;
    targets: ReadonlyArray<{
        kind: "foregroundExecution" | "backgroundWork";
        id: string;
        status: ExecutionSwitchTargetStatus;
        currentSelection?: ModelSelection;
    }>;
    lastTransition?: { targetKind: "foregroundExecution" | "backgroundWork"; targetId: string; from: ModelSelection; to: ModelSelection; };
}
export type ExecutionSwitchDisplay = { kind: "waitingSafeBoundary" | "switching" | "blocked"; currentSelection: ModelSelection | null; targetSelection: ModelSelection; } | { kind: "active"; from: ModelSelection | null; to: ModelSelection; };
const EXECUTION_SWITCH_STATUS_PRIORITY: readonly ExecutionSwitchTargetStatus[] = [ "switching", "waitingSafeBoundary", "active", "blocked", ];
const LEGACY_MAX_EXECUTION_FAILOVER_BACKGROUND_WORK_IDS = 32;
export function captureExecutionFailoverTargets(snapshot: ExecutionFailoverActivitySnapshot | null | undefined): ExecutionFailoverObservedTargets | null {
    if (!snapshot)
        return null;
    const foregroundExecutionId = snapshot.control.activeWorks
        .map((work) => work.foregroundExecutionId?.trim())
        .find((executionId): executionId is string => Boolean(executionId));
    const eligibleBackgroundWorkIds = snapshot.executionFailoverEligibleBackgroundWorkIds;
    const backgroundWorkLimit = eligibleBackgroundWorkIds === undefined
        ? LEGACY_MAX_EXECUTION_FAILOVER_BACKGROUND_WORK_IDS
        : MAX_EXECUTION_FAILOVER_BACKGROUND_WORK_IDS;
    const backgroundWorkIds: string[] = [];
    const seenBackgroundWorkIds = new Set<string>();
    const appendTargetId = (value: string | undefined): void => {
        if (backgroundWorkIds.length >= backgroundWorkLimit)
            return;
        const targetId = value?.trim();
        if (!targetId || seenBackgroundWorkIds.has(targetId))
            return;
        seenBackgroundWorkIds.add(targetId);
        backgroundWorkIds.push(targetId);
    };
    const appendEligibleTargets = (): void => {
        for (const backgroundWorkId of eligibleBackgroundWorkIds ?? []) {
            appendTargetId(backgroundWorkId);
            if (backgroundWorkIds.length === backgroundWorkLimit)
                return;
        }
    };
    const appendRunningSubagentWorks = (): void => {
        for (const work of snapshot.backgroundWorks) {
            if (work.kind !== "subagent" || work.status !== "running")
                continue;
            appendTargetId(work.workId);
            if (backgroundWorkIds.length === backgroundWorkLimit)
                return;
        }
    };
    if (!foregroundExecutionId) {
        appendEligibleTargets();
    }
    appendRunningSubagentWorks();
    if (foregroundExecutionId) {
        appendEligibleTargets();
    }
    if (!foregroundExecutionId && backgroundWorkIds.length === 0)
        return null;
    return { ...(foregroundExecutionId ? { foregroundExecutionId } : {}), backgroundWorkIds, };
}
export function buildExecutionFailoverCommandPayload(snapshot: ExecutionFailoverActivitySnapshot | null | undefined, modelSelection: ModelSelection): ExecutionFailoverCommandPayload | null {
    const observedTargets = captureExecutionFailoverTargets(snapshot);
    return observedTargets ? { modelSelection, observedTargets } : null;
}
export function resolveExecutionSwitchDisplay(projection: ExecutionSwitchProjection | null | undefined, sessionSelection: ModelSelection | null | undefined): ExecutionSwitchDisplay | null {
    if (!projection || projection.targets.length === 0)
        return null;
    let representative = projection.targets[0]!;
    for (const status of EXECUTION_SWITCH_STATUS_PRIORITY) {
        const foreground = projection.targets.find((target) => target.status === status && target.kind === "foregroundExecution");
        const matching = foreground ?? projection.targets.find((target) => target.status === status);
        if (matching) {
            representative = matching;
            break;
        }
    }
    const matchingTransition = projection.lastTransition?.targetKind === representative.kind &&
        projection.lastTransition.targetId === representative.id
        ? projection.lastTransition
        : undefined;
    if (representative.status === "active") {
        return {
            kind: "active",
            from: matchingTransition?.from ?? representative.currentSelection ?? sessionSelection ?? null,
            to: matchingTransition?.to ?? projection.modelSelection,
        };
    }
    return {
        kind: representative.status,
        currentSelection: representative.currentSelection ?? sessionSelection ?? null,
        targetSelection: projection.modelSelection,
    };
}
