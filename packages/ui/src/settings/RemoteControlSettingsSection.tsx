import { useCallback, useMemo } from "react";
import { toast } from "@/components/ui/toast.js";
import { usePlatform } from "@/hooks/usePlatform.js";
import { useRemoteControl } from "@/hooks/useRemoteControl.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { logger } from "@/logger.js";
import { startUserAction } from "@/lib/userActionTelemetry.js";
import { RemoteControlConnectionSettings } from "@/settings/RemoteControlConnectionSettings.js";
import { RemoteControlSecuritySettings } from "@/settings/RemoteControlSecuritySettings.js";
import { RemotePairingPanel } from "@/settings/RemotePairingPanel.js";
import { buildRemotePairingMirrorTarget, type RemotePairingStartResult } from "@/settings/remoteControlBridge.js";
export interface RemoteControlMirrorWorkspace {
    remoteSessionId?: string | null;
    workspacePath?: string | null;
    workspaceIdentity?: string | null;
}
export function RemoteControlSettingsSection({ mirrorWorkspace, }: { mirrorWorkspace?: RemoteControlMirrorWorkspace; } = {}) {
    const { intl } = useLCodeIntl();
    const platform = usePlatform();
    const { bridge, config, configLoading, configSaving, pairing, pairingUrl, startingPairing, stoppingPairing, devices, devicesLoading, deviceActionPendingId, testingConnection, refreshDevices, saveConfig, startPairing, stopPairing, decidePairing, revokeDevice, testConnection, } = useRemoteControl(platform);
    const mirrorTarget = useMemo(() => buildRemotePairingMirrorTarget(mirrorWorkspace ?? {}), [mirrorWorkspace]);
    const canStart = mirrorTarget !== null;
    const handleStartPairing = useCallback(async () => {
        const trace = startUserAction({ featureId: "settings.remoteControl", action: "pairing_start", trigger: "button", });
        const result: RemotePairingStartResult | null = await startPairing(mirrorTarget ? { target: mirrorTarget } : undefined);
        if (!result) {
            trace.fail({ failureStage: "capability_missing" });
            return;
        }
        if (result.success) {
            trace.complete({ resultSource: "platform_result" });
            return;
        }
        trace.fail({ failureStage: "pairing_start_failed" });
        toast(intl.formatMessage({ id: "settings.remoteControl.pairing.startFailed" }, { error: result.error }));
    }, [intl, mirrorTarget, startPairing]);
    const handleStopPairing = useCallback(async () => {
        const trace = startUserAction({ featureId: "settings.remoteControl", action: "pairing_stop", trigger: "button", });
        try {
            await stopPairing();
            trace.complete({ resultSource: "platform_result" });
        }
        catch (error) {
            trace.fail({ failureStage: "pairing_stop_failed" });
            logger.warn("[remote-control] \u505C\u6B62\u914D\u5BF9\u5931\u8D25", { error: error instanceof Error ? error.message : String(error), });
            toast(intl.formatMessage({ id: "settings.remoteControl.pairing.stopFailed" }));
        }
    }, [intl, stopPairing]);
    const handleDecidePairing = useCallback(async (requestId: string, accept: boolean) => {
        const trace = startUserAction({ featureId: "settings.remoteControl", action: "pairing_decide", trigger: "button", });
        try {
            await decidePairing(requestId, accept);
            trace.complete({ resultSource: "platform_result" });
        }
        catch (error) {
            trace.fail({ failureStage: "pairing_decide_failed" });
            logger.warn("[remote-control] \u914D\u5BF9\u88C1\u51B3\u63D0\u4EA4\u5931\u8D25", { error: error instanceof Error ? error.message : String(error), });
            toast(intl.formatMessage({ id: "settings.remoteControl.pairing.decideFailed" }));
        }
    }, [decidePairing, intl]);
    if (!bridge) {
        return (<div className="rounded-lg border border-border bg-surface px-4 py-3 text-ui-base text-foreground-subtle">
        {intl.formatMessage({ id: "settings.remoteControl.unavailable" })}
      </div>);
    }
    return (<div className="space-y-5">
      <section className="space-y-3">
        <div className="text-ui-base font-medium text-foreground-subtle">
          {intl.formatMessage({ id: "settings.remoteControl.pairing.section" })}
        </div>
        {configLoading ? (<p className="text-ui-base text-foreground-subtle">
            {intl.formatMessage({ id: "common.loading" })}
          </p>) : config?.enabled ? (<RemotePairingPanel canStart={canStart} noMirrorTargetHint={intl.formatMessage({ id: "settings.remoteControl.pairing.noMirrorTarget", })} pairing={pairing} pairingUrl={pairingUrl} startingPairing={startingPairing} stoppingPairing={stoppingPairing} onStart={handleStartPairing} onStop={handleStopPairing} onDecide={handleDecidePairing}/>) : (<p className="text-ui-base text-foreground-subtle">
            {intl.formatMessage({ id: "remoteControl.quick.disabledHint" })}
          </p>)}
      </section>
      <section className="space-y-3">
        <RemoteControlConnectionSettings config={config} configLoading={configLoading} configSaving={configSaving} saveConfig={saveConfig} testConnection={testConnection} testingConnection={testingConnection} testSupported={bridge.testRemoteControlConnection !== undefined}/>
      </section>
      <section className="space-y-3">
        <div className="text-ui-base font-medium text-foreground-subtle">
          {intl.formatMessage({ id: "settings.remoteControl.security.section" })}
        </div>
        <RemoteControlSecuritySettings config={config} configLoading={configLoading} configSaving={configSaving} saveConfig={saveConfig} devices={devices} devicesLoading={devicesLoading} deviceActionPendingId={deviceActionPendingId} refreshDevices={refreshDevices} revokeDevice={revokeDevice}/>
      </section>
    </div>);
}
