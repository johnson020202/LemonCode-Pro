import type { ExecutionShellSelection, AutomationPort, OffPeakPort, EmbeddedSearchBackend, ExecutionPort, BrowserControlPort, FileSystemPort, HttpClientPort, ImageProcessorPort, PdfDocumentPort, ModelMessageContent, ModelToolInputError, ModelContentProtection, Model, CoordinatorResponsePort, DynamicWorkflowRunPort, DynamicWorkflowSnippetPort, ModelCatalogPort, RiskLevel, SessionId, SessionEvent, SessionModePort, SessionStorePort, SkillPort, SkillTelemetryMetadata, SubagentRunOptions, SubagentPort, ToolArtifactStorePort, TraceContext, TraceId, TurnId, WorkflowPort, WorkflowEscalatePort, WorkflowSubmitPort } from "@lcode/contracts";
import type { JsonSchema, ModelToolSideEffectScope, PermissionBrokerReasonSource, PermissionCapabilityGroup, PermissionRuleBehavior, PermissionRuleValue, PermissionUpdate, ProviderNativeToolSpec, ToolExecutionMode, ToolCancellationPolicy, ToolContractDeclaration, ToolResultBudgetStrategy, ToolResultDisplayPayload, ToolTimeoutPolicy, ToolExecutionSpanWriter, ToolExecutionTelemetry } from "@lcode/contracts";
import type { PersistedReadFileStateMetadata } from "./read-file-state-metadata.js";
import type { RuntimeTaskRegistry } from "../runtime-task/registry.js";
export interface ToolMetadata {
    name: string;
    description?: string;
    modelInstructions?: readonly string[];
    allowedInPlanMode?: boolean;
    readOnly: boolean;
    destructive: boolean;
    concurrentSafe: boolean;
    requiresUserInteraction?: boolean;
    timeoutMs?: number;
    maxOutputBytes?: number;
    sideEffectScope: ModelToolSideEffectScope;
    riskLevel: RiskLevel;
    needsApproval: boolean;
    providerVisible?: boolean;
    stopTurnOnSuccess?: boolean;
    mcpPresentation?: { serverName: string; toolName: string; description?: string; official?: boolean; };
}
export type ToolRuntimeScope = "main" | "subagent";
export interface BackgroundTaskControlStopOptions { initiator?: "user" | "model"; strict: true; traceContext?: TraceContext; }
export interface BackgroundTaskControlStopResult {
    command?: string;
    ok: boolean;
    reason?: "background_task_cancel_not_supported" | "background_task_not_found" | "background_task_not_running";
    status?: string;
    taskId: string;
    type?: string;
}
export interface BackgroundTaskControlPort {
    stopBackgroundTask(taskId: string, options: BackgroundTaskControlStopOptions): Promise<BackgroundTaskControlStopResult>;
}
export interface ToolExecutionContext {
    toolCallId: string;
    telemetry?: ToolExecutionSpanWriter;
    automationTurn?: boolean;
    offPeakTurn?: boolean;
    traceContext?: TraceContext;
    traceId: TraceId;
    spanId?: string;
    parentSpanId?: string;
    abortSignal: AbortSignal;
    backgroundTaskControlPort?: BackgroundTaskControlPort;
    emitEvent?: (event: SessionEvent) => Promise<void>;
    executionPort?: ExecutionPort;
    browserControlPort?: BrowserControlPort;
    browserDocumentationRoot?: string;
    fileSystemPort?: FileSystemPort;
    httpClientPort?: HttpClientPort;
    imageProcessorPort?: ImageProcessorPort;
    pdfDocumentPort?: PdfDocumentPort;
    model?: Model;
    subagentModelOverride?: SubagentRunOptions["modelOverride"];
    skillPort?: SkillPort;
    subagentPort?: SubagentPort;
    coordinatorResponsePort?: CoordinatorResponsePort;
    workflowSubmitPort?: WorkflowSubmitPort;
    workflowEscalatePort?: WorkflowEscalatePort;
    artifactStore?: ToolArtifactStorePort;
    automationPort?: AutomationPort;
    offPeakPort?: OffPeakPort;
    sessionStore?: SessionStorePort;
    sessionModePort?: SessionModePort;
    workflowPort?: WorkflowPort;
    dynamicWorkflowRunPort?: DynamicWorkflowRunPort;
    dynamicWorkflowSnippetPort?: DynamicWorkflowSnippetPort;
    modelCatalogPort?: ModelCatalogPort;
    runtimeTaskRegistry?: RuntimeTaskRegistry;
    readFileState?: ReadFileStateMap;
    recordReadFileStateMetadata?: (metadata: PersistedReadFileStateMetadata) => void;
    recordSkillTelemetryMetadata?: (metadata: SkillTelemetryMetadata) => void;
    bashShellSelection?: ExecutionShellSelection;
    embeddedSearch?: ToolEmbeddedSearchContext;
    setWorkingDirectory?: (cwd: string) => Promise<void> | void;
    workingDirectory: string;
    workspaceRoot: string;
    workspaceIdentity?: string;
    remoteSessionId?: string;
    clientMode?: "desktop-continuous" | "web-remote-replayable";
    deliveryKind?: "desktop-continuous" | "web-remote-replayable";
    memoryRoot?: string;
    reviewBoundary?: { sessionId: string; messageId: string; };
    reviewMode?: "incremental";
    runtimeScope?: ToolRuntimeScope;
    providerVisibleToolNames?: readonly string[];
    sessionId: SessionId;
    turnId?: TurnId;
}
export interface ToolEmbeddedSearchContext { backend?: EmbeddedSearchBackend; enabled: boolean; findAndGrepEnabled?: boolean; }
export interface ReadFileStateEntry {
    path: string;
    content: string;
    offset?: number;
    limit?: number;
    isPartialView: boolean;
    readAt: Date;
    sourceTool?: "Read" | "Write" | "Edit";
    revisionId?: string;
    mtimeMs?: number;
    sizeBytes?: number;
}
export type ReadFileStateMap = Map<string, ReadFileStateEntry>;
export interface ToolHandlerFailure { result: false; errorCode: number; message: string; }
export interface ToolInputValidationContext { runtimeTaskRegistry?: RuntimeTaskRegistry; }
export type ToolInputValidationResult = { result: true; } | ToolHandlerFailure;
export interface ToolInputResolutionContext {
    workingDirectory?: string;
    runtimeTaskRegistry?: RuntimeTaskRegistry;
    dynamicWorkflowRunPort?: DynamicWorkflowRunPort;
    modelCatalogPort?: ModelCatalogPort;
    sessionId?: string;
}
export type ToolInputResolutionResult = { result: true; input: unknown; } | ToolHandlerFailure;
export type ToolHandler<TInput = unknown, TOutput = unknown> = (input: TInput, context: ToolExecutionContext) => Promise<TOutput>;
export interface ToolEntry extends ToolContractDeclaration {
    aliases?: readonly string[];
    configuredHooks?: "skip";
    modelContentProtection?: ModelContentProtection["kind"];
    maxModelChars?: number;
    resultArtifactContentType?: string;
    metadata: ToolMetadata;
    permissionCapabilityGroup?: PermissionCapabilityGroup;
    executionMode?: ToolExecutionMode;
    providerNative?: ProviderNativeToolSpec;
    handler: ToolHandler;
    resolveModelContract?: (context: ToolExecutionModelContext) => { description?: string; inputSchema?: JsonSchema; };
    validateInput?: (input: unknown, context: ToolInputValidationContext) => ToolInputValidationResult;
    resolveInput?: (input: unknown, context: ToolInputResolutionContext) => Promise<ToolInputResolutionResult> | ToolInputResolutionResult;
    formatModelContent?: (output: unknown) => ModelMessageContent;
    formatPersistedModelContent?: (input: ToolPersistedModelContentInput) => ModelMessageContent | undefined;
    resolveTimeoutBudgetMs?: (input: unknown, context?: ToolExecutionModelContext) => number | undefined;
    resolvePermissionCapability?: (input: unknown, context?: ToolRuntimePermissionCapabilityContext) => ToolRuntimePermissionCapability | undefined;
    resolvePermissionRulePolicy?: (input: unknown, context?: ToolRuntimePermissionCapabilityContext) => ToolPermissionRulePolicy | undefined;
    prepareApproval?: (input: unknown) => ToolApprovalGate;
    inputSchema: JsonSchema;
    runtimeInputSchema?: unknown;
    runtimeOutputSchema?: unknown;
    timeout: ToolTimeoutPolicy;
    cancellation: ToolCancellationPolicy;
}
export type ToolApprovalGate = { gate: "proceed"; } | { gate: "ask"; display?: ToolResultDisplayPayload; };
export interface ToolPermissionRulePolicy {
    evaluateRules: (behavior: PermissionRuleBehavior, rules: readonly PermissionRuleValue[]) => boolean;
    suggestedPermissionUpdates: PermissionUpdate[];
}
export interface ToolPersistedModelContentInput { output: unknown; content: string; persistedPath: string; originalBytes: number; }
export interface ToolRuntimePermissionCapability {
    allowedInPlanMode?: boolean;
    destructive?: boolean;
    needsApproval?: boolean;
    readOnly?: boolean;
    requiresUserInteraction?: boolean;
    riskLevel?: RiskLevel;
    sideEffectScope?: ModelToolSideEffectScope;
    permission?: Partial<ToolContractDeclaration["permission"]>;
}
export interface ToolRuntimePermissionCapabilityContext { runtimeScope?: ToolRuntimeScope; workingDirectory?: string; workspaceRoot?: string; }
export interface ToolExecutionModelContext { model?: Model; }
export interface ToolExecutionResult {
    toolCallId: string;
    toolName: string;
    success: boolean;
    output: unknown;
    turnControl?: ToolExecutionTurnControl;
    followUpUserInput?: ToolExecutionFollowUpUserInput;
    display?: ToolResultDisplayPayload;
    modelContent?: ModelMessageContent;
    readFileStateMetadata?: PersistedReadFileStateMetadata;
    serialization?: ToolResultSerialization;
    performance?: ToolExecutionTelemetry;
    error?: {
        code?: string;
        detail?: string;
        type: string;
        message: string;
        reasonSource?: PermissionBrokerReasonSource;
        stack?: string;
    };
    durationMs: number;
    startedAt: Date;
    completedAt: Date;
}
export interface ToolExecutionFollowUpUserInput { input: string; reasonSource: PermissionBrokerReasonSource; }
export interface ToolExecutionTurnControl {
    reason: "automation_create_limit" | "plan_exit_denied" | "subagent_terminal";
    stopTurnAfterResult: boolean;
}
export interface ToolResultSerialization {
    content: string;
    modelContent?: ModelMessageContent;
    originalBytes: number;
    returnedBytes: number;
    truncated: boolean;
    budgetStrategy: ToolResultBudgetStrategy;
    artifactPath?: string;
}
export interface ToolBatchResult { toolCallId: string; results: ToolExecutionResult[]; allSucceeded: boolean; }
export interface ExecutableToolCall { id: string; name: string; input: unknown; inputError?: ModelToolInputError; }
export type ToolBatchEvent = { type: "batch_start"; parallelGroupIndex: number; toolCallIds: string[]; } | { type: "batch_complete"; parallelGroupIndex: number; results: ToolExecutionResult[]; } | { type: "tool_start"; toolCallId: string; } | { type: "tool_complete"; result: ToolExecutionResult; } | { type: "error"; error: Error; toolCallId?: string; };
