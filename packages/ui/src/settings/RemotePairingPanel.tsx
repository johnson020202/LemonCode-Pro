import { useCallback, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog.js";
import type { RemotePairingStateEvent } from "@/settings/remoteControlBridge.js";
import { RemotePairingQrCode } from "@/settings/RemotePairingQrCode.js";
import { formatDateTime } from "@/settings/automationFormat.js";
import { Button } from "@/components/ui/button.js";
import { toast } from "@/components/ui/toast.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { StatusDot } from "@/settings/StatusDot.js";
import { RemotePairingDeviceRequest } from "./RemotePairingDeviceRequest.js";
interface RemotePairingPanelProps {
    canStart: boolean;
    noMirrorTargetHint: string;
    pairing: RemotePairingStateEvent | null;
    pairingUrl: string | null;
    startingPairing: boolean;
    stoppingPairing: boolean;
    onStart: () => Promise<void>;
    onStop: () => Promise<void>;
    onDecide: (requestId: string, accept: boolean) => Promise<void>;
}
type PairingDotTone = "green" | "amber" | "red" | "subtle";
function resolvePanelPhase(pairing: RemotePairingStateEvent | null): { state: "unknown" | "idle" | "waiting" | "pairing" | "bridged" | "reconnecting" | "error"; tone: PairingDotTone; } {
    if (!pairing)
        return { state: "unknown", tone: "subtle" };
    if (pairing.state === "stopped")
        return { state: "idle", tone: "subtle" };
    if (pairing.state === "bridged")
        return { state: "bridged", tone: "green" };
    if (pairing.state === "error")
        return { state: "error", tone: "red" };
    return { state: pairing.state, tone: "amber" };
}
const REMOTE_PAIRING_ERROR_MESSAGE_IDS: Record<string, string> = {
    ROOM_INVALIDATED: "settings.remoteControl.pairing.error.roomInvalidated",
    ACCESS_KEY_REJECTED: "settings.remoteControl.pairing.error.accessKeyRejected",
    MIRROR_TARGET_MISSING: "settings.remoteControl.pairing.error.mirrorTargetMissing",
    FRAME_PROTOCOL_VIOLATION: "settings.remoteControl.pairing.error.frameProtocolViolation",
    REMOTE_SESSION_MISSING: "settings.remoteControl.pairing.error.remoteSessionMissing",
    REMOTE_SESSION_OFFLINE: "settings.remoteControl.pairing.error.remoteSessionOffline",
    REMOTE_SESSION_WINDOW_MISMATCH: "settings.remoteControl.pairing.error.remoteSessionWindowMismatch",
    REMOTE_WORKSPACE_IDENTITY_MISMATCH: "settings.remoteControl.pairing.error.remoteWorkspaceIdentityMismatch",
    ATTACH_FAILED: "settings.remoteControl.pairing.error.attachFailed",
    ROOM_REGENERATION_FAILED: "settings.remoteControl.pairing.error.roomRegenerationFailed",
    WORKER_BASE_URL_INVALID: "settings.remoteControl.pairing.error.workerBaseUrlInvalid",
    ACCESS_KEY_MISSING: "settings.remoteControl.pairing.error.accessKeyMissing",
};
function describeRemotePairingError(code: string, intl: ReturnType<typeof useLCodeIntl>["intl"]): string {
    const messageId = REMOTE_PAIRING_ERROR_MESSAGE_IDS[code];
    if (messageId) {
        return intl.formatMessage({ id: messageId });
    }
    return intl.formatMessage({ id: "settings.remoteControl.pairing.error.unknown" }, { code });
}
export function RemotePairingPanel({ canStart, noMirrorTargetHint, pairing, pairingUrl, startingPairing, stoppingPairing, onStart, onStop, onDecide, }: RemotePairingPanelProps) {
    const { intl } = useLCodeIntl();
    const [restartConfirmOpen, setRestartConfirmOpen] = useState(false);
    const phase = resolvePanelPhase(pairing);
    const busy = startingPairing || stoppingPairing;
    const handleCopyLink = useCallback(async () => {
        if (!pairingUrl)
            return;
        if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
            toast(intl.formatMessage({ id: "settings.remoteControl.pairing.copyFailed" }));
            return;
        }
        try {
            await navigator.clipboard.writeText(pairingUrl);
            toast(intl.formatMessage({ id: "settings.remoteControl.pairing.copiedToast" }));
        }
        catch {
            toast(intl.formatMessage({ id: "settings.remoteControl.pairing.copyFailed" }));
        }
    }, [intl, pairingUrl]);
    const statusLabel = intl.formatMessage({
        id: phase.state === "idle"
            ? "settings.remoteControl.pairing.status.idle"
            : `settings.remoteControl.pairing.status.${phase.state}`,
    });
    const expiresAt = pairing?.expiresAt;
    const pendingDevices = pairing?.pendingDevices ?? (pairing?.pendingDevice ? [pairing.pendingDevice] : []);
    const sharedQr = pairing?.multiDevice && pairingUrl && !!expiresAt && expiresAt > Date.now();
    return (<div className="space-y-3 @container" data-testid="remote-control-pairing-panel">
      <div className="flex items-center gap-2" data-testid="remote-control-pairing-status">
        <StatusDot tone={phase.tone} spinning={phase.state === "waiting" && !busy}/>
        <span className="text-ui-base font-medium text-foreground">{statusLabel}</span>
        {expiresAt && (phase.state === "waiting" || phase.state === "pairing" || sharedQr) ? (<span className="text-ui-base text-foreground-subtle">
            {intl.formatMessage({ id: "settings.remoteControl.pairing.expiresAt" }, { time: formatDateTime(expiresAt), })}
          </span>) : null}
      </div>
      {phase.state === "unknown" ? (<div className="flex flex-col items-start gap-2">
          <p className="text-ui-base text-foreground-subtle">
            {intl.formatMessage({ id: "settings.remoteControl.pairing.unknownDescription" })}
          </p>
          {!canStart ? (<p className="text-ui-base text-foreground-subtle">{noMirrorTargetHint}</p>) : null}
          <Button type="button" size="lg" disabled={busy || !canStart} onClick={() => setRestartConfirmOpen(true)}>
            {startingPairing ? (<LoaderCircle className="size-4 animate-spin" aria-hidden="true"/>) : null}
            {intl.formatMessage({ id: "settings.remoteControl.pairing.start" })}
          </Button>
        </div>) : null}
      {phase.state === "idle" ? (<div className="flex flex-col items-start gap-2">
          {!canStart ? (<p className="text-ui-base text-foreground-subtle">{noMirrorTargetHint}</p>) : (<p className="text-ui-base text-foreground-subtle">
              {intl.formatMessage({ id: "settings.remoteControl.pairing.idleDescription" })}
            </p>)}
          <Button type="button" size="lg" disabled={busy || !canStart} onClick={() => void onStart()}>
            {startingPairing ? (<LoaderCircle className="size-4 animate-spin" aria-hidden="true"/>) : null}
            {intl.formatMessage({ id: "settings.remoteControl.pairing.start" })}
          </Button>
        </div>) : null}
      {phase.state === "waiting" || sharedQr ? (pairingUrl ? (<div className="flex flex-col gap-3 @lg:flex-row @lg:items-start @lg:gap-5">
            <div className="self-center @lg:self-start">
              <RemotePairingQrCode url={pairingUrl}/>
            </div>
            <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
              <p className="text-ui-base text-foreground-subtle">
                {intl.formatMessage({
                id: pairing?.multiDevice === false
                    ? "settings.remoteControl.pairing.legacyHint"
                    : "settings.remoteControl.pairing.qrHint",
            })}
              </p>
              
              <code className="max-w-full truncate rounded bg-surface px-2 py-1 text-ui-xs font-mono text-foreground-subtle" data-testid="remote-control-pairing-url">
                {pairingUrl}
              </code>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="lg" variant="outline" disabled={busy} onClick={() => void handleCopyLink()}>
                  {intl.formatMessage({ id: "settings.remoteControl.pairing.copyLink" })}
                </Button>
                <Button type="button" size="lg" variant="outline" disabled={busy || !canStart} onClick={() => void onStart()}>
                  {startingPairing ? (<LoaderCircle className="size-4 animate-spin" aria-hidden="true"/>) : null}
                  {intl.formatMessage({ id: "settings.remoteControl.pairing.refreshQr" })}
                </Button>
                <Button type="button" size="lg" variant="destructive" disabled={stoppingPairing} onClick={() => void onStop()}>
                  {stoppingPairing ? (<LoaderCircle className="size-4 animate-spin" aria-hidden="true"/>) : null}
                  {intl.formatMessage({ id: "settings.remoteControl.pairing.stop" })}
                </Button>
              </div>
            </div>
          </div>) : (<div className="flex flex-col items-start gap-2">
            
            <p className="text-ui-base text-foreground-subtle">
              {intl.formatMessage({ id: "settings.remoteControl.pairing.staleHint" })}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="lg" disabled={busy || !canStart} onClick={() => void onStart()}>
                {startingPairing ? (<LoaderCircle className="size-4 animate-spin" aria-hidden="true"/>) : null}
                {intl.formatMessage({ id: "settings.remoteControl.pairing.refreshQr" })}
              </Button>
              <Button type="button" size="lg" variant="destructive" disabled={stoppingPairing} onClick={() => void onStop()}>
                {stoppingPairing ? (<LoaderCircle className="size-4 animate-spin" aria-hidden="true"/>) : null}
                {intl.formatMessage({ id: "settings.remoteControl.pairing.stop" })}
              </Button>
            </div>
          </div>)) : null}
      {pendingDevices.map((pendingDevice) => (<RemotePairingDeviceRequest key={pendingDevice.requestId} pendingDevice={pendingDevice} busy={busy} onDecide={onDecide}/>))}
      {pairing?.multiDevice &&
            !sharedQr &&
            ["bridged", "reconnecting", "pairing"].includes(phase.state) ? (<div className="flex flex-col items-start gap-2">
          <p className="text-ui-base text-foreground-subtle">
            {intl.formatMessage({ id: "settings.remoteControl.pairing.staleHint" })}
          </p>
          <Button type="button" size="lg" variant="outline" disabled={busy || !canStart} onClick={() => void onStart()}>
            {intl.formatMessage({ id: "settings.remoteControl.pairing.refreshQr" })}
          </Button>
        </div>) : null}
      {pairing?.connections?.length ? (<ul className="space-y-2" data-testid="remote-control-connections">
          {pairing.connections.map((device) => (<li key={device.deviceId} className="flex min-w-0 items-center gap-2 rounded-lg border border-border px-3 py-2">
              <StatusDot tone={device.connected ? "green" : "amber"}/>
              <span className="min-w-0 flex-1 truncate text-ui-base">
                {device.deviceName ||
                    intl.formatMessage({ id: "settings.remoteControl.pairing.unknownDevice" })}
              </span>
              <span className="text-ui-xs text-foreground-subtle">
                {intl.formatMessage({
                    id: device.connected
                        ? "settings.remoteControl.pairing.deviceConnected"
                        : "settings.remoteControl.pairing.deviceReconnecting",
                })}
              </span>
            </li>))}
        </ul>) : null}
      {phase.state === "reconnecting" && !sharedQr ? (<div className="flex flex-col items-start gap-2">
          
          <p className="text-ui-base text-foreground-subtle">
            {intl.formatMessage({ id: "settings.remoteControl.pairing.reconnectingDescription" })}
          </p>
          <Button type="button" size="lg" variant="destructive" disabled={busy} onClick={() => void onStop()}>
            {intl.formatMessage({ id: "settings.remoteControl.pairing.stop" })}
          </Button>
        </div>) : null}
      {phase.state === "bridged" && !sharedQr ? (<div className="flex flex-col items-start gap-2">
          <p className="text-ui-base text-foreground-subtle">
            {intl.formatMessage({ id: "settings.remoteControl.pairing.bridgedDescription" })}
          </p>
          <Button type="button" size="lg" variant="destructive" disabled={stoppingPairing} onClick={() => void onStop()}>
            {stoppingPairing ? (<LoaderCircle className="size-4 animate-spin" aria-hidden="true"/>) : null}
            {intl.formatMessage({ id: "settings.remoteControl.pairing.stop" })}
          </Button>
        </div>) : null}
      {phase.state === "error" ? (<div className="flex flex-col items-start gap-2">
          {pairing?.error ? (<p className="text-ui-base text-destructive">
              {describeRemotePairingError(pairing.error, intl)}
            </p>) : null}
          <Button type="button" size="lg" disabled={busy} onClick={() => void onStart()}>
            {startingPairing ? (<LoaderCircle className="size-4 animate-spin" aria-hidden="true"/>) : null}
            {intl.formatMessage({ id: "settings.remoteControl.pairing.retry" })}
          </Button>
        </div>) : null}
      <AlertDialog open={restartConfirmOpen} onOpenChange={setRestartConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {intl.formatMessage({ id: "settings.remoteControl.pairing.restartConfirmTitle" })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {intl.formatMessage({ id: "settings.remoteControl.pairing.restartConfirmDescription", })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{intl.formatMessage({ id: "common.cancel" })}</AlertDialogCancel>
            <AlertDialogAction onClick={(event) => { event.preventDefault(); setRestartConfirmOpen(false); void onStart(); }}>
              {intl.formatMessage({ id: "settings.remoteControl.pairing.restartConfirmAction" })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>);
}
