import type { LCodeToolExecResource } from "@lcode/shared";
import type { AiSdkModelAdapter } from "@lcode/adapters/model";
import type { AgentRuntimeConfig, AgentRuntimeDeps, ExecuteTurnOptions, ProviderRuntimeHeadersPort, PresentationSurface, TurnAttachment, ModelExecutionContext, TurnResult, WorkspaceHookReviewTarget, WorkspaceHookPolicyProvider } from "@lcode/core";
import type { WorkspaceHookReviewDecision, WorkspaceHookTrustRevokeTarget } from "@lcode/shared/lcode-protocol-v4";
import type { EffectiveModelSelectionResult } from "@lcode/shared/model-selection";
import type { ModelProviderSourceTitle } from "../model-config.js";
import type { LCodeInstalledPluginData } from "../plugins.js";
import type { AutomationPort, OffPeakPort, ContextSourcePort, ExecutionPort, BrowserControlPort, FileSystemPort, HttpClientPort, ImageProcessorPort, PdfDocumentPort, InputDelivery, InputHistoryStorePort, LoggerFactory, McpPort, McpConnectOptions, ModelSelection, PermissionBrokerPort, PluginMetadata, SessionEvent, SessionEventSink, SessionEventStorePort, SessionId, SessionMailboxPort, SessionStorePort, SkillPort, ToolArtifactStorePort, QueryId, TraceContext, TurnId, TurnSteerResult, TurnInputIntentMetadata, MessageWithParts, SupportedLocale, UiLocale, WorkflowEvent, ExecutionShellSelection } from "@lcode/contracts";
import type { NodeReplBrowserBroker } from "./node-repl-browser-broker.js";
import type { AgentTelemetryRuntimeOwner, WorkspaceHookPolicy } from "@lcode/contracts";
import type { ProviderRegistryModelSource } from "./provider-registry-model-runtime.js";
import type { ProjectEnvironmentOverlayResolver } from "./project-environment-execution.js";
export interface WorkspaceHookReviewHostContext { taskId: string; runId: string; workspaceLabel: string; remoteSessionId?: string; }
export type RespondWorkspaceHookReviewInput = WorkspaceHookReviewTarget & { decision: WorkspaceHookReviewDecision; };
export type ToggleWorkspaceHookReviewItemInput = WorkspaceHookReviewTarget & { reviewItemId: string; enabled: boolean; };
export type RevokeWorkspaceHookTrustInput = (WorkspaceHookReviewTarget & { reviewItemIds: string[]; }) | WorkspaceHookTrustRevokeTarget;
export type LCodeAppRuntimeConfigInput = AgentRuntimeConfig;
export interface LCodeAppOptions {
    sessionId?: SessionId;
    resume?: boolean;
    version?: string;
    traceContext?: TraceContext;
    runtimeConfig?: LCodeAppRuntimeConfigInput;
    sourceTitle?: ModelProviderSourceTitle;
    eventStore?: SessionEventStorePort;
    sessionStore?: SessionStorePort;
    sessionMailboxPort?: SessionMailboxPort;
    inputHistoryStore?: InputHistoryStorePort;
    modelAdapter?: AiSdkModelAdapter;
    providerRegistry: ProviderRegistryModelSource;
    resolveEffectiveModelSelection?: (selection: ModelSelection) => EffectiveModelSelectionResult;
    configuredDefaultModelSelection?: ModelSelection;
    modelIoFullRetentionEnabled?: boolean;
    telemetryOwner?: AgentTelemetryRuntimeOwner;
    providerRuntimeHeadersPort?: ProviderRuntimeHeadersPort;
    loggerFactory?: LoggerFactory;
    officialPluginRoots?: string[];
    pluginStorageRoot?: string;
    executionPort?: ExecutionPort;
    resolveProjectEnvironmentOverlay?: ProjectEnvironmentOverlayResolver;
    projectEnvironmentRef?: McpConnectOptions["environmentRef"];
    onToolExecResource?: (sample: LCodeToolExecResource) => void;
    browserControlPort?: BrowserControlPort;
    nodeReplBrowserBroker?: NodeReplBrowserBroker;
    fileSystemPort?: FileSystemPort;
    httpClientPort?: HttpClientPort;
    imageProcessorPort?: ImageProcessorPort;
    pdfDocumentPort?: PdfDocumentPort;
    artifactStore?: ToolArtifactStorePort;
    contextSourcePort?: ContextSourcePort;
    skillPort?: SkillPort;
    mcpPort?: McpPort;
    mcpPortFactory?: (input: { workingDirectory?: string; }) => McpPort;
    permissionBroker?: PermissionBrokerPort;
    checkoutExecutionPort?: AgentRuntimeDeps["checkoutExecutionPort"];
    eventSink?: SessionEventSink;
    env?: NodeJS.ProcessEnv;
    platform?: NodeJS.Platform | string;
    projectConfigPath?: string;
    skipUserConfig?: boolean;
    userConfigPath?: string;
    uiDetectedLocale?: string | null;
    uiLocale?: UiLocale;
    onWorkflowEvent?: (event: WorkflowEvent) => void | Promise<void>;
    automationPort?: AutomationPort;
    offPeakPort?: OffPeakPort;
    resolveInitialBashShellSelection?: () => Promise<ExecutionShellSelection | undefined>;
    workspaceHookPolicy?: WorkspaceHookPolicy;
    workspaceHookPolicyProvider?: WorkspaceHookPolicyProvider;
    workspaceHookTrustEnabled?: boolean;
    workspaceHookReviewHost?: WorkspaceHookReviewHostContext;
}
export interface SubmitPromptOptionsBase {
    traceContext?: TraceContext;
    abortSignal?: AbortSignal;
    inputId?: string;
    queryId?: QueryId;
    intent?: TurnInputIntentMetadata;
    sharedContextRefs?: TurnInputIntentMetadata["sharedContextRefs"];
    onEvent?: (event: SessionEvent) => void | Promise<void>;
    onTurnStartedObserved?: (event: SessionEvent) => void;
    toolDisallowlist?: readonly string[];
    browserAmbientContext?: ExecuteTurnOptions["browserAmbientContext"];
    modelExecution?: ModelExecutionContext;
}
export type SubmitPromptOptions = SubmitPromptOptionsBase & import("@lcode/contracts").TurnBackgroundAttribution;
export type PrepareUserExecutionBoundary = (options?: Pick<SubmitPromptOptions, "abortSignal" | "traceContext">) => Promise<void>;
export interface SteerTurnOptions {
    inputId?: string;
    queryId?: QueryId;
    expectedTurnId?: TurnId;
    commandKind?: "sendText" | "sendGoalCommand" | "compact";
    delivery?: "guide" | "queue";
    intent?: TurnInputIntentMetadata;
    attachments?: TurnAttachment[];
    toolDisallowlist?: readonly string[];
    onEvent?: (event: SessionEvent) => void | Promise<void>;
    traceContext?: TraceContext;
}
export type SendInputOptions = SubmitPromptOptions & {
    inputId?: string;
    inputPresentation?: ExecuteTurnOptions["inputPresentation"];
    delivery?: InputDelivery;
    queueDelivery?: "guide" | "queue";
    requireIdle?: boolean;
    expectedTurnId?: TurnId;
    commandKind?: "sendText" | "sendGoalCommand" | "compact";
};
export interface UserPromptInput { text: string; attachments?: TurnAttachment[]; }
export type PromptInput = string | UserPromptInput;
export type SendInputResult = { completion: Promise<TurnResult>; kind: "started_turn"; turnId: TurnId; } | TurnSteerResult;
export interface ResumeOptions {
    abortSignal?: AbortSignal;
    traceContext?: TraceContext;
    onEvent?: (event: SessionEvent) => void | Promise<void>;
    persistedMessages?: MessageWithParts[];
}
export interface LCodePluginSetResult { enabled: boolean; path: string; plugin: PluginMetadata; }
export interface LCodePluginUninstallResult { removed: LCodeInstalledPluginData | null; }
export interface SetLocaleResult {
    configPath: string;
    locale: SupportedLocale;
    previousLocale: SupportedLocale;
    requestedLocale: UiLocale;
    traceId: TraceContext["traceId"];
}
export interface ResolveLatestSessionOptions { directory: string; env?: NodeJS.ProcessEnv; sessionStore?: SessionStorePort; }
export interface RunLCodeProtocolAgentOptions {
    lifecycle?: { readonly signal: AbortSignal; readonly deadlineAt: number | undefined; requestShutdown(error?: Error): void; };
    prepareStorageOnly?: boolean;
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    input?: NodeJS.ReadableStream;
    output?: NodeJS.WritableStream;
    presentationSurface?: PresentationSurface;
    version?: string;
}
export interface ListLCodeSessionsOptions { directory?: string; env?: NodeJS.ProcessEnv; limit?: number; sessionStore?: SessionStorePort; }
