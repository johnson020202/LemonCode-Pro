import type { V4CommandCoreHost } from "../lcode-protocol-v4/commands/types.js";
import { resolveWorkspaceRefFromId } from "./mapper.js";
import { hasSessionModelProvider } from "./workspace-model-runtime.js";
import { afterStateMutation, createSessionRecordForV4, createWorktreeRepairRecord, ensureSessionModelAvailableForNextTurn } from "./server-operations.js";
import { createWorktreeRepairRunner } from "./worktree-repair.js";
import type { LCodeProtocolAgentServerContext, LCodeProtocolSessionRecord } from "./server-types.js";
export function createV4SessionHost(context: LCodeProtocolAgentServerContext, autoDrainV4QueueIfReady: (record: LCodeProtocolSessionRecord) => Promise<void>): Pick<V4CommandCoreHost, "ensureModelReady" | "ensureProviderAvailable" | "afterLegacyStateMutation" | "closeSession" | "createSessionRecord" | "resolveWorktreeConflicts"> {
    return {
        resolveWorktreeConflicts: createWorktreeRepairRunner(context, (parent, repair, sessionId) => createWorktreeRepairRecord(context, parent, repair, sessionId)),
        ensureModelReady: (record) => ensureSessionModelAvailableForNextTurn(context, record as LCodeProtocolSessionRecord),
        ensureProviderAvailable: async (sessionId, providerId) => {
            const record = context.sessions.get(sessionId);
            if (!record)
                return { available: false, reason: "session_not_found" };
            if (!hasSessionModelProvider(context, record, providerId)) {
                return { available: false, reason: "provider_not_in_registry" };
            }
            return { available: true };
        },
        afterLegacyStateMutation: async (record, reason) => {
            await afterStateMutation(context, record as LCodeProtocolSessionRecord, reason);
            await autoDrainV4QueueIfReady(record as LCodeProtocolSessionRecord);
        },
        closeSession: async (sessionId) => {
            const record = context.sessions.get(sessionId);
            if (!record) {
                return;
            }
            record.unsubscribe?.();
            await record.app.close?.();
            context.v4Gateway?.disposeSession(sessionId);
            context.sessions.delete(sessionId);
        },
        createSessionRecord: async ({ workspaceId, execution, executionRequestId, mcpServers, offPeakToolEnabled, dynamicWorkflowEnabled, }) => {
            const created = await createSessionRecordForV4(context, {
                workspace: resolveWorkspaceRefFromId(workspaceId),
                execution,
                executionRequestId,
                persistence: "deferred",
                mcpServers,
                ...(offPeakToolEnabled === true ? { offPeakToolEnabled: true } : {}),
                ...(dynamicWorkflowEnabled === true ? { dynamicWorkflowEnabled: true } : {}),
            });
            return { sessionId: created.sessionId };
        },
    };
}
