import type { MessageId, TurnId } from "../shared.js";
import type { SessionGoal } from "../../tools/target.js";
export const MESSAGE_VISIBILITIES = ["user-visible", "model-only"] as const;
export type MessageVisibility = (typeof MESSAGE_VISIBILITIES)[number];
export const SYNTHETIC_USER_MESSAGE_SOURCES = [
    "background_task",
    "fork",
    "goal_state_change",
    "goal-continuation",
    "plugin_reference",
    "rewind",
    "selection_side_chat",
    "subagent",
    "subagent_message",
    "todo_reminder",
    "workflow_launch",
    "shared_context",
] as const;
export type SyntheticUserMessageSource = (typeof SYNTHETIC_USER_MESSAGE_SOURCES)[number];
export type MessageSemanticsOrigin = "real_user" | "agent_runtime" | "system" | "migration" | "import";
export type MessageSemanticsKind = "user_prompt" | "slash_command" | "system_reminder" | "background_notification" | "subagent_notification" | "todo_reminder" | "rewind_notice" | "fork_notice" | "timeline_event" | "compact_summary" | "shared_context" | "assistant_response";
export interface MessageSemantics {
    origin: MessageSemanticsOrigin;
    kind: MessageSemanticsKind;
    source?: string;
    commandName?: string;
    uiVisibility: "visible" | "hidden" | "debug";
    providerVisibility: "visible" | "hidden";
    transcriptVisibility: "visible" | "hidden";
}
export const MESSAGE_ANCHOR_ORIGINS = [ "realUser", "backgroundResult", "goalContinuation", "mailbox", "synthetic", ] as const;
export type MessageAnchorOrigin = (typeof MESSAGE_ANCHOR_ORIGINS)[number];
export type StableForkGoalBoundaryMetadata = { kind: "none"; } | { kind: "snapshot"; target: SessionGoal; verificationEntryIds: string[]; };
export interface MessageProjectionAnchor {
    turnId?: TurnId;
    origin?: MessageAnchorOrigin;
    sourceCommandId?: string;
    historyRoundCount?: number;
    productTurnId?: string;
    orderedMessageIds?: MessageId[];
    boundaryMessageId?: MessageId;
    goalBoundary?: StableForkGoalBoundaryMetadata;
}
