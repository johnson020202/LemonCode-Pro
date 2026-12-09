import { isWorkspaceMutatingToolCall, isWorldTouchingToolCall, SessionEventType, type SessionEvent, type SessionId, type ToolCallScheduledPayload, type ToolCallStartedPayload, type ToolCallResultPayload, type ToolCallErrorPayload, type ToolCallProgressPayload } from "@lcode/contracts";
import type { AgentRuntime } from "@lcode/core";
import type { AskLastTool } from "@lcode/dynamic-workflow";
import { summarizeToolCall } from "./workflow-driver-tool-target.js";
const MAX_PENDING_SCHEDULED_CALLS = 64;
const MAX_RECENT_COMPLETED_CALLS = 256;
export interface ActorToolCounts { toolCalls: number; worldToolCalls: number; }
interface ActorToolActivity {
    reset(): void;
    counts(): ActorToolCounts;
    lastTool(): AskLastTool | undefined;
    consume(event: SessionEvent): void;
    observe(runtime: AgentRuntime, sessionId: SessionId): void;
    unsubscribe(): void;
}
export interface ActorToolObservation { phase: "started" | "progress" | "completed"; toolCallId: string; toolName?: string; timestamp: Date; }
export function createActorToolActivity(handlers: { onMutating(): void; onActivity?(activity: ActorToolObservation): void; }): ActorToolActivity {
    let reported = false;
    let toolCalls = 0;
    let worldToolCalls = 0;
    let lastTool: AskLastTool | undefined;
    const scheduled = new Map<string, ToolCallSummaryHold>();
    const completed = new Set<string>();
    const active = new Map<string, string | undefined>();
    let unsubscribeEvents: (() => void) | undefined;
    const consume = (event: SessionEvent): void => {
        if (event.type === SessionEventType.ToolCallScheduled) {
            holdScheduled(scheduled, event.payload as ToolCallScheduledPayload);
            return;
        }
        if (event.type === SessionEventType.ToolCallStarted) {
            const capability = event.payload as ToolCallStartedPayload;
            const id = String(capability.toolCallId);
            if (active.has(id) || completed.has(id))
                return;
            const hold = scheduled.get(id);
            scheduled.delete(id);
            const summary = summarizeToolCall({ ...(hold === undefined ? {} : { input: hold.input }), toolName: capability.toolName ?? hold?.toolName, });
            lastTool = summary ?? lastTool;
            active.set(id, summary?.name);
            toolCalls++;
            if (isWorldTouchingToolCall(capability))
                worldToolCalls++;
            if (isWorkspaceMutatingToolCall(capability) && !reported) {
                reported = true;
                handlers.onMutating();
            }
            handlers.onActivity?.({
                phase: "started",
                toolCallId: id,
                toolName: summary?.name,
                timestamp: event.timestamp,
            });
            return;
        }
        if (event.type !== SessionEventType.ToolCallResult &&
            event.type !== SessionEventType.ToolCallError &&
            event.type !== SessionEventType.ToolCallProgress)
            return;
        const payload = event.payload as ToolCallResultPayload | ToolCallErrorPayload | ToolCallProgressPayload;
        const id = String(payload.toolCallId);
        if (!active.has(id))
            return;
        const name = active.get(id);
        const phase = event.type === SessionEventType.ToolCallProgress ? "progress" : "completed";
        if (phase === "completed") {
            active.delete(id);
            completed.add(id);
            while (completed.size > MAX_RECENT_COMPLETED_CALLS) {
                const oldest = completed.values().next().value;
                if (oldest === undefined)
                    break;
                completed.delete(oldest);
            }
        }
        handlers.onActivity?.({ phase, toolCallId: id, toolName: name, timestamp: event.timestamp });
    };
    return {
        reset: () => {
            reported = false;
            toolCalls = 0;
            worldToolCalls = 0;
            lastTool = undefined;
            scheduled.clear();
            completed.clear();
            active.clear();
        },
        counts: () => ({ toolCalls, worldToolCalls }),
        lastTool: () => lastTool,
        consume,
        observe: (runtime, sessionId) => {
            if (typeof (runtime as Partial<AgentRuntime>).subscribeEvents !== "function")
                return;
            unsubscribeEvents = runtime.subscribeEvents({
                onSessionEvent: (event: SessionEvent) => {
                    if (event.sessionId === sessionId)
                        consume(event);
                },
            });
        },
        unsubscribe: () => {
            unsubscribeEvents?.();
            unsubscribeEvents = undefined;
        },
    };
}
interface ToolCallSummaryHold { toolName?: string; input?: unknown; }
function holdScheduled(scheduled: Map<string, ToolCallSummaryHold>, payload: ToolCallScheduledPayload): void {
    scheduled.set(String(payload.toolCallId), { toolName: payload.toolName, input: payload.input });
    while (scheduled.size > MAX_PENDING_SCHEDULED_CALLS) {
        const oldest = scheduled.keys().next();
        if (oldest.done === true)
            return;
        scheduled.delete(oldest.value);
    }
}
