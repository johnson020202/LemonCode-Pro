import { connectViaExistingWebSocket, connectViaWebSocket } from "@lcode/client";
import { describePairingClose, parsePairingControlFrame, type PairingFailureKey } from "./pairingFrames.js";
import { loadStoredPairingCredential } from "./pairingCredentialStore.js";

const lastRxSeqByRoom = new Map<string, number>();
const sessionKeyByRoom = new Map<string, string>();
const tabInstanceId = (() => {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
})();

function getOrCreateSessionKey(roomId: string): string {
  let existing = sessionKeyByRoom.get(roomId);
  if (!existing) {
    const devId = loadStoredPairingCredential()?.deviceId ?? "mob";
    existing = `rs-${roomId}-${devId}-${tabInstanceId}`;
    sessionKeyByRoom.set(roomId, existing);
  }
  return existing;
}

function getRoomLastRxSeq(roomId: string): number {
  return lastRxSeqByRoom.get(roomId) ?? 0;
}

function extractRoomIdFromWsUrl(wsUrl: string): string {
  try {
    return new URL(wsUrl).searchParams.get("roomId") ?? "default";
  } catch {
    return "default";
  }
}

function resolveSameOriginWsUrl(pathWithQuery: string): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}${pathWithQuery}`;
}
export function buildPairingSocketUrl(roomId: string, capability: string): string {
  return resolveSameOriginWsUrl(
    `/ws/pair?roomId=${encodeURIComponent(roomId)}&auth=${encodeURIComponent(capability)}`,
  );
}
export function buildDataSocketUrl(roomId: string, deviceCredential: string, allowResume = true): string {
  const sessionKey = getOrCreateSessionKey(roomId);
  const lastSeq = allowResume ? getRoomLastRxSeq(roomId) : 0;
  return resolveSameOriginWsUrl(
    `/ws?roomId=${encodeURIComponent(roomId)}&auth=${encodeURIComponent(deviceCredential)}&session=${encodeURIComponent(sessionKey)}&lastRxSeq=${lastSeq}`,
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
  existingServices?: MobileDataServices,
): Promise<MobileDataServices> {
  return new Promise((resolve, reject) => {
    const roomId = extractRoomIdFromWsUrl(url);
    let settled = false;
    let connected = false;
    let disconnectNotified = false;
    let heartbeat: ReturnType<typeof setTimeout> | undefined;
    let probeTimeout: ReturnType<typeof setTimeout> | undefined;
    let socket: WebSocket | undefined;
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
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
      ws.binaryType = "arraybuffer";
      socket = ws;
    } catch {
      fail("network");
      return;
    }
    const sendPing = () => {
      if (ws.readyState !== WebSocket.OPEN) return;
      try {
        const ack = getRoomLastRxSeq(roomId);
        ws.send(ack > 0 ? `{"type":"ping","ack":${ack}}` : '{"type":"ping"}');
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
    ws.addEventListener("open", () => {
      lastInboundAt = Date.now();
      armLivenessDeadline();
      ownedPing = probe;
      activeBridgeHeartbeat = probe;
    });
    ws.addEventListener("error", () => {
      if (!settled) {
        fail("network");
      }
    });
    ws.addEventListener("close", (event) => {
      stopHeartbeat();
      const closeKey = describePairingClose(event.code, event.reason);
      if (!settled) {
        fail(closeKey, event.reason || undefined);
        return;
      }
      notifyDisconnected(closeKey);
    });
    ws.addEventListener("message", (event) => {
      lastInboundAt = Date.now();
      if (probeTimeout !== undefined) {
        clearTimeout(probeTimeout);
        probeTimeout = undefined;
      }
      if (typeof event.data === "string") {
        const frame = parsePairingControlFrame(event.data) as (Record<string, unknown> & { type: string }) | null;
        if (frame?.type === "sync.seq" && typeof frame.seq === "number" && frame.seq > 0) {
          lastRxSeqByRoom.set(roomId, frame.seq);
        } else if (frame?.type === "bridge.open" && !bridgeOpened) {
          bridgeOpened = true;
          const resumed = frame.resumed === true && existingServices !== undefined && typeof existingServices.resumeSocketSeamless === "function";
          if (!resumed) {
            lastRxSeqByRoom.set(roomId, 0);
          }
          const services = resumed
            ? (existingServices!.resumeSocketSeamless!(ws), existingServices!)
            : connectViaExistingWebSocket(ws);
          if (!settled) {
            settled = true;
            connected = true;
            clearTimeout(bridgeTimeout);
            resolve(services);
          }
        }
      }
      armLivenessDeadline();
    });
  });
}
