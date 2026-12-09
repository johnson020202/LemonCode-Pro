export interface E2ETestBridgeEnvironment { VITE_LCODE_E2E_STORE_BRIDGE?: string; LCODE_E2E_RUN_ID?: string; }
export function shouldEnableE2ETestBridge(env: E2ETestBridgeEnvironment): boolean {
  return env.VITE_LCODE_E2E_STORE_BRIDGE === "1" && Boolean(env.LCODE_E2E_RUN_ID?.trim());
}
