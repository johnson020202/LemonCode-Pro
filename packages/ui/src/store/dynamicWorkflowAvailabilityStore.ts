import { create } from "zustand";
import type { DynamicWorkflowClientConfig } from "@lcode/shared";
import type { ICodingPlanSubscriptionService } from "@lcode/services";
import { logger } from "@/logger.js";
export type DynamicWorkflowAvailabilityStatus = "loading" | "ready";
export interface DynamicWorkflowAvailabilitySnapshot {
    readonly status: DynamicWorkflowAvailabilityStatus;
    readonly enabled: boolean;
    readonly config: DynamicWorkflowClientConfig | null;
}
interface DynamicWorkflowAvailabilityState extends DynamicWorkflowAvailabilitySnapshot {
    ensureLoaded(service: ICodingPlanSubscriptionService): Promise<void>;
    refresh(service: ICodingPlanSubscriptionService): Promise<void>;
}
const INITIAL_SNAPSHOT: DynamicWorkflowAvailabilitySnapshot = { status: "loading", enabled: false, config: null, };
let inFlight: Promise<void> | null = null;
let settledService: ICodingPlanSubscriptionService | null = null;
type PublishSnapshot = (snapshot: DynamicWorkflowAvailabilitySnapshot) => void;
async function loadDynamicWorkflowConfig(service: ICodingPlanSubscriptionService, options: { forceRefresh?: boolean; }, publish: PublishSnapshot): Promise<void> {
    try {
        const config = await service.getDynamicWorkflowClientConfig(options);
        publish({ status: "ready", enabled: config.enabled === true, config });
    }
    catch (error) {
        logger.warn("[dynamic-workflow] \u7070\u5EA6\u5FEB\u7167\u8BFB\u53D6\u5931\u8D25\uFF0C\u6309\u672A\u547D\u4E2D\u5904\u7406", error instanceof Error ? error.message : String(error));
        publish({ status: "ready", enabled: false, config: null });
    }
    finally {
        settledService = service;
    }
}
export const useDynamicWorkflowAvailabilityStore = create<DynamicWorkflowAvailabilityState>((set, get) => ({
    ...INITIAL_SNAPSHOT,
    ensureLoaded(service): Promise<void> {
        if (settledService === service)
            return Promise.resolve();
        if (inFlight) {
            return inFlight.then(() => get().ensureLoaded(service));
        }
        const run = loadDynamicWorkflowConfig(service, {}, set).finally(() => {
            if (inFlight === run)
                inFlight = null;
        });
        inFlight = run;
        return run;
    },
    refresh(service): Promise<void> {
        return loadDynamicWorkflowConfig(service, { forceRefresh: true }, set);
    },
}));
