import { z } from "zod";
import type { OffPeakTakeNumberAvailability } from "@lcode/shared";
import type { ServiceLogger } from "../logger/serviceLogger.js";
import { withRequestIdHeader, REQUEST_ID_HEADER_NAME } from "#src/providers/api/requestIdHeaders.js";
import { buildLCodeSourceHeaders } from "#src/providers/sourceHeaders.js";
import { buildOffPeakPlanIdentityHeaders, type OffPeakCredentialSnapshot } from "./offPeakRuntimeModel.js";
export const offPeakTicketStateSchema = z.enum([ "queued", "ready", "active", "expired", "settled", "not_found", ]);
export type OffPeakTicketState = z.infer<typeof offPeakTicketStateSchema>;
const takeTicketResponseSchema = z
    .object({
    ticket_id: z.string().min(1),
    task_id: z.string().optional(),
    state: offPeakTicketStateSchema,
    accepted: z.boolean().optional(),
    position: z.number().int().nonnegative().nullish(),
    next_poll_after: z.number().nonnegative().optional(),
    queued_at: z.number().optional(),
    ready_deadline: z.number().optional(),
})
    .passthrough();
const ticketStatusEntrySchema = z
    .object({
    ticket_id: z.string().min(1),
    task_id: z.string().optional(),
    state: offPeakTicketStateSchema,
    position: z.number().int().nonnegative().nullish(),
    active_deadline: z.number().optional(),
})
    .passthrough();
const batchStatusResponseSchema = z
    .object({ next_poll_after: z.number().nonnegative().optional(), tickets: z.array(ticketStatusEntrySchema).default([]), })
    .passthrough();
const settleResponseSchema = z
    .object({ ticket_id: z.string().min(1).optional(), task_id: z.string().optional(), state: z.string().optional(), settled_at: z.number().optional(), })
    .passthrough();
const takeNumberAvailabilityResponseSchema = z
    .object({ can_take_number: z.boolean(), next_take_at: z.number().int().positive().optional(), })
    .passthrough();
const errorBodySchema = z
    .object({
    code: z.number().optional(),
    msg: z.string().optional(),
    message: z.string().optional(),
    next_take_at: z.number().optional(),
    data: z
        .object({ next_take_at: z.number().int().positive().optional() })
        .passthrough()
        .nullish(),
})
    .passthrough();
