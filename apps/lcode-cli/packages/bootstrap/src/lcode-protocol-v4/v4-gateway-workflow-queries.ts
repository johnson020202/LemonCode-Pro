import type { V4ConversationWorkflowRunArtifactDataResult, V4ConversationWorkflowRunArtifactReadResult, V4ConversationWorkflowRunArtifactsResult, V4ConversationWorkflowRunNodeResultResult, V4ConversationWorkflowRunWorkspaceResult, V4ConversationWorkflowRunEventsResult, V4ConversationWorkflowRunsResult } from "@lcode/shared/lcode-protocol-v4";
import { WORKFLOW_ARTIFACT_LIMITS, v4ConversationWorkflowRunArtifactDataParamsSchema, v4ConversationWorkflowRunArtifactDataResultSchema, v4ConversationWorkflowRunArtifactReadParamsSchema, v4ConversationWorkflowRunArtifactReadResultSchema, v4ConversationWorkflowRunArtifactsParamsSchema, v4ConversationWorkflowRunArtifactsResultSchema, v4ConversationWorkflowRunNodeResultParamsSchema, v4ConversationWorkflowRunNodeResultResultSchema, v4ConversationWorkflowRunWorkspaceParamsSchema, v4ConversationWorkflowRunWorkspaceResultSchema, WORKFLOW_WORKSPACE_LIMITS, v4ConversationWorkflowRunEventsParamsSchema, v4ConversationWorkflowRunEventsResultSchema, v4ConversationWorkflowRunsParamsSchema, v4ConversationWorkflowRunsResultSchema } from "@lcode/shared/lcode-protocol-v4";
import { V4CapabilityUnsupportedError } from "./commands/handlers/interaction-background.js";
import { type V4GatewayState } from "./v4-gateway-state.js";
import { hasLiveConversation } from "./v4-gateway-publishers.js";
import { readWorkflowArtifactPayload } from "./v4-gateway-binary-cache.js";
export async function workflowRunEvents(gateway: Pick<V4GatewayState, "coldResume" | "detachedLiveSessions" | "host">, rawParams: unknown): Promise<V4ConversationWorkflowRunEventsResult> {
    const params = v4ConversationWorkflowRunEventsParamsSchema.parse(rawParams);
    if (!gateway.host.listDynamicWorkflowRunEvents) {
        throw new V4CapabilityUnsupportedError("listDynamicWorkflowRunEvents", params.sessionId);
    }
    await ensureHostRecordForJournalRead(gateway, params.sessionId);
    const limit = params.limit;
    const events = await gateway.host.listDynamicWorkflowRunEvents(params.sessionId, {
        runId: params.runId,
        ...(params.afterSequence === undefined ? {} : { afterSequence: params.afterSequence }),
        ...(limit === undefined ? {} : { limit: limit + 1 }),
    });
    const hasMore = limit !== undefined && events.length > limit;
    return v4ConversationWorkflowRunEventsResultSchema.parse({ events: hasMore ? events.slice(0, limit) : events, hasMore, });
}
export async function workflowRuns(gateway: Pick<V4GatewayState, "coldResume" | "detachedLiveSessions" | "host">, rawParams: unknown): Promise<V4ConversationWorkflowRunsResult> {
    const params = v4ConversationWorkflowRunsParamsSchema.parse(rawParams);
    if (!gateway.host.listDynamicWorkflowRuns) {
        throw new V4CapabilityUnsupportedError("listDynamicWorkflowRuns", params.sessionId);
    }
    await ensureHostRecordForJournalRead(gateway, params.sessionId);
    const runs = await gateway.host.listDynamicWorkflowRuns(params.sessionId, params.limit === undefined ? {} : { limit: params.limit });
    return v4ConversationWorkflowRunsResultSchema.parse({ runs });
}
export async function workflowRunArtifacts(gateway: Pick<V4GatewayState, "coldResume" | "detachedLiveSessions" | "host">, rawParams: unknown): Promise<V4ConversationWorkflowRunArtifactsResult> {
    const params = v4ConversationWorkflowRunArtifactsParamsSchema.parse(rawParams);
    if (!gateway.host.listDynamicWorkflowRunArtifacts) {
        throw new V4CapabilityUnsupportedError("listDynamicWorkflowRunArtifacts", params.sessionId);
    }
    await ensureHostRecordForJournalRead(gateway, params.sessionId);
    const artifacts = await gateway.host.listDynamicWorkflowRunArtifacts(params.sessionId, { runId: params.runId, });
    return v4ConversationWorkflowRunArtifactsResultSchema.parse({ artifacts: artifacts ?? [] });
}
export async function workflowRunArtifactData(gateway: Pick<V4GatewayState, "coldResume" | "detachedLiveSessions" | "host">, rawParams: unknown): Promise<V4ConversationWorkflowRunArtifactDataResult> {
    const params = v4ConversationWorkflowRunArtifactDataParamsSchema.parse(rawParams);
    if (!gateway.host.listDynamicWorkflowRunArtifactItems) {
        throw new V4CapabilityUnsupportedError("listDynamicWorkflowRunArtifactItems", params.sessionId);
    }
    await ensureHostRecordForJournalRead(gateway, params.sessionId);
    const limit = Math.max(1, Math.min(params.limit ?? WORKFLOW_ARTIFACT_LIMITS.defaultItemsPerPage, WORKFLOW_ARTIFACT_LIMITS.maxItemsPerPage));
    const items = await gateway.host.listDynamicWorkflowRunArtifactItems(params.sessionId, {
        runId: params.runId,
        artifactId: params.artifactId,
        ...(params.afterSequence === undefined ? {} : { afterSequence: params.afterSequence }),
        limit: limit + 1,
    });
    const hasMore = items.length > limit;
    return v4ConversationWorkflowRunArtifactDataResultSchema.parse({ items: hasMore ? items.slice(0, limit) : items, hasMore, });
}
export async function workflowRunArtifactRead(gateway: Pick<V4GatewayState, "binaryReadCache" | "binaryReadCacheBytes" | "coldResume" | "detachedLiveSessions" | "host" | "now">, rawParams: unknown): Promise<V4ConversationWorkflowRunArtifactReadResult> {
    const params = v4ConversationWorkflowRunArtifactReadParamsSchema.parse(rawParams);
    if (!gateway.host.readDynamicWorkflowRunArtifact) {
        throw new V4CapabilityUnsupportedError("readDynamicWorkflowRunArtifact", params.sessionId);
    }
    await ensureHostRecordForJournalRead(gateway, params.sessionId);
    const artifact = await readWorkflowArtifactPayload(gateway, params);
    const totalBytes = artifact.bytes.byteLength;
    const start = Math.min(params.offset, totalBytes);
    const end = Math.min(start + params.limit, totalBytes);
    const chunk = artifact.bytes.subarray(start, end);
    return v4ConversationWorkflowRunArtifactReadResultSchema.parse({
        dataBase64: Buffer.from(chunk).toString("base64"),
        mediaType: artifact.mediaType,
        totalBytes,
        nextOffset: end < totalBytes ? end : null,
    });
}
export async function workflowRunWorkspace(gateway: Pick<V4GatewayState, "coldResume" | "detachedLiveSessions" | "host">, rawParams: unknown): Promise<V4ConversationWorkflowRunWorkspaceResult> {
    const params = v4ConversationWorkflowRunWorkspaceParamsSchema.parse(rawParams);
    if (!gateway.host.listDynamicWorkflowRunWorkspaceNodes) {
        throw new V4CapabilityUnsupportedError("listDynamicWorkflowRunWorkspaceNodes", params.sessionId);
    }
    await ensureHostRecordForJournalRead(gateway, params.sessionId);
    const nodes = (await gateway.host.listDynamicWorkflowRunWorkspaceNodes(params.sessionId, { runId: params.runId, })) ?? [];
    const truncated = nodes.length > WORKFLOW_WORKSPACE_LIMITS.maxNodes;
    return v4ConversationWorkflowRunWorkspaceResultSchema.parse({ nodes: truncated ? nodes.slice(0, WORKFLOW_WORKSPACE_LIMITS.maxNodes) : nodes, ...(truncated ? { truncated: true } : {}), });
}
export async function workflowRunNodeResult(gateway: Pick<V4GatewayState, "coldResume" | "detachedLiveSessions" | "host">, rawParams: unknown): Promise<V4ConversationWorkflowRunNodeResultResult> {
    const params = v4ConversationWorkflowRunNodeResultParamsSchema.parse(rawParams);
    if (!gateway.host.readDynamicWorkflowRunNodeResult) {
        throw new V4CapabilityUnsupportedError("readDynamicWorkflowRunNodeResult", params.sessionId);
    }
    await ensureHostRecordForJournalRead(gateway, params.sessionId);
    const maxBytes = Math.max(1, Math.min(params.maxBytes ?? WORKFLOW_WORKSPACE_LIMITS.resultMaxBytes, WORKFLOW_WORKSPACE_LIMITS.resultMaxBytes));
    const result = await gateway.host.readDynamicWorkflowRunNodeResult(params.sessionId, { runId: params.runId, siteId: params.siteId, ordinal: params.ordinal, maxBytes, });
    if (result === undefined) {
        throw new Error(`fault.workflowRunNodeResult.notFound: ${params.runId}/${params.siteId}@${params.ordinal}`);
    }
    return v4ConversationWorkflowRunNodeResultResultSchema.parse(result);
}
export async function ensureHostRecordForJournalRead(gateway: Pick<V4GatewayState, "coldResume" | "detachedLiveSessions" | "host">, sessionId: string): Promise<void> {
    if (hasLiveConversation(gateway, sessionId))
        return;
    await gateway.coldResume.ensureResumed(sessionId);
}
