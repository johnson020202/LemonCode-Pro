import { resolveEffectiveBashShellSelection } from "@lcode/adapters/exec";
import { AgentRuntime, type ResumeSessionResult } from "@lcode/core";
import { type TraceContext, type ExecutionShellSelection } from "@lcode/contracts";
import type { PrepareUserExecutionBoundary, ResumeOptions } from "./types.js";
import { readSessionModelSelection } from "./session-store.js";
import type { SessionStorePort } from "@lcode/contracts";
import type { AppStartupContext } from "./app-startup-context.js";
export function createAppSessionResume(input: {
    startup: Pick<AppStartupContext, "options" | "sessionId" | "traceContext" | "logger">;
    sessionStore: SessionStorePort;
    getRuntime(): AgentRuntime;
}) {
    const { options, sessionId, traceContext, logger } = input.startup;
    const { sessionStore, getRuntime } = input;
    let resumePrepared = false;
    const resolveDefaultShellSelection = (): ExecutionShellSelection => resolveEffectiveBashShellSelection({ env: options.env ?? process.env, platform: options.platform ?? process.platform, }).selection;
    let initialShellSelectionPromise: Promise<ExecutionShellSelection> | undefined;
    const resolveInitialShellSelection = (): Promise<ExecutionShellSelection> => {
        initialShellSelectionPromise ??= (async () => (await options.resolveInitialBashShellSelection?.()) ?? resolveDefaultShellSelection())();
        return initialShellSelectionPromise;
    };
    const initializeSessionShellEnvironment = async (): Promise<void> => {
        getRuntime().initializeSessionShellEnvironmentIfNeeded(await resolveInitialShellSelection());
    };
    const restorePersistedModelSelection = async (): Promise<ResumeSessionResult["modelSelection"]> => {
        const registry = options.providerRegistry;
        let selection: ResumeSessionResult["modelSelection"];
        try {
            selection = await readSessionModelSelection(sessionStore, sessionId);
        }
        catch (error) {
            logger.warn("Session model selection restore failed", {
                error: error instanceof Error ? error.message : String(error),
                event: "session.model_selection.restore_failed",
                sessionId,
            });
        }
        const validation = selection && registry.validateSelection(selection);
        getRuntime().setSessionModelSelection(validation?.ok ? selection : undefined);
        return selection;
    };
    const resumeFromStore = async (resumeOptions?: ResumeOptions): Promise<ResumeSessionResult> => {
        const runtime = getRuntime();
        const unsubscribe = resumeOptions?.onEvent
            ? runtime.subscribeEvents({ onSessionEvent: resumeOptions.onEvent })
            : undefined;
        try {
            const resumeTraceContext = resumeOptions?.traceContext ?? traceContext;
            const modelSelection = await restorePersistedModelSelection();
            await initializeSessionShellEnvironment();
            const result = await runtime.resumeFromStore({
                ...(resumeOptions?.abortSignal ? { abortSignal: resumeOptions.abortSignal } : {}),
                modeOverride: options.runtimeConfig?.mode,
                persistedMessages: resumeOptions?.persistedMessages,
                traceContext: resumeTraceContext,
            });
            await runtime.activatePausedTargetAfterResume(resumeTraceContext);
            resumePrepared = true;
            return { ...result, modelSelection };
        }
        finally {
            unsubscribe?.();
        }
    };
    const prepareResume = async (submitTraceContext?: TraceContext, abortSignal?: AbortSignal): Promise<void> => {
        if (!options.resume || resumePrepared)
            return;
        await resumeFromStore({ ...(abortSignal ? { abortSignal } : {}), traceContext: submitTraceContext ?? traceContext, });
        resumePrepared = true;
    };
    const prepareUserExecutionBoundary: PrepareUserExecutionBoundary = async (boundaryOptions) => {
        await initializeSessionShellEnvironment();
        await prepareResume(boundaryOptions?.traceContext, boundaryOptions?.abortSignal);
    };
    return { prepareResume, prepareUserExecutionBoundary, resumeFromStore };
}
