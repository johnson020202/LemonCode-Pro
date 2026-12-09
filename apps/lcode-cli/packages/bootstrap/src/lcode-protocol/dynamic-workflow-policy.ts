import { lcodeWorkspaceUpdateDynamicWorkflowPolicyParamsSchema } from "@lcode/shared";
import { parseParams, type LCodeProtocolAgentServerContext } from "./server-types.js";
export async function updateDynamicWorkflowPolicy(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeWorkspaceUpdateDynamicWorkflowPolicyParamsSchema, rawParams);
    context.appRuntimePreferences.dynamicWorkflowEnabled = params.enabled;
    return { workspace: params.workspace, enabled: params.enabled };
}
