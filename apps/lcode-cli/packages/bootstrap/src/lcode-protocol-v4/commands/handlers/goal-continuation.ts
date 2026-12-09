import type { SteerTurnOptions, SubmitPromptOptions } from "../../../app/types.js";
import { runWithSessionResidencyFinalization } from "../../../lcode-protocol/session-residency.js";
import type { V4CommandCoreHost, V4SessionRecordView } from "../types.js";
export async function continueGoalAfterChange(host: V4CommandCoreHost, record: V4SessionRecordView, params: { foregroundPromotionLeaseId?: string; inputId: string; intent?: SteerTurnOptions["intent"]; reason: string; }): Promise<void> {
    const isPlanMode = record.app.runtime?.getPlanEnabled?.() ?? record.app.getMode?.() === "plan";
    const canContinue = !isPlanMode && !record.activeAbortController;
    if (canContinue) {
        await host.ensureModelReady?.(record);
        const abortController = new AbortController();
        record.activeAbortController = abortController;
        void runWithSessionResidencyFinalization(record, () => runGoalContinuationInBackground(host, record, {
            abortController,
            foregroundPromotionLeaseId: params.foregroundPromotionLeaseId,
            inputId: params.inputId,
            intent: params.intent,
        })).catch(() => {
        });
    }
    await host.afterLegacyStateMutation?.(record, params.reason);
}
async function runGoalContinuationInBackground(host: V4CommandCoreHost, record: V4SessionRecordView, params: { abortController: AbortController; foregroundPromotionLeaseId?: string; inputId: string; intent?: SteerTurnOptions["intent"]; }): Promise<void> {
    let mutationReason = "goal_continuation_completed";
    try {
        await record.app.continueActiveTarget?.({
            abortSignal: params.abortController.signal,
            inputId: params.inputId,
            intent: params.intent,
            queryId: params.inputId as SubmitPromptOptions["queryId"],
        });
    }
    catch {
        mutationReason = "goal_continuation_failed";
    }
    finally {
        if (params.foregroundPromotionLeaseId) {
            record.app.runtime.releaseForegroundPromotionLease(params.foregroundPromotionLeaseId);
        }
        if (record.activeAbortController === params.abortController) {
            record.activeAbortController = undefined;
        }
    }
    await host.afterLegacyStateMutation?.(record, mutationReason);
}
