export const LCODE_AGENT_MCP_STATUS_MODE_UNSUPPORTED_ERROR_CODE =
  "LCODE_AGENT_MCP_STATUS_MODE_UNSUPPORTED";
export class LCodeAgentMcpStatusModeUnsupportedError extends Error {
  readonly code = LCODE_AGENT_MCP_STATUS_MODE_UNSUPPORTED_ERROR_CODE;
  constructor() {
    super("The connected LCode Agent does not support MCP status-only refresh");
    this.name = "LCodeAgentMcpStatusModeUnsupportedError";
  }
}
export function isLCodeAgentMcpStatusModeUnsupportedError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  return (error as { code?: unknown }).code === LCODE_AGENT_MCP_STATUS_MODE_UNSUPPORTED_ERROR_CODE;
}
