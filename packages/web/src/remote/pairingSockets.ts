import { connectViaWebSocket, type WebSocketConnectionCloseEvent } from "@lcode/client";
import { describePairingClose, parsePairingControlFrame, type PairingFailureKey } from "./pairingFrames.js";
function resolveSameOriginWsUrl(pathWithQuery: string): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}${pathWithQuery}`;
}
export function buildPairingSocketUrl(roomId: string, capability: string): string {
  return resolveSameOriginWsUrl(
    `/ws/pair?roomId=${encodeURIComponent(roomId)}&auth=${encodeURIComponent(capability)}`,
  );
}
export function buildDataSocketUrl(roomId: string, deviceCredential: string): string {
  return resolveSameOriginWsUrl(
    `/ws?roomId=${encodeURIComponent(roomId)}&auth=${encodeURIComponent(deviceCredential)}`,
  );
}
export type MobileDataServices = Awaited<ReturnType<typeof connectViaWebSocket>>;
export type PairingSocketOutcome =
  | { kind: "accepted"; deviceId: string; deviceCredential: string }
  | { kind: "rejected"; reason?: string }
  | { kind: "worker-error"; message?: string }
  | { kind: "failed"; key: PairingFailureKey };
const PAIRING_SOCKET_TIMEOUT_MS = 10 * 60 * 1000;
export function openPairingSocket(url: string, onOpen: () => void): Promise<PairingSocketOutcome> {
  return new Promise((resolve) => {
    let settled = false;
    const ws = new WebSocket(url);
    const finish = (outcome: PairingSocketOutcome) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      try {
        ws.close();
      } catch {
      }
      resolve(outcome);
    };
    const timeout = setTimeout(
      () => finish({ kind: "failed", key: "timeout" }),
      PAIRING_SOCKET_TIMEOUT_MS,
    );
    ws.addEventListener("open", () => onOpen());
    ws.addEventListener("message", (event) => {
      const frame = parsePairingControlFrame(event.data);
      if (!frame) {
        return;
      }
      if (frame.type === "pairing.accepted") {
        if (typeof frame.deviceId === "string" && typeof frame.deviceCredential === "string") {
          finish({ kind: "accepted", deviceId: frame.deviceId, deviceCredential: frame.deviceCredential, });
        } else {
          finish({ kind: "failed", key: "protocol" });
        }
        return;
      }
      if (frame.type === "pairing.rejected") {
        finish({ kind: "rejected", reason: typeof frame.reason === "string" ? frame.reason : undefined, });
        return;
      }
      if (frame.type === "error") {
        finish({ kind: "worker-error", message: typeof frame.message === "string" ? frame.message : undefined, });
        return;
      }
      if (frame.type === "room.expired" || frame.type === "room.invalidated") {
        finish({ kind: "failed", key: frame.type === "room.expired" ? "expired" : "invalidated" });
      }
    });
    ws.addEventListener("close", (event) => {
      if (event.code === 1000 || event.code === 1006 || event.code === 1015) {
        finish({ kind: "failed", key: "network" });
        return;
      }
      finish({ kind: "failed", key: describePairingClose(event.code, event.reason) });
    });
  });
}
const HEARTBEAT_INTERVAL_MS = 30_000;
const BRIDGE_OPEN_TIMEOUT_MS = 15_000;
export const BRIDGE_INBOUND_TIMEOUT_MS = 45_000;
export const BRIDGE_PROBE_TIMEOUT_MS = 4_000;
let activeBridgeHeartbeat: (() => void) | null = null;
export function probeRemoteBridgeNow(): void {
  activeBridgeHeartbeat?.();
}
if (typeof window !== "undefined") {
  const bridgeWindow = window as { __lcodeRemotePingTick?: () => void; __lcodeRemoteWakeProbe?: () => void; __lcodeNativeBridgeProbeActive?: boolean; };
  bridgeWindow.__lcodeNativeBridgeProbeActive = true;
  bridgeWindow.__lcodeRemotePingTick = probeRemoteBridgeNow;
  bridgeWindow.__lcodeRemoteWakeProbe = probeRemoteBridgeNow;
}
export class MobileBridgeError extends Error {
  constructor(
    readonly key: PairingFailureKey,
    detail?: string,
  ) {
    super(detail ? `${key}: ${detail}` : key);
    this.name = "MobileBridgeError";
  }
}
export function connectBridgedDataSocket(
  url: string,
  onDisconnected?: (closeKey: PairingFailureKey) => void,
): Promise<MobileDataServices> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let connected = false;
    let disconnectNotified = false;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let probeTimeout: ReturnType<typeof setTimeout> | undefined;
    let socket: WebSocket | undefined;
    let resolveBridgeOpen: (() => void) | undefined;
    let ownedPing: (() => void) | null = null;
    let lastInboundAt = Date.now();
    let bridgeOpened = false;
    const stopHeartbeat = () => {
      if (heartbeat !== undefined) {
        clearTimeout(heartbeat);
        heartbeat = undefined;
      }
      if (probeTimeout !== undefined) {
        clearTimeout(probeTimeout);
        probeTimeout = undefined;
      }
      if (ownedPing !== null && activeBridgeHeartbeat === ownedPing) {
        activeBridgeHeartbeat = null;
      }
      ownedPing = null;
    };
    const notifyDisconnected = (key: PairingFailureKey) => {
      if (!connected || disconnectNotified) return;
      disconnectNotified = true;
      stopHeartbeat();
      onDisconnected?.(key);
    };
    const fail = (key: PairingFailureKey, detail?: string) => {
      if (settled && !connected) return;
      settled = true;
      clearTimeout(bridgeTimeout);
      stopHeartbeat();
      try {
        notifyDisconnected(key);
        socket?.close();
      } catch {
      }
      if (!connected) reject(new MobileBridgeError(key, detail));
    };
    const bridgeTimeout = setTimeout(() => fail("bridge-timeout"), BRIDGE_OPEN_TIMEOUT_MS);
    const bridgeOpen = new Promise<void>((resolveBridge) => {
      resolveBridgeOpen = resolveBridge;
    });
    void connectViaWebSocket(url, {
      onClose: (event: WebSocketConnectionCloseEvent) => {
        stopHeartbeat();
        if (!settled) {
          fail(describePairingClose(event.code, event.reason), event.reason || undefined);
          return;
        }
        notifyDisconnected(describePairingClose(event.code, event.reason));
      },
      onOpenSocket: (ws) => {
        socket = ws;
        const sendPing = () => {
          if (ws.readyState !== WebSocket.OPEN) return;
          try {
            ws.send('{"type":"ping"}');
          } catch {
          }
        };
        const armProbeDeadline = () => {
          if (probeTimeout !== undefined) clearTimeout(probeTimeout);
          probeTimeout = setTimeout(() => fail("heartbeat"), BRIDGE_PROBE_TIMEOUT_MS);
        };
        const probe = () => {
          sendPing();
          armProbeDeadline();
        };
        const armLivenessDeadline = () => {
          if (heartbeat !== undefined) clearTimeout(heartbeat);
          const nextPingAt = lastInboundAt + HEARTBEAT_INTERVAL_MS;
          const timeoutAt = lastInboundAt + BRIDGE_INBOUND_TIMEOUT_MS;
          const delay = Math.max(250, Math.min(nextPingAt, timeoutAt) - Date.now());
          heartbeat = setTimeout(() => {
            if (ws.readyState !== WebSocket.OPEN) return;
            if (bridgeOpened && Date.now() - lastInboundAt >= BRIDGE_INBOUND_TIMEOUT_MS) {
              if (probeTimeout === undefined) {
                probe();
              } else {
                fail("heartbeat");
              }
              return;
            }
            sendPing();
            armLivenessDeadline();
          }, delay);
        };
        armLivenessDeadline();
        ownedPing = probe;
        activeBridgeHeartbeat = probe;
        ws.addEventListener("message", (event) => {
          lastInboundAt = Date.now();
          if (probeTimeout !== undefined) {
            clearTimeout(probeTimeout);
            probeTimeout = undefined;
          }
          if (parsePairingControlFrame(event.data)?.type === "bridge.open") {
            bridgeOpened = true;
            resolveBridgeOpen?.();
          }
          armLivenessDeadline();
        });
      },
    }).then(
      (services) => {
        void bridgeOpen.then(() => {
          if (settled) {
            return;
          }
          settled = true;
          connected = true;
          bridgeOpened = true;
          lastInboundAt = Date.now();
          clearTimeout(bridgeTimeout);
          resolve(services);
        });
      },
      () => {
        fail("network");
      },
    );
  });
}