export interface OffPeakTakeTicketResult {
    ticketId: string;
    state: OffPeakTicketState;
    position?: number;
    nextPollAfterMs?: number;
    registeredAt: number;
}
export interface OffPeakTicketStatusEntry { ticketId: string; state: OffPeakTicketState; position?: number; activeDeadline?: number; }
export interface OffPeakBatchStatusResult { nextPollAfterMs?: number; tickets: OffPeakTicketStatusEntry[]; }
export class OffPeakServerError extends Error {
    constructor(message: string, readonly httpStatus: number, readonly bizCode?: number, readonly nextTakeAt?: number, readonly requestId?: string) {
        super(message);
        this.name = "OffPeakServerError";
    }
}
interface OffPeakServerClientDeps {
    resolveOrigin: () => string | Promise<string>;
    resolveCredentials: () => Promise<OffPeakCredentialSnapshot>;
    fetchImpl?: typeof fetch;
    logger: ServiceLogger;
}
const REQUEST_TIMEOUT_MS = 10000;
export interface OffPeakServerClient {
    getTakeNumberAvailability(): Promise<OffPeakTakeNumberAvailability>;
    takeTicket(taskId: string): Promise<OffPeakTakeTicketResult>;
    batchStatus(ticketIds: string[]): Promise<OffPeakBatchStatusResult>;
    settle(ticketId: string): Promise<void>;
}
export function createOffPeakServerClient(deps: OffPeakServerClientDeps): OffPeakServerClient {
    const fetchImpl = deps.fetchImpl ?? fetch;
    async function request(method: "GET" | "POST", path: string, body?: unknown): Promise<unknown> {
        const credentials = await deps.resolveCredentials();
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        try {
            const origin = await deps.resolveOrigin();
            const headers = withRequestIdHeader({
                ...buildLCodeSourceHeaders(),
                ...(body === undefined ? {} : { "content-type": "application/json" }),
                authorization: `Bearer ${credentials.jwt}`,
                "x-coding-plan-api-key": credentials.codingPlanApiKey,
                ...buildOffPeakPlanIdentityHeaders(credentials),
            });
            const response = await fetchImpl(`${origin}/api/v1/off-peak${path}`, {
                method,
                headers,
                ...(body === undefined ? {} : { body: JSON.stringify(body) }),
                signal: controller.signal,
            });
            const text = await response.text();
            const json: unknown = text ? safeJsonParse(text) : {};
            if (!response.ok) {
                const parsed = errorBodySchema.safeParse(json);
                const errorBody = parsed.success ? parsed.data : {};
                const requestId = response.headers.get(REQUEST_ID_HEADER_NAME)?.trim() ||
                    headers.get(REQUEST_ID_HEADER_NAME)?.trim() ||
                    undefined;
                deps.logger.warn(undefined, "off-peak request rejected", {
                    bizCode: errorBody.code,
                    credentialKind: credentials.kind,
                    httpStatus: response.status,
                    method,
                    path,
                    requestId,
                });
                throw new OffPeakServerError(`off-peak ${path} failed: HTTP ${response.status}${errorBody.code ? ` code=${errorBody.code}` : ""}${(errorBody.msg ?? errorBody.message) ? ` ${errorBody.msg ?? errorBody.message}` : ""}`, response.status, errorBody.code, errorBody.next_take_at ?? errorBody.data?.next_take_at, requestId);
            }
            if (json &&
                typeof json === "object" &&
                "data" in json &&
                (json as { code?: number; }).code === 0) {
                return (json as { data: unknown; }).data;
            }
            return json;
        }
        finally {
            clearTimeout(timer);
        }
    }
    return {
        async getTakeNumberAvailability() {
            const raw = await request("GET", "/ticket/availability");
            const parsed = takeNumberAvailabilityResponseSchema.parse(raw);
            if (!parsed.can_take_number && parsed.next_take_at === undefined) {
                throw new Error("off-peak availability missing next_take_at while unavailable");
            }
            return {
                canTakeNumber: parsed.can_take_number,
                ...(parsed.next_take_at !== undefined ? { nextTakeAt: parsed.next_take_at } : {}),
            };
        },
        async takeTicket(taskId) {
            const raw = await request("POST", "/ticket", { task_id: taskId });
            const parsed = takeTicketResponseSchema.parse(raw);
            deps.logger.info(undefined, `off-peak take ticket ok task=${taskId} ticket=${parsed.ticket_id} state=${parsed.state} position=${parsed.position ?? "-"}`);
            return {
                ticketId: parsed.ticket_id,
                state: parsed.state,
                ...(parsed.position != null ? { position: parsed.position } : {}),
                ...(parsed.next_poll_after !== undefined
                    ? { nextPollAfterMs: parsed.next_poll_after * 1000 }
                    : {}),
                registeredAt: Date.now(),
            };
        },
        async batchStatus(ticketIds) {
            if (ticketIds.length === 0)
                return { tickets: [] };
            const limited = ticketIds.slice(0, 100);
            if (limited.length < ticketIds.length) {
                deps.logger.warn(`off-peak batch status truncated ${ticketIds.length} -> 100`);
            }
            const raw = await request("POST", "/ticket/status", { ticket_ids: limited, });
            const parsed = batchStatusResponseSchema.parse(raw);
            return {
                ...(parsed.next_poll_after !== undefined
                    ? { nextPollAfterMs: parsed.next_poll_after * 1000 }
                    : {}),
                tickets: parsed.tickets.map((entry) => ({
                    ticketId: entry.ticket_id,
                    state: entry.state,
                    ...(entry.position != null ? { position: entry.position } : {}),
                    ...(entry.active_deadline !== undefined ? { activeDeadline: entry.active_deadline } : {}),
                })),
            };
        },
        async settle(ticketId) {
            const raw = await request("POST", `/ticket/${encodeURIComponent(ticketId)}/settle`);
            settleResponseSchema.parse(raw);
            deps.logger.info(undefined, `off-peak settle acked ticket=${ticketId}`);
        },
    };
}
function safeJsonParse(text: string): unknown {
    try {
        return JSON.parse(text);
    }
    catch {
        return {};
    }
}
