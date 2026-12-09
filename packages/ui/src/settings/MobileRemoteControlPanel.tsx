import { LoaderCircle, MonitorSmartphone, Settings2, QrCode } from "lucide-react";
import { useCallback, useMemo } from "react";
import { toast } from "@/components/ui/toast.js";
import { Button } from "@/components/ui/button.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { usePlatform } from "@/hooks/usePlatform.js";
import { useRemoteControl } from "@/hooks/useRemoteControl.js";
import { logger } from "@/logger.js";
import { startUserAction } from "@/lib/userActionTelemetry.js";
import { RemotePairingPanel } from "@/settings/RemotePairingPanel.js";
import { buildRemotePairingMirrorTarget, type RemotePairingStartResult } from "@/settings/remoteControlBridge.js";
export interface RemoteControlMirrorWorkspace {
    remoteSessionId?: string | null;
    workspacePath?: string | null;
    workspaceIdentity?: string | null;
}
export function MobileRemoteControlPanel({ mirrorWorkspace, onOpenSettings, }: { mirrorWorkspace?: RemoteControlMirrorWorkspace; onOpenSettings?: () => void; } = {}) {
    const { intl } = useLCodeIntl();
    const platform = usePlatform();
    const { bridge, config, configLoading, pairing, pairingUrl, startingPairing, stoppingPairing, startPairing, stopPairing, decidePairing, } = useRemoteControl(platform);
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
    return (<div className="flex flex-col gap-3 p-4" data-testid="mobile-remote-control-panel">
      <div className="flex items-start gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface">
          <MonitorSmartphone className="size-5 text-foreground"/>
        </div>
        <div className="min-w-0">
          <div className="text-ui-base font-semibold text-foreground">
            {intl.formatMessage({ id: "remoteControl.quick.title" })}
          </div>
          <p className="mt-0.5 text-ui-sm text-foreground-subtle">
            {intl.formatMessage({ id: "remoteControl.quick.description" })}
          </p>
        </div>
      </div>
      <div className="rounded-xl border border-border bg-surface px-3 py-3">
        <div className="flex items-center gap-2">
          <QrCode className="size-4 text-foreground"/>
          <span className="text-ui-base font-medium text-foreground">
            {intl.formatMessage({ id: "remoteControl.quick.scanTitle" })}
          </span>
        </div>
        <p className="mt-1 text-ui-sm text-foreground-subtle">
          {intl.formatMessage({ id: "remoteControl.quick.scanDescription" })}
        </p>
        <div className="mt-3">
          {bridge ? (configLoading ? (<div className="flex items-center gap-2 text-ui-base text-foreground-subtle">
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true"/>
                {intl.formatMessage({ id: "common.loading" })}
              </div>) : config?.enabled ? (<RemotePairingPanel canStart={canStart} noMirrorTargetHint={intl.formatMessage({ id: "settings.remoteControl.pairing.noMirrorTarget", })} pairing={pairing} pairingUrl={pairingUrl} startingPairing={startingPairing} stoppingPairing={stoppingPairing} onStart={handleStartPairing} onStop={handleStopPairing} onDecide={handleDecidePairing}/>) : (<p className="text-ui-base text-foreground-subtle">
                {intl.formatMessage({ id: "remoteControl.quick.disabledHint" })}
              </p>)) : (<p className="text-ui-base text-foreground-subtle">
              {intl.formatMessage({ id: "settings.remoteControl.unavailable" })}
            </p>)}
        </div>
      </div>
      {onOpenSettings ? (<Button type="button" variant="ghost" size="sm" className="self-start gap-1.5 text-foreground-subtle" onClick={onOpenSettings}>
          <Settings2 className="size-4"/>
          {intl.formatMessage({ id: "remoteControl.quick.openSettings" })}
        </Button>) : null}
    </div>);
}
