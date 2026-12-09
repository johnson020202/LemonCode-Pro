import type { RunEvent, WorkflowActorModelOverride, WorkflowAskRevision, WorkflowModelSelection, WorkflowRunModelProvenance } from "./types.js";
export interface RunLaunchConfig {
    inputId: string;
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
export function runLaunchedEvent(launch: RunLaunchConfig, origin: { toolCallId?: string | undefined; parentSessionId?: string | undefined; }): RunEvent {
    const { inputId, phaseNames, subagentModel, subagentModelProvenance, subagentSelection, sessionSelection, actorModelOverrides, askRevisions, invalidatedSites, scriptPath, phaseAlongside, } = launch;
    return {
        type: "run-launched",
        inputId,
        ...(origin.toolCallId === undefined ? {} : { toolCallId: origin.toolCallId }),
        ...(origin.parentSessionId === undefined ? {} : { parentSessionId: origin.parentSessionId }),
        ...(phaseNames === undefined ? {} : { phaseNames }),
        ...(subagentModel === undefined ? {} : { subagentModel }),
        ...(subagentModelProvenance === undefined ? {} : { subagentModelProvenance }),
        ...(subagentSelection === undefined ? {} : { subagentSelection }),
        ...(sessionSelection === undefined ? {} : { sessionSelection }),
        ...(actorModelOverrides === undefined ? {} : { actorModelOverrides }),
        ...(askRevisions === undefined ? {} : { askRevisions }),
        ...(invalidatedSites === undefined ? {} : { invalidatedSites }),
        ...(scriptPath === undefined ? {} : { scriptPath }),
        ...(phaseAlongside === undefined ? {} : { phaseAlongside }),
    };
}
