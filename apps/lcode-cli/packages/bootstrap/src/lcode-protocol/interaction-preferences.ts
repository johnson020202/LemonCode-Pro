import { lcodeWorkspaceUpdateInteractionPreferencesParamsSchema } from "@lcode/shared";
import { parseParams, type LCodeProtocolAgentServerContext } from "./server-types.js";
export async function updateInteractionPreferences(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeWorkspaceUpdateInteractionPreferencesParamsSchema, rawParams);
    const enabled = params.preferences.askUserQuestionAutoResolutionEnabled;
    context.appRuntimePreferences.askUserQuestionAutoResolutionEnabled = enabled;
    const snoozedInteractionCount = await context.v4Interactions.setAskUserQuestionAutoResolutionEnabled(enabled);
    return { workspace: params.workspace, askUserQuestionAutoResolutionEnabled: enabled, snoozedInteractionCount, };
}
