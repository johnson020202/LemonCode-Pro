import { useEffect, useMemo } from "react";
import type { ICodingPlanSubscriptionService } from "@lcode/services";
import { useDynamicWorkflowAvailabilityStore, type DynamicWorkflowAvailabilitySnapshot } from "@/store/dynamicWorkflowAvailabilityStore.js";
export function useDynamicWorkflowAvailability(): DynamicWorkflowAvailabilitySnapshot {
    const status = useDynamicWorkflowAvailabilityStore((state) => state.status);
    const enabled = useDynamicWorkflowAvailabilityStore((state) => state.enabled);
    const config = useDynamicWorkflowAvailabilityStore((state) => state.config);
    return useMemo(() => ({ status, enabled, config }), [config, enabled, status]);
}
export function useDynamicWorkflowAvailabilityLoader(service: ICodingPlanSubscriptionService): void {
    const ensureLoaded = useDynamicWorkflowAvailabilityStore((state) => state.ensureLoaded);
    useEffect(() => {
        void ensureLoaded(service);
    }, [ensureLoaded, service]);
}
