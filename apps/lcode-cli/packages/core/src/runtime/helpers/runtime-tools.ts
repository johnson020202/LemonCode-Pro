import { createConfiguredHookRunner, createInMemoryHookRunner, createSessionMailboxHookRegistrations, createToolExecutor, getCurrentTraceContext, registerBuiltInTools, traceContextToLogContext } from "../deps.js";
import type { HookRunner, SessionId, ToolExecutor, TraceContext } from "../deps.js";
import type { AgentRuntimeInternal } from "../internal.js";
import type { AgentRuntimeDeps } from "../types.js";
import { resolveRuntimeEmbeddedSearchEnabled } from "../methods/embedded-search-branch.js";
import { getSessionShellSelectionFromConfig } from "../methods/session-shell-environment.js";
import { createRuntimeSessionModePort } from "../session-mode-port.js";
import { shouldSuppressSealedSubagentBashNotification } from "../../runtime-task/notification-policy.js";
import { resolveBuiltInToolAllowlist, resolveRuntimeDisallowedTools, resolveRuntimeDynamicWorkflowToolsIncluded } from "./tool-allowlist.js";
import { isStaleBranchRuntimeTaskEvent } from "../methods/runtime-command-generation.js";
import { resolveEnabledProjectMemoryRoot } from "./project-memory.js";
const DEFAULT_SUBAGENT_BACKGROUND_BASH_MAX_MS = 3600000;
const EMPTY_RUNTIME_HOOK_CONFIG = { enabled: false, events: {}, maxOutputBytes: 32768, timeoutMs: 60000, } as const;
export function initializeRuntimeTooling(runtime: AgentRuntimeInternal, deps: AgentRuntimeDeps, sessionId: SessionId): { executor: ToolExecutor; hookRunner?: HookRunner; } {
    registerRuntimeBuiltInTools(runtime, deps);
    const hookRunner = createRuntimeHookRunner(runtime, deps, sessionId);
    return { executor: deps.toolExecutor ?? createRuntimeToolExecutor(runtime, deps, hookRunner), hookRunner, };
}
function registerRuntimeBuiltInTools(runtime: AgentRuntimeInternal, deps: AgentRuntimeDeps): void {
    const nodeReplEnabled = runtime.config.runtimeFeatures?.nodeRepl === true;
    const browserUseEnabled = resolveRuntimeBrowserUseEnabled(runtime, deps);
    registerBuiltInTools(runtime.registry, {
        bashTimeoutPolicy: runtime.config.bashTimeoutPolicy,
        includeSkill: Boolean(runtime.skillPort),
        includeAgent: Boolean(runtime.subagentPort),
        includeSendMessage: runtime.subagentPort?.sendMessage !== undefined,
        includeRespondToCoordinator: runtime.config.taskType === "subagent_child" && Boolean(deps.coordinatorResponsePort),
        includeSubmitResult: Boolean(deps.workflowSubmitPort),
        ...(deps.workflowSubmitSchema === undefined
            ? {}
            : { submitResultSchema: deps.workflowSubmitSchema }),
        includeEscalate: Boolean(deps.workflowEscalatePort),
        includeWorkflow: Boolean(deps.workflowPort),
        includeAutomation: Boolean(deps.automationPort) && runtime.config.taskType !== "subagent_child",
        includeOffPeak: Boolean(deps.offPeakPort) && runtime.config.taskType !== "subagent_child",
        includeDynamicWorkflow: resolveRuntimeDynamicWorkflowToolsIncluded(runtime.config),
        includeNodeRepl: nodeReplEnabled,
        includeBrowserUse: browserUseEnabled,
        embeddedSearchEnabled: resolveRuntimeEmbeddedSearchEnabled(runtime),
        agentProfiles: runtime.config.subagents?.profiles,
        allowedTools: resolveBuiltInToolAllowlist(runtime.config),
        disallowedTools: resolveRuntimeDisallowedTools(runtime.config),
    });
}
function createRuntimeHookRunner(runtime: AgentRuntimeInternal, deps: AgentRuntimeDeps, sessionId: SessionId): HookRunner | undefined {
    let hookRunner = deps.hookRunner ??
        ((runtime.config.hooks?.enabled || deps.workspaceHookSnapshot) && deps.executionPort
            ? createConfiguredHookRunner({
                config: runtime.config.hooks ?? EMPTY_RUNTIME_HOOK_CONFIG,
                emitEvent: async (event) => {
                    await runtime.appendEvent(event, getCurrentTraceContext() ?? runtime.rootTraceContext);
                },
                executionPort: deps.executionPort,
                getWorkingDirectory: () => runtime.workingDirectory,
                logger: runtime.logger,
                workspaceHookAdmission: deps.workspaceHookAdmission,
                workspaceHookSnapshot: deps.workspaceHookSnapshot,
            })
            : undefined);
    if (!deps.sessionMailboxPort) {
        return hookRunner;
    }
    hookRunner ??= createInMemoryHookRunner({
        emitEvent: async (event) => {
            if (isStaleBranchRuntimeTaskEvent(runtime, event))
                return;
            await runtime.appendEvent(event, getCurrentTraceContext() ?? runtime.rootTraceContext);
        },
        logger: runtime.logger,
    });
    for (const hook of createSessionMailboxHookRegistrations({
        enqueuePendingInput: async (input, traceContext) => {
            const result = await runtime.steerTurn({ delivery: "guide", expectedTurnId: traceContext.turnId, input, traceContext, });
            if (result.kind === "rejected") {
                runtime.logger?.warn("Session mailbox input was not queued", {
                    ...traceContextToLogContext(traceContext),
                    event: "session.mailbox.queue_rejected",
                    module: "core.runtime",
                    reason: result.reason,
                    status: "completed",
                });
            }
        },
        mailbox: deps.sessionMailboxPort,
        sessionId,
    })) {
        if ("register" in hookRunner && typeof hookRunner.register === "function") {
            hookRunner.register(hook);
        }
    }
    return hookRunner;
}
function createRuntimeToolExecutor(runtime: AgentRuntimeInternal, deps: AgentRuntimeDeps, hookRunner: HookRunner | undefined): ToolExecutor {
    const browserUseEnabled = resolveRuntimeBrowserUseEnabled(runtime, deps);
    return createToolExecutor({
        agentTelemetry: runtime.agentTelemetry.port,
        agentTelemetryActorKind: runtime.agentTelemetry.actorKind,
        registry: runtime.registry,
        permissionService: runtime.permissionService,
        toolOperationAdmission: deps.toolOperationAdmission,
        permissionBroker: runtime.permissionBroker,
        emitEvent: async (event) => {
            await runtime.appendEvent(event, getCurrentTraceContext() ?? runtime.rootTraceContext);
        },
        enqueueBackgroundTaskNotification: (notification) => {
            runtime.enqueueBackgroundTaskNotification(notification);
        },
        shouldEnqueueBackgroundTaskNotification: (input) => shouldEnqueueRuntimeBackgroundTaskNotification(runtime, input),
        logger: runtime.logger,
        backgroundTaskControlPort: { stopBackgroundTask: runtime.stopBackgroundTask.bind(runtime), },
        executionPort: deps.executionPort,
        browserControlPort: browserUseEnabled ? deps.browserControlPort : undefined,
        browserDocumentationRoot: browserUseEnabled
            ? runtime.config.runtimeFeatures?.browserDocumentationRoot
            : undefined,
        fileSystemPort: deps.fileSystemPort,
        httpClientPort: deps.httpClientPort,
        imageProcessorPort: deps.imageProcessorPort,
        pdfDocumentPort: deps.pdfDocumentPort,
        embeddedSearchBackend: runtime.config.embeddedSearchBackend,
        nativeSearchEnhancementsEnabled: runtime.config.nativeSearchEnhancementsEnabled,
        skillPort: deps.skillPort,
        subagentPort: runtime.subagentPort,
        coordinatorResponsePort: deps.coordinatorResponsePort,
        workflowSubmitPort: deps.workflowSubmitPort,
        workflowEscalatePort: deps.workflowEscalatePort,
        artifactStore: deps.artifactStore,
        automationPort: deps.automationPort,
        offPeakPort: deps.offPeakPort,
        sessionStore: deps.sessionStore,
        sessionModePort: createRuntimeSessionModePort(runtime),
        workflowPort: deps.workflowPort,
        dynamicWorkflowRunPort: deps.dynamicWorkflowRunPort,
        dynamicWorkflowSnippetPort: deps.dynamicWorkflowSnippetPort,
        modelCatalogPort: deps.modelCatalogPort,
        runtimeTaskRegistry: runtime.runtimeTaskRegistry,
        readFileState: runtime.readFileState,
        subagentBackgroundBashMaxMs: runtime.config.taskType === "subagent_child"
            ? normalizeSubagentBackgroundBashMaxMs(runtime.config.subagents?.backgroundBashMaxMs)
            : undefined,
        getBashShellSelection: () => getSessionShellSelectionFromConfig(runtime.config),
        hookRunner,
        getWorkingDirectory: () => runtime.workingDirectory,
        setWorkingDirectory: runtime.setWorkingDirectory.bind(runtime),
        getWorkspaceRoot: () => runtime.workspaceRoot,
        workspaceIdentity: runtime.config.workspaceIdentity?.toString(),
        remoteSessionId: runtime.config.remoteSessionId,
        clientMode: runtime.config.clientMode,
        deliveryKind: runtime.config.deliveryKind,
        getMemoryRoot: () => deps.memoryRoot ?? resolveEnabledProjectMemoryRoot(runtime.config, runtime.workspaceRoot),
        runtimeScope: runtime.config.taskType === "subagent_child" ? "subagent" : "main",
        permissionTimeoutMs: runtime.config.permissionTimeoutMs,
        sessionId: runtime.sessionId,
        traceContext: runtime.rootTraceContext,
        getMode: () => runtime.config.mode ?? "build",
        maxConcurrency: runtime.config.toolConcurrency?.maxConcurrency,
    });
}
function resolveRuntimeBrowserUseEnabled(runtime: AgentRuntimeInternal, deps: AgentRuntimeDeps): boolean {
    return (runtime.config.runtimeFeatures?.browserUse === true && deps.browserControlPort !== undefined);
}
function shouldEnqueueRuntimeBackgroundTaskNotification(runtime: AgentRuntimeInternal, input: { status: string; taskId: string; toolName: string; traceContext: TraceContext; }): boolean {
    if (runtime.shuttingDown) {
        runtime.logger?.info?.("Suppressed background task notification during runtime shutdown", {
            ...traceContextToLogContext(input.traceContext),
            event: "runtime.background_task_notification.shutdown_suppressed",
            module: "core.runtime",
            taskId: input.taskId,
            taskStatus: input.status,
            toolName: input.toolName,
        });
        return false;
    }
    const registryTask = runtime.runtimeTaskRegistry.get(input.taskId);
    if (input.toolName === "Bash" && registryTask?.cleanupOnTurnComplete === true) {
        runtime.logger?.info?.("Suppressed turn-completion Bash notification", {
            ...traceContextToLogContext(input.traceContext),
            event: "runtime.background_task_notification.suppressed",
            module: "core.runtime",
            reason: "turn_complete_cleanup",
            taskId: input.taskId,
        });
        return false;
    }
    if (!shouldSuppressSealedSubagentBashNotification({
        isSubagentChildRuntime: runtime.config.taskType === "subagent_child",
        notificationSealed: runtime.backgroundTaskNotificationsSealed,
        registryTask,
        toolName: input.toolName,
    })) {
        return true;
    }
    runtime.logger?.info?.("Suppressed sealed subagent background Bash notification", {
        ...traceContextToLogContext(input.traceContext),
        event: "runtime.background_task_notification.suppressed",
        module: "core.runtime",
        reason: runtime.backgroundTaskNotificationSealReason,
        taskId: input.taskId,
        taskStatus: input.status,
        toolName: input.toolName,
    });
    return false;
}
function normalizeSubagentBackgroundBashMaxMs(value: number | undefined): number {
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
        return DEFAULT_SUBAGENT_BACKGROUND_BASH_MAX_MS;
    }
    return Math.trunc(value);
}
