import { redactFeedbackText } from "@lcode/shared";
import type { FeedbackAgentModelContext } from "@/feedback/feedbackSubmitModelContext.js";
import type { FeedbackTicketModule, FeedbackTicketSeverity, FeedbackTicketType } from "@lcode/shared";
const TITLE_MAX = 80;
const FEEDBACK_LCODE_AGENT_LABEL = "LCode Agent";
type MessageFormatter = (descriptor: { id: string; }, values?: Record<string, string>) => string;
export function buildFeedbackTitle(description: string, formatMessage: MessageFormatter): string {
    const normalized = description
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line.length > 0) ?? description.replace(/\s+/g, " ").trim();
    return normalized.slice(0, TITLE_MAX) || formatMessage({ id: "feedback.title.fallback" });
}
export function buildDeveloperFacingDescription({ raw, modelContext, ticketType = "bug", ticketModule = "\u5176\u5B83", ticketSeverity = "P2-\u4E2D", formatMessage, }: {
    raw: string;
    modelContext: FeedbackAgentModelContext;
    ticketType?: FeedbackTicketType;
    ticketModule?: FeedbackTicketModule;
    ticketSeverity?: FeedbackTicketSeverity;
    formatMessage: MessageFormatter;
}): string {
    const notReported = formatMessage({ id: "feedback.submit.notReported" });
    return [
        "\u539F\u59CB\u53CD\u9988",
        "",
        `反馈类型: ${ticketType}`,
        `产品模块: ${ticketModule}`,
        `严重程度: ${ticketSeverity}`,
        "Agent \u6846\u67B6: lcode-agent",
        `当前 Agent: ${FEEDBACK_LCODE_AGENT_LABEL}`,
        `当前模型型号: ${redactFeedbackText(modelContext.display || modelContext.model || notReported)}`,
        "\u5904\u7406\u65B9\u5F0F: \u7528\u6237\u63D0\u4EA4\u8F7B\u91CF\u8868\u5355\uFF0C\u5BA2\u6237\u7AEF\u81EA\u52A8\u8865\u9F50\u4E0A\u4E0B\u6587\uFF0C\u540E\u7AEF\u53EF\u5F02\u6B65\u751F\u6210 AI \u5206\u6790",
        "",
        "\u7528\u6237\u539F\u59CB\u63CF\u8FF0",
        raw.trim(),
    ].join("\n");
}
