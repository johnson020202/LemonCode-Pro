import type { MessageId, SessionId } from "../shared.js";
import type { SessionInfo } from "./session-records.js";
import type { TextPart, ReasoningPart, FilePart, AgentPart, CompactionPart, SubtaskPart, RetryPart, StepStartPart, StepFinishPart, SnapshotPart, PatchPart } from "./message-content-parts.js";
import type { TimelinePart } from "./message-timeline.js";
import type { ToolPart } from "./message-tool-parts.js";
import type { MessageInfo } from "./messages.js";
export const SESSION_TRANSCRIPT_SNAPSHOT_MAX_MESSAGE_ROWS = 256;
export const SESSION_TRANSCRIPT_SNAPSHOT_MAX_PART_ROWS = 1024;
export const SESSION_TRANSCRIPT_SNAPSHOT_MAX_DATA_BYTES = 262144;
export interface SessionTranscriptSnapshotLimits { maxMessageRows: number; maxPartRows: number; maxDataBytes: number; }
export interface ReadSessionTranscriptSnapshotInput { sessionID: SessionId; limits: SessionTranscriptSnapshotLimits; }
export interface SessionTranscriptSnapshot {
    session: SessionInfo | null;
    messages: MessageWithParts[];
    loadedMessageCount: number;
    loadedPartCount: number;
    loadedDataBytes: number;
    truncated: boolean;
}
export interface ReadSessionTranscriptWindowInput extends ReadSessionTranscriptSnapshotInput { throughMessageID: MessageId; }
export interface SessionTranscriptWindow extends SessionTranscriptSnapshot {
    throughMessageID: MessageId;
    boundaryFound: boolean;
    prefixTruncated: boolean;
    truncated: boolean;
}
export type MessagePart = TextPart | ReasoningPart | FilePart | AgentPart | CompactionPart | TimelinePart | SubtaskPart | RetryPart | StepStartPart | StepFinishPart | SnapshotPart | PatchPart | ToolPart;
export interface MessageWithParts { info: MessageInfo; parts: MessagePart[]; }
