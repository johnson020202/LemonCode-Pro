import { type BackgroundBashOutputResult } from "@lcode/shared/lcode-protocol-v4";
import type { DynamicWorkflowRunArtifact, DynamicWorkflowRunArtifactBytes, DynamicWorkflowRunArtifactItem, DynamicWorkflowRunWorkspaceNode, DynamicWorkflowRunWorkspaceNodeResult, DynamicWorkflowRunEvent, DynamicWorkflowRunSessionSummary, MessageWithParts, SessionEvent, TurnId } from "@lcode/contracts";
import type { ConversationSnapshot } from "@lcode/shared/lcode-protocol-v4";
import type { LCodeWorkspaceRef } from "@lcode/shared";
import type { CommandAck, CommandEnvelope, CommandKey, CommandResult, ConversationInputIntent, RoutedTopicWireFrame, SessionSummary, SubscribeAck, V4AttachmentPreviewSourceResult, V4ConversationFileChangesResult, V4ConversationFileRewindPreviewResult, WorkspaceConfigState, ConversationTelemetryFact, CuaPermissionObservation, ConversationOpenTiming } from "@lcode/shared/lcode-protocol-v4";
import { type ColdSessionResumeOutcome } from "./cold-session-resume.js";
import type { SessionConfigSeed, SessionSubagentsSeed, SessionUsageSeed } from "./product-projection.js";
export interface PersistedEventsLoadResult {
    events: SessionEvent[];
    synthesized: boolean;
    subagentsSeed?: SessionSubagentsSeed;
    sharedContextImport?: ConversationSnapshot["sharedContextImport"];
    sourceEventSeq?: number;
    usageSeed?: SessionUsageSeed | null;
}
export type V4GatewayErrorContext = Record<string, unknown>;
export interface V4GatewayHost {
    cliVersion?: string;
    sessionExists(sessionId: string): boolean;
    resumePersistedSession?(sessionId: string, resumeThoughtLevel?: string, workspace?: LCodeWorkspaceRef): Promise<ColdSessionResumeOutcome>;
    emitWireFrame(frame: RoutedTopicWireFrame): void;
    emitConversationTelemetryFact?(fact: ConversationTelemetryFact): void;
    emitLocalTtftFacts?(facts: import("@lcode/shared").LocalTtftFacts): void;
    emitCuaPermissionObservation?(observation: CuaPermissionObservation): void;
    getSessionWorkspaceId?(sessionId: string): string | null;
    getSessionIndexMeta?(sessionId: string): { createdAt: number; lastActivityAt: number; parentSessionId?: string; executionBindingId?: string; } | null;
    getSessionConfigSeed?(sessionId: string): SessionConfigSeed | null;
    getSessionMemoryEnabled?(sessionId: string): boolean | undefined;
    getSessionUsageSeed?(sessionId: string, persistedMessages?: MessageWithParts[]): Promise<SessionUsageSeed | null> | SessionUsageSeed | null;
    listWorkspaceSessionIds?(workspaceId: string): string[];
    isDraftSession?(sessionId: string): boolean;
    getStoredSessionSummaries?(workspaceId: string): Promise<SessionSummary[]> | SessionSummary[];
    refreshLegacySessionSummaries?(workspaceId: string, legacyTaskIds: readonly string[]): Promise<SessionSummary[] | null> | SessionSummary[] | null;
    getWorkspaceConfig?(workspaceId: string): Promise<WorkspaceConfigState | null> | WorkspaceConfigState | null;
    readBackgroundBashOutput?(sessionId: string, workId: string): Promise<BackgroundBashOutputResult>;
    executeCommand(envelope: CommandEnvelope, admission?: { admissionSeq: number; admittedAt: number; queueItemId: string; }): Promise<CommandResult | undefined>;
    admitCommandInput?(envelope: CommandEnvelope, admission: { admissionSeq: number; admittedAt: number; queueItemId: string; }): Promise<ConversationInputIntent | null>;
    cancelCommandInput?(envelope: CommandEnvelope, queueItemId: string, reason: string): Promise<void>;
    terminateTurnForProjectionFault?(sessionId: string, reasonCode: "proto.payloadTooLarge"): Promise<void> | void;
    lookupTranscriptCommand?(key: CommandKey): Promise<CommandAck | null> | CommandAck | null;
    lookupTimelineCommand?(key: CommandKey): Promise<CommandAck | null> | CommandAck | null;
    lookupChildCommand?(key: CommandKey): Promise<CommandAck | null> | CommandAck | null;
    lookupDiscardedCommand?(key: CommandKey): Promise<CommandAck | null> | CommandAck | null;
    invalidatePersistentCommandFacts?(sessionId: string): void;
    onTargetCompleted?(sessionId: string, event: SessionEvent): void;
    putDraftAttachment?: (draftId: string, input: { fileName: string; mime: string; bytes: Uint8Array; }) => Promise<{ ref: string; }>;
    putSessionAttachment?(sessionId: string, input: { fileName: string; mime: string; bytes: Uint8Array; }): Promise<{ ref: string; }>;
    readSessionAttachment?(sessionId: string, input: { ref: string; mime: string; maxBytes: number; messageId?: string; attachmentIndex?: number; }): Promise<{ bytes: Uint8Array; mediaType: string; }>;
    statSessionAttachment?(sessionId: string, input: { ref: string; mime: string; messageId?: string; attachmentIndex?: number; }): Promise<{ totalBytes: number; mediaType: string; mtimeMs?: number; }>;
    resolveSessionAttachmentPreviewSource?(sessionId: string, input: { ref: string; mime: string; messageId?: string; attachmentIndex?: number; }): Promise<V4AttachmentPreviewSourceResult>;
    getConversationFileChanges?(sessionId: string, targetRowId: number, messageIds: string[], targetTurnId: TurnId | null): Promise<V4ConversationFileChangesResult>;
    previewConversationFileRewind?(sessionId: string, targetRowId: number, messageIds: string[], targetTurnId: TurnId | null): Promise<V4ConversationFileRewindPreviewResult>;
    listDynamicWorkflowRunEvents?(sessionId: string, input: { runId: string; afterSequence?: number; limit?: number; }): Promise<DynamicWorkflowRunEvent[]>;
    listDynamicWorkflowRuns?(sessionId: string, input: { limit?: number; }): Promise<DynamicWorkflowRunSessionSummary[]>;
    listDynamicWorkflowRunArtifacts?(sessionId: string, input: { runId: string; }): Promise<readonly DynamicWorkflowRunArtifact[] | undefined>;
    listDynamicWorkflowRunArtifactItems?(sessionId: string, input: { runId: string; artifactId: string; afterSequence?: number; limit: number; }): Promise<readonly DynamicWorkflowRunArtifactItem[]>;
    readDynamicWorkflowRunArtifact?(sessionId: string, input: { runId: string; artifactId: string; version: number; }): Promise<DynamicWorkflowRunArtifactBytes | undefined>;
    listDynamicWorkflowRunWorkspaceNodes?(sessionId: string, input: { runId: string; }): Promise<readonly DynamicWorkflowRunWorkspaceNode[] | undefined>;
    readDynamicWorkflowRunNodeResult?(sessionId: string, input: { runId: string; siteId: string; ordinal: number; maxBytes: number; }): Promise<DynamicWorkflowRunWorkspaceNodeResult | undefined>;
    loadPersistedEvents?(sessionId: string, persistedMessages?: MessageWithParts[]): Promise<PersistedEventsLoadResult>;
    onDebug?(message: string): void;
    onError?(scope: string, error: unknown, context?: V4GatewayErrorContext): void;
}
export interface ConversationV4GatewayOptions { now?: () => number; createLogEpoch?: (sessionId: string) => string; }
export interface V4SubscribeDispatchResult<TFrame> {
    ack: SubscribeAck & { openTiming?: ConversationOpenTiming; };
    initialFrame: TFrame | null;
    initialWires: RoutedTopicWireFrame[];
    commit(): boolean;
}
