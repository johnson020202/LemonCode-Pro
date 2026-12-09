import type { TraceContext } from "@lcode/contracts";
import type { JournalStorePort, WorkflowActorModelOverride, WorkflowAskRevision, WorkflowModelSelection, WorkflowRunModelProvenance } from "@lcode/dynamic-workflow";
import { uuidv7 } from "@lcode/shared";
import { parseModelPickerValue } from "@lcode/shared/model-selection";
export interface RunLaunchAnchor { inputId: string; }
export interface RunLaunch extends RunLaunchAnchor {
    phaseNames?: string[];
    subagentModel?: string;
    subagentModelProvenance?: WorkflowRunModelProvenance;
    subagentSelection?: WorkflowModelSelection;
    sessionSelection?: WorkflowModelSelection;
    actorModelOverrides?: WorkflowActorModelOverride[];
    askRevisions?: WorkflowAskRevision[];
    invalidatedSites?: string[];
    scriptPath?: string;
    phaseAlongside?: number[][];
}
const RUN_LAUNCH_ANCHOR_SCAN_LIMIT = 8;
export function readRunLaunch(journal: JournalStorePort, runId: string): RunLaunch | undefined {
    for (const stored of journal.listEvents(runId, { limit: RUN_LAUNCH_ANCHOR_SCAN_LIMIT })) {
        const event = stored.event;
        if (event.type !== "run-launched")
            continue;
        return {
            inputId: event.inputId,
            ...(event.phaseNames === undefined ? {} : { phaseNames: event.phaseNames }),
            ...(event.subagentModel === undefined ? {} : { subagentModel: event.subagentModel }),
            ...(event.subagentModelProvenance === undefined
                ? {}
                : { subagentModelProvenance: event.subagentModelProvenance }),
            ...(event.subagentSelection === undefined
                ? {}
                : { subagentSelection: event.subagentSelection }),
            ...(event.sessionSelection === undefined ? {} : { sessionSelection: event.sessionSelection }),
            ...(event.actorModelOverrides === undefined
                ? {}
                : { actorModelOverrides: event.actorModelOverrides }),
            ...(event.askRevisions === undefined ? {} : { askRevisions: event.askRevisions }),
            ...(event.invalidatedSites === undefined ? {} : { invalidatedSites: event.invalidatedSites }),
            ...(event.scriptPath === undefined ? {} : { scriptPath: event.scriptPath }),
            ...(event.phaseAlongside === undefined ? {} : { phaseAlongside: event.phaseAlongside }),
        };
    }
    return undefined;
}
export function readRunLaunchAnchor(journal: JournalStorePort, runId: string): RunLaunchAnchor | undefined {
    const launch = readRunLaunch(journal, runId);
    return launch === undefined ? undefined : { inputId: launch.inputId };
}
export function readRunSubagentModel(journal: JournalStorePort, runId: string): string | undefined {
    for (const stored of journal.listEvents(runId, { limit: RUN_LAUNCH_ANCHOR_SCAN_LIMIT })) {
        if (stored.event.type === "run-launched")
            return stored.event.subagentModel;
    }
    return undefined;
}
export interface RunActorModelConfiguration {
    defaultSelection?: WorkflowModelSelection;
    defaultProvenance?: WorkflowRunModelProvenance;
    overrides: WorkflowActorModelOverride[];
}
export interface RunRevisionModelConfiguration { sessionModelSelection?: WorkflowModelSelection; subagentModel?: WorkflowModelSelection; }
export function runActorModelConfigurationFromLaunch(launch: Pick<RunLaunch, "actorModelOverrides" | "subagentModel" | "subagentModelProvenance" | "subagentSelection">): RunActorModelConfiguration {
    const defaultProvenance = launch.subagentModelProvenance ??
        (launch.subagentModel === undefined ? undefined : "runModel");
    const defaultSelection = defaultProvenance === "runModel" ? launch.subagentSelection : undefined;
    return {
        ...(defaultSelection === undefined ? {} : { defaultSelection }),
        ...(defaultProvenance === undefined ? {} : { defaultProvenance }),
        overrides: launch.actorModelOverrides ?? [],
    };
}
export function runRevisionModelConfigurationFromLaunch(launch: Pick<RunLaunch, "sessionSelection" | "subagentModel" | "subagentSelection"> | undefined): RunRevisionModelConfiguration {
    if (launch === undefined)
        return {};
    const subagentModel = launch.subagentModel === undefined
        ? undefined
        : (launch.subagentSelection ?? parseModelPickerValue(launch.subagentModel));
    const sessionModelSelection = launch.sessionSelection ??
        (launch.subagentModel === undefined ? launch.subagentSelection : undefined);
    return { ...(subagentModel === undefined ? {} : { subagentModel }), ...(sessionModelSelection === undefined ? {} : { sessionModelSelection }), };
}
export function readRunActorModelConfiguration(journal: JournalStorePort, runId: string): RunActorModelConfiguration {
    for (const stored of journal.listEvents(runId, { limit: RUN_LAUNCH_ANCHOR_SCAN_LIMIT })) {
        if (stored.event.type !== "run-launched")
            continue;
        return runActorModelConfigurationFromLaunch(stored.event);
    }
    return { overrides: [] };
}
export function readRunScriptPath(journal: JournalStorePort, runId: string): string | undefined {
    for (const stored of journal.listEvents(runId, { limit: RUN_LAUNCH_ANCHOR_SCAN_LIMIT })) {
        if (stored.event.type === "run-launched")
            return stored.event.scriptPath;
    }
    return undefined;
}
export function resolveLaunchAnchor(input: {
    requested?: string;
    trace: TraceContext;
    resolveLaunchInputId?: (trace: TraceContext) => string | undefined;
    predecessor?: RunLaunchAnchor;
    mint?: () => string;
}): RunLaunchAnchor {
    if (input.predecessor !== undefined)
        return input.predecessor;
    const inputId = input.requested ?? input.resolveLaunchInputId?.(input.trace) ?? (input.mint ?? uuidv7)();
    return { inputId };
}
