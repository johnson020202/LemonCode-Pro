import type { OffPeakPort, OffPeakTaskSummary } from "@lcode/contracts";
import { lcodeOffPeakCreateResultSchema, lcodeOffPeakListResultSchema, lcodeProtocolMethods, type LCodeOffPeakTaskProtocolSnapshot } from "@lcode/shared";
import type { LCodeProtocolAgentServerContext, LCodeProtocolSessionRecord } from "./server-types.js";
const OFF_PEAK_CREATE_FROM_OFF_PEAK_RUN_ERROR = "Cannot create an idle-time task while running an idle-time task.";
const OFF_PEAK_CREATE_IN_BOUND_SESSION_ERROR = "This session already has a pending idle-time task. Wait for it to finish (or cancel it in Automations) before creating another one here.";
const OFF_PEAK_CREATE_BOUND_SESSION_CHECK_ERROR = "Cannot verify whether this session already has a pending idle-time task; try again later.";
const OFF_PEAK_TERMINAL_STATUSES = new Set(["completed", "failed", "cancelled"]);
export function createProtocolOffPeakPort(context: LCodeProtocolAgentServerContext, resolveOwnSession?: () => LCodeProtocolSessionRecord | undefined): OffPeakPort {
    return {
        async create(input, createContext) {
            const activeSession = resolveOwnSession?.() ??
                (createContext?.sessionId ? context.sessions.get(createContext.sessionId) : undefined);
            if (activeSession?.activeOffPeakTaskId?.trim()) {
                throw new Error(OFF_PEAK_CREATE_FROM_OFF_PEAK_RUN_ERROR);
            }
            const boundSessionId = createContext?.sessionId ?? activeSession?.app.sessionId;
            if (boundSessionId) {
                let bound: boolean;
                try {
                    const listed = await context.requestClient(lcodeProtocolMethods.offPeakList, {}, lcodeOffPeakListResultSchema);
                    bound = listed.tasks.some((task) => task.sessionId === boundSessionId && !OFF_PEAK_TERMINAL_STATUSES.has(task.status));
                }
                catch (error) {
                    context.logger?.warn("Failed to check bound idle-time tasks before OffPeakCreate", {
                        errorMessage: error instanceof Error ? error.message : String(error),
                        event: "offpeak.create.bound_session_check.failed",
                        sessionId: boundSessionId,
                    });
                    throw new Error(OFF_PEAK_CREATE_BOUND_SESSION_CHECK_ERROR);
                }
                if (bound)
                    throw new Error(OFF_PEAK_CREATE_IN_BOUND_SESSION_ERROR);
            }
            const result = await context.requestClient(lcodeProtocolMethods.offPeakCreate, {
                title: input.title,
                prompt: input.prompt,
                ...(input.permissionMode ? { permissionMode: input.permissionMode } : {}),
                ...(input.model ? { model: input.model } : {}),
                ...(input.thoughtLevel ? { thoughtLevel: input.thoughtLevel } : {}),
                ...(boundSessionId ? { boundSessionId } : {}),
            }, lcodeOffPeakCreateResultSchema);
            if (!result.ok) {
                return {
                    ok: false,
                    failureStage: result.failureStage,
                    errorCategory: result.errorCategory,
                    errorCode: result.errorCode,
                };
            }
            return { ok: true, task: toOffPeakTaskSummary(result.task) };
        },
        async list() {
            const result = await context.requestClient(lcodeProtocolMethods.offPeakList, {}, lcodeOffPeakListResultSchema);
            return result.tasks.map(toOffPeakTaskSummary);
        },
    };
}
function toOffPeakTaskSummary(input: LCodeOffPeakTaskProtocolSnapshot): OffPeakTaskSummary {
    return {
        offPeakTaskId: input.offPeakTaskId,
        title: input.title,
        status: input.status,
        queuePosition: input.queuePosition,
        sessionId: input.sessionId,
        createdAt: input.createdAt,
    };
}
