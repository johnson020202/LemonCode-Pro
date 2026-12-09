import type { WorkflowRunConcurrency } from "@lcode/shared/lcode-protocol-v4";
import type { WorkflowRunEventItem, WorkflowRunEventLine } from "./workflowRunPanel.js";
const MS_PER_SECOND = 1000;
const I18N_PREFIX = "chat.toolCall.workflow.run.";
const EVENT_KEY_PREFIX = `${I18N_PREFIX}event.`;
type FormatMessage = (descriptor: { id: string; }, values?: Record<string, string>) => string;
const REASON_LABEL_KEY: Readonly<Record<string, string>> = {
    rate_limited: "throttle.reason.rateLimited",
    provider_overloaded: "throttle.reason.overloaded",
    offpeak_queued: "throttle.reason.offpeak",
    server_error: "throttle.reason.server",
    network_error: "throttle.reason.network",
    timeout: "throttle.reason.timeout",
    stream_idle_timeout: "throttle.reason.stream",
    stale_connection: "throttle.reason.staleConnection",
    proxy_error: "throttle.reason.proxy",
};
export function throttleReasonLabel(reason: string, formatMessage: FormatMessage): string {
    const key = REASON_LABEL_KEY[reason];
    return formatMessage({ id: `${I18N_PREFIX}${key ?? "throttle.reason.transient"}` });
}
const concurrencyReceivedAt = new WeakMap<WorkflowRunConcurrency, number>();
function stamp<T extends object>(registry: WeakMap<T, number>, subject: T, now: number): number {
    const seen = registry.get(subject);
    if (seen !== undefined)
        return seen;
    registry.set(subject, now);
    return now;
}
interface WorkflowRunConcurrencyView { cap: number; ceiling: number; cooldownUntil?: number; }
export function workflowRunConcurrencyView(concurrency: WorkflowRunConcurrency | undefined, now: number): WorkflowRunConcurrencyView | undefined {
    if (concurrency === undefined)
        return undefined;
    const effective = Math.min(concurrency.cap, concurrency.limit ?? concurrency.cap);
    if (effective >= concurrency.ceiling)
        return undefined;
    const view: WorkflowRunConcurrencyView = { cap: effective, ceiling: concurrency.ceiling };
    if (concurrency.cooldownMs !== undefined) {
        const until = stamp(concurrencyReceivedAt, concurrency, now) + concurrency.cooldownMs;
        if (until > now)
            view.cooldownUntil = until;
    }
    return view;
}
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function refText(value: unknown): string | undefined {
    if (!isRecord(value))
        return undefined;
    const { siteId, ordinal } = value;
    if (typeof siteId !== "string" || siteId.length === 0)
        return undefined;
    return typeof ordinal === "number" ? `${siteId}@${ordinal}` : siteId;
}
export function workflowRunConcurrencyEventLine(event: WorkflowRunEventItem, formatMessage: FormatMessage): WorkflowRunEventLine | undefined {
    const { payload } = event;
    const base = {
        sequence: event.sequence,
        type: event.type,
        ...(event.truncated ? { truncated: event.truncated as true } : {}),
        tone: "default" as const,
    };
    const withDetail = (label: string, detail: string | undefined): WorkflowRunEventLine => ({ ...base, label, ...(detail === undefined ? {} : { detail }), });
    switch (event.type) {
        case "node-admission": {
            const kind = payload.cause === "actor-fifo" || payload.cause === "run-capacity"
                ? payload.cause
                : payload.cause === null ? "dispatched" : "queued";
            return withDetail(formatMessage({ id: `chat.toolCall.workflow.activity.${kind}` }), refText(payload.instance));
        }
        case "node-waiting": {
            if (payload.cause !== "backoff") {
                return withDetail(formatMessage({ id: `${EVENT_KEY_PREFIX}nodeWaitingSlot` }), refText(payload.instance));
            }
            const reason = typeof payload.reason === "string"
                ? throttleReasonLabel(payload.reason, formatMessage)
                : "?";
            const seconds = typeof payload.delayMs === "number"
                ? String(Math.ceil(payload.delayMs / MS_PER_SECOND))
                : "?";
            return withDetail(formatMessage({ id: `${EVENT_KEY_PREFIX}nodeWaitingBackoff` }, { reason, seconds }), refText(payload.instance));
        }
        case "node-executing":
            return withDetail(formatMessage({ id: `${EVENT_KEY_PREFIX}nodeExecuting` }), refText(payload.instance));
        case "concurrency-changed": {
            const previous = typeof payload.previous === "number" ? String(payload.previous) : "?";
            const next = typeof payload.next === "number" ? String(payload.next) : "?";
            const key = typeof payload.key === "string" && payload.key.length > 0 ? payload.key : undefined;
            return withDetail(formatMessage({ id: `${EVENT_KEY_PREFIX}concurrencyChanged` }, { previous, next }), key);
        }
        default:
            return undefined;
    }
}
