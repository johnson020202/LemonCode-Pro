import { useEffect, useRef, useState, type ReactNode } from "react";
import type { PairingDeepLinkRoute } from "./pairingDeepLink.js";
import { loadStoredPairingCredential, saveStoredPairingCredential } from "./pairingCredentialStore.js";
import type { PairingFailureKey } from "./pairingFrames.js";
import { createRetryDelay, CREDENTIAL_DEATH_KEYS, DATA_SOCKET_RETRY_DEADLINE_MS, DATA_SOCKET_RETRY_DELAY_MS, DATA_SOCKET_RETRY_KEYS, retirePairingCredentialOnFailure, shouldFallbackToPairingCapability } from "./mirrorReconnect.js";
import { buildDataSocketUrl, buildPairingSocketUrl, connectBridgedDataSocket, MobileBridgeError, openPairingSocket, type MobileDataServices, type PairingSocketOutcome } from "./pairingSockets.js";
type PairingPhase = { kind: "connecting"; } | { kind: "waiting-confirm"; } | { kind: "bridging"; } | { kind: "failed"; key: PairingFailureKey; detail?: string; };
const RETRYABLE_KEYS: ReadonlySet<PairingFailureKey> = new Set([ "network", "timeout", "heartbeat", "bridge-timeout", "busy", ]);
const PAIRING_COPY = {
    "zh-CN": {
        documentTitle: "LCode \u8FDC\u7A0B\u914D\u5BF9",
        connecting: "\u6B63\u5728\u8FDE\u63A5\u914D\u5BF9\u901A\u9053\u2026",
        waitingTitle: "\u7B49\u5F85\u684C\u9762\u786E\u8BA4",
        waitingHint: "\u8BF7\u5728\u684C\u9762\u7AEF\u300C\u8FDC\u7A0B\u63A7\u5236\u300D\u9762\u677F\u9009\u62E9\u201C\u5141\u8BB8\u6B64\u8BBE\u5907\u201D\u3002",
        bridgingTitle: "\u53CC\u65B9\u6388\u6743\u5B8C\u6210,\u6B63\u5728\u63A5\u5165\u5DE5\u4F5C\u533A\u2026",
        failedTitle: "\u914D\u5BF9\u5931\u8D25",
        staleLinkHint: "\u8BF7\u5728\u684C\u9762\u7AEF\u91CD\u65B0\u751F\u6210\u914D\u5BF9\u94FE\u63A5(\u626B\u7801\u6216\u590D\u5236\u94FE\u63A5)\u540E\u518D\u8BD5\u3002",
        retryHint: "\u53EF\u70B9\u51FB\u91CD\u8BD5;\u82E5\u4ECD\u5931\u8D25,\u8BF7\u5728\u684C\u9762\u7AEF\u91CD\u65B0\u751F\u6210\u914D\u5BF9\u94FE\u63A5\u3002",
        retry: "\u91CD\u8BD5",
    },
    "en-US": {
        documentTitle: "LCode Remote Pairing",
        connecting: "Connecting to the pairing channel\u2026",
        waitingTitle: "Waiting for desktop confirmation",
        waitingHint: "Choose \u201CAllow this device\u201D in the desktop Remote Control panel.",
        bridgingTitle: "Authorized. Connecting to your workspace\u2026",
        failedTitle: "Pairing failed",
        staleLinkHint: "Generate a new pairing link (QR code or copied URL) on the desktop and try again.",
        retryHint: "You can retry; if it keeps failing, generate a new pairing link on the desktop.",
        retry: "Retry",
    },
} as const;
type PairingLocale = keyof typeof PAIRING_COPY;
const FAILURE_COPY: Record<PairingFailureKey, Record<PairingLocale, string>> = {
    network: { "zh-CN": "\u7F51\u7EDC\u8FDE\u63A5\u5931\u8D25\u3002", "en-US": "Network connection failed." },
    timeout: { "zh-CN": "\u7B49\u5F85\u8D85\u65F6\u3002", "en-US": "Timed out while waiting." },
    auth: {
        "zh-CN": "\u914D\u5BF9\u51ED\u636E\u65E0\u6548\u3001\u5DF2\u88AB\u4F7F\u7528\u6216\u5DF2\u8FC7\u671F\u3002",
        "en-US": "The pairing credential is invalid, already used, or expired.",
    },
    protocol: { "zh-CN": "\u8FDE\u63A5\u51FA\u73B0\u534F\u8BAE\u8FDD\u89C4\u3002", "en-US": "A protocol violation occurred." },
    "room-missing": {
        "zh-CN": "\u914D\u5BF9\u623F\u95F4\u4E0D\u5B58\u5728,\u94FE\u63A5\u53EF\u80FD\u5DF2\u5931\u6548\u3002",
        "en-US": "The pairing room does not exist; the link may be stale.",
    },
    expired: { "zh-CN": "\u914D\u5BF9\u94FE\u63A5\u5DF2\u8FC7\u671F\u3002", "en-US": "The pairing link has expired." },
    invalidated: {
        "zh-CN": "\u591A\u6B21\u914D\u5BF9\u5931\u8D25,\u623F\u95F4\u5DF2\u4F5C\u5E9F\u3002",
        "en-US": "Too many failed attempts; the room was invalidated.",
    },
    stopped: {
        "zh-CN": "\u684C\u9762\u5DF2\u505C\u6B62\u8FDC\u7A0B\u63A7\u5236,\u6216\u6B64\u8BBE\u5907\u5DF2\u88AB\u540A\u9500\u3002",
        "en-US": "Remote control was stopped on the desktop, or this device was revoked.",
    },
    revoked: {
        "zh-CN": "\u6B64\u8BBE\u5907\u7684\u6388\u6743\u5DF2\u88AB\u684C\u9762\u64A4\u9500\uFF0C\u8BF7\u91CD\u65B0\u914D\u5BF9\u3002",
        "en-US": "The desktop revoked this device. Pair it again to reconnect.",
    },
    busy: {
        "zh-CN": "\u8FDE\u63A5\u6682\u65F6\u88AB\u5360\u7528\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002",
        "en-US": "This connection is temporarily busy. Please try again shortly.",
    },
    heartbeat: { "zh-CN": "\u8FDE\u63A5\u5FC3\u8DF3\u8D85\u65F6\u3002", "en-US": "The connection heartbeat timed out." },
    "bridge-timeout": { "zh-CN": "\u5EFA\u7ACB\u6570\u636E\u901A\u9053\u8D85\u65F6\u3002", "en-US": "Timed out while establishing the data bridge.", },
    "invalid-link": {
        "zh-CN": "\u914D\u5BF9\u94FE\u63A5\u7F3A\u5C11\u6709\u6548\u51ED\u636E\u3002",
        "en-US": "This pairing link is missing a valid credential.",
    },
    rejected: { "zh-CN": "\u684C\u9762\u7AEF\u62D2\u7EDD\u4E86\u672C\u6B21\u914D\u5BF9\u3002", "en-US": "The desktop rejected this pairing." },
    "worker-error": { "zh-CN": "\u914D\u5BF9\u670D\u52A1\u8FD4\u56DE\u9519\u8BEF\u3002", "en-US": "The pairing service returned an error.", },
};
function resolvePairingLocale(): PairingLocale {
    if (typeof window !== "undefined" &&
        typeof (window as Window & { lemonAndroid?: { postMessage?: unknown; }; }).lemonAndroid
            ?.postMessage === "function") {
        return "zh-CN";
    }
    return /^zh\b/i.test(navigator.language) ? "zh-CN" : "en-US";
}
function outcomeToFailureKey(outcome: Exclude<PairingSocketOutcome, { kind: "accepted"; }>): PairingFailureKey {
    switch (outcome.kind) {
        case "rejected":
            return "rejected";
        case "worker-error":
            return "worker-error";
        case "failed":
            return outcome.key;
    }
}
export function MobilePairingPage({ route, onConnected, onDisconnected, }: { route: PairingDeepLinkRoute; onConnected: (services: MobileDataServices) => void; onDisconnected: (key: PairingFailureKey) => void; }) {
    const [phase, setPhase] = useState<PairingPhase>({ kind: "connecting" });
    const [retryCount, setRetryCount] = useState(0);
    const phaseRef = useRef(phase);
    const wakeRetryRef = useRef<(() => void) | null>(null);
    phaseRef.current = phase;
    const locale = resolvePairingLocale();
    const copy = PAIRING_COPY[locale];
    useEffect(() => {
        document.title = copy.documentTitle;
        document.documentElement.lang = locale;
    }, [copy.documentTitle, locale]);
    useEffect(() => {
        let disposed = false;
        const connectDataSocketOnce = async (roomId: string, deviceCredential: string): Promise<{ ok: true; } | { ok: false; key: PairingFailureKey; }> => {
            setPhase({ kind: "bridging" });
            let handedOff = false;
            try {
                const services = await connectBridgedDataSocket(buildDataSocketUrl(roomId, deviceCredential), (key) => {
                    if (!handedOff)
                        return;
                    retirePairingCredentialOnFailure(key, roomId, deviceCredential);
                    onDisconnected(key);
                });
                if (!disposed) {
                    const stored = loadStoredPairingCredential();
                    if (stored?.deviceCredential === deviceCredential && stored.roomId !== roomId) {
                        saveStoredPairingCredential({ ...stored, roomId });
                    }
                    handedOff = true;
                    onConnected(services);
                }
                return { ok: true };
            }
            catch (error) {
                return { ok: false, key: error instanceof MobileBridgeError ? error.key : "network" };
            }
        };
        const connectDataSocket = async (roomId: string, deviceCredential: string): Promise<{ ok: true; } | { ok: false; key: PairingFailureKey; }> => {
            const deadline = Date.now() + DATA_SOCKET_RETRY_DEADLINE_MS;
            const retryDelay = createRetryDelay();
            wakeRetryRef.current = retryDelay.wake;
            for (;;) {
                const result = await connectDataSocketOnce(roomId, deviceCredential);
                if (disposed || result.ok || !DATA_SOCKET_RETRY_KEYS.has(result.key)) {
                    return result;
                }
                if (deadline - Date.now() <= DATA_SOCKET_RETRY_DELAY_MS) {
                    return result;
                }
                await retryDelay.wait();
                if (disposed) {
                    return result;
                }
            }
        };
        const run = async (): Promise<void> => {
            const stored = loadStoredPairingCredential();
            const routeRoomId = route.roomId;
            if (stored && routeRoomId !== null) {
                const result = await connectDataSocket(routeRoomId, stored.deviceCredential);
                if (disposed || result.ok) {
                    return;
                }
                if (CREDENTIAL_DEATH_KEYS.has(result.key)) {
                    retirePairingCredentialOnFailure(result.key, stored.roomId, stored.deviceCredential);
                }
                if (!shouldFallbackToPairingCapability({
                    key: result.key,
                    storedRoomId: stored.roomId,
                    routeRoomId,
                    hasCapability: route.capability !== null,
                })) {
                    setPhase({ kind: "failed", key: result.key });
                    return;
                }
            }
            if (routeRoomId === null || route.capability === null) {
                setPhase({ kind: "failed", key: "invalid-link" });
                return;
            }
            setPhase({ kind: "connecting" });
            const outcome = await openPairingSocket(buildPairingSocketUrl(routeRoomId, route.capability), () => {
                if (!disposed) {
                    setPhase({ kind: "waiting-confirm" });
                }
            });
            if (disposed) {
                return;
            }
            if (outcome.kind !== "accepted") {
                setPhase({
                    kind: "failed",
                    key: outcomeToFailureKey(outcome),
                    detail: outcome.kind === "rejected"
                        ? outcome.reason
                        : outcome.kind === "worker-error"
                            ? outcome.message
                            : undefined,
                });
                return;
            }
            saveStoredPairingCredential({
                roomId: routeRoomId,
                deviceId: outcome.deviceId,
                deviceCredential: outcome.deviceCredential,
                grantedAt: Date.now(),
            });
            const result = await connectDataSocket(routeRoomId, outcome.deviceCredential);
            if (!disposed && !result.ok) {
                retirePairingCredentialOnFailure(result.key, routeRoomId, outcome.deviceCredential);
                setPhase({ kind: "failed", key: result.key });
            }
        };
        void run().catch((error: unknown) => {
            if (!disposed) {
                setPhase({
                    kind: "failed",
                    key: "network",
                    detail: error instanceof Error ? error.message : undefined,
                });
            }
        });
        return () => {
            disposed = true;
            wakeRetryRef.current?.();
            wakeRetryRef.current = null;
        };
    }, [route, onConnected, onDisconnected, retryCount]);
    useEffect(() => {
        const recover = () => {
            wakeRetryRef.current?.();
            if (phaseRef.current.kind !== "failed" || !RETRYABLE_KEYS.has(phaseRef.current.key))
                return;
            setRetryCount((count) => count + 1);
        };
        const visible = () => {
            if (document.visibilityState === "visible")
                recover();
        };
        window.addEventListener("online", recover);
        document.addEventListener("visibilitychange", visible);
        return () => {
            window.removeEventListener("online", recover);
            document.removeEventListener("visibilitychange", visible);
        };
    }, []);
    if (phase.kind === "failed") {
        return (<PairingShell>
        <div className="flex items-center gap-3">
          <span className="size-2 rounded-full bg-destructive"/>
          <h1 className="text-ui-xs font-medium">{copy.failedTitle}</h1>
        </div>
        <p className="mt-2 text-ui-xs/relaxed break-all text-foreground-subtle">
          {FAILURE_COPY[phase.key][locale]}
          {phase.detail ? ` ${phase.detail}` : ""}
        </p>
        <p className="mt-2 text-ui-xs/relaxed text-foreground-subtle">
          {RETRYABLE_KEYS.has(phase.key) ? copy.retryHint : copy.staleLinkHint}
        </p>
        {RETRYABLE_KEYS.has(phase.key) ? (<button type="button" className="mt-4 rounded-lg border border-border bg-surface px-3 py-2 text-ui-xs text-foreground-subtle hover:bg-surface-hover" onClick={() => setRetryCount((count) => count + 1)}>
            {copy.retry}
          </button>) : null}
      </PairingShell>);
    }
    const statusText = phase.kind === "connecting"
        ? copy.connecting
        : phase.kind === "waiting-confirm"
            ? copy.waitingTitle
            : copy.bridgingTitle;
    return (<PairingShell>
      <div className="flex items-center gap-3">
        <span className="size-2 animate-pulse rounded-full bg-primary"/>
        <h1 className="text-ui-xs font-medium">{statusText}</h1>
      </div>
      {phase.kind === "waiting-confirm" ? (<p className="mt-2 text-ui-xs/relaxed text-foreground-subtle">{copy.waitingHint}</p>) : null}
    </PairingShell>);
}
function PairingShell({ children }: { children: ReactNode; }) {
    return (<div className="bg-background text-foreground">
      
      <div className="mx-auto flex min-h-dvh w-full max-w-lg items-center px-4 py-4">
        <section className="w-full rounded-xl border border-card-border bg-card p-5">
          {children}
        </section>
      </div>
    </div>);
}
