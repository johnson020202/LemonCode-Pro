import type { MessagePart } from "@lcode/contracts";
import { createSessionId, SessionEventType } from "@lcode/contracts";
import { type PushEvent } from "./transcript-hydration-types.js";
const SUBAGENT_TOOL_NAMES = new Set(["Agent", "Task", "subagent"]);
interface ParsedSubagentOutput {
    agentId?: string;
    agentType?: string;
    childSessionId?: string;
    description?: string;
    parentToolCallId?: string;
    prompt?: string;
    summaryText?: string;
}
function parseJsonObject(input: string | undefined): Record<string, unknown> | null {
    if (!input)
        return null;
    try {
        const parsed = JSON.parse(input) as unknown;
        return parsed && typeof parsed === "object" && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null;
    }
    catch {
        return null;
    }
}
function stringField(source: Record<string, unknown> | undefined | null, key: string): string | undefined {
    const value = source?.[key];
    return typeof value === "string" && value.length > 0 ? value : undefined;
}
function contentBlocksToText(value: unknown): string | undefined {
    if (!Array.isArray(value))
        return undefined;
    const chunks = value
        .map((block) => {
        if (!block || typeof block !== "object")
            return "";
        const text = (block as Record<string, unknown>).text;
        return typeof text === "string" ? text : "";
    })
        .filter((text) => text.length > 0);
    return chunks.length > 0 ? chunks.join("\n\n") : undefined;
}
export function subagentInfoFromToolPart(part: Extract<MessagePart, { type: "tool"; }>): ParsedSubagentOutput | null {
    if (!SUBAGENT_TOOL_NAMES.has(part.tool))
        return null;
    const input = part.state.input && typeof part.state.input === "object"
        ? (part.state.input as Record<string, unknown>)
        : {};
    const output = part.state.status === "completed" ? parseJsonObject(part.state.output) : null;
    const metadata = part.metadata && typeof part.metadata === "object" ? part.metadata : {};
    const explicitAgentId = stringField(output, "agentId") ??
        stringField(metadata, "agentId") ??
        agentIdFromToolOutput(part.state.status === "completed" ? part.state.output : undefined);
    const agentId = explicitAgentId ?? part.callID;
    return {
        agentId,
        agentType: stringField(output, "agentType") ??
            stringField(metadata, "agentType") ??
            stringField(input, "agent") ??
            stringField(input, "agentType") ??
            "subagent",
        childSessionId: stringField(output, "childSessionId") ??
            stringField(metadata, "childSessionId") ??
            (explicitAgentId ? createSessionId(`subagent_${agentId}`) : undefined),
        description: stringField(output, "description") ??
            stringField(input, "description") ??
            stringField(metadata, "description"),
        parentToolCallId: part.callID,
        prompt: stringField(output, "prompt") ?? stringField(input, "prompt"),
        summaryText: contentBlocksToText(output?.content) ??
            stringField(output, "result") ??
            stringField(output, "summary") ??
            stringField(input, "description") ??
            stringField(input, "prompt"),
    };
}
function agentIdFromToolOutput(value: unknown): string | undefined {
    if (typeof value !== "string")
        return undefined;
    return /(?:^|\r?\n)agentId:\s*([^\s(]+)/u.exec(value)?.[1];
}
export function subagentStatusFromToolPart(part: Extract<MessagePart, { type: "tool"; }>): "completed" | "failed" | "cancelled" {
    switch (part.state.status) {
        case "completed":
            return "completed";
        case "error":
            return "failed";
        default:
            return "cancelled";
    }
}
export function synthesizeSubagentLifecycle(info: ParsedSubagentOutput, status: "completed" | "failed" | "cancelled", push: PushEvent, turnId: string): void {
    const agentId = info.agentId ?? `subagent-${turnId}`;
    push(SessionEventType.SubagentSpawned, {
        agentId,
        agentType: info.agentType ?? "subagent",
        childSessionId: info.childSessionId,
        description: info.description ?? info.summaryText ?? info.prompt ?? agentId,
        parentToolCallId: info.parentToolCallId,
        prompt: info.prompt,
        status: "running",
    }, turnId);
    push(SessionEventType.SubagentStopped, {
        agentId,
        agentType: info.agentType ?? "subagent",
        childSessionId: info.childSessionId,
        description: info.description,
        parentToolCallId: info.parentToolCallId,
        prompt: info.prompt,
        summaryText: info.summaryText,
        status,
    }, turnId);
}
export function synthesizeSubtaskPart(part: Extract<MessagePart, { type: "subtask"; }>, push: PushEvent, turnId: string): void {
    synthesizeSubagentLifecycle({
        agentId: String(part.id),
        agentType: part.agent,
        description: part.description,
        prompt: part.prompt,
        summaryText: part.description,
    }, "completed", push, turnId);
}
