import type { LCodeAutomationIntervalUnit, LCodeAutomationScheduleRule, LCodeAutomationUpdateParams } from "@lcode/shared";
const MAX_SESSION_AUTOMATION_INTERVAL = 200;
export class InvalidAutomationIntervalCarrierError extends Error {
    constructor(message: string) {
        super(`非法的自定义重复入参：${message}`);
        this.name = "InvalidAutomationIntervalCarrierError";
    }
}
export function assertValidAutomationIntervalCarrier(input: {
    intervalUnit?: LCodeAutomationIntervalUnit;
    interval?: number;
    scheduleRule?: LCodeAutomationScheduleRule | null;
    relativeDelayMinutes?: number;
    recurring?: boolean;
    maxRuns?: number | null;
}): void {
    const { intervalUnit, interval, scheduleRule, relativeDelayMinutes, recurring, maxRuns } = input;
    if ((intervalUnit === undefined) !== (interval === undefined)) {
        throw new InvalidAutomationIntervalCarrierError("intervalUnit \u4E0E interval \u5FC5\u987B\u540C\u65F6\u63D0\u4EA4\u6216\u540C\u65F6\u7701\u7565");
    }
    if (interval !== undefined &&
        (!Number.isInteger(interval) || interval < 1 || interval > MAX_SESSION_AUTOMATION_INTERVAL)) {
        throw new InvalidAutomationIntervalCarrierError("interval \u5FC5\u987B\u662F 1-200 \u7684\u6574\u6570");
    }
    if (intervalUnit !== undefined && relativeDelayMinutes !== undefined) {
        throw new InvalidAutomationIntervalCarrierError("intervalUnit \u662F\u5468\u671F carrier\uFF0C\u4E0D\u80FD\u4E0E\u4E00\u6B21\u6027 relativeDelayMinutes \u540C\u65F6\u63D0\u4EA4");
    }
    if (intervalUnit !== undefined && scheduleRule !== undefined) {
        throw new InvalidAutomationIntervalCarrierError("intervalUnit carrier \u4E0D\u80FD\u4E0E\u76F4\u4F20 scheduleRule \u540C\u65F6\u63D0\u4EA4");
    }
    if (intervalUnit !== undefined && recurring === false) {
        throw new InvalidAutomationIntervalCarrierError("intervalUnit carrier \u5FC5\u987B\u4F7F\u7528 recurring=true");
    }
    if (intervalUnit !== undefined && typeof maxRuns === "number") {
        throw new InvalidAutomationIntervalCarrierError("intervalUnit carrier \u4E0D\u80FD\u4E0E\u6709\u9650 maxRuns \u540C\u65F6\u63D0\u4EA4");
    }
}
export function forceIntervalCarrierRecurring(params: LCodeAutomationUpdateParams): LCodeAutomationUpdateParams {
    return { ...params, recurring: true, maxRuns: null };
}
