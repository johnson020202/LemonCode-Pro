import { join } from "node:path";
import { createNodeContextSourceAdapter } from "@lcode/adapters/context";
import { createNodeExecutionAdapter } from "@lcode/adapters/exec";
import { createNodeWebFetchHttpClientAdapter } from "@lcode/adapters/http";
import type { ConfigResult } from "@lcode/adapters/config";
import { AgentRuntime, type AgentRuntimeConfig, type AgentRuntimeDeps, type ChildClientPortsContext, type ExecutionFailoverPolicyPort, type ExecutionFailoverScope, type PermissionService } from "@lcode/core";
import { type AgentExecutionTelemetryPort, type ContextSourcePort, type FileSystemPort, type HttpClientPort, type ImageProcessorPort, type JsonSchema, type PdfDocumentPort, type Logger, type McpPort, type ModelRequestAdmission, type SessionId, type SessionStorePort, type SkillPort, type ToolArtifactStorePort, type ToolOperationAdmissionPort, type TraceContext, type WorkflowAgentCallInput, type WorkflowEscalatePort, type WorkflowSubmitPort } from "@lcode/contracts";
import { parseProviderQualifiedModelSelection } from "./provider-registry-selection.js";
import type { LCodeAppOptions } from "./types.js";
export interface ScriptWorkflowAgentRuntimeDeps {
    agentTelemetry: AgentExecutionTelemetryPort;
    appOptions: LCodeAppOptions;
    appVersion: string;
    artifactStore?: ToolArtifactStorePort;
    configResult: ConfigResult;
    contextSourcePort?: ContextSourcePort;
    fileSystemPort: FileSystemPort;
    httpClientPort?: HttpClientPort;
    imageProcessorPort: ImageProcessorPort;
    pdfDocumentPort?: PdfDocumentPort;
    logger: Logger;
    mcpPort?: McpPort;
    modelFactory: NonNullable<AgentRuntimeDeps["modelFactory"]>;
    permissionService: PermissionService;
    runtime: AgentRuntime;
    runtimeConfig: AgentRuntimeConfig;
    sessionId: SessionId;
    sessionStore: SessionStorePort;
    skillPort?: SkillPort;
    storageRoot: string;
    workingDirectory: string;
}
export function createScriptWorkflowAgentRuntime(input: {
    childSessionId: SessionId;
    deps: ScriptWorkflowAgentRuntimeDeps;
    request: WorkflowAgentCallInput;
    traceContext: TraceContext;
    configOverrides?: Partial<AgentRuntimeConfig>;
    executionFailover?: {
        onSelectionActivated?: (selection: import("@lcode/contracts").ModelSelection) => Promise<void> | void;
        policyPort: ExecutionFailoverPolicyPort;
        scope: ExecutionFailoverScope;
    };
    workflowSubmitPort?: WorkflowSubmitPort;
    workflowSubmitSchema?: JsonSchema;
    workflowEscalatePort?: WorkflowEscalatePort;
    modelRequestAdmission?: ModelRequestAdmission;
    toolOperationAdmission?: ToolOperationAdmissionPort;
}): AgentRuntime {
    const { systemPrompt: inheritedSystemPrompt, ...inheritedConfig } = input.deps.runtimeConfig;
    const systemPrompt = input.configOverrides?.workflowActor === undefined
        ? (input.request.opts?.systemPrompt ?? inheritedSystemPrompt)
        : undefined;
    const parentSelection = input.deps.runtime.getSessionModelSelection();
    const requestedSelection = input.request.opts?.model
        ? parseProviderQualifiedModelSelection(input.request.opts.model)
        : undefined;
    if (input.request.opts?.model && !requestedSelection) {
        throw new Error(`Workflow child model must be provider-qualified: ${input.request.opts.model}`);
    }
    const modelSelection = requestedSelection ?? parentSelection;
    return new AgentRuntime(input.childSessionId, {
        ...inheritedConfig,
        ...(systemPrompt === undefined ? {} : { systemPrompt }),
        agentName: input.request.opts?.agentType ?? "lcode-workflow",
        maxTurns: input.request.opts?.maxTurns ?? input.deps.runtimeConfig.maxTurns,
        mode: "yolo",
        modelSelection,
        parentSessionId: input.deps.sessionId,
        subagents: { enabled: false },
        taskType: "workflow_child",
        toolAllowlist: input.request.opts?.tools,
        workingDirectory: input.deps.workingDirectory,
        ...input.configOverrides,
    }, {
        ...createRuntimeDeps(input.deps, input.traceContext, input.childSessionId, {
            agentId: input.childSessionId,
            agentType: input.request.opts?.agentType ?? "lcode-workflow",
            childSessionId: input.childSessionId,
            description: input.request.opts?.label ?? input.request.opts?.agentType ?? "workflow agent",
            ...(input.traceContext.turnId === undefined
                ? {}
                : { parentTurnId: input.traceContext.turnId }),
        }),
        ...(input.workflowSubmitPort ? { workflowSubmitPort: input.workflowSubmitPort } : {}),
        ...(input.workflowSubmitPort && input.workflowSubmitSchema
            ? { workflowSubmitSchema: input.workflowSubmitSchema }
            : {}),
        ...(input.workflowEscalatePort ? { workflowEscalatePort: input.workflowEscalatePort } : {}),
        ...(input.modelRequestAdmission
            ? { modelRequestAdmission: input.modelRequestAdmission }
            : {}),
        ...(input.toolOperationAdmission
            ? { toolOperationAdmission: input.toolOperationAdmission }
            : {}),
        ...(input.executionFailover
            ? {
                executionFailoverPolicyPort: input.executionFailover.policyPort,
                executionFailoverScope: input.executionFailover.scope,
                executionFailoverScopeLifetime: "runtime",
                ...(input.executionFailover.onSelectionActivated
                    ? { executionFailoverSelectionSink: input.executionFailover.onSelectionActivated }
                    : {}),
                failoverModelFactory: input.deps.modelFactory,
            }
            : {}),
    });
}
function createRuntimeDeps(deps: ScriptWorkflowAgentRuntimeDeps, traceContext: TraceContext, childSessionId: SessionId, clientPortsContext: ChildClientPortsContext): ConstructorParameters<typeof AgentRuntime>[2] {
    return {
        agentTelemetry: deps.agentTelemetry,
        agentTelemetryCausation: deps.agentTelemetry.captureCausation(),
        agentTelemetryCausationMode: "linked_root",
        appVersion: deps.appVersion,
        artifactStore: deps.artifactStore,
        contextSourcePort: deps.contextSourcePort ??
            deps.appOptions.contextSourcePort ??
            createNodeContextSourceAdapter({ env: deps.appOptions.env }),
        eventSink: {
            onSessionEvent: async (event) => {
                await deps.runtime.notifyExternalChildSessionEvent({ childSessionId, event, traceContext, });
            },
        },
        eventStore: deps.runtime.getSessionEventStore(),
        executionPort: deps.appOptions.executionPort ??
            createNodeExecutionAdapter({
                onToolExecResource: deps.appOptions.onToolExecResource,
                network: {
                    httpProxy: deps.configResult.config.network.httpProxy,
                    noProxy: deps.configResult.config.network.noProxy,
                    caCertFile: deps.configResult.config.network.caCertFile,
                },
                outputRootDir: join(deps.storageRoot, "cli", "exec"),
                processEnv: deps.appOptions.env ?? process.env,
            }),
        fileSystemPort: deps.fileSystemPort,
        httpClientPort: deps.httpClientPort ??
            deps.appOptions.httpClientPort ??
            createNodeWebFetchHttpClientAdapter({
                env: deps.appOptions.env ?? process.env,
                proxyUrl: deps.configResult.config.network.httpProxy,
                noProxy: deps.configResult.config.network.noProxy,
                caCertFile: deps.configResult.config.network.caCertFile,
                timeoutMs: deps.configResult.config.network.timeout,
            }),
        imageProcessorPort: deps.imageProcessorPort,
        pdfDocumentPort: deps.pdfDocumentPort,
        logger: deps.logger,
        mcpPort: deps.mcpPort,
        modelFactory: deps.modelFactory,
        resolveEffectiveModelSelection: deps.appOptions.resolveEffectiveModelSelection,
        ...deps.runtime.createChildClientPorts(clientPortsContext),
        permissionService: deps.permissionService,
        sessionStore: deps.sessionStore,
        skillPort: deps.skillPort,
        traceContext,
    };
}
