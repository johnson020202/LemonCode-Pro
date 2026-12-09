import type { Logger, McpPort } from "@lcode/contracts";
import type { McpConnectionPool, McpTelemetryTracker } from "@lcode/adapters/mcp";
import type { SqliteSessionStore } from "@lcode/adapters/storage";
import { shutdownPreparedModelTelemetry } from "@lcode/telemetry";
import { closeSessionStore } from "../app/session-store.js";
import type { NodeReplBrowserBroker } from "../app/node-repl-browser-broker.js";
import type { LCodeProcessResourceSampler } from "../process-resource-sampler.js";
import type { LCodeProtocolAgentServer } from "./server.js";
const DEFAULT_CLEANUP_BUDGET_MS = 1_200;
const CLEANUP_STEP_BUDGET_MS = 400;
export async function cleanupProtocolRuntime(options: {
  logger: Logger;
  deadlineAt?: number;
  server?: Pick<LCodeProtocolAgentServer, "shutdown" | "disposeProjections">;
  processResourceSampler?: Pick<LCodeProcessResourceSampler, "stop">;
  mcpTelemetryTracker?: Pick<McpTelemetryTracker, "stop">;
  nodeReplBrowserBroker?: Pick<NodeReplBrowserBroker, "close">;
  mcpPort?: Pick<McpPort, "close">;
  mcpConnectionPool?: Pick<McpConnectionPool, "close">;
  sessionStore?: SqliteSessionStore;
  providerRegistryRuntime?: { dispose(): unknown };
}): Promise<void> {
  const deadline = options.deadlineAt ?? Date.now() + DEFAULT_CLEANUP_BUDGET_MS;
  const warnCleanupFailure = (resource: string, error: unknown): void => {
    options.logger.warn(`LCode Protocol ${resource} shutdown failed`, {
      errorType: error instanceof Error ? error.name : typeof error,
      event: `lcode_protocol.${resource}.shutdown.failed`,
      module: "bootstrap.lcode_protocol",
    });
  };
  const step = async (resource: string, cleanup: () => unknown | Promise<unknown>) => {
    let timeout: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        Promise.resolve().then(cleanup),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error("Protocol cleanup timed out")),
            Math.max(0, Math.min(CLEANUP_STEP_BUDGET_MS, deadline - Date.now())),
          );
        }),
      ]);
      return { status: "completed" as const };
    } catch (error) {
      warnCleanupFailure(resource, error);
      return { error, status: "failed" as const };
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  };
  let sessionShutdown: Promise<unknown> | undefined;
  const shutdownSessions = (): Promise<unknown> => {
    sessionShutdown ??= Promise.resolve().then(() => options.server?.shutdown());
    return sessionShutdown;
  };
  await Promise.all([ step("sampler", () => options.processResourceSampler?.stop()), step("mcp_telemetry", () => options.mcpTelemetryTracker?.stop()), ]);
  const sessionStepResult = await step("sessions", shutdownSessions);
  await step("projections", () => options.server?.disposeProjections());
  await Promise.all([
    step("node_repl_browser_broker", () => options.nodeReplBrowserBroker?.close()),
    step("mcp", () => options.mcpPort?.close()),
    step("mcp_pool", () => options.mcpConnectionPool?.close()),
  ]);
  await Promise.all([ step("provider_registry", () => options.providerRegistryRuntime?.dispose()), step("telemetry", () => shutdownPreparedModelTelemetry()), ]);
  try {
    await shutdownSessions();
  } catch (error) {
    if (sessionStepResult.status !== "failed" || sessionStepResult.error !== error) {
      warnCleanupFailure("sessions", error);
    }
  }
  await step("session_store", () => {
    if (options.sessionStore) closeSessionStore(options.sessionStore);
  });
}
