import { lcodeOfficialMcpAuthHeadersResponseSchema, lcodeProtocolMethods, type LCodeWorkspaceRef } from "@lcode/shared";
import type { OfficialMcpAuthHeadersPort } from "@lcode/contracts";
import type { LCodeProtocolAgentServerContext } from "./server-types.js";
let requestSequence = 0;
export type OfficialMcpAuthRequestContext = Pick<LCodeProtocolAgentServerContext, "requestClient">;
export function createOfficialMcpAuthHeadersPort(input: {
    resolveContext: () => OfficialMcpAuthRequestContext | undefined;
    resolveWorkspace: (input: { workspaceIdentity?: string; workspacePath?: string; }) => LCodeWorkspaceRef | undefined;
}): OfficialMcpAuthHeadersPort {
    return {
        async resolveHeaders(request) {
            const context = input.resolveContext();
            const workspace = input.resolveWorkspace({
                ...(request.workspaceIdentity ? { workspaceIdentity: request.workspaceIdentity } : {}),
                ...(request.workspacePath ? { workspacePath: request.workspacePath } : {}),
            });
            if (!context || !workspace) {
                return { ok: false, reason: "official_auth_unavailable" };
            }
            requestSequence += 1;
            try {
                return await context.requestClient(lcodeProtocolMethods.interactionRequestOfficialMcpAuthHeaders, {
                    mcpKey: request.mcpKey,
                    pluginId: request.pluginId,
                    requestId: `official-mcp-auth:${requestSequence}`,
                    targetOrigin: request.targetOrigin,
                    workspace,
                }, lcodeOfficialMcpAuthHeadersResponseSchema, request.signal ? { signal: request.signal } : {});
            }
            catch {
                return { ok: false, reason: "official_auth_unavailable" };
            }
        },
    };
}
