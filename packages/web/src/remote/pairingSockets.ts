import { connectViaExistingWebSocket, connectViaWebSocket } from "@lcode/client";
import { describePairingClose, parsePairingControlFrame, type PairingFailureKey } from "./pairingFrames.js";
import { loadStoredPairingCredential } from "./pairingCredentialStore.js";

const DEFAULT_WAN_WS_ORIGIN = "wss://cn-sync.doneapp.tech";
const FALLBACK_GLOBAL_WS_ORIGIN = "wss://sync.doneapp.tech";
const DEFAULT_ALIYUN_BGP_RELAY = "https://47.114.52.5:3478";
const ANDROID_LOCAL_TURBO_WAN_PROXY = "ws://127.0.0.1:31237/turbo/wan";
const lastRxSeqByRoom = new Map<string, number>();
const sessionKeyByRoom = new Map<string, string>();
const preferredWsOriginIndex = new Map<string, number>();
const tabInstanceId = (() => {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
})();

function isAndroidNativeShell(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as Window & { lemonAndroid?: { postMessage?: unknown } }).lemonAndroid
      ?.postMessage === "function"
  );
}

function getCandidateWsOrigins(): string[] {
  const sameProto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const sameOrigin = `${sameProto}//${window.location.host}`;
  const list: string[] = [];
  if (window.location.protocol === "https:" && isAndroidNativeShell()) {
    // Route 5G WebSockets through local <1.8MB Rust DoH + TLS 1.3 SNI accelerator first (immune to carrier DNS timeouts!)
    list.push(ANDROID_LOCAL_TURBO_WAN_PROXY);
  }
  list.push(sameOrigin);
  if (window.location.protocol === "https:") {
    try {
      const params = new URLSearchParams(window.location.search);
      const port = params.get("p") || "31230";
      const ips = (params.get("ips") || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (isAndroidNativeShell()) {
        for (const ip of ips) {
          if (ip.startsWith("172.19.") || ip.startsWith("198.18.")) continue;
          const cand = `ws://${ip}:${port}`;
          if (!list.includes(cand)) list.push(cand);
        }
      }
      const wanParam = params.get("wan")?.trim();
      if (wanParam) {
        const wanWs = wanParam
          .replace(/^https:\/\//i, "wss://")
          .replace(/^http:\/\//i, "ws://")
          .replace(/\/+$/, "");
        if ((wanWs.startsWith("wss://") || wanWs.startsWith("ws://")) && !list.includes(wanWs)) {
          list.push(wanWs);
        }
      }
    } catch {}
    if (!list.includes(DEFAULT_WAN_WS_ORIGIN)) {
      list.push(DEFAULT_WAN_WS_ORIGIN);
    }
    if (!list.includes(FALLBACK_GLOBAL_WS_ORIGIN)) {
      list.push(FALLBACK_GLOBAL_WS_ORIGIN);
    }
  }
  // On HTTP LAN pages, upward TLS (`wss://`) & loopback (`127.0.0.1`) are permitted by Mixed-Content policy,
  // enabling seamless 0-drop roaming from Home Wi-Fi -> 5G Cellular without reloading the page!
  if (window.location.protocol === "http:") {
    try {
      const params = new URLSearchParams(window.location.search);
      const port = params.get("p") || window.location.port || "31230";
      const ips = (params.get("ips") || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      for (const ip of ips) {
        if (ip.startsWith("172.19.") || ip.startsWith("198.18.")) continue;
        const cand = `ws://${ip}:${port}`;
        if (!list.includes(cand)) list.push(cand);
      }
      if (isAndroidNativeShell() && !list.includes(ANDROID_LOCAL_TURBO_WAN_PROXY)) {
        list.push(ANDROID_LOCAL_TURBO_WAN_PROXY);
      }
      const wanParam = params.get("wan")?.trim();
      if (wanParam) {
        const wanWs = wanParam
          .replace(/^https:\/\//i, "wss://")
          .replace(/^http:\/\//i, "ws://")
          .replace(/\/+$/, "");
        if ((wanWs.startsWith("wss://") || wanWs.startsWith("ws://")) && !list.includes(wanWs)) {
          list.push(wanWs);
        }
      }
    } catch {}
    if (!list.includes(DEFAULT_WAN_WS_ORIGIN)) {
      list.push(DEFAULT_WAN_WS_ORIGIN);
    }
    if (!list.includes(FALLBACK_GLOBAL_WS_ORIGIN)) {
      list.push(FALLBACK_GLOBAL_WS_ORIGIN);
    }
  }
  return list;
}

function rotateWsOriginOnFailure(roomId: string): void {
  const candidates = getCandidateWsOrigins();
  if (candidates.length <= 1) return;
  const next = ((preferredWsOriginIndex.get(roomId) ?? 0) + 1) % candidates.length;
  preferredWsOriginIndex.set(roomId, next);
}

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

function resolveAdaptiveWsUrl(roomId: string, pathWithQuery: string): string {
  const candidates = getCandidateWsOrigins();
  const idx = (preferredWsOriginIndex.get(roomId) ?? 0) % candidates.length;
  const base = candidates[idx];
  if (base === ANDROID_LOCAL_TURBO_WAN_PROXY && typeof window !== "undefined") {
    let chosenRelay = DEFAULT_ALIYUN_BGP_RELAY;
    try {
      const relayParam = new URLSearchParams(window.location.search).get("relay")?.trim();
      if (relayParam && (relayParam.startsWith("https://") || relayParam.startsWith("wss://"))) {
        chosenRelay = relayParam;
      }
    } catch {}
    const sep = pathWithQuery.includes("?") ? "&" : "?";
    return `${base}${pathWithQuery}${sep}relay=${encodeURIComponent(chosenRelay)}`;
  }
  return `${base}${pathWithQuery}`;
}
export function buildPairingSocketUrl(roomId: string, capability: string): string {
  return resolveAdaptiveWsUrl(
    roomId,
    `/ws/pair?roomId=${encodeURIComponent(roomId)}&auth=${encodeURIComponent(capability)}`,
  );
}
export function buildDataSocketUrl(roomId: string, deviceCredential: string, allowResume = true): string {
  const sessionKey = getOrCreateSessionKey(roomId);
  const lastSeq = allowResume ? getRoomLastRxSeq(roomId) : 0;
  return resolveAdaptiveWsUrl(
    roomId,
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
function openPairingSocketOnce(url: string, onOpen: () => void): Promise<PairingSocketOutcome> {
  return new Promise((resolve) => {
    let settled = false;
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      resolve({ kind: "failed", key: "network" });
      return;
    }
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
    ws.addEventListener("error", () => {
      finish({ kind: "failed", key: "network" });
    });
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

export async function openPairingSocket(url: string, onOpen: () => void): Promise<PairingSocketOutcome> {
  const roomId = extractRoomIdFromWsUrl(url);
  let parsedPathWithQuery = "";
  try {
    const u = new URL(url);
    parsedPathWithQuery = `${u.pathname.replace(/^\/turbo\/wan/, "")}${u.search}`;
  } catch {
    return openPairingSocketOnce(url, onOpen);
  }
  const candidates = getCandidateWsOrigins();
  const maxAttempts = Math.max(1, candidates.length);
  let lastOutcome: PairingSocketOutcome = { kind: "failed", key: "network" };
  for (let i = 0; i < maxAttempts; i++) {
    const attemptUrl = i === 0 ? url : resolveAdaptiveWsUrl(roomId, parsedPathWithQuery);
    lastOutcome = await openPairingSocketOnce(attemptUrl, onOpen);
    if (lastOutcome.kind === "failed" && lastOutcome.key === "network") {
      rotateWsOriginOnFailure(roomId);
      continue;
    }
    return lastOutcome;
  }
  return lastOutcome;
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
      if (!connected) {
        if (key === "network" || key === "bridge-timeout" || key === "heartbeat") {
          rotateWsOriginOnFailure(roomId);
        }
        reject(new MobileBridgeError(key, detail));
      }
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
          if (typeof frame.defaultWorkspacePath === "string" && frame.defaultWorkspacePath.trim()) {
            const wsPath = frame.defaultWorkspacePath.trim();
            if (typeof window !== "undefined") {
              (window as Window & { __lcodeMirrorDefaultWorkspacePath?: string }).__lcodeMirrorDefaultWorkspacePath = wsPath;
              try {
                window.localStorage?.setItem("lcode:mirror-default-workspace", wsPath);
              } catch {}
            }
          }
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
