import { createContext, useContext, useEffect, useLayoutEffect, useMemo, type ReactNode } from "react";
import type { CommandAck, CommandEnvelope, V4AttachmentPutParams, V4AttachmentPutResult, V4ConversationFileChangesParams, V4ConversationFileChangesResult, V4ConversationRowsRangeParams, V4ConversationRowsRangeResult, V4ConversationFileRewindPreviewParams, V4ConversationFileRewindPreviewResult, V4ConversationWorkflowRunArtifactDataParams, V4ConversationWorkflowRunArtifactDataResult, V4ConversationWorkflowRunArtifactReadParams, V4ConversationWorkflowRunArtifactReadResult, V4ConversationWorkflowRunArtifactsParams, V4ConversationWorkflowRunArtifactsResult, V4ConversationWorkflowRunNodeResultParams, V4ConversationWorkflowRunNodeResultResult, V4ConversationWorkflowRunWorkspaceParams, V4ConversationWorkflowRunWorkspaceResult, V4ConversationWorkflowRunEventsParams, V4ConversationWorkflowRunsParams, V4ConversationWorkflowRunEventsResult, V4ConversationWorkflowRunsResult } from "@lcode/shared/lcode-protocol-v4";
import type { IServiceAccessor } from "@lcode/services";
import { ServiceProvider } from "@/hooks/useServices.js";
import { usePlatform } from "@/hooks/usePlatform.js";
import { useWorkspaceServicesResolution } from "@/hooks/useWorkspaceServices.js";
import { createAgentConversationTransport } from "@/v4/agentConversationTransport.js";
import type { ConversationAttachmentReadParams, ConversationTransport } from "@/v4/transport.js";
import type { PaneWorkspaceScope } from "@/v4/paneLayoutStore.js";
import { SessionDataLayer } from "@/v4/sessionDataLayer.js";
import { acquireWorkspaceConnection } from "@/v4/workspaceConnectionRegistry.js";
import type { AttachmentUploadOptions } from "@/v4/attachmentUploadTransaction.js";
import { ConversationTelemetryPaneAttachment } from "@/v4/telemetry/ConversationTelemetryAttachment.js";
export interface V4ConversationContextValue {
    layer: SessionDataLayer;
    sendCommand(envelope: CommandEnvelope): Promise<CommandAck>;
    fileChanges(params: V4ConversationFileChangesParams): Promise<V4ConversationFileChangesResult>;
    rowsRange?(params: V4ConversationRowsRangeParams): Promise<V4ConversationRowsRangeResult>;
    fileRewindPreview(params: V4ConversationFileRewindPreviewParams): Promise<V4ConversationFileRewindPreviewResult>;
    workflowRunEvents(params: V4ConversationWorkflowRunEventsParams): Promise<V4ConversationWorkflowRunEventsResult>;
    workflowRuns(params: V4ConversationWorkflowRunsParams): Promise<V4ConversationWorkflowRunsResult>;
    workflowRunArtifacts(params: V4ConversationWorkflowRunArtifactsParams): Promise<V4ConversationWorkflowRunArtifactsResult>;
    workflowRunArtifactData(params: V4ConversationWorkflowRunArtifactDataParams): Promise<V4ConversationWorkflowRunArtifactDataResult>;
    workflowRunArtifactRead(params: V4ConversationWorkflowRunArtifactReadParams): Promise<V4ConversationWorkflowRunArtifactReadResult>;
    workflowRunWorkspace(params: V4ConversationWorkflowRunWorkspaceParams): Promise<V4ConversationWorkflowRunWorkspaceResult>;
    workflowRunNodeResult(params: V4ConversationWorkflowRunNodeResultParams): Promise<V4ConversationWorkflowRunNodeResultResult>;
    attachmentPut(params: V4AttachmentPutParams, options?: AttachmentUploadOptions): Promise<V4AttachmentPutResult>;
    attachmentRead(params: ConversationAttachmentReadParams): ReturnType<ConversationTransport["attachmentRead"]>;
    attachmentReadRange(params: Parameters<ConversationTransport["attachmentReadRange"]>[0]): ReturnType<ConversationTransport["attachmentReadRange"]>;
    onRuntimeRestart(listener: () => void): () => void;
    onRuntimeLifecycle?(listener: (state: "available" | "unavailable") => void): () => void;
}
export const V4ConversationContext = createContext<V4ConversationContextValue | null>(null);
interface V4ConversationProviderProps { workspacePath: string; workspaceIdentity?: string; children: ReactNode; }
function ReadyV4ConversationProvider({ workspacePath, workspaceIdentity, children, services, remoteSessionId, }: V4ConversationProviderProps & { services: IServiceAccessor; remoteSessionId: string | null; }) {
    const { lcodeAgentService } = services;
    const platform = usePlatform();
    const bundle = useMemo(() => {
        const transport = createAgentConversationTransport(lcodeAgentService, {
            workspacePath,
            workspaceIdentity,
            ...(remoteSessionId === null && platform.createLocalMediaPreviewUrl
                ? { createLocalMediaPreviewUrl: platform.createLocalMediaPreviewUrl }
                : {}),
        });
        const layer = new SessionDataLayer({ transport });
        return {
            layer,
            sendCommand: (envelope: CommandEnvelope) => transport.sendCommand(envelope),
            fileChanges: (params: V4ConversationFileChangesParams) => transport.fileChanges(params),
            rowsRange: (params: V4ConversationRowsRangeParams) => transport.rowsRange(params),
            fileRewindPreview: (params: V4ConversationFileRewindPreviewParams) => transport.fileRewindPreview(params),
            workflowRunEvents: (params: V4ConversationWorkflowRunEventsParams) => transport.workflowRunEvents(params),
            workflowRunArtifacts: (params: V4ConversationWorkflowRunArtifactsParams) => transport.workflowRunArtifacts(params),
            workflowRunArtifactData: (params: V4ConversationWorkflowRunArtifactDataParams) => transport.workflowRunArtifactData(params),
            workflowRunArtifactRead: (params: V4ConversationWorkflowRunArtifactReadParams) => transport.workflowRunArtifactRead(params),
            workflowRunWorkspace: (params: V4ConversationWorkflowRunWorkspaceParams) => transport.workflowRunWorkspace(params),
            workflowRunNodeResult: (params: V4ConversationWorkflowRunNodeResultParams) => transport.workflowRunNodeResult(params),
            workflowRuns: (params: V4ConversationWorkflowRunsParams) => transport.workflowRuns(params),
            attachmentPut: (params: V4AttachmentPutParams, options?: AttachmentUploadOptions) => transport.attachmentPut(params, options),
            attachmentRead: (params) => transport.attachmentRead(params),
            attachmentReadRange: (params) => transport.attachmentReadRange(params),
            onRuntimeRestart: (listener: () => void) => transport.onRuntimeRestart(listener),
            ...(transport.onRuntimeLifecycle
                ? {
                    onRuntimeLifecycle: (listener: (state: "available" | "unavailable") => void) => transport.onRuntimeLifecycle?.(listener) ?? (() => { }),
                }
                : {}),
        } satisfies V4ConversationContextValue;
    }, [ platform.createLocalMediaPreviewUrl, remoteSessionId, workspacePath, workspaceIdentity, lcodeAgentService, ]);
    useEffect(() => {
        return () => {
            bundle.layer.dispose();
        };
    }, [bundle]);
    return (<ServiceProvider services={services}>
      <V4ConversationContext.Provider value={bundle}>{children}</V4ConversationContext.Provider>
    </ServiceProvider>);
}
export function V4ConversationProvider({ workspacePath, workspaceIdentity, children, }: V4ConversationProviderProps) {
    const resolution = useWorkspaceServicesResolution(workspacePath, undefined, workspaceIdentity);
    if (!resolution.rpcReady) {
        return null;
    }
    return (<ReadyV4ConversationProvider workspacePath={workspacePath} workspaceIdentity={workspaceIdentity} services={resolution.services} remoteSessionId={resolution.remoteSessionId}>
      {children}
    </ReadyV4ConversationProvider>);
}
export function useV4Conversation(): V4ConversationContextValue {
    const ctx = useContext(V4ConversationContext);
    if (!ctx) {
        throw new Error("useV4Conversation \u5FC5\u987B\u5728 V4ConversationProvider \u5185\u4F7F\u7528");
    }
    return ctx;
}
export function useHasV4Conversation(): boolean {
    return useContext(V4ConversationContext) !== null;
}
interface V4PaneConversationProviderProps { scope: PaneWorkspaceScope; children: ReactNode; }
export function V4PaneConversationProvider({ scope, children }: V4PaneConversationProviderProps) {
    const targetResolution = useWorkspaceServicesResolution(scope.workspacePath, scope.remoteSessionId ?? null, scope.workspaceIdentity ?? null);
    const resolvedScope = useMemo<PaneWorkspaceScope>(() => ({
        workspacePath: scope.workspacePath,
        ...(scope.workspaceIdentity ? { workspaceIdentity: scope.workspaceIdentity } : {}),
        ...(targetResolution.remoteSessionId
            ? { remoteSessionId: targetResolution.remoteSessionId }
            : {}),
    }), [scope.workspaceIdentity, scope.workspacePath, targetResolution.remoteSessionId]);
    if (!targetResolution.rpcReady) {
        return null;
    }
    return (<ReadyV4PaneConversationProvider scope={resolvedScope} services={targetResolution.services}>
      {children}
    </ReadyV4PaneConversationProvider>);
}
function ReadyV4PaneConversationProvider({ scope, services, children, }: Pick<V4PaneConversationProviderProps, "scope" | "children"> & { services: IServiceAccessor; }) {
    const agentService = services.lcodeAgentService;
    const platform = usePlatform();
    const bundle = useMemo(() => {
        const lease = acquireWorkspaceConnection({
            workspacePath: scope.workspacePath,
            ...(scope.workspaceIdentity ? { workspaceIdentity: scope.workspaceIdentity } : {}),
            ...(scope.remoteSessionId ? { remoteSessionId: scope.remoteSessionId } : {}),
        }, agentService, scope.remoteSessionId ? undefined : platform.createLocalMediaPreviewUrl);
        return {
            lease,
            value: {
                layer: lease.layer,
                sendCommand: (envelope: CommandEnvelope) => lease.transport.sendCommand(envelope),
                fileChanges: (params: V4ConversationFileChangesParams) => lease.transport.fileChanges(params),
                rowsRange: (params: V4ConversationRowsRangeParams) => lease.transport.rowsRange(params),
                fileRewindPreview: (params: V4ConversationFileRewindPreviewParams) => lease.transport.fileRewindPreview(params),
                workflowRunEvents: (params: V4ConversationWorkflowRunEventsParams) => lease.transport.workflowRunEvents(params),
                workflowRunArtifacts: (params: V4ConversationWorkflowRunArtifactsParams) => lease.transport.workflowRunArtifacts(params),
                workflowRunArtifactData: (params: V4ConversationWorkflowRunArtifactDataParams) => lease.transport.workflowRunArtifactData(params),
                workflowRunArtifactRead: (params: V4ConversationWorkflowRunArtifactReadParams) => lease.transport.workflowRunArtifactRead(params),
                workflowRunWorkspace: (params: V4ConversationWorkflowRunWorkspaceParams) => lease.transport.workflowRunWorkspace(params),
                workflowRunNodeResult: (params: V4ConversationWorkflowRunNodeResultParams) => lease.transport.workflowRunNodeResult(params),
                workflowRuns: (params: V4ConversationWorkflowRunsParams) => lease.transport.workflowRuns(params),
                attachmentPut: (params: V4AttachmentPutParams, options?: AttachmentUploadOptions) => lease.transport.attachmentPut(params, options),
                attachmentRead: (params) => lease.transport.attachmentRead(params),
                attachmentReadRange: (params) => lease.transport.attachmentReadRange(params),
                onRuntimeRestart: (listener: () => void) => lease.transport.onRuntimeRestart(listener),
                ...(lease.transport.onRuntimeLifecycle
                    ? {
                        onRuntimeLifecycle: (listener: (state: "available" | "unavailable") => void) => lease.transport.onRuntimeLifecycle?.(listener) ?? (() => { }),
                    }
                    : {}),
            } satisfies V4ConversationContextValue,
        };
    }, [
        agentService,
        platform.createLocalMediaPreviewUrl,
        scope.workspacePath,
        scope.workspaceIdentity,
        scope.remoteSessionId,
    ]);
    useLayoutEffect(() => {
        bundle.lease.activateRemoteService();
    }, [bundle]);
    useEffect(() => {
        return () => {
            bundle.lease.release();
        };
    }, [bundle]);
    return (<ServiceProvider services={services}>
      <ConversationTelemetryPaneAttachment services={services} scope={scope}>
        <V4ConversationContext.Provider value={bundle.value}>
          {children}
        </V4ConversationContext.Provider>
      </ConversationTelemetryPaneAttachment>
    </ServiceProvider>);
}
