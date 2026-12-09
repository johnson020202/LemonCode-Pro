export type FeedbackTicketType = "bug" | "usage" | "feature" | "performance";
export type FeedbackTicketStatus = "\u5DF2\u63D0\u4EA4" | "\u4FE1\u606F\u4E0D\u8DB3" | "\u5DF2\u91C7\u7EB3" | "\u7B54\u590D\u5173\u95ED" | "\u5DF2\u5F52\u6863" | "\u5DF2\u62D2\u7EDD" | "\u5F00\u53D1\u4E2D" | "\u5DF2\u89E3\u51B3" | "\u5DF2\u4E0A\u7EBF";
export type FeedbackAttachmentKind = "log" | "image" | "other";
export type FeedbackTicketModule = "Plugin / MCP" | "Agent\u4EFB\u52A1\u6267\u884C\u5931\u8D25" | "\u6A21\u578B\u914D\u7F6E / API Key" | "\u6A21\u578B\u8C03\u7528\u62A5\u9519" | "\u6743\u9650 / \u914D\u7F6E\u4FDD\u5B58" | "SSH\u8FDE\u63A5\u5931\u8D25" | "WSL\u8FDE\u63A5\u5931\u8D25" | "UI\u5E03\u5C40 / \u4EA4\u4E92" | "\u6A21\u578B\u54CD\u5E94\u6162 / \u989D\u5EA6" | "\u5D29\u6E83 / Internal Error" | "\u6587\u6863 / \u4F7F\u7528\u54A8\u8BE2" | "\u5176\u5B83";
export type FeedbackTicketFramework = "lcode-agent";
export const FEEDBACK_FRAMEWORK_NONE = "none" as const;
export type FeedbackTicketFrameworkSelectValue = FeedbackTicketFramework | typeof FEEDBACK_FRAMEWORK_NONE;
export type FeedbackTicketSeverity = "P1-\u9AD8" | "P2-\u4E2D" | "P3-\u4F4E";
export interface FeedbackReporter { user_id?: string; username?: string; display_name?: string; }
export interface FeedbackDeviceInfo {
    appVersion?: string;
    buildCommitId?: string;
    buildTime?: string;
    electronVersion?: string;
    nodeVersion?: string;
    osType?: string;
    osPlatform?: string;
    osRelease?: string;
    osVersion?: string;
    osArch?: string;
    agentProvider?: string;
    agentFramework?: FeedbackTicketFramework;
    agentModel?: string;
    agentModelDisplay?: string;
    agentModelOptionCount?: number;
    agentModelOptionsPreview?: string[];
    hostname?: string;
    deviceMid?: string;
}
export interface CreateFeedbackTicketInput {
    title: string;
    description: string;
    type: FeedbackTicketType;
    severity?: FeedbackTicketSeverity;
    module?: FeedbackTicketModule;
    framework?: FeedbackTicketFramework;
    source?: string;
    reporter?: FeedbackReporter;
    device?: FeedbackDeviceInfo;
    contact?: string;
    locale?: "zh-CN" | "en-US";
}
export interface FeedbackTicketSummary {
    id: string;
    title: string;
    type: FeedbackTicketType;
    severity?: FeedbackTicketSeverity;
    module?: FeedbackTicketModule;
    status: FeedbackTicketStatus;
    assignee_id?: string | null;
    assignee_display?: string | null;
    reporter_display?: string | null;
    unread?: boolean;
    last_user_activity_at?: string | null;
    created_at: string;
    updated_at: string;
}
export type FeedbackTicketEventType = "created" | "status_changed" | "assignee_changed" | "staff_replied" | "user_replied";
export interface FeedbackTicketEvent {
    id: number;
    type: FeedbackTicketEventType;
    summary: string;
    actor_display_name?: string | null;
    payload?: Record<string, unknown> | null;
    created_at: string;
}
export interface FeedbackAttachment {
    id: number;
    kind: FeedbackAttachmentKind;
    filename: string;
    size: number;
    sha256?: string | null;
    redacted: boolean;
    content_type?: string | null;
    download_url?: string | null;
    preview_url?: string | null;
    created_at: string;
}
export interface FeedbackCommentAttachment {
    id: number;
    filename: string;
    size: number;
    content_type?: string | null;
    download_url?: string | null;
    preview_url?: string | null;
}
export interface FeedbackComment {
    id: number;
    message_id?: string;
    author_user_id?: string | null;
    author_display_name?: string | null;
    body: string;
    attachments?: FeedbackCommentAttachment[];
    is_staff: boolean;
    created_at: string;
}
export interface FeedbackTicketDetail extends FeedbackTicketSummary {
    description: string;
    framework?: FeedbackTicketFramework;
    reporter?: FeedbackReporter | null;
    device?: FeedbackDeviceInfo | null;
    attachments: FeedbackAttachment[];
    comments: FeedbackComment[];
    events: FeedbackTicketEvent[];
    lark_record_id?: string | null;
}
export interface FeedbackListQuery {
    mine?: boolean;
    status?: FeedbackTicketStatus;
    type?: FeedbackTicketType;
    offset?: number;
    limit?: number;
}
export interface FeedbackListResult { items: FeedbackTicketSummary[]; total: number; }
export const FEEDBACK_TICKET_MODULES: FeedbackTicketModule[] = [
    "Plugin / MCP",
    "Agent\u4EFB\u52A1\u6267\u884C\u5931\u8D25",
    "\u6A21\u578B\u914D\u7F6E / API Key",
    "\u6A21\u578B\u8C03\u7528\u62A5\u9519",
    "\u6743\u9650 / \u914D\u7F6E\u4FDD\u5B58",
    "SSH\u8FDE\u63A5\u5931\u8D25",
    "WSL\u8FDE\u63A5\u5931\u8D25",
    "UI\u5E03\u5C40 / \u4EA4\u4E92",
    "\u6A21\u578B\u54CD\u5E94\u6162 / \u989D\u5EA6",
    "\u5D29\u6E83 / Internal Error",
    "\u6587\u6863 / \u4F7F\u7528\u54A8\u8BE2",
    "\u5176\u5B83",
];
export const FEEDBACK_TICKET_TYPES: { value: FeedbackTicketType; label: string; }[] = [
    { value: "bug", label: "Bug \u53CD\u9988" },
    { value: "usage", label: "\u4F7F\u7528\u95EE\u9898" },
    { value: "feature", label: "\u529F\u80FD\u5EFA\u8BAE" },
    { value: "performance", label: "\u6027\u80FD\u95EE\u9898" },
];
export const FEEDBACK_TICKET_SEVERITIES: FeedbackTicketSeverity[] = ["P1-\u9AD8", "P2-\u4E2D", "P3-\u4F4E"];
export const DEFAULT_FEEDBACK_TICKET_FRAMEWORK: FeedbackTicketFramework = "lcode-agent";
export const FEEDBACK_TICKET_FRAMEWORK_OPTIONS: { value: FeedbackTicketFramework; label: string; }[] = [{ value: "lcode-agent", label: "LCode Agent" }];
export const FEEDBACK_TICKET_FRAMEWORKS: { value: FeedbackTicketFrameworkSelectValue; label: string; }[] = [{ value: FEEDBACK_FRAMEWORK_NONE, label: "\u672A\u6307\u5B9A" }, ...FEEDBACK_TICKET_FRAMEWORK_OPTIONS];
