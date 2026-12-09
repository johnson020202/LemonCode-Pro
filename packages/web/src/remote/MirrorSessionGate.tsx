import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { PairingDeepLinkRoute } from "./pairingDeepLink.js";
import type { PairingFailureKey } from "./pairingFrames.js";
import type { MobileDataServices } from "./pairingSockets.js";
import { buildDataSocketUrl, connectBridgedDataSocket, MobileBridgeError, probeRemoteBridgeNow } from "./pairingSockets.js";
import { MobilePairingPage } from "./MobilePairingPage.js";
import { createRetryDelay, CREDENTIAL_DEATH_KEYS, DATA_SOCKET_RETRY_DEADLINE_MS, DATA_SOCKET_RETRY_DELAY_MS, DATA_SOCKET_RETRY_KEYS, retirePairingCredentialOnFailure } from "./mirrorReconnect.js";
import { loadStoredPairingCredential, saveStoredPairingCredential } from "./pairingCredentialStore.js";
interface ConnectedMirror { services: MobileDataServices; generation: number; credential: string; roomId: string; }
type MirrorConnectionState = { kind: "pairing"; } | ({ kind: "connected" | "reconnecting" | "failed"; } & ConnectedMirror);
export function MirrorSessionGate({ route, renderWorkspace, }: { route: PairingDeepLinkRoute; renderWorkspace: (services: MobileDataServices, navigationKey: string) => ReactNode; }) {
    const [state, setState] = useState<MirrorConnectionState>({ kind: "pairing" });
    const stateRef = useRef(state);
    stateRef.current = state;
    const generationRef = useRef(0);
    const credentialRef = useRef<string | null>(null);
    const roomIdRef = useRef<string | null>(route.roomId);
    const mountedRef = useRef(true);
    const reconnectRef = useRef<(roomId: string, credential: string) => void>(() => { });
    const wakeRetryRef = useRef<(() => void) | null>(null);
    const markDead = useCallback((key: PairingFailureKey, credential: string) => {
        retirePairingCredentialOnFailure(key, roomIdRef.current ?? "", credential);
        credentialRef.current = null;
        generationRef.current += 1;
        setState((current) => current.kind === "pairing" ? current : { ...current, kind: "failed" });
    }, []);
    const handleDisconnect = useCallback((generation: number, key: PairingFailureKey, credential: string, roomId: string) => {
        if (!mountedRef.current || generationRef.current !== generation)
            return;
        if (CREDENTIAL_DEATH_KEYS.has(key)) {
            markDead(key, credential);
            return;
        }
        if (!DATA_SOCKET_RETRY_KEYS.has(key)) {
            generationRef.current += 1;
            setState((current) => current.kind === "pairing" ? current : { ...current, kind: "failed" });
            return;
        }
        reconnectRef.current(roomId, credential);
    }, [markDead]);
    reconnectRef.current = (roomId, credential) => {
        const generation = ++generationRef.current;
        const retryDelay = createRetryDelay();
        wakeRetryRef.current = retryDelay.wake;
        setState((current) => current.kind === "pairing" ? current : { ...current, kind: "reconnecting" });
        void (async () => {
            const deadline = Date.now() + DATA_SOCKET_RETRY_DEADLINE_MS;
            for (;;) {
                try {
                    const currentCandidate = stateRef.current.kind !== "pairing" && stateRef.current.roomId === roomId
                        ? stateRef.current.services
                        : undefined;
                    const services = await connectBridgedDataSocket(
                        buildDataSocketUrl(roomId, credential, currentCandidate !== undefined),
                        (key) => handleDisconnect(generation, key, credential, roomId),
                        currentCandidate,
                    );
                    if (!mountedRef.current || generationRef.current !== generation) {
                        if (services !== currentCandidate) {
                            services.dispose?.(new Error("Superseded mirror connection"));
                        }
                        return;
                    }
                    const previous = stateRef.current;
                    const stored = loadStoredPairingCredential();
                    if (stored?.deviceCredential === credential && stored.roomId !== roomId) {
                        saveStoredPairingCredential({ ...stored, roomId });
                    }
                    credentialRef.current = credential;
                    roomIdRef.current = roomId;
                    if (previous.kind !== "pairing" && previous.services === services) {
                        setState({
                            kind: "connected",
                            services: previous.services,
                            generation,
                            credential,
                            roomId,
                        });
                        window.dispatchEvent(new Event("online"));
                        return;
                    }
                    if (previous.kind !== "pairing" &&
                        previous.roomId === roomId &&
                        typeof previous.services.adoptConnectionFrom === "function") {
                        previous.services.adoptConnectionFrom(services);
                        setState({
                            kind: "connected",
                            services: previous.services,
                            generation,
                            credential,
                            roomId,
                        });
                        window.dispatchEvent(new Event("online"));
                        return;
                    }
                    if (previous.kind !== "pairing") {
                        previous.services.dispose?.(new Error("Mirror connection replaced"));
                    }
                    setState({ kind: "connected", services, generation, credential, roomId });
                    return;
                }
                catch (error) {
                    const key = error instanceof MobileBridgeError ? error.key : "network";
                    if (!mountedRef.current || generationRef.current !== generation)
                        return;
                    if (CREDENTIAL_DEATH_KEYS.has(key)) {
                        markDead(key, credential);
                        return;
                    }
                    if (!DATA_SOCKET_RETRY_KEYS.has(key) ||
                        deadline - Date.now() <= DATA_SOCKET_RETRY_DELAY_MS) {
                        break;
                    }
                    await retryDelay.wait();
                }
            }
            if (wakeRetryRef.current === retryDelay.wake)
                wakeRetryRef.current = null;
            retryDelay.cancel();
            if (mountedRef.current && generationRef.current === generation) {
                setState((current) => current.kind === "pairing" ? current : { ...current, kind: "failed" });
            }
        })();
    };
    const handleInitialConnected = useCallback((services: MobileDataServices) => {
        const stored = loadStoredPairingCredential();
        if (!stored || !roomIdRef.current) {
            services.dispose?.(new Error("Mirror credential unavailable"));
            return;
        }
        const generation = ++generationRef.current;
        credentialRef.current = stored.deviceCredential;
        setState({
            kind: "connected",
            services,
            generation,
            credential: stored.deviceCredential,
            roomId: roomIdRef.current,
        });
        if (window.location.hash) {
            window.history.replaceState(null, "", window.location.pathname + window.location.search);
        }
    }, []);
    const handleInitialDisconnected = useCallback((key: PairingFailureKey) => {
        const current = stateRef.current;
        if (current.kind !== "connected" || !credentialRef.current)
            return;
        handleDisconnect(current.generation, key, current.credential, current.roomId);
    }, [handleDisconnect]);
    useEffect(() => {
        const recover = () => {
            const current = stateRef.current;
            if (current.kind === "pairing")
                return;
            if (current.kind === "connected") {
                probeRemoteBridgeNow();
                return;
            }
            if (!credentialRef.current)
                return;
            if (current.kind === "reconnecting") {
                wakeRetryRef.current?.();
                return;
            }
            reconnectRef.current(current.roomId, current.credential);
        };
        const handleVisible = () => {
            if (document.visibilityState === "visible")
                recover();
        };
        document.addEventListener("visibilitychange", handleVisible);
        window.addEventListener("online", recover);
        return () => {
            document.removeEventListener("visibilitychange", handleVisible);
            window.removeEventListener("online", recover);
        };
    }, []);
    useEffect(() => () => {
        mountedRef.current = false;
        generationRef.current += 1;
        const current = stateRef.current;
        if (current.kind !== "pairing") {
            current.services.dispose?.(new Error("Mirror page closed"));
        }
    }, []);
    const retry = useCallback(() => {
        const current = stateRef.current;
        if (current.kind !== "failed" || !credentialRef.current)
            return;
        reconnectRef.current(current.roomId, current.credential);
    }, []);
    if (state.kind === "pairing") {
        return (<MobilePairingPage route={route} onConnected={handleInitialConnected} onDisconnected={handleInitialDisconnected}/>);
    }
    const navigationKey = `lcode:mobile-mirror-navigation:v1:${state.roomId}`;
    return (<div className="h-dvh w-screen">
      <div key={state.roomId} className="h-full">
        {renderWorkspace(state.services, navigationKey)}
      </div>
      {state.kind !== "connected" ? (<div className="pointer-events-none fixed inset-x-3 bottom-4 z-50 flex justify-center" role="status">
          <div className="pointer-events-auto flex max-w-lg items-center gap-3 rounded-xl border border-card-border bg-card px-4 py-3 text-ui-xs text-foreground shadow-xl" data-testid="mobile-mirror-connection-status">
            <span>
              {state.kind === "reconnecting"
                ? "\u8FDE\u63A5\u5DF2\u65AD\u5F00\uFF0C\u6B63\u5728\u539F\u9875\u9762\u6062\u590D\u2026"
                : credentialRef.current
                    ? "\u8FDE\u63A5\u5C1A\u672A\u6062\u590D\uFF0C\u5F53\u524D\u9875\u9762\u5DF2\u4FDD\u7559\u3002"
                    : "\u8BBE\u5907\u6388\u6743\u5DF2\u5931\u6548\uFF0C\u8BF7\u91CD\u65B0\u626B\u7801\u914D\u5BF9\u3002"}
            </span>
            {state.kind === "failed" && credentialRef.current ? (<button type="button" className="shrink-0 rounded-md border border-border px-2 py-1" onClick={retry}>
                重试
              </button>) : null}
          </div>
        </div>) : null}
    </div>);
}
