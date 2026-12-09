import { createInMemorySessionEventStore } from "@lcode/adapters/storage";
import { createNodeContextSourceAdapter } from "@lcode/adapters/context";
import { AgentRuntime, buildPluginReferenceCatalog } from "@lcode/core";
import { isRemoteWorkspaceIdentity } from "@lcode/shared";
import { createModelAdapter } from "../model-factory.js";
import { scheduleStartupLogRetentionCleanup } from "../log-retention.js";
import type { LCodeApp, LCodeAppOptions } from "./types.js";
import { runtimeConfigLogContext } from "./runtime-config.js";
import { createScriptWorkflowBridge } from "./script-workflow-methods.js";
import { getWorkflowConcurrencyGovernor } from "./workflow-concurrency-governor.js";
import { createDynamicWorkflowSnippetService } from "./dynamic-workflow-snippet-service.js";
import { createModelCatalogPort } from "./model-catalog-port.js";
import { createNodeReplBrowserBroker, injectNodeReplBrowserBroker, type NodeReplBrowserBroker } from "./node-repl-browser-broker.js";
import { createRuntimeAiSdkModelExecutionConfig } from "../model-config.js";
import { ApiProviderModelRuntime } from "./provider-registry-model-runtime.js";
import { completeAppStartup, markRuntimeConstructed } from "./startup-marks.js";
import { createAppStartupContext } from "./app-startup-context.js";
import { prepareAppConfiguration } from "./app-configuration.js";
import { createAppAdapters } from "./app-adapters.js";
import { createAppSessionResume } from "./app-session-resume.js";
import { createAppSkillPort } from "./app-skills.js";
import { createAppDynamicWorkflowPort } from "./app-dynamic-workflow.js";
import { createAppWorkspaceHookSecurity } from "./app-workspace-hooks.js";
import { createAppFacade } from "./app-facade.js";
export async function createLCodeApp(options: LCodeAppOptions): Promise<LCodeApp> {
    if (!options?.providerRegistry) {
        throw new Error("createLCodeApp requires a Provider Registry");
    }
    const startup = createAppStartupContext(options);
    const { sessionId, traceContext, workingDirectory, configResult, logger, loggerFactory, startupTimer, modelLogger, modelTelemetry, appVersion, } = startup;
    let nodeReplBrowserBroker: NodeReplBrowserBroker | undefined;
    let ownedNodeReplBrowserBroker: NodeReplBrowserBroker | undefined;
    let providerModelRuntime: ApiProviderModelRuntime | undefined;
    try {
        const configuration = await prepareAppConfiguration(startup);
        const { pluginOutcome, pluginRuntimeFeatures, modelIoDir } = configuration;
        let { configuredMcpServers, runtimeConfig } = configuration;
        const browserControlPort = options.browserControlPort;
        if (browserControlPort &&
            pluginRuntimeFeatures.browserUse === true &&
            runtimeConfig.mcp?.servers?.node_repl?.type === "stdio") {
            nodeReplBrowserBroker =
                options.nodeReplBrowserBroker ??
                    (ownedNodeReplBrowserBroker = createNodeReplBrowserBroker({ browserControlPort, logger, platform: options.platform, }));
            configuredMcpServers = injectNodeReplBrowserBroker(configuredMcpServers, nodeReplBrowserBroker);
            runtimeConfig.mcp = {
                ...runtimeConfig.mcp,
                servers: injectNodeReplBrowserBroker(runtimeConfig.mcp.servers ?? {}, nodeReplBrowserBroker),
            };
        }
        startupTimer.mark("LCode runtime configuration resolved", {
            context: runtimeConfigLogContext(runtimeConfig, workingDirectory),
            event: "bootstrap.app.startup.runtime_config.completed",
            stage: "resolve_runtime_config",
        });
        const pluginReferenceCatalog = buildPluginReferenceCatalog(pluginOutcome.plugins);
        runtimeConfig.pluginReferenceCatalog = pluginReferenceCatalog;
        let runtime: AgentRuntime | undefined;
        const getRuntime = (): AgentRuntime => {
            if (!runtime)
                throw new Error("LCode runtime is not initialized yet.");
            return runtime;
        };
        const workspaceHookRuntimeSecurity = createAppWorkspaceHookSecurity({ startup, runtimeConfig, getRuntime, });
        const adapters = createAppAdapters(startup, { ...configuration, configuredMcpServers, runtimeConfig, });
        const { permissionService, artifactStore, imageProcessorPort, sessionMailboxPort, mcpPort, executionPort, pdfDocumentPort, fileSystemPort, httpClientPort, } = adapters;
        const { prepareResume, prepareUserExecutionBoundary, resumeFromStore } = createAppSessionResume({ startup, sessionStore: configuration.sessionStore, getRuntime });
        const modelExecutionConfig = createRuntimeAiSdkModelExecutionConfig(options.env, { appVersion, network: configResult.config.network, sourceTitle: options.sourceTitle, });
        const modelAdapter = options.modelAdapter ??
            createModelAdapter({
                env: options.env,
                logger: modelLogger,
                modelIoDir,
                modelIoFullRetentionEnabled: options.modelIoFullRetentionEnabled,
                executionConfig: modelExecutionConfig,
                statusSink: modelTelemetry.statusSink,
                streamIdleTimeoutMs: configResult.config.modelStream.idleTimeoutMs,
            });
        if (options.modelAdapter && modelTelemetry.statusSink) {
            modelAdapter.addStatusSink(modelTelemetry.statusSink);
        }
        const workflowConcurrencyGovernor = getWorkflowConcurrencyGovernor();
        modelAdapter.setModelIoFullRetentionEnabled(options.modelIoFullRetentionEnabled ?? false);
        providerModelRuntime = new ApiProviderModelRuntime({ registry: options.providerRegistry, modelAdapter, });
        providerModelRuntime.start();
        const modelFactory = providerModelRuntime.modelFactory;
        const skillPort = createAppSkillPort({ options, configResult, pluginOutcome, runtimeConfig });
        const workflowDeps = {
            skillPort,
            agentTelemetry: modelTelemetry.agentExecution,
            appOptions: { ...options, executionPort },
            appVersion,
            artifactStore,
            configResult,
            fileSystemPort,
            httpClientPort,
            imageProcessorPort,
            pdfDocumentPort,
            logger,
            mcpPort,
            modelFactory,
            permissionService,
            prepareUserExecutionBoundary,
            getRuntime,
            runtimeConfig,
            sessionId,
            sessionStore: configuration.sessionStore,
            storageRoot: configuration.storageRoot,
            traceContext,
            workingDirectory,
        };
        const scriptWorkflowFacade = createScriptWorkflowBridge(workflowDeps);
        const dynamicWorkflowRunPort = createAppDynamicWorkflowPort({ ...workflowDeps, executionPort, workflowConcurrencyGovernor, });
        const dynamicWorkflowSnippetPort = createDynamicWorkflowSnippetService({ executionPort, fileSystemPort, logger, });
        const modelCatalogPort = createModelCatalogPort({ registry: options.providerRegistry, currentSelection: () => getRuntime().getSessionModelSelection(), });
        runtime = new AgentRuntime(sessionId, runtimeConfig, {
            agentTelemetry: modelTelemetry.agentExecution,
            modelRequestAdmission: workflowConcurrencyGovernor.observer(),
            eventStore: options.eventStore ?? createInMemorySessionEventStore(),
            sessionStore: configuration.sessionStore,
            sessionMailboxPort,
            logger,
            executionPort,
            workspaceHookAdmission: workspaceHookRuntimeSecurity?.admission,
            workspaceHookSnapshot: workspaceHookRuntimeSecurity?.snapshot,
            browserControlPort,
            fileSystemPort,
            httpClientPort,
            imageProcessorPort,
            pdfDocumentPort,
            artifactStore,
            contextSourcePort: options.contextSourcePort ?? createNodeContextSourceAdapter({ env: options.env }),
            skillPort,
            mcpPort,
            eventSink: options.eventSink,
            modelFactory,
            modelIoDir,
            providerRuntimeHeadersPort: options.providerRuntimeHeadersPort,
            resolveEffectiveModelSelection: options.resolveEffectiveModelSelection,
            isRemoteWorkspace: () => isRemoteWorkspaceIdentity(runtimeConfig.memory?.workspaceIdentity ?? ""),
            permissionBroker: options.permissionBroker,
            checkoutExecutionPort: options.checkoutExecutionPort,
            permissionService,
            workflowPort: scriptWorkflowFacade.workflowPort,
            dynamicWorkflowRunPort,
            dynamicWorkflowSnippetPort,
            modelCatalogPort,
            automationPort: options.automationPort,
            offPeakPort: options.offPeakPort,
            appVersion,
            traceContext,
        });
        markRuntimeConstructed({ hasInjectedModelAdapter: options.modelAdapter !== undefined, sessionId, startupTimer, });
        completeAppStartup({ sessionId, startupTimer, workingDirectory, });
        scheduleStartupLogRetentionCleanup(loggerFactory, logger);
        return createAppFacade({
            startup,
            configuration: { ...configuration, configuredMcpServers, runtimeConfig },
            adapters,
            runtime,
            getRuntime,
            providerModelRuntime,
            modelAdapter,
            modelFactory,
            skillPort,
            pluginReferenceCatalog,
            workspaceHookRuntimeSecurity,
            dynamicWorkflowRunPort,
            scriptWorkflowFacade,
            resumeBoundary: { prepareResume, prepareUserExecutionBoundary, resumeFromStore },
            closeNodeReplBrowserBroker: async () => {
                await ownedNodeReplBrowserBroker?.close();
            },
        });
    }
    catch (error) {
        providerModelRuntime?.dispose();
        void modelTelemetry.shutdown().catch(() => undefined);
        void ownedNodeReplBrowserBroker?.close();
        startupTimer.fail("LCode app startup failed", error, { context: { sessionId, workingDirectory }, event: "bootstrap.app.startup.failed", stage: "total", });
        throw error;
    }
}
