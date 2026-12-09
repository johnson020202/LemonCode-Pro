import type { Locale } from "@lcode/shared";
import type { IntlInstance } from "@/i18n/IntlProvider.js";
function formatDurationUnit(value: number | string, messageId: string, intl: IntlInstance, locale: Locale): string {
    const unit = intl.formatMessage({ id: messageId });
    return `${value}${locale === "zh-CN" ? " " : ""}${unit}`;
}
export function formatConversationWorkDuration(durationMs: number | undefined, intl: IntlInstance, locale: Locale): string | null {
    if (durationMs === undefined || !Number.isFinite(durationMs) || durationMs < 0)
        return null;
    if (durationMs < 10_000) {
        const tenths = Math.max(0.1, Math.round(durationMs / 100) / 10);
        const text = Number.isInteger(tenths) ? String(tenths) : tenths.toFixed(1);
        return formatDurationUnit(text, "chat.history.duration.second", intl, locale);
    }
    const totalSeconds = Math.max(1, Math.round(durationMs / 1000));
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const parts: string[] = [];
    if (days > 0)
        parts.push(formatDurationUnit(days, "chat.history.duration.day", intl, locale));
    if (hours > 0)
        parts.push(formatDurationUnit(hours, "chat.history.duration.hour", intl, locale));
    if (minutes > 0)
        parts.push(formatDurationUnit(minutes, "chat.history.duration.minute", intl, locale));
    if (seconds > 0 || parts.length === 0) {
        parts.push(formatDurationUnit(seconds, "chat.history.duration.second", intl, locale));
    }
    return parts.slice(0, 2).join(" ");
}
