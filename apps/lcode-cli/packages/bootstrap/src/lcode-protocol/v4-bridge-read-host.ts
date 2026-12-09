import type { V4GatewayHost } from "../lcode-protocol-v4/v4-gateway.js";
import { readBackgroundBashOutputFromOwner } from "./background-work-owner.js";
import { type V4ConversationFileChangesResult, type V4ConversationFileRewindPreviewResult } from "@lcode/shared/lcode-protocol-v4";
import { V4CapabilityUnsupportedError } from "../lcode-protocol-v4/commands/handlers/interaction-background.js";
import { readConversationFileChangesFromEvents } from "../lcode-protocol-v4/cold-file-change-summaries.js";
import type { MessageId, SessionId, TurnId } from "@lcode/contracts";
import type { LCodeProtocolAgentServerContext, LCodeProtocolSessionRecord } from "./server-types.js";
import { resolveConversationBackingRecord } from "./v4-bridge-backing-record.js";
async function readConversationFileChanges(record: LCodeProtocolSessionRecord, sessionId: string, messageIds: readonly string[], targetTurnId?: TurnId | null): Promise<V4ConversationFileChangesResult> {
    const events = await record.eventStore.getEvents(sessionId as SessionId);
    return readConversationFileChangesFromEvents({
        events,
        messageIds,
        readArtifact: async (snapshotRef) => (await record.app.readToolResultArtifact(snapshotRef)).content,
        ...(targetTurnId ? { targetTurnId } : {}),
    });
}
async function previewConversationFileRewind(record: LCodeProtocolSessionRecord, messageIds: readonly string[], targetTurnId?: TurnId | null): Promise<V4ConversationFileRewindPreviewResult> {
    return record.app.runtime.previewWorkspaceFileRewind({ targetMessageIds: messageIds as MessageId[], ...(targetTurnId ? { targetTurnId } : {}), });
}
export function createV4ReadHost(context: LCodeProtocolAgentServerContext): Pick<V4GatewayHost, "putSessionAttachment" | "putDraftAttachment" | "readBackgroundBashOutput" | "readSessionAttachment" | "statSessionAttachment" | "resolveSessionAttachmentPreviewSource" | "getConversationFileChanges" | "listDynamicWorkflowRunEvents" | "listDynamicWorkflowRuns" | "listDynamicWorkflowRunArtifacts" | "listDynamicWorkflowRunArtifactItems" | "readDynamicWorkflowRunArtifact" | "listDynamicWorkflowRunWorkspaceNodes" | "readDynamicWorkflowRunNodeResult" | "previewConversationFileRewind"> {
    return {
        putDraftAttachment: context.deps.putDraftAttachment,
        putSessionAttachment: async (sessionId, input) => {
            const record = context.sessions.get(sessionId);
            if (!record) {
                throw new Error(`fault.attachment.sessionNotFound: ${sessionId}`);
            }
            return record.app.writePromptAttachment(input);
        },
        readBackgroundBashOutput: (sessionId, workId) => readBackgroundBashOutputFromOwner(context, sessionId, workId),
        readSessionAttachment: async (sessionId, input) => {
            const record = context.sessions.get(sessionId);
            if (!record) {
                throw new Error(`fault.attachment.sessionNotFound: ${sessionId}`);
            }
            return record.app.readPromptAttachment(input);
        },
        statSessionAttachment: async (sessionId, input) => {
            const record = context.sessions.get(sessionId);
            if (!record) {
                throw new Error(`fault.attachment.sessionNotFound: ${sessionId}`);
            }
            if (!record.app.statPromptAttachment) {
                throw new Error("fault.attachment.statUnsupported");
            }
            return record.app.statPromptAttachment(input);
        },
        resolveSessionAttachmentPreviewSource: async (sessionId, input) => {
            const record = context.sessions.get(sessionId);
            if (!record) {
                throw new Error(`fault.attachment.sessionNotFound: ${sessionId}`);
            }
            return record.app.resolvePromptAttachmentPreviewSource(input);
        },
        getConversationFileChanges: async (sessionId, _targetRowId, messageIds, targetTurnId) => {
            const record = await resolveConversationBackingRecord(context, sessionId);
            if (!record) {
                throw new Error(`fault.fileChanges.sessionNotFound: ${sessionId}`);
            }
            return readConversationFileChanges(record, sessionId, messageIds, targetTurnId);
        },
        listDynamicWorkflowRunEvents: async (sessionId, input) => {
            const record = context.sessions.get(sessionId);
            if (!record) {
                throw new Error(`fault.workflowRunEvents.sessionNotFound: ${sessionId}`);
            }
            if (!record.app.listDynamicWorkflowRunEvents) {
                throw new V4CapabilityUnsupportedError("listDynamicWorkflowRunEvents", sessionId);
            }
            return record.app.listDynamicWorkflowRunEvents(input);
        },
        listDynamicWorkflowRuns: async (sessionId, input) => {
            const record = context.sessions.get(sessionId);
            if (!record) {
                throw new Error(`fault.workflowRuns.sessionNotFound: ${sessionId}`);
            }
            if (!record.app.listDynamicWorkflowRuns) {
                throw new V4CapabilityUnsupportedError("listDynamicWorkflowRuns", sessionId);
            }
            return record.app.listDynamicWorkflowRuns(input);
        },
        listDynamicWorkflowRunArtifacts: async (sessionId, input) => {
            const record = context.sessions.get(sessionId);
            if (!record) {
                throw new Error(`fault.workflowRunArtifacts.sessionNotFound: ${sessionId}`);
            }
            if (!record.app.listDynamicWorkflowRunArtifacts) {
                throw new V4CapabilityUnsupportedError("listDynamicWorkflowRunArtifacts", sessionId);
            }
            return record.app.listDynamicWorkflowRunArtifacts(input);
        },
        listDynamicWorkflowRunArtifactItems: async (sessionId, input) => {
            const record = context.sessions.get(sessionId);
            if (!record) {
                throw new Error(`fault.workflowRunArtifactData.sessionNotFound: ${sessionId}`);
            }
            if (!record.app.listDynamicWorkflowRunArtifactItems) {
                throw new V4CapabilityUnsupportedError("listDynamicWorkflowRunArtifactItems", sessionId);
            }
            return record.app.listDynamicWorkflowRunArtifactItems(input);
        },
        readDynamicWorkflowRunArtifact: async (sessionId, input) => {
            const record = context.sessions.get(sessionId);
            if (!record) {
                throw new Error(`fault.workflowRunArtifactRead.sessionNotFound: ${sessionId}`);
            }
            if (!record.app.readDynamicWorkflowRunArtifact) {
                throw new V4CapabilityUnsupportedError("readDynamicWorkflowRunArtifact", sessionId);
            }
            return record.app.readDynamicWorkflowRunArtifact(input);
        },
        listDynamicWorkflowRunWorkspaceNodes: async (sessionId, input) => {
            const record = context.sessions.get(sessionId);
            if (!record) {
                throw new Error(`fault.workflowRunWorkspace.sessionNotFound: ${sessionId}`);
            }
            if (!record.app.listDynamicWorkflowRunWorkspaceNodes) {
                throw new V4CapabilityUnsupportedError("listDynamicWorkflowRunWorkspaceNodes", sessionId);
            }
            return record.app.listDynamicWorkflowRunWorkspaceNodes(input);
        },
        readDynamicWorkflowRunNodeResult: async (sessionId, input) => {
            const record = context.sessions.get(sessionId);
            if (!record) {
                throw new Error(`fault.workflowRunNodeResult.sessionNotFound: ${sessionId}`);
            }
            if (!record.app.readDynamicWorkflowRunNodeResult) {
                throw new V4CapabilityUnsupportedError("readDynamicWorkflowRunNodeResult", sessionId);
            }
            return record.app.readDynamicWorkflowRunNodeResult(input);
        },
        previewConversationFileRewind: async (sessionId, _targetRowId, messageIds, targetTurnId) => {
            const record = context.sessions.get(sessionId);
            if (!record) {
                throw new Error(`fault.fileRewindPreview.sessionNotFound: ${sessionId}`);
            }
            return previewConversationFileRewind(record, messageIds, targetTurnId);
        },
    };
}
