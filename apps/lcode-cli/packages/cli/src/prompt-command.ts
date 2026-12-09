import { createCliProviderRefreshReporter } from "./provider-runtime-env.js";
import { listCustomCommandsForPrompt, routesToPromptCommandCenter, runPromptCommandCenterCommand } from "./prompt-command-routing.js";
import { resolveHeadlessWorkspaceHookTrustDiagnostic, wantsEventStream, writePromptResult } from "./prompt-output.js";
import { extname } from "node:path";
import type { PresentationSurface } from "@lcode/core";
import type { RunContext, GlobalOptions } from "@lcode/shared-types";
import { loadBootstrapModule } from "./bootstrap-loader.js";
import { buildManualSkillPrompt, formatSlashCommandHelp, parseSlashCommand } from "./command-center.js";
import { loadCliDotenv } from "./env.js";
import { createCliHeadlessBrowserRuntime } from "./headless-browser.js";
import { createHeadlessPermissionBroker, createHeadlessSessionObserver, readHeadlessRuntimeFacts, waitForHeadlessWorkflowSettle } from "./headless-workflow.js";
import { runLoginCommand, runLogoutCommand } from "./login-command.js";
import { resolveResumeSession } from "./resume.js";
import { readRuntimeEventSubscriber } from "./runtime-event-subscriber.js";
import { DEFAULT_CLI_CLEANUP_TIMEOUT_MS, registerCliShutdownHandlers, runCliCleanupWithTimeout } from "./shutdown.js";
import { runSkillsCommand } from "./skills-command.js";
import type { CliPermissionMode, CliResumeRequest, ModeCapableApp, RunDependencies } from "./cli-types.js";
const IMAGE_EXTENSIONS = new Set([".gif", ".jpeg", ".jpg", ".png", ".webp"]);
const VIDEO_EXTENSIONS = new Set([".mp4", ".m4v", ".mov", ".webm", ".mkv", ".avi"]);
const EMPTY_PROMPT_ERROR = "--prompt requires non-empty text.";
const MEMORY_BENCH_DISABLED_ERROR = "--memory-bench requires Project Memory to be enabled (features.memory=true and memory.use=true).";
export const runPrompt = async (ctx: RunContext, prompt: string, attachmentPaths: string[], options: GlobalOptions, deps: RunDependencies, version: string, mode?: CliPermissionMode, resumeRequest: CliResumeRequest = { continueSession: false }, toolDisallowlist?: readonly string[], forceMcs = false, presentationSurface: PresentationSurface = "terminal"): Promise<number> => {
    if (prompt.trim().length === 0) {
        ctx.stderr.write(`${EMPTY_PROMPT_ERROR}\n`);
        return 1;
    }
    const slashCommand = parseSlashCommand(prompt);
    if (slashCommand?.type === "known" && slashCommand.name === "help") {
        ctx.stdout.write(`${formatSlashCommandHelp(slashCommand.args, await listCustomCommandsForPrompt(deps))}\n`);
        return 0;
    }
    if (slashCommand?.type === "known" && slashCommand.name === "skill" && !slashCommand.skillName) {
        return await runSkillsCommand(ctx, options, deps, []);
    }
    if (slashCommand?.type === "known" && slashCommand.name === "login") {
        if (slashCommand.args.length > 0) {
            ctx.stderr.write("Usage: /login\n");
            return 1;
        }
        return await runLoginCommand(ctx, options, deps, false);
    }
    if (slashCommand?.type === "known" && slashCommand.name === "logout") {
        if (slashCommand.args.length > 0) {
            ctx.stderr.write("Usage: /logout\n");
            return 1;
        }
        return await runLogoutCommand(ctx, options, deps);
    }
    const runtimePrompt = slashCommand?.type === "known" && slashCommand.name === "skill"
        ? buildManualSkillPrompt(slashCommand.skillName, slashCommand.task)
        : prompt;
    let traceId: string | undefined;
    let app: Awaited<ReturnType<Awaited<ReturnType<typeof loadBootstrapModule>>["createLCodeApp"]>> | undefined;
    let closePromise: Promise<void> | undefined;
    let browserRuntime: ReturnType<typeof createCliHeadlessBrowserRuntime>;
    let shutdownTelemetry: (() => Promise<void>) | undefined;
    let detachEvents: (() => void) | undefined;
    const stopObservingEvents = () => {
        detachEvents?.();
        detachEvents = undefined;
    };
    let providerRegistryRuntime: Awaited<ReturnType<NonNullable<RunDependencies["startProcessProviderRegistryRuntime"]>>>;
    const abortController = new AbortController();
    const cleanupTimeoutMs = Math.max(1, Math.trunc(deps.shutdownCleanupTimeoutMs ?? DEFAULT_CLI_CLEANUP_TIMEOUT_MS));
    const closeApp = async (): Promise<void> => {
        const targetApp = app;
        closePromise ??= (async () => {
            await runCliCleanupWithTimeout(async () => targetApp?.close?.(), cleanupTimeoutMs);
            await runCliCleanupWithTimeout(async () => browserRuntime?.close(), cleanupTimeoutMs);
            await runCliCleanupWithTimeout(async () => shutdownTelemetry?.(), cleanupTimeoutMs);
            providerRegistryRuntime?.dispose();
        })();
        await closePromise;
    };
    const unregisterShutdownHandlers = registerCliShutdownHandlers({
        abort: (signal) => abortController.abort(new Error(`CLI received ${signal}`)),
        cleanup: closeApp,
        cleanupTimeoutMs: deps.shutdownCleanupTimeoutMs,
        exitProcess: deps.exitProcess,
        process: deps.shutdownProcess,
    });
    try {
        const env = deps.env ?? process.env;
        const workingDirectory = (deps.cwd ?? process.cwd)();
        const dotenvResult = (deps.loadDotenv ?? loadCliDotenv)({ cwd: workingDirectory, env, });
        if (dotenvResult.error) {
            throw new Error(`Failed to load environment file: ${dotenvResult.path}`, { cause: dotenvResult.error, });
        }
        const sessionId = await resolveResumeSession(resumeRequest, workingDirectory, env, deps);
        const bootstrapModule = deps.createLCodeApp ? undefined : await loadBootstrapModule();
        const createApp = deps.createLCodeApp ?? bootstrapModule?.createLCodeApp;
        if (!createApp)
            throw new Error("LCode app factory is unavailable.");
        const streamsEvents = wantsEventStream(options);
        let mapSessionEvent: NonNullable<RunDependencies["mapSessionEvent"]> | undefined;
        if (streamsEvents) {
            mapSessionEvent = deps.mapSessionEvent ?? bootstrapModule?.mapSessionEvent;
            if (!mapSessionEvent) {
                throw new Error("Event streaming is unavailable: the bootstrap module did not load.");
            }
        }
        const observer = createHeadlessSessionObserver({ ...(mapSessionEvent ? { mapSessionEvent } : {}), options, stderr: ctx.stderr, stdout: ctx.stdout, });
        const prepareTelemetry = deps.prepareLCodeTelemetryEnv ?? bootstrapModule?.prepareLCodeTelemetryEnv;
        if (prepareTelemetry) {
            shutdownTelemetry = deps.shutdownLCodeTelemetry ?? bootstrapModule?.shutdownLCodeTelemetry;
        }
        const appEnv = prepareTelemetry
            ? await prepareTelemetry(env, { cliVersion: version, productVersion: env.LCODE_APP_VERSION, })
            : env;
        const startProviderRegistryRuntime = deps.startProcessProviderRegistryRuntime ??
            bootstrapModule?.startProcessProviderRegistryRuntime;
        if (!startProviderRegistryRuntime) {
            throw new Error("Provider Registry runtime is unavailable.");
        }
        providerRegistryRuntime = await startProviderRegistryRuntime(appEnv, deps.skipUserConfig
            ? {}
            : {
                standalone: {
                    ...createCliProviderRefreshReporter(ctx.stderr),
                    ...(deps.userConfigPath ? { legacyCliUserConfigFilePath: deps.userConfigPath } : {}),
                },
            });
        browserRuntime = createCliHeadlessBrowserRuntime(options, deps);
        app = await createApp({
            browserControlPort: browserRuntime?.browserControlPort,
            env: appEnv,
            permissionBroker: createHeadlessPermissionBroker(),
            providerRegistry: providerRegistryRuntime.runtime.registryService,
            configuredDefaultModelSelection: providerRegistryRuntime.configuredDefaultModelSelection,
            ...(providerRegistryRuntime.providerRuntimeHeadersPort
                ? { providerRuntimeHeadersPort: providerRegistryRuntime.providerRuntimeHeadersPort, }
                : {}),
            resume: sessionId !== undefined,
            runtimeConfig: {
                ...(mode ? { mode } : {}),
                ...(toolDisallowlist ? { toolDisallowlist } : {}),
                ...(forceMcs ? { midConversationSystem: { mode: "force" as const } } : {}),
                memory: { extractionEnabled: options.memoryBench === true },
                modelStreaming: "on",
                presentationSurface,
                workingDirectory,
            },
            sessionId,
            uiDetectedLocale: options.detectedLocale,
            uiLocale: options.locale,
            version,
        });
        if (abortController.signal.aborted) {
            const lateApp = app;
            app = undefined;
            await runCliCleanupWithTimeout(async () => lateApp.close?.(), cleanupTimeoutMs);
            throw abortController.signal.reason;
        }
        traceId = app.traceId;
        if (options.memoryBench && !app.runtime.isProjectMemoryEnabled()) {
            throw new Error(MEMORY_BENCH_DISABLED_ERROR);
        }
        if (slashCommand && (await routesToPromptCommandCenter(slashCommand, deps))) {
            return await runPromptCommandCenterCommand(ctx, options, app as ModeCapableApp, prompt, mode, traceId, abortController.signal, deps);
        }
        const subscribeEvents = readRuntimeEventSubscriber(app.runtime);
        detachEvents = subscribeEvents?.({ onSessionEvent: observer.observe });
        const runtimeFacts = readHeadlessRuntimeFacts(app.runtime);
        const result = await app.submitPrompt(attachmentPaths.length > 0
            ? {
                text: runtimePrompt,
                attachments: attachmentPaths.map((path) => ({ type: inferAttachmentTypeFromPath(path), path, })),
            }
            : runtimePrompt, { abortSignal: abortController.signal, ...(detachEvents ? {} : { onEvent: observer.observe }), });
        observer.beginWaitPhase(result.turnId ? String(result.turnId) : undefined);
        traceId = result.traceId ?? traceId;
        if (observer.hasWorkflowActivity() && runtimeFacts) {
            await waitForHeadlessWorkflowSettle({ runtime: runtimeFacts, signal: abortController.signal, });
        }
        if (options.memoryBench) {
            await app.runtime.drainMemoryExtractions(null);
            abortController.signal.throwIfAborted();
        }
        stopObservingEvents();
        const turnResponses = [result.response, ...observer.waitPhaseTurnResponses()].filter((text) => text.trim().length > 0);
        const response = turnResponses.at(-1) ?? result.response;
        const multiTurn = turnResponses.length > 1;
        const hookTrustDiagnostic = await resolveHeadlessWorkspaceHookTrustDiagnostic({ bootstrapModule, deps, events: result.events, workingDirectory, });
        return writePromptResult({
            ctx,
            options,
            app,
            streamsEvents,
            multiTurn,
            traceId,
            result,
            response,
            turnResponses,
            hookTrustDiagnostic,
        });
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        ctx.stderr.write(`Error: ${message}${traceId ? ` (traceId: ${traceId})` : ""}\n`);
        if (options.verbose) {
            if (error instanceof Error && error.cause) {
                ctx.stderr.write(`Cause: ${error.cause}\n`);
            }
            if (error instanceof Error && error.stack) {
                ctx.stderr.write(`${error.stack}\n`);
            }
        }
        return 1;
    }
    finally {
        stopObservingEvents();
        unregisterShutdownHandlers();
        await closeApp();
    }
};
function inferAttachmentTypeFromPath(path: string): "file" | "image" | "video" | "pdf" {
    const extension = extname(path).toLowerCase();
    if (IMAGE_EXTENSIONS.has(extension))
        return "image";
    if (VIDEO_EXTENSIONS.has(extension))
        return "video";
    if (extension === ".pdf")
        return "pdf";
    return "file";
}
