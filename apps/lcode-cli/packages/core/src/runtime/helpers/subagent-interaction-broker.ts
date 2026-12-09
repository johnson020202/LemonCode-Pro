import type { PermissionBrokerPort, PermissionBrokerRequest, PermissionBrokerRequestOptions, PermissionBrokerResult } from "../deps.js";
import { buildSubagentInteractionOrigin, type SubagentInteractionOriginContext } from "../../subagent/interaction-origin.js";
interface SubagentInteractionBrokerContext extends SubagentInteractionOriginContext {
    parentToolCallId?: PermissionBrokerRequest["toolCallId"] | string;
}
export function createSubagentInteractionBroker(parentBroker: PermissionBrokerPort, context: SubagentInteractionBrokerContext): PermissionBrokerPort {
    return {
        requestPermission(request: PermissionBrokerRequest, options?: PermissionBrokerRequestOptions): Promise<PermissionBrokerResult> {
            return parentBroker.requestPermission({
                ...request,
                sessionId: context.parentSessionId,
                origin: request.origin ?? buildSubagentInteractionOrigin(context, request.turnId),
            }, options);
        },
    };
}
