import type { MessageId, PartId, SessionId, TurnId } from "../shared.js";
import type { CompactPhase, CompactReason, CompactTrigger } from "../../compact/index.js";
import type { ModelSelection } from "../../model/model.js";
export type TimelinePartDisplay = "separator" | "worklog";
export type TimelinePartStatus = "started" | "completed" | "failed" | "interrupted" | "cancelled" | string;
export interface TimelineModelSelection extends ModelSelection { label?: string; }
export interface TimelinePartBase {
    id: PartId;
    sessionID: SessionId;
    messageID: MessageId;
    type: "timeline";
    display: TimelinePartDisplay;
    status?: TimelinePartStatus;
    anchorMessageId?: MessageId;
    anchorTurnId?: TurnId;
    sourceCommandId?: string;
    originAnchorMessageId?: MessageId;
    originAnchorTurnId?: TurnId;
    time?: { start?: number; end?: number; };
}
export interface ContextCompactionTimelinePart extends TimelinePartBase {
    timelineType: "context_compaction";
    operationId: string;
    trigger: CompactTrigger;
    phase?: CompactPhase;
    compactReason?: CompactReason;
    boundaryId?: string;
    summaryMessageId?: MessageId;
    preCompactTokenCount?: number;
    postCompactTokenCount?: number;
    truePostCompactTokenCount?: number;
    attempt?: number;
    maxAttempts?: number;
    reason?: string;
}
export interface GoalVerificationTimelinePart extends TimelinePartBase {
    timelineType: "goal_verification";
    targetId: string;
    verificationId: string;
    goalIteration?: number;
    verification?: { passed: boolean; reason: string; nextAction?: string | null; };
}
export interface SessionForkTimelinePart extends TimelinePartBase {
    timelineType: "session_fork";
    parentSessionId: SessionId;
    targetMessageId: MessageId;
    targetCheckpointId?: string;
    restoredFileCount?: number;
}
export interface ModelChangeTimelinePart extends TimelinePartBase {
    timelineType: "model_change";
    fromModel?: TimelineModelSelection;
    toModel?: TimelineModelSelection & { label: string; };
}
export type TimelinePart = ContextCompactionTimelinePart | GoalVerificationTimelinePart | SessionForkTimelinePart | ModelChangeTimelinePart;
export type TimelinePartDraft = TimelinePart extends infer Part ? Part extends TimelinePart ? Omit<Part, "id" | "messageID" | "sessionID" | "type"> : never : never;
