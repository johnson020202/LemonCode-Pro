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

function resolveCandidateWsUrl(base: string, pathWithQuery: string): string {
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

function resolveAdaptiveWsUrl(roomId: string, pathWithQuery: string): string {
  const candidates = getCandidateWsOrigins();
  const idx = (preferredWsOriginIndex.get(roomId) ?? 0) % candidates.length;
  return resolveCandidateWsUrl(candidates[idx], pathWithQuery);
}

function buildDataSocketCandidateUrls(roomId: string, deviceCredential: string, allowResume = true): Array<{ idx: number; url: string }> {
  const sessionKey = getOrCreateSessionKey(roomId);
  const lastSeq = allowResume ? getRoomLastRxSeq(roomId) : 0;
  const pathWithQuery = `/ws?roomId=${encodeURIComponent(roomId)}&auth=${encodeURIComponent(deviceCredential)}&session=${encodeURIComponent(sessionKey)}&lastRxSeq=${lastSeq}`;
  const candidates = getCandidateWsOrigins();
  const preferred = (preferredWsOriginIndex.get(roomId) ?? 0) % Math.max(1, candidates.length);
  const ordered: Array<{ idx: number; url: string }> = [];
  const seen = new Set<string>();
  for (let offset = 0; offset < candidates.length; offset += 1) {
    const idx = (preferred + offset) % candidates.length;
    const url = resolveCandidateWsUrl(candidates[idx], pathWithQuery);
    if (!seen.has(url)) {
      seen.add(url);
      ordered.push({ idx, url });
    }
  }
  return ordered;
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
const HEARTBEAT_INTERVAL_MS = 20_000;
const BRIDGE_OPEN_TIMEOUT_MS = 7_500;
export const BRIDGE_INBOUND_TIMEOUT_MS = 35_000;
export const BRIDGE_PROBE_TIMEOUT_MS = 3_000;
/** 后台冻结/息屏醒来时用的极速探活窗口：1.0s 无回声立即重连，4096 帧环形续传保证零丢帧。 */
export const BRIDGE_WAKE_PROBE_TIMEOUT_MS = 1_000;
let activeBridgeHeartbeat: (() => void) | null = null;
let activeBridgeFastWake: (() => void) | null = null;
let activeBridgeForceReconnect: (() => void) | null = null;
export function probeRemoteBridgeNow(): void {
  (activeBridgeFastWake ?? activeBridgeHeartbeat)?.();
}
/** 页面从长时间后台恢复时调用：立即断开当前 socket 并让 MirrorSessionGate 走重连+续传。 */
export function forceRemoteBridgeReconnectNow(): void {
  activeBridgeForceReconnect?.();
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
  options?: { signal?: AbortSignal; timeoutMs?: number; skipOriginRotation?: boolean; claimWinner?: () => boolean },
): Promise<MobileDataServices> {
  return new Promise((resolve, reject) => {
    const roomId = extractRoomIdFromWsUrl(url);
    const signal = options?.signal;
    if (signal?.aborted) {
      reject(new MobileBridgeError("network", "aborted"));
      return;
    }
    let settled = false;
    let connected = false;
    let disconnectNotified = false;
    let heartbeat: ReturnType<typeof setTimeout> | undefined;
    let probeTimeout: ReturnType<typeof setTimeout> | undefined;
    let socket: WebSocket | undefined;
    let ownedPing: (() => void) | null = null;
    let ownedFastWake: (() => void) | null = null;
    let ownedForceReconnect: (() => void) | null = null;
    let lastInboundAt = Date.now();
    let bridgeOpened = false;
    const onAbort = () => {
      if (!connected) {
        fail("network", "aborted");
      }
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    const stopHeartbeat = () => {
      signal?.removeEventListener("abort", onAbort);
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
      if (ownedFastWake !== null && activeBridgeFastWake === ownedFastWake) {
        activeBridgeFastWake = null;
      }
      if (ownedForceReconnect !== null && activeBridgeForceReconnect === ownedForceReconnect) {
        activeBridgeForceReconnect = null;
      }
      ownedPing = null;
      ownedFastWake = null;
      ownedForceReconnect = null;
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
        if (!options?.skipOriginRotation && (key === "network" || key === "bridge-timeout" || key === "heartbeat")) {
          rotateWsOriginOnFailure(roomId);
        }
        reject(new MobileBridgeError(key, detail));
      }
    };
    const bridgeTimeout = setTimeout(() => fail("bridge-timeout"), options?.timeoutMs ?? BRIDGE_OPEN_TIMEOUT_MS);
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
    const armProbeDeadline = (timeoutMs: number = BRIDGE_PROBE_TIMEOUT_MS) => {
      if (probeTimeout !== undefined) clearTimeout(probeTimeout);
      probeTimeout = setTimeout(() => fail("heartbeat"), timeoutMs);
    };
    const probe = (fast = false) => {
      if (ws.readyState !== WebSocket.OPEN) {
        // 后台冻结/息屏后 socket 已被系统回收：无需等待回声，立即判死走重连+环形续传。
        fail("network");
        return;
      }
      sendPing();
      armProbeDeadline(fast ? BRIDGE_WAKE_PROBE_TIMEOUT_MS : BRIDGE_PROBE_TIMEOUT_MS);
    };
    const armLivenessDeadline = () => {
      if (heartbeat !== undefined) clearTimeout(heartbeat);
      const nextPingAt = lastInboundAt + HEARTBEAT_INTERVAL_MS;
      const timeoutAt = lastInboundAt + BRIDGE_INBOUND_TIMEOUT_MS;
      const delay = Math.max(250, Math.min(nextPingAt, timeoutAt) - Date.now());
      heartbeat = setTimeout(() => {
        if (ws.readyState !== WebSocket.OPEN) {
          fail("network");
          return;
        }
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
      ownedPing = () => probe(false);
      ownedFastWake = () => probe(true);
      ownedForceReconnect = () => fail("heartbeat");
      activeBridgeHeartbeat = ownedPing;
      activeBridgeFastWake = ownedFastWake;
      activeBridgeForceReconnect = ownedForceReconnect;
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
          if (options?.claimWinner && !options.claimWinner()) {
            fail("network", "lost-race");
            return;
          }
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
            signal?.removeEventListener("abort", onAbort);
            clearTimeout(bridgeTimeout);
            resolve(services);
          }
        }
      }
      armLivenessDeadline();
    });
  });
}

