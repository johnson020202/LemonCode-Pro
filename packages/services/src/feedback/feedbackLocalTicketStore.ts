import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { FeedbackListQuery, FeedbackTicketStatus, FeedbackTicketSummary } from "@lcode/shared";
import { getFeedbackRootDir } from "#src/paths.js";
interface StoredFeedbackTicket extends FeedbackTicketSummary { deviceMid: string; }
interface FeedbackTicketStoreFile { tickets: StoredFeedbackTicket[]; }
export class FeedbackLocalTicketStore {
    private readonly filePath: string;
    constructor(rootDir = getFeedbackRootDir()) {
        this.filePath = join(rootDir, "tickets.json");
    }
    async list(deviceMid: string, query: FeedbackListQuery = {}): Promise<FeedbackTicketSummary[]> {
        const tickets = (await this.read()).tickets
            .filter((ticket) => ticket.deviceMid === deviceMid)
            .filter((ticket) => {
            if (query.status && ticket.status !== query.status)
                return false;
            if (query.type && ticket.type !== query.type)
                return false;
            return true;
        })
            .sort((left, right) => right.updated_at.localeCompare(left.updated_at));
        const offset = Math.max(0, query.offset ?? 0);
        const limit = query.limit !== undefined && query.limit >= 0 ? query.limit : tickets.length;
        return tickets
            .slice(offset, offset + limit)
            .map(({ deviceMid: _deviceMid, ...ticket }) => ticket);
    }
    async upsert(deviceMid: string, ticket: FeedbackTicketSummary): Promise<void> {
        const file = await this.read();
        const next: StoredFeedbackTicket = { ...ticket, deviceMid };
        const rest = file.tickets.filter((current) => current.deviceMid !== deviceMid || current.id !== ticket.id);
        await this.write({ tickets: [next, ...rest].slice(0, 200) });
    }
    private async read(): Promise<FeedbackTicketStoreFile> {
        try {
            const text = await readFile(this.filePath, "utf8");
            const parsed = JSON.parse(text) as unknown;
            if (!isObjectRecord(parsed) || !Array.isArray(parsed.tickets)) {
                return { tickets: [] };
            }
            return { tickets: parsed.tickets.filter(isStoredFeedbackTicket).map(migrateStoredFeedbackTicket), };
        }
        catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") {
                return { tickets: [] };
            }
            return { tickets: [] };
        }
    }
    private async write(file: FeedbackTicketStoreFile): Promise<void> {
        await mkdir(dirname(this.filePath), { recursive: true });
        await writeFile(this.filePath, `${JSON.stringify(file, null, 2)}\n`, "utf8");
    }
}
function migrateStoredFeedbackTicket(ticket: StoredFeedbackTicket): StoredFeedbackTicket {
    const status = String(ticket.status);
    if (status === "\u5F85\u8BC4\u4F30" || !isFeedbackTicketStatus(status)) {
        return { ...ticket, status: "\u5DF2\u63D0\u4EA4" };
    }
    return ticket;
}
function isFeedbackTicketStatus(status: string): status is FeedbackTicketStatus {
    switch (status) {
        case "\u5DF2\u63D0\u4EA4":
        case "\u4FE1\u606F\u4E0D\u8DB3":
        case "\u5DF2\u91C7\u7EB3":
        case "\u7B54\u590D\u5173\u95ED":
        case "\u5DF2\u5F52\u6863":
        case "\u5DF2\u62D2\u7EDD":
        case "\u5F00\u53D1\u4E2D":
        case "\u5DF2\u89E3\u51B3":
        case "\u5DF2\u4E0A\u7EBF":
            return true;
        default:
            return false;
    }
}
function isStoredFeedbackTicket(value: unknown): value is StoredFeedbackTicket {
    if (!isObjectRecord(value)) {
        return false;
    }
    return (typeof value.deviceMid === "string" &&
        typeof value.id === "string" &&
        typeof value.title === "string" &&
        typeof value.type === "string" &&
        typeof value.status === "string" &&
        typeof value.created_at === "string" &&
        typeof value.updated_at === "string");
}
function isObjectRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
