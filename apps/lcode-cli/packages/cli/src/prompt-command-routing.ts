import { formatJson } from "@lcode/core";
import type { RunContext, GlobalOptions } from "@lcode/shared-types";
import { loadBootstrapModule } from "./bootstrap-loader.js";
import { createCommandCenter, type CommandCenterApp, type SlashCommand } from "./command-center.js";
import type { CliPermissionMode, ModeCapableApp, RunDependencies } from "./cli-types.js";
import { wantsJsonSummary } from "./prompt-output.js";
const TARGET_SELECTION_UNAVAILABLE_ERROR = "Headless goal commands cannot open an interactive replacement picker. Re-run with --target-replace or use /goal replace <objective>.";
const customCommandNotFoundPattern = /not found/i;
export async function routesToPromptCommandCenter(slashCommand: SlashCommand, deps: RunDependencies): Promise<boolean> {
    if (slashCommand.type === "known") {
        return slashCommand.name === "expert" || slashCommand.name === "goal";
    }
    return !(await isResolvableCustomCommand(deps, slashCommand.rawName));
}
async function isResolvableCustomCommand(deps: RunDependencies, name: string): Promise<boolean> {
    if (await isReservedSlashCommandName(deps, name))
        return false;
    try {
        await loadCustomCommandForPrompt(deps, name);
        return true;
    }
    catch (error) {
        if (error instanceof Error && customCommandNotFoundPattern.test(error.message)) {
            return false;
        }
        throw error;
    }
}
async function isReservedSlashCommandName(deps: RunDependencies, name: string): Promise<boolean> {
    if (deps.isReservedSlashCommandName)
        return deps.isReservedSlashCommandName(name);
    const bootstrap = await loadBootstrapModule();
    return bootstrap.isReservedLCodeSlashCommandName(name);
}
export async function runPromptCommandCenterCommand(ctx: RunContext, options: GlobalOptions, app: ModeCapableApp, prompt: string, mode: CliPermissionMode | undefined, traceId: string | undefined, abortSignal: AbortSignal, deps: RunDependencies): Promise<number> {
    const commandCenter = createCommandCenter({
        getApp: async () => app as unknown as CommandCenterApp,
        getMode: () => app.getMode?.() ?? mode ?? "build",
        listCustomCommands: () => listCustomCommandsForPrompt(deps),
        loadCustomCommand: (name) => loadCustomCommandForPrompt(deps, name),
        recordInputHistory: async (input, kind) => {
            await app.recordInputHistory?.(input, kind);
        },
        resumeApp: async () => app as unknown as CommandCenterApp,
        setLocale: async (locale) => {
            if (!app.setLocale) {
                throw new Error("Locale switching is not available in this client.");
            }
            return await app.setLocale(locale);
        },
        setMode: async (nextMode) => {
            if (app.setMode) {
                const result = await app.setMode(nextMode);
                return result.mode;
            }
            app.runtime.updateConfig({ mode: nextMode });
            return nextMode;
        },
    });
    const result = await commandCenter(prompt, { abortSignal, });
    const nextTraceId = result.traceId ?? traceId;
    if (result.selection) {
        ctx.stderr.write(`Error: ${result.response}\n${TARGET_SELECTION_UNAVAILABLE_ERROR}${nextTraceId ? ` (traceId: ${nextTraceId})` : ""}\n`);
        return 1;
    }
    if (options.memoryBench) {
        await app.runtime.drainMemoryExtractions(null);
        abortSignal.throwIfAborted();
    }
    if (wantsJsonSummary(options)) {
        ctx.stdout.write(formatJson({ sessionId: String(app.sessionId), ...(nextTraceId ? { traceId: nextTraceId } : {}), response: result.response, }));
        return 0;
    }
    ctx.stdout.write(`${result.response}\n`);
    return 0;
}
export async function listCustomCommandsForPrompt(deps: RunDependencies) {
    const env = deps.env ?? process.env;
    const workingDirectory = (deps.cwd ?? process.cwd)();
    if (deps.listCustomCommands) {
        return await deps.listCustomCommands({ env, logger: deps.logger, workingDirectory });
    }
    const bootstrap = await loadBootstrapModule();
    return await bootstrap.listLCodeCustomCommands({ env, logger: deps.logger, workingDirectory });
}
async function loadCustomCommandForPrompt(deps: RunDependencies, name: string) {
    const env = deps.env ?? process.env;
    const workingDirectory = (deps.cwd ?? process.cwd)();
    if (deps.loadCustomCommand) {
        return await deps.loadCustomCommand({ env, logger: deps.logger, name, workingDirectory });
    }
    const bootstrap = await loadBootstrapModule();
    return await bootstrap.loadLCodeCustomCommand({ env, logger: deps.logger, name, workingDirectory, });
}
