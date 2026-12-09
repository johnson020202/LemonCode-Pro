import { V4CommandExecutor } from "../lcode-protocol-v4/commands/executor.js";
import { V4QueuePromotionLeaseUnavailableError } from "../lcode-protocol-v4/commands/handlers/queue.js";
import { shouldAutoDrainV4QueueHead } from "../lcode-protocol-v4/queue-auto-drain.js";
import type { GoalStatus } from "@lcode/contracts";
import type { LCodeProtocolAgentServerContext, LCodeProtocolSessionRecord } from "./server-types.js";
export function createV4QueueAutoDrain(context: LCodeProtocolAgentServerContext, execute: V4CommandExecutor["execute"]): (record: LCodeProtocolSessionRecord) => Promise<void> {
    const autoDrainRetryTimers = new Map<string, ReturnType<typeof setTimeout>>();
    const autoDrainV4QueueIfReady = async (record: LCodeProtocolSessionRecord): Promise<void> => {
        const head = context.v4Gateway?.getQueueHead(record.app.sessionId);
        if (!head) {
            record.app.completeExternalQueueDrain();
            return;
        }
        const coreForegroundBusy = record.app.runtime.getActiveForegroundExecutionId() !== undefined;
        if (head.autoDrain &&
            head.dispatchState === "queued" &&
            (record.activeAbortController !== undefined || coreForegroundBusy)) {
            scheduleAutoDrainRetry(record);
            return;
        }
        let targetStatus: GoalStatus | null = null;
        if (head.autoDrain && head.dispatchState === "queued" && !record.activeAbortController) {
            try {
                targetStatus = (await record.app.readTarget())?.status ?? null;
            }
            catch (error) {
                context.logger?.warn("v4 auto-drain held because target state could not be read", {
                    error: error instanceof Error ? error.message : String(error),
                    queueItemId: head.queueItemId,
                    sessionId: record.app.sessionId,
                });
                return;
            }
        }
        if (!shouldAutoDrainV4QueueHead({
            autoDrain: head.autoDrain,
            dispatchState: head.dispatchState,
            sessionBusy: Boolean(record.activeAbortController) || coreForegroundBusy,
            targetStatus,
        })) {
            return;
        }
        try {
            await execute({
                baseRevision: 0,
                clientId: "v4-auto-drain",
                commandId: `auto-${head.kind}-${Date.now()}-${head.queueItemId}`,
                issuedAt: Date.now(),
                payload: { queueItemId: head.queueItemId },
                sessionId: record.app.sessionId,
                type: "sendQueuedNow",
            }, undefined, { autoDrainPromotion: true });
        }
        catch (error) {
            if (error instanceof V4QueuePromotionLeaseUnavailableError) {
                scheduleAutoDrainRetry(record);
                return;
            }
            await record.app.setQueueAutoDrain(false);
            context.logger?.warn("v4 auto-drain failed and queue was paused", {
                error: error instanceof Error ? error.message : String(error),
                queueItemId: head.queueItemId,
                sessionId: record.app.sessionId,
            });
        }
    };
    const scheduleAutoDrainRetry = (record: LCodeProtocolSessionRecord): void => {
        const sessionId = record.app.sessionId;
        if (autoDrainRetryTimers.has(sessionId))
            return;
        const timer = setTimeout(() => {
            autoDrainRetryTimers.delete(sessionId);
            if (context.sessions.get(sessionId) !== record)
                return;
            void autoDrainV4QueueIfReady(record).catch((error: unknown) => {
                context.logger?.warn("v4 auto-drain idle reevaluation failed", { error: error instanceof Error ? error.message : String(error), sessionId, });
            });
        }, 100);
        timer.unref?.();
        autoDrainRetryTimers.set(sessionId, timer);
    };
    return autoDrainV4QueueIfReady;
}
