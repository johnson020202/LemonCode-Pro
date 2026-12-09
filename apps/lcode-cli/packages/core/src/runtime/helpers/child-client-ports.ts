import type { BrowserControlPort, PermissionBrokerPort, SessionId } from "../deps.js";
import type { ProviderRuntimeHeadersPort } from "../types.js";
import type { SubagentInteractionOriginContext } from "../../subagent/interaction-origin.js";
import { createSubagentInteractionBroker } from "./subagent-interaction-broker.js";
export interface ClientFacingPorts {
    permissionBroker?: PermissionBrokerPort;
    providerRuntimeHeadersPort?: ProviderRuntimeHeadersPort;
    browserControlPort?: BrowserControlPort;
}
export type ChildClientPortsContext = Omit<SubagentInteractionOriginContext, "parentSessionId">;
export function deriveChildClientPorts(parent: ClientFacingPorts, context: ChildClientPortsContext & { parentSessionId: SessionId; }): ClientFacingPorts {
    return {
        ...(parent.browserControlPort?.createChildScope === undefined
            ? {}
            : {
                browserControlPort: parent.browserControlPort.createChildScope({ parentSessionId: context.parentSessionId, sessionId: context.childSessionId, }),
            }),
        ...(parent.permissionBroker === undefined
            ? {}
            : { permissionBroker: createSubagentInteractionBroker(parent.permissionBroker, context) }),
        ...(parent.providerRuntimeHeadersPort === undefined
            ? {}
            : { providerRuntimeHeadersPort: rerouteProviderRuntimeHeadersPort(parent.providerRuntimeHeadersPort, context.parentSessionId), }),
    };
}
function rerouteProviderRuntimeHeadersPort(parentPort: ProviderRuntimeHeadersPort, parentSessionId: SessionId): ProviderRuntimeHeadersPort {
    return {
        shouldRefreshBeforeModelRequest(input) {
            return parentPort.shouldRefreshBeforeModelRequest?.(input) ?? true;
        },
        refreshBeforeModelRequest(input) {
            return parentPort.refreshBeforeModelRequest({ ...input, sessionId: parentSessionId });
        },
    };
}
