import { lcodeProviderUpdateAccountConfigParamsSchema, type LCodeProviderUpdateAccountConfigResult } from "@lcode/shared";
import { parseProcessAccountProviderConfigSnapshot } from "../app/process-provider-registry-runtime.js";
import { parseParams, ProtocolRequestError, type LCodeProtocolAgentServerContext } from "./server-types.js";
export async function updateAccountProviderConfig(context: LCodeProtocolAgentServerContext, params: unknown): Promise<LCodeProviderUpdateAccountConfigResult> {
    const envelope = parseParams(lcodeProviderUpdateAccountConfigParamsSchema, params);
    const snapshot = parseProcessAccountProviderConfigSnapshot(envelope);
    if (!context.deps.syncAccountProviderConfig) {
        throw new ProtocolRequestError(-32018, "Account Provider Config runtime is not configured");
    }
    const changed = await context.deps.syncAccountProviderConfig(snapshot);
    return {
        receivedRevision: snapshot.revision,
        providerCount: snapshot.providers.keys().length,
        status: changed ? "received" : "unchanged",
    };
}
