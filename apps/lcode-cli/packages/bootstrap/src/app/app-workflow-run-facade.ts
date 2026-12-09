import { AgentRuntime, type AmendWorkflowRunSettingsInput } from "@lcode/core";
import { type TraceContext } from "@lcode/contracts";
import type { PrepareUserExecutionBoundary, LCodeApp } from "./types.js";
import { createDynamicWorkflowRunService } from "./dynamic-workflow-run-service.js";
export function createAppWorkflowRunFacade(input: {
    dynamicWorkflowRunPort: ReturnType<typeof createDynamicWorkflowRunService> | undefined;
    getRuntime(): AgentRuntime;
    prepareUserExecutionBoundary: PrepareUserExecutionBoundary;
    traceContext: TraceContext;
}): Pick<LCodeApp, "listDynamicWorkflowRunEvents" | "resumeWorkflowRun" | "controlWorkflowAsk" | "reviseWorkflowAsk" | "startSavedWorkflow" | "amendWorkflowRunSettings" | "listDynamicWorkflowRuns" | "replayDynamicWorkflowRuns" | "listDynamicWorkflowRunArtifacts" | "listDynamicWorkflowRunArtifactItems" | "readDynamicWorkflowRunArtifact" | "listDynamicWorkflowRunWorkspaceNodes" | "readDynamicWorkflowRunNodeResult"> {
    const { dynamicWorkflowRunPort, getRuntime, prepareUserExecutionBoundary, traceContext } = input;
    return {
        ...(dynamicWorkflowRunPort === undefined
            ? {}
            : {
                listDynamicWorkflowRunEvents: async (input: { runId: string; afterSequence?: number; limit?: number; }) => dynamicWorkflowRunPort.listEvents(input.runId, {
                    ...(input.afterSequence === undefined ? {} : { afterSequence: input.afterSequence }),
                    ...(input.limit === undefined ? {} : { limit: input.limit }),
                }),
            }),
        ...(dynamicWorkflowRunPort === undefined ||
            typeof dynamicWorkflowRunPort.listArtifacts !== "function" ||
            typeof dynamicWorkflowRunPort.listArtifactItems !== "function" ||
            typeof dynamicWorkflowRunPort.readArtifact !== "function"
            ? {}
            : {
                listDynamicWorkflowRunArtifacts: async (input: { runId: string; }) => dynamicWorkflowRunPort.listArtifacts!(input.runId),
                listDynamicWorkflowRunArtifactItems: async (input: {
                    runId: string;
                    artifactId: string;
                    afterSequence?: number;
                    limit: number;
                }) => dynamicWorkflowRunPort.listArtifactItems!(input.runId, input.artifactId, {
                    ...(input.afterSequence === undefined ? {} : { afterSequence: input.afterSequence }),
                    limit: input.limit,
                }),
                readDynamicWorkflowRunArtifact: async (input: { runId: string; artifactId: string; version: number; }) => dynamicWorkflowRunPort.readArtifact!(input.runId, input.artifactId, input.version),
            }),
        ...(dynamicWorkflowRunPort === undefined ||
            typeof dynamicWorkflowRunPort.listWorkspaceNodes !== "function" ||
            typeof dynamicWorkflowRunPort.readWorkspaceNodeResult !== "function"
            ? {}
            : {
                listDynamicWorkflowRunWorkspaceNodes: async (input: { runId: string; }) => dynamicWorkflowRunPort.listWorkspaceNodes!(input.runId),
                readDynamicWorkflowRunNodeResult: async (input: {
                    runId: string;
                    siteId: string;
                    ordinal: number;
                    maxBytes: number;
                }) => dynamicWorkflowRunPort.readWorkspaceNodeResult!(input.runId, input.siteId, input.ordinal, { maxBytes: input.maxBytes }),
            }),
        ...(dynamicWorkflowRunPort === undefined ? {} : {}),
        ...(dynamicWorkflowRunPort === undefined ||
            typeof dynamicWorkflowRunPort.listRunsForSession !== "function"
            ? {}
            : {
                listDynamicWorkflowRuns: async (input: { limit?: number; }) => dynamicWorkflowRunPort.listRunsForSession!(input.limit),
            }),
        ...(dynamicWorkflowRunPort === undefined ||
            typeof dynamicWorkflowRunPort.replayProgressForSession !== "function"
            ? {}
            : {
                replayDynamicWorkflowRuns: async (input: { excludeRunIds: ReadonlySet<string>; }) => dynamicWorkflowRunPort.replayProgressForSession!(input),
            }),
        ...(dynamicWorkflowRunPort === undefined || typeof dynamicWorkflowRunPort.resume !== "function"
            ? {}
            : {
                resumeWorkflowRun: async (input: { workId: string; name?: string; }) => {
                    const result = await dynamicWorkflowRunPort.resume!(input.workId);
                    if (result.ok) {
                        await getRuntime().trackResumedDynamicWorkflowRun({
                            runId: result.runId,
                            ...(result.toolCallId === undefined ? {} : { toolCallId: result.toolCallId }),
                            ...(input.name === undefined ? {} : { name: input.name }),
                            traceContext,
                        });
                    }
                    return result;
                },
            }),
        ...(dynamicWorkflowRunPort === undefined ||
            typeof dynamicWorkflowRunPort.controlAsk !== "function"
            ? {}
            : {
                controlWorkflowAsk: (input: import("@lcode/contracts").DynamicWorkflowAskControlRequest) => dynamicWorkflowRunPort.controlAsk!(input),
            }),
        ...(dynamicWorkflowRunPort === undefined ||
            typeof dynamicWorkflowRunPort.reviseAsk !== "function"
            ? {}
            : {
                reviseWorkflowAsk: (input: import("@lcode/contracts").DynamicWorkflowAskRevisionRequest) => dynamicWorkflowRunPort.reviseAsk!(input),
            }),
        ...(dynamicWorkflowRunPort === undefined
            ? {}
            : {
                startSavedWorkflow: async (input: { name: string; scope?: "project" | "global"; args?: Record<string, unknown>; }) => {
                    await prepareUserExecutionBoundary({ traceContext });
                    return await getRuntime().startSavedWorkflowRun({ ...input, traceContext });
                },
            }),
        ...(dynamicWorkflowRunPort === undefined ||
            typeof dynamicWorkflowRunPort.amend !== "function" ||
            typeof dynamicWorkflowRunPort.getScript !== "function"
            ? {}
            : {
                amendWorkflowRunSettings: async (input: Omit<AmendWorkflowRunSettingsInput, "traceContext">) => {
                    await prepareUserExecutionBoundary({ traceContext });
                    return await getRuntime().amendWorkflowRunSettings({ ...input, traceContext });
                },
            }),
    };
}
