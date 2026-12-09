import { lcodeWorkspaceUpdateModelIoPreferencesParamsSchema } from "@lcode/shared";
import { parseParams, type LCodeProtocolAgentServerContext } from "./server-types.js";
export async function updateModelIoPreferences(context: LCodeProtocolAgentServerContext, rawParams: unknown) {
    const params = parseParams(lcodeWorkspaceUpdateModelIoPreferencesParamsSchema, rawParams);
    const enabled = params.preferences.fullRetentionEnabled;
    context.appRuntimePreferences.modelIoFullRetentionEnabled = enabled;
    let updatedSessionCount = 0;
    for (const record of context.sessions.values()) {
        if (!record.app.setModelIoFullRetentionEnabled)
            continue;
        record.app.setModelIoFullRetentionEnabled(enabled);
        updatedSessionCount += 1;
    }
    return { workspace: params.workspace, fullRetentionEnabled: enabled, updatedSessionCount, };
}
