import { type Logger } from "@lcode/contracts";
import { isClosableSessionStore } from "./session-store.js";
import type { CreateSessionFacadeDeps } from "./session-facade-types.js";
const DEFAULT_SESSION_RESOURCE_CLOSE_TIMEOUT_MS = 6000;
interface SessionResourceCloseInput {
    beginShutdown: () => void;
    closeBrowserSession: () => Promise<void>;
    closeExecution?: () => Promise<void> | void;
    closeMcp?: () => Promise<void> | void;
    closeNodeReplBrowserBroker?: () => Promise<void> | void;
    closeSessionStore?: () => void;
    drainSessionStoreDependentCloseWork: () => Promise<void>;
    logger: Logger;
    timeoutMs?: number;
}
type SessionCloseDeps = Pick<CreateSessionFacadeDeps, "runtime" | "closeDynamicWorkflowRuns" | "ownsSessionStore" | "sessionStore" | "ownsExecutionPort" | "executionPort" | "ownsMcpPort" | "mcpPort" | "closeNodeReplBrowserBroker" | "logger" | "sessionResourceCloseTimeoutMs">;
export async function closeSessionFacadeResources(deps: SessionCloseDeps): Promise<void> {
    deps.runtime.beginShutdown();
    const memoryDrain = deps.runtime.drainMemoryExtractions(60000);
    deps.runtime.retainSessionStoreDependentCloseWork(memoryDrain);
    const workflowClose = (async () => {
        if (deps.closeDynamicWorkflowRuns === undefined)
            return;
        try {
            await deps.closeDynamicWorkflowRuns();
        }
        catch (error: unknown) {
            deps.logger.warn?.("Closing dynamic workflow runs failed; continuing to close resources", {
                errorMessage: error instanceof Error ? error.message : String(error),
                event: "dynamic_workflow.service.close_failed",
                module: "bootstrap.app",
            });
        }
    })();
    deps.runtime.retainSessionStoreDependentCloseWork(workflowClose);
    const closableSessionStore = deps.ownsSessionStore && isClosableSessionStore(deps.sessionStore)
        ? deps.sessionStore
        : undefined;
    await closeSessionResources({
        beginShutdown: () => deps.runtime.beginShutdown(),
        closeBrowserSession: () => deps.runtime.closeBrowserSession(),
        closeExecution: deps.ownsExecutionPort && deps.executionPort.close
            ? () => deps.executionPort.close?.()
            : undefined,
        closeMcp: deps.ownsMcpPort && deps.mcpPort ? () => deps.mcpPort?.close() : undefined,
        closeNodeReplBrowserBroker: deps.closeNodeReplBrowserBroker,
        closeSessionStore: closableSessionStore ? () => closableSessionStore.close() : undefined,
        drainSessionStoreDependentCloseWork: () => deps.runtime.drainSessionStoreDependentCloseWork(),
        logger: deps.logger,
        timeoutMs: deps.sessionResourceCloseTimeoutMs,
    });
}
async function closeSessionResources(input: SessionResourceCloseInput): Promise<void> {
    try {
        input.beginShutdown();
    }
    catch (error) {
        input.logger.warn("Failed to begin runtime shutdown", { error: error instanceof Error ? error.message : String(error), event: "session.shutdown_admission.failed", });
    }
    const timeoutMs = Math.max(1, Math.trunc(input.timeoutMs ?? DEFAULT_SESSION_RESOURCE_CLOSE_TIMEOUT_MS));
    let browserCloseFailure: unknown;
    const closeBrowserSession = async (): Promise<void> => {
        try {
            await input.closeBrowserSession();
        }
        catch (error) {
            browserCloseFailure = error;
            throw error;
        }
    };
    const resources: Array<[
        name: string,
        close: (() => Promise<void> | void) | undefined
    ]> = [
        ["browser_session", closeBrowserSession],
        ["execution", input.closeExecution],
        ["mcp", input.closeMcp],
        ["node_repl_browser_broker", input.closeNodeReplBrowserBroker],
    ];
    const resourceCloses = Promise.all(resources.flatMap(([name, close]) => close ? [closeSessionResourceWithinDeadline(name, close, timeoutMs, input.logger)] : []));
    await resourceCloses;
    await input.drainSessionStoreDependentCloseWork();
    if (browserCloseFailure !== undefined)
        throw browserCloseFailure;
    try {
        input.closeSessionStore?.();
    }
    catch (error) {
        input.logger.warn("Failed to close session store", {
            error: error instanceof Error ? error.message : String(error),
            event: "session.resource_close.failed",
            resource: "session_store",
        });
    }
}
async function closeSessionResourceWithinDeadline(name: string, close: () => Promise<void> | void, timeoutMs: number, logger: Logger): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const closePromise = Promise.resolve().then(close);
    const outcome = await Promise.race([
        closePromise.then(() => ({ type: "completed" as const }), (error: unknown) => ({ type: "failed" as const, error })),
        new Promise<{ type: "timed_out"; }>((resolve) => {
            timer = setTimeout(() => resolve({ type: "timed_out" }), timeoutMs);
        }),
    ]);
    if (timer)
        clearTimeout(timer);
    if (outcome.type === "completed")
        return;
    if (outcome.type === "timed_out") {
        logger.warn("Session resource close timed out", { event: "session.resource_close.timed_out", resource: name, timeoutMs, });
        return;
    }
    logger.warn("Session resource close failed", {
        error: outcome.error instanceof Error ? outcome.error.message : String(outcome.error),
        event: "session.resource_close.failed",
        resource: name,
    });
}
