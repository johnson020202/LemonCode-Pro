import type { MessagePart, MessageWithParts } from "@lcode/contracts";
import { type TurnResultForHydration } from "./transcript-hydration-types.js";
export function textOfMessage(parts: readonly MessagePart[]): string {
    return parts
        .filter((part): part is Extract<MessagePart, { type: "text"; }> => part.type === "text" && part.ignored !== true)
        .map((part) => part.text)
        .join("");
}
function finiteTimeMs(value: unknown): number | undefined {
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
export function messageCreatedAtMs(message: MessageWithParts): number | undefined {
    return finiteTimeMs(message.info.time.created);
}
function intervalEndOrStartMs(time: { start: number; } & Partial<{ end: number; }>) {
    return finiteTimeMs(time.end) ?? finiteTimeMs(time.start);
}
function partEndAtMs(part: MessagePart): number | undefined {
    if (part.type === "reasoning") {
        return finiteTimeMs(part.time?.end) ?? finiteTimeMs(part.time?.start);
    }
    if (part.type === "tool" && "time" in part.state) {
        return intervalEndOrStartMs(part.state.time);
    }
    return undefined;
}
export function messageEndAtMs(message: MessageWithParts): number | undefined {
    const time = message.info.time;
    let end = ("completed" in time ? finiteTimeMs(time.completed) : undefined) ?? finiteTimeMs(time.created);
    for (const part of message.parts) {
        const partEnd = partEndAtMs(part);
        if (partEnd !== undefined) {
            end = end === undefined ? partEnd : Math.max(end, partEnd);
        }
    }
    return end;
}
export function normalizeTurnResult(current: TurnResultForHydration, next: TurnResultForHydration): TurnResultForHydration {
    if (current === "cancelled" || next === "cancelled") {
        return "cancelled";
    }
    if (current === "error_during_execution" || next === "error_during_execution") {
        return "error_during_execution";
    }
    return "success";
}
