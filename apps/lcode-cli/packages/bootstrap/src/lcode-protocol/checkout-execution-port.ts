import type { AgentRuntimeDeps } from "@lcode/core";
import { checkoutAcquireWriterResultSchema, checkoutReleaseWriterResultSchema, lcodeProtocolMethods, type LCodeWorkspaceRef, type WorktreeRepairScope } from "@lcode/shared";
import type { LCodeProtocolAgentServerContext } from "./server-types.js";
import { setTimeout as delay } from "node:timers/promises";
export function createProtocolCheckoutExecutionPort(context: Pick<LCodeProtocolAgentServerContext, "requestClient">, workspace: LCodeWorkspaceRef, repair?: WorktreeRepairScope): NonNullable<AgentRuntimeDeps["checkoutExecutionPort"]> {
    return {
        async acquire({ sessionId, turnId, signal }) {
            signal.throwIfAborted();
            let permitId: string;
            try {
                while (true) {
                    signal.throwIfAborted();
                    const result = await context.requestClient(lcodeProtocolMethods.checkoutAcquireWriter, {
                        requestId: `${sessionId}:${turnId}`,
                        sessionId,
                        workspacePath: workspace.workspacePath,
                        workspaceIdentity: workspace.workspaceIdentity,
                        ...(repair ? { repair } : {}),
                    }, checkoutAcquireWriterResultSchema);
                    if ("permitId" in result) {
                        permitId = result.permitId;
                        break;
                    }
                    await delay(100, undefined, { signal });
                }
            }
            catch (error) {
                if (!workspace.executionBindingId &&
                    !repair &&
                    (error as { code?: unknown; })?.code === -32601) {
                    signal.throwIfAborted();
                    return { release: async () => undefined };
                }
                throw error;
            }
            let released = false;
            const release = async () => {
                if (released)
                    return;
                const result = await context.requestClient(lcodeProtocolMethods.checkoutReleaseWriter, { permitId, sessionId }, checkoutReleaseWriterResultSchema);
                if (!result.released)
                    throw new Error("Checkout owner did not release the execution permit");
                released = true;
            };
            if (signal.aborted) {
                await release();
                signal.throwIfAborted();
            }
            return { release };
        },
    };
}
