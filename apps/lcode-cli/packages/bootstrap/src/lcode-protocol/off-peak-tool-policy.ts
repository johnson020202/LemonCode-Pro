import { lcodeWorkspaceUpdateOffPeakToolPolicyParamsSchema } from "@lcode/shared";
import { parseParams, type LCodeProtocolAgentServerContext } from "./server-types.js";
export async function updateOffPeakToolPolicy(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeWorkspaceUpdateOffPeakToolPolicyParamsSchema, rawParams);
    context.appRuntimePreferences.offPeakToolEnabled = params.enabled;
    return { workspace: params.workspace, enabled: params.enabled };
}
