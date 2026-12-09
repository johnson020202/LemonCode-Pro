import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { LCODE_PLUGIN_HOST_COMMAND } from "@lcode/contracts/plugins";
import { getCapturedLCodeCuaBrokerCredentials, LCODE_CUA_BROKER_SOCKET_ENV_KEY, LCODE_CUA_NODE_REPL_HOST_ENV_KEY, LCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY } from "@lcode/shared/runtime-env";
import { LCODE_CUA_OFFICIAL_PLUGIN_ID, LCODE_PLUGIN_ID_ENV_KEY } from "@lcode/shared/mcp";
import type { RunContext } from "@lcode/shared-types";
const HOST_USAGE = `${LCODE_PLUGIN_HOST_COMMAND} <server-path> [-- <server-arg>...]`;
const LCODE_CUA_PERMISSION_BROKER_REFRESH_MARKER_ENV_KEY =
  "LCODE_CUA_PERMISSION_BROKER_REFRESH_MARKER";
type HostedPluginModule = { main?: unknown; };
export function isPluginHostInvocation(argv: readonly string[]): boolean {
  return argv[0] === LCODE_PLUGIN_HOST_COMMAND;
}
export async function runPluginHostCommand(ctx: RunContext, argv: string[]): Promise<number> {
  if (argv.length < 1) {
    ctx.stderr.write(`Usage: ${HOST_USAGE}\n`);
    return 1;
  }
  const [rawServerPath, ...serverArgs] = argv;
  try {
    if (rawServerPath === undefined) {
      throw new Error("Plugin server path is required.");
    }
    const serverPath = resolve(rawServerPath);
    if (!existsSync(serverPath)) {
      throw new Error("Plugin server file does not exist.");
    }
    const capturedBrokerCredentials = getCapturedLCodeCuaBrokerCredentials();
    assertCapturedBrokerLaunchIsAuthorized(capturedBrokerCredentials);
    const module = (await import(pathToFileURL(serverPath).href)) as HostedPluginModule;
    if (typeof module.main !== "function") {
      throw new Error("Plugin server does not export main().");
    }
    const originalArgv = process.argv;
    const restoredCredentialEntries = [
      [LCODE_CUA_BROKER_SOCKET_ENV_KEY, capturedBrokerCredentials.socket],
      [LCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY, capturedBrokerCredentials.pluginAuthority],
      [LCODE_CUA_PERMISSION_BROKER_REFRESH_MARKER_ENV_KEY, capturedBrokerCredentials.refreshMarker],
    ] as const;
    const originalCredentialEntries = restoredCredentialEntries.map(([key]) => [ key, process.env[key], ]) as ReadonlyArray<readonly [string, string | undefined]>;
    process.argv = [process.execPath, serverPath, ...serverArgs];
    if (capturedBrokerCredentials.socket && process.env[LCODE_CUA_NODE_REPL_HOST_ENV_KEY] === "1") {
      for (const [key, value] of restoredCredentialEntries) {
        if (value !== undefined) process.env[key] = value;
      }
    }
    try {
      await module.main();
    } finally {
      process.argv = originalArgv;
      for (const [key, value] of originalCredentialEntries) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    ctx.stderr.write(`Plugin host failed: ${message}\n`);
    return 1;
  }
}
type CapturedBrokerCredentials = ReturnType<typeof getCapturedLCodeCuaBrokerCredentials>;
function assertCapturedBrokerLaunchIsAuthorized(credentials: CapturedBrokerCredentials): void {
  const hasCapturedCredentials = Boolean(credentials.socket || credentials.pluginAuthority);
  if (!hasCapturedCredentials) return;
  const pluginId = process.env[LCODE_PLUGIN_ID_ENV_KEY]?.trim().toLowerCase();
  if (
    credentials.socket === undefined ||
    credentials.pluginAuthority === undefined ||
    pluginId !== LCODE_CUA_OFFICIAL_PLUGIN_ID ||
    process.env[LCODE_CUA_NODE_REPL_HOST_ENV_KEY] !== "1"
  ) {
    throw new Error(
      "Captured LCode CUA broker credentials may only launch the trusted shared node_repl host",
    );
  }
}
