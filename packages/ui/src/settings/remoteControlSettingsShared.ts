import { startUserAction, type UserActionTrigger } from "@/lib/userActionTelemetry.js";
import { toast } from "@/components/ui/toast.js";
import type { IntlInstance } from "@/i18n/IntlProvider.js";
import type { RemoteControlConfigPatch } from "@/settings/remoteControlBridge.js";
export const PAIRING_TTL_OPTIONS_MS = [300000, 600000, 1800000];
export const IDLE_DISCONNECT_OPTIONS_MS = [0, 900000, 1800000, 3600000, 14400000];
export function buildDurationOptions(current: number | undefined, options: number[]): number[] {
    if (current === undefined || options.includes(current)) {
        return options;
    }
    return [...options, current].sort((a, b) => a - b);
}
export function formatDurationMs(ms: number, intl: Pick<IntlInstance, "formatMessage">): string {
    return intl.formatMessage({ id: "settings.remoteControl.duration.minutes" }, { minutes: Math.round(ms / 60000) });
}
export async function commitRemoteControlConfig(options: {
    intl: Pick<IntlInstance, "formatMessage">;
    saveConfig: (patch: RemoteControlConfigPatch) => Promise<{ success: boolean; error?: string; }>;
    patch: RemoteControlConfigPatch;
    action: string;
    trigger: UserActionTrigger;
    successMessageId?: string;
    failureStage?: string;
}): Promise<boolean> {
    const trace = startUserAction({ featureId: "settings.remoteControl", action: options.action, trigger: options.trigger, });
    const result = await options.saveConfig(options.patch);
    if (result.success) {
        trace.complete({ resultSource: "platform_result" });
        if (options.successMessageId) {
            toast(options.intl.formatMessage({ id: options.successMessageId }));
        }
        return true;
    }
    trace.fail({ failureStage: options.failureStage ?? "settings_commit" });
    toast(result.error
        ? options.intl.formatMessage({ id: "settings.remoteControl.config.saveFailedWithReason" }, { error: result.error })
        : options.intl.formatMessage({ id: "settings.remoteControl.config.saveFailed" }));
    return false;
}