let raceAttemptCounter = 0;

/**
 * RFC 8305 Staggered Happy-Eyeballs 多路径并行抢连：
 * - 首选链路 t=0ms 携带原 sessionKey + lastRxSeq 发起 0ms 环形续传；
 * - 备选链路（直连阿里云 BGP / 局域网 / 全球兜底）分别在 t=220ms、t=450ms 使用独立 sessionKey 并行抢连，
 *   绝不抢占主链路环形会话，同时彻底杜绝死链路 10s 串行卡顿；
 * - 谁先到达 `bridge.open` 并通过 `claimWinner()` 抢占成功即胜出，立即中止并关闭其余候选链路。
 */
export function connectBridgedDataSocketRace(
  roomId: string,
  deviceCredential: string,
  allowResume: boolean,
  onDisconnected?: (closeKey: PairingFailureKey) => void,
  existingServices?: MobileDataServices,
  outerSignal?: AbortSignal,
): Promise<MobileDataServices> {
  const baseCandidates = buildDataSocketCandidateUrls(roomId, deviceCredential, allowResume).slice(0, 3);
  if (baseCandidates.length <= 1) {
    return connectBridgedDataSocket(
      baseCandidates[0]?.url ?? buildDataSocketUrl(roomId, deviceCredential, allowResume),
      onDisconnected,
      existingServices,
      { signal: outerSignal },
    );
  }

  const raceNonce = ++raceAttemptCounter;
  const candidates = baseCandidates.map((cand, i) => {
    if (i === 0) return cand;
    // Give staggered backup candidates an isolated sessionKey with lastRxSeq=0 so they never collide
    // with or hijack candidate 0's resumable ring buffer on the desktop SyncHub.
    try {
      const u = new URL(cand.url);
      const origSess = u.searchParams.get("session") ?? getOrCreateSessionKey(roomId);
      u.searchParams.set("session", `${origSess}-b${raceNonce}-${i}`);
      u.searchParams.set("lastRxSeq", "0");
      return { idx: cand.idx, url: u.toString() };
    } catch {
      return cand;
    }
  });

  return new Promise((resolve, reject) => {
    if (outerSignal?.aborted) {
      reject(new MobileBridgeError("network", "aborted"));
      return;
    }
    const controllers = candidates.map(() => new AbortController());
    const staggerTimers: Array<ReturnType<typeof setTimeout>> = [];
    let winnerIdx = -1;
    let remaining = candidates.length;
    let lastError: MobileBridgeError = new MobileBridgeError("network");

    const cleanupAll = (exceptIndex = -1) => {
      for (const t of staggerTimers) clearTimeout(t);
      staggerTimers.length = 0;
      controllers.forEach((ctrl, i) => {
        if (i !== exceptIndex && !ctrl.signal.aborted) {
          ctrl.abort();
        }
      });
    };

    const onOuterAbort = () => {
      cleanupAll(-1);
      if (winnerIdx === -1) {
        winnerIdx = -2;
        reject(new MobileBridgeError("network", "aborted"));
      }
    };
    outerSignal?.addEventListener("abort", onOuterAbort, { once: true });

    const launchCandidate = (i: number) => {
      if (winnerIdx !== -1 || outerSignal?.aborted) return;
      const cand = candidates[i];
      connectBridgedDataSocket(
        cand.url,
        (closeKey) => {
          if (winnerIdx === i) {
            onDisconnected?.(closeKey);
          }
        },
        i === 0 ? existingServices : undefined,
        {
          signal: controllers[i].signal,
          timeoutMs: BRIDGE_OPEN_TIMEOUT_MS,
          skipOriginRotation: true,
          claimWinner: () => {
            if (winnerIdx !== -1 || outerSignal?.aborted) return false;
            winnerIdx = i;
            outerSignal?.removeEventListener("abort", onOuterAbort);
            preferredWsOriginIndex.set(roomId, cand.idx);
            if (i > 0) {
              // Promote the winning backup candidate's sessionKey as the room's active sessionKey
              try {
                const winSess = new URL(cand.url).searchParams.get("session");
                if (winSess) sessionKeyByRoom.set(roomId, winSess);
              } catch {}
            }
            cleanupAll(i);
            return true;
          },
        },
      )
        .then((services) => {
          if (winnerIdx !== i) {
            if (services !== existingServices) {
              try { services.dispose?.(new Error("Lost parallel reconnect race")); } catch {}
            }
            return;
          }
          resolve(services);
        })
        .catch((err) => {
          const bridgeErr =
            err instanceof MobileBridgeError ? err : new MobileBridgeError("network", String(err));
          if (bridgeErr.key === "auth" || bridgeErr.key === "revoked" || lastError.key === "network") {
            lastError = bridgeErr;
          }
          remaining -= 1;
          if (remaining === 0 && winnerIdx === -1) {
            outerSignal?.removeEventListener("abort", onOuterAbort);
            cleanupAll(-1);
            rotateWsOriginOnFailure(roomId);
            reject(lastError);
          }
        });
    };

    const STAGGER_MS = [0, 220, 450];
    candidates.forEach((_cand, i) => {
      const delay = STAGGER_MS[i] ?? 450;
      if (delay === 0) {
        launchCandidate(i);
      } else {
        staggerTimers.push(setTimeout(() => launchCandidate(i), delay));
      }
    });
  });
}
