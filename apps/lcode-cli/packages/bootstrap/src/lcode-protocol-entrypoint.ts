import { randomUUID } from "node:crypto";
import type { SessionId } from "@lcode/contracts";
import { createConfig, resolvePath } from "@lcode/adapters/config";
import { join } from "node:path";
import { createNodeToolArtifactStore } from "@lcode/adapters/storage";
import { createNodeModelSelectionFacade } from "@lcode/provider-node";
import { createNodeLoggerFactory } from "@lcode/adapters/logging";
import { createMcpAdapterConnectionPool, createMcpTelemetryTracker, type McpConnectionPool, type McpTelemetryTracker } from "@lcode/adapters/mcp";
import { lcodeProtocolNotifications, type LCodeMcpResourceSample, type LCodeMcpTelemetryEvent } from "@lcode/shared";
import type { SqliteSessionStore } from "@lcode/adapters/storage";
import { traceContextToLogContext, createRootTraceContext } from "@lcode/contracts";
import type { McpPort, ModelSelection } from "@lcode/contracts";
import type { PresentationSurface } from "@lcode/core";
import type { RunLCodeProtocolAgentOptions, LCodeAppOptions } from "./app/types.js";
import { createLCodeApp } from "./app/create-app.js";
import { createNodeReplBrowserBroker, type NodeReplBrowserBroker } from "./app/node-repl-browser-broker.js";
import { openProtocolStartupStorage, prepareProtocolStartupStorage } from "./lcode-protocol/storage-startup.js";
import { closeSessionStore, getSessionDbPath } from "./app/session-store.js";
import { startProcessProviderRegistryRuntime } from "./app/process-provider-registry-runtime.js";
import { scheduleStartupLogRetentionCleanup } from "./log-retention.js";
import { StartupTimer, startupNow } from "./startup-logging.js";
import { installLCodeProtocolAiSdkWarningLogger } from "./lcode-protocol/ai-sdk-warning-logger.js";
import { createOfficialMcpAuthHeadersPort, type OfficialMcpAuthRequestContext } from "./lcode-protocol/official-mcp-auth-port.js";
import { createOfficialMcpTrustedOriginRegistry, OFFICIAL_MCP_DEV_TRUSTED_ORIGINS_ENV, LCODE_WORKSPACE_IDENTITY_ENV, resolveRuntimeLCodeEndpointOrigin } from "@lcode/shared";
import { LCodeProtocolAgentServer } from "./lcode-protocol/server.js";
import { LCodeProtocolNdjsonConnection } from "./lcode-protocol/transport.js";
import { cleanupProtocolRuntime } from "./lcode-protocol/runtime-cleanup.js";
import { startProtocolResourceSampler } from "./lcode-protocol/resource-sampler.js";
import { acquireProtocolStartupResource } from "./lcode-protocol/startup-resource.js";
import type { LCodeProcessResourceSampler } from "./process-resource-sampler.js";
import { prepareLCodeTelemetryEnv, shutdownLCodeTelemetry } from "./telemetry-bootstrap.js";
function applyProtocolPresentationSurface(options: Omit<LCodeAppOptions, "providerRegistry">, presentationSurface: PresentationSurface): Omit<LCodeAppOptions, "providerRegistry"> {
    return { ...options, runtimeConfig: { ...options.runtimeConfig, presentationSurface, }, };
}
function applyProtocolProviderRegistry(options: Omit<LCodeAppOptions, "providerRegistry">, providerRegistry: LCodeAppOptions["providerRegistry"], configuredDefaultModelSelection?: ModelSelection): LCodeAppOptions {
    return { ...options, providerRegistry, ...(configuredDefaultModelSelection ? { configuredDefaultModelSelection } : {}), };
}
export async function runLCodeProtocolAgent(options: RunLCodeProtocolAgentOptions = {}): Promise<void> {
    if (options.prepareStorageOnly) {
        const config = createConfig({ env: options.env });
        await prepareProtocolStartupStorage({
            dbPath: getSessionDbPath(config, options.cwd),
            input: options.input ?? process.stdin,
            output: options.output ?? process.stdout,
        });
        return;
    }
    const startupStartedAt = startupNow();
    const presentationSurface = options.presentationSurface ?? "terminal";
    const input = options.input ?? process.stdin;
    const output = options.output ?? process.stdout;
    const loggerFactory = createNodeLoggerFactory({ env: options.env });
    const traceContext = createRootTraceContext({ attributes: { entrypoint: "lcode_protocol", }, });
    const logger = loggerFactory.createLogger("lcode").child({ ...traceContextToLogContext(traceContext), module: "bootstrap.lcode_protocol", });
    installLCodeProtocolAiSdkWarningLogger(logger);
    const startupTimer = new StartupTimer(logger, { ...traceContextToLogContext(traceContext), module: "bootstrap.lcode_protocol", startupKind: "lcode_protocol_agent", }, startupStartedAt);
    startupTimer.start("LCode Protocol agent startup started", { context: { version: options.version }, event: "lcode_protocol.startup.started", stage: "start", });
    let sessionStore: SqliteSessionStore | undefined;
    let serverForCleanup: LCodeProtocolAgentServer | undefined;
    let nodeReplBrowserBroker: NodeReplBrowserBroker | undefined;
    let mcpConnectionPool: McpConnectionPool | undefined;
    let mcpPort: McpPort | undefined;
    let mcpTelemetryTracker: McpTelemetryTracker | undefined;
    let mcpResourceSink: ((samples: LCodeMcpResourceSample[]) => void) | undefined;
    let mcpTelemetrySink: ((event: LCodeMcpTelemetryEvent) => void) | undefined;
    let processResourceSampler: LCodeProcessResourceSampler | undefined;
    let providerRegistryRuntime: Awaited<ReturnType<typeof startProcessProviderRegistryRuntime>> | undefined;
    try {
        const configResult = createConfig({ env: options.env });
        sessionStore = await acquireProtocolStartupResource({
            signal: options.lifecycle?.signal,
            logger,
            disposeLate: (store) => closeSessionStore(store),
            create: () => openProtocolStartupStorage({
                dbPath: getSessionDbPath(configResult),
                output,
                onProgress: (progress) => logger.info("SQLite startup state", { event: "lcode_protocol.startup.storage_state", ...progress, }),
            }),
        });
        const runtimeEnv = options.env ?? process.env;
        options.lifecycle?.signal.throwIfAborted();
        providerRegistryRuntime = await acquireProtocolStartupResource({
            signal: options.lifecycle?.signal,
            logger,
            create: () => startProcessProviderRegistryRuntime(runtimeEnv),
            disposeLate: (runtime) => runtime.dispose(),
        });
        options.lifecycle?.signal.throwIfAborted();
        logger.info("Worker Provider Registry \u5DF2\u5C31\u7EEA", {
            accountRevision: providerRegistryRuntime.snapshot.sourceRevisions.account,
            configRevision: providerRegistryRuntime.snapshot.sourceRevisions.config,
            event: "lcode_protocol.provider_registry.ready",
            module: "bootstrap.lcode_protocol",
            providerCount: providerRegistryRuntime.snapshot.registry.providers.length,
        });
        const runtimeSurface = resolveProtocolRuntimeSurface(runtimeEnv);
        const telemetryEnv = await acquireProtocolStartupResource({
            signal: options.lifecycle?.signal,
            logger,
            disposeLate: () => shutdownLCodeTelemetry(),
            create: () => prepareLCodeTelemetryEnv(runtimeEnv, { cliVersion: options.version, productVersion: options.env?.LCODE_APP_VERSION, runtimeSurface, }),
        });
        const telemetryDeviceMid = telemetryEnv.LCODE_TELEMETRY_DEVICE_MID;
        mcpTelemetryTracker =
            configResult.config.features.mcp === false
                ? undefined
                : createMcpTelemetryTracker({
                    idSalt: traceContext.traceId,
                    onEvent: (event) => mcpTelemetrySink?.(event),
                    onResourceSamples: (samples) => mcpResourceSink?.(samples),
                });
        let officialMcpAuthContext: OfficialMcpAuthRequestContext | undefined;
        const resolveLCodeApiOrigin = (): string => resolveRuntimeLCodeEndpointOrigin(options.env ?? process.env);
        const workspaceIdentity = (options.env ?? process.env)[LCODE_WORKSPACE_IDENTITY_ENV]?.trim();
        const officialMcpAuth = {
            authHeadersPort: createOfficialMcpAuthHeadersPort({
                resolveContext: () => officialMcpAuthContext,
                resolveWorkspace: ({ workspaceIdentity, workspacePath }) => {
                    const path = workspacePath ?? options.cwd;
                    if (!path)
                        return undefined;
                    const identity = workspaceIdentity?.trim();
                    return {
                        ...(identity ? { workspaceIdentity: identity } : {}),
                        workspaceKey: identity || path,
                        workspacePath: path,
                    };
                },
            }),
            resolveLCodeApiOrigin,
            ...(workspaceIdentity ? { workspaceIdentity } : {}),
            trustedOrigins: createOfficialMcpTrustedOriginRegistry({ devTrustedOriginsRaw: (options.env ?? process.env)[OFFICIAL_MCP_DEV_TRUSTED_ORIGINS_ENV], resolveLCodeApiOrigin, }),
        };
        mcpConnectionPool =
            configResult.config.features.mcp === false
                ? undefined
                : createMcpAdapterConnectionPool({
                    clientVersion: options.version ?? "0.0.0",
                    env: options.env,
                    logger,
                    network: {
                        httpProxy: configResult.config.network.httpProxy,
                        noProxy: configResult.config.network.noProxy,
                        caCertFile: configResult.config.network.caCertFile,
                    },
                    officialMcpAuth,
                    telemetry: mcpTelemetryTracker,
                    workingDirectory: options.cwd,
                });
        mcpPort = mcpConnectionPool?.acquireLease({ leaseId: "protocol-settings" });
        const activeProviderRegistryRuntime = providerRegistryRuntime;
        const modelSelectionFacade = createNodeModelSelectionFacade(activeProviderRegistryRuntime.runtime.registryService);
        options.lifecycle?.signal.throwIfAborted();
        const storageRoot = resolvePath(configResult.config.storage.dir);
        const workspaceArtifacts = createNodeToolArtifactStore({
            rootDir: join(storageRoot, "cli", "artifacts"),
            imageCacheRootDir: join(storageRoot, "cli", "image-cache"),
            pdfCacheRootDir: join(storageRoot, "cli", "pdf-cache"),
            videoCacheRootDir: join(storageRoot, "cli", "video-cache"),
        });
        const server = (serverForCleanup = new LCodeProtocolAgentServer({
            putDraftAttachment: async (draftId, input) => {
                const artifact = await workspaceArtifacts.writeToolResultArtifact({
                    sessionId: `draft-${draftId}` as SessionId,
                    toolCallId: `draft-upload-${randomUUID()}`,
                    toolName: "prompt-attachment:upload",
                    content: `data:${input.mime};base64,${Buffer.from(input.bytes).toString("base64")}`,
                    contentType: "text/plain",
                    retention: "project",
                });
                return { ref: artifact.uri };
            },
            readWorkspaceCheckpointArtifact: async (uri) => (await workspaceArtifacts.readToolResultArtifact({ uri })).content,
            createLCodeApp: (appOptions = {}) => createLCodeApp({
                ...applyProtocolProviderRegistry(applyProtocolPresentationSurface(appOptions, presentationSurface), activeProviderRegistryRuntime.runtime.registryService, activeProviderRegistryRuntime.configuredDefaultModelSelection),
                resolveEffectiveModelSelection: (selection) => {
                    const view = modelSelectionFacade.getView(undefined, undefined, { selection });
                    return {
                        effectiveSelection: view.effectiveSelection ?? null,
                        selectionIssue: view.selectionIssue,
                    };
                },
                env: {
                    ...telemetryEnv,
                    ...appOptions.env,
                    ...(telemetryDeviceMid ? { LCODE_TELEMETRY_DEVICE_MID: telemetryDeviceMid } : {}),
                },
                ...(nodeReplBrowserBroker ? { nodeReplBrowserBroker } : {}),
                ...(mcpConnectionPool
                    ? {
                        mcpPortFactory: () => mcpConnectionPool!.acquireLease({ leaseId: appOptions.sessionId, sessionId: appOptions.sessionId, }),
                    }
                    : {}),
                sourceTitle: "electron",
                onToolExecResource: (params) => connection.send({ method: lcodeProtocolNotifications.toolExecResource, params }),
            }),
            cwd: options.cwd,
            env: options.env,
            loggerFactory,
            mcpPort,
            mcpTelemetry: mcpTelemetryTracker,
            sessionStore,
            syncAccountProviderConfig: activeProviderRegistryRuntime.syncAccountProviderConfig,
            refreshProviderRegistry: async (reason) => {
                await activeProviderRegistryRuntime.runtime.registryService.refresh(reason);
            },
            version: options.version,
        }));
        officialMcpAuthContext = server.officialMcpAuthRequestContext;
        if (configResult.config.features.mcp !== false) {
            nodeReplBrowserBroker = createNodeReplBrowserBroker({ browserControlPort: server.browserControlPort, logger, platform: process.platform, });
            const broker = nodeReplBrowserBroker;
            await acquireProtocolStartupResource({ signal: options.lifecycle?.signal, logger, create: () => broker.ready, });
        }
        const connection = new LCodeProtocolNdjsonConnection({
            signal: options.lifecycle?.signal,
            clearPostResponseMessages: () => server.clearPostResponseMessages(),
            handleMessage: (message) => server.handleMessage(message),
            input,
            logger,
            onTransportClosed: (error) => server.disconnectClient(error),
            output,
            takePostResponseBatch: (requestId) => server.takePostResponseBatch(requestId),
        });
        server.setNotificationSink((notification) => connection.send(notification));
        mcpResourceSink = (samples) => connection.send({ method: lcodeProtocolNotifications.mcpResourceSamples, params: samples, });
        mcpTelemetrySink = (event) => {
            if (event.kind === "memory")
                return;
            connection.send({ method: lcodeProtocolNotifications.mcpTelemetry, params: event, });
        };
        connection.start();
        mcpTelemetryTracker?.start();
        processResourceSampler = startProtocolResourceSampler(server, (message) => connection.send(message), logger);
        startupTimer.complete("LCode Protocol agent startup completed", { event: "lcode_protocol.startup.completed", stage: "total", });
        scheduleStartupLogRetentionCleanup(loggerFactory, logger);
        await connection.waitForClose();
    }
    catch (error) {
        options.lifecycle?.requestShutdown(error instanceof Error ? error : new Error("Protocol runtime failed", { cause: error }));
        startupTimer.fail("LCode Protocol agent startup failed", error, { event: "lcode_protocol.startup.failed", stage: "total", });
        throw error;
    }
    finally {
        options.lifecycle?.requestShutdown();
        await cleanupProtocolRuntime({
            logger,
            deadlineAt: options.lifecycle?.deadlineAt,
            server: serverForCleanup,
            processResourceSampler,
            mcpTelemetryTracker,
            nodeReplBrowserBroker,
            mcpPort,
            mcpConnectionPool,
            sessionStore,
            providerRegistryRuntime,
        });
        logger.info("LCode Protocol agent shutdown completed", {
            ...traceContextToLogContext(traceContext),
            event: "lcode_protocol.shutdown.completed",
            module: "bootstrap.lcode_protocol",
            status: "completed",
        });
    }
}
function resolveProtocolRuntimeSurface(env: NodeJS.ProcessEnv): "desktop_local_host" | "remote_workspace_host" {
    return env.LCODE_TELEMETRY_RUNTIME_SURFACE?.trim() === "remote_workspace_host"
        ? "remote_workspace_host"
        : "desktop_local_host";
}
