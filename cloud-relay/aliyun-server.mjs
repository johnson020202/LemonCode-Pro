// LemonCode Pro v6.4.0 — Ultra-Low-Latency Domestic BGP Relay Server (Aliyun ECS Node.js + TLS 1.3 + TCP_NODELAY)
// Wire-compatible with `cloud-relay/src/worker.mjs` (`RelayRoom`), delivering ~30-50ms 5G cellular pairing & RPC sync across Mainland China!

import fs from "node:fs";
import path from "node:path";
import https from "node:https";
import http from "node:http";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { WebSocketServer, WebSocket } from "ws";

const PORT = Number(process.env.RELAY_PORT || 3478);
const CERT_PATH = process.env.RELAY_CERT_PATH || "/etc/lemoncode-relay/fullchain.pem";
const KEY_PATH = process.env.RELAY_KEY_PATH || "/etc/lemoncode-relay/privkey.pem";
const PUBLIC_DIR = process.env.RELAY_PUBLIC_DIR || "/opt/lemoncode-relay/public";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "*",
};

const ROOM_ID_RE = /^[A-Za-z0-9_-]{8,96}$/;
const HOST_TOKEN_RE = /^[A-Za-z0-9_-]{20,160}$/;

const MIME_MAP = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
  ".bcmap": "application/octet-stream",
};

function sanitizeCloseCode(code) {
  if (typeof code !== "number") return 1000;
  if (code === 1000 || (code >= 3000 && code <= 4999)) return code;
  return 1000;
}

/**
 * @typedef {Object} RoomState
 * @property {string | null} hostToken
 * @property {import('ws').WebSocket | null} hostCtlWs
 * @property {Set<(ok: boolean) => void>} hostWaiters
 * @property {Array<import('ws').WebSocket>} standbyBridges
 * @property {Map<string, { mobileWs: import('ws').WebSocket, earlyFrames: Array<{ data: Buffer | string, isBinary: boolean }>, timer: NodeJS.Timeout, bridged: boolean }>} pendingBridges
 * @property {number} updatedAt
 */

/** @type {Map<string, RoomState>} */
const rooms = new Map();
const TARGET_STANDBY_POOL = 2;

function getOrCreateRoom(roomId) {
  let room = rooms.get(roomId);
  if (!room) {
    room = {
      hostToken: null,
      hostCtlWs: null,
      hostWaiters: new Set(),
      standbyBridges: [],
      pendingBridges: new Map(),
      updatedAt: Date.now(),
    };
    rooms.set(roomId, room);
  }
  room.updatedAt = Date.now();
  return room;
}

function requestStandbyReplenish(room) {
  if (!room.hostCtlWs || room.hostCtlWs.readyState !== WebSocket.OPEN) return;
  room.standbyBridges = room.standbyBridges.filter((ws) => ws && ws.readyState === WebSocket.OPEN);
  const needed = Math.max(0, TARGET_STANDBY_POOL - room.standbyBridges.length);
  if (needed > 0) {
    try {
      room.hostCtlWs.send(JSON.stringify({ type: "replenish_standby", needed }));
    } catch {}
  }
}

// Garbage-collect idle rooms > 24h
setInterval(() => {
  const cutoff = Date.now() - 24 * 3600 * 1000;
  for (const [id, room] of rooms) {
    if ((!room.hostCtlWs || room.hostCtlWs.readyState !== WebSocket.OPEN) && room.updatedAt < cutoff) {
      rooms.delete(id);
    }
  }
}, 10 * 60 * 1000).unref();

function waitForHostOnline(room, timeoutMs) {
  if (room.hostCtlWs && room.hostCtlWs.readyState === WebSocket.OPEN) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    let settled = false;
    const waiter = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      room.hostWaiters.delete(waiter);
      resolve(ok);
    };
    const timer = setTimeout(() => waiter(false), timeoutMs);
    room.hostWaiters.add(waiter);
  });
}

function pipeWebSockets(a, b) {
  a.on("message", (data, isBinary) => {
    if (b.readyState === WebSocket.OPEN) {
      b.send(data, { binary: isBinary });
    }
  });
  b.on("message", (data, isBinary) => {
    if (a.readyState === WebSocket.OPEN) {
      a.send(data, { binary: isBinary });
    }
  });
  a.on("close", (code, reason) => {
    try {
      if (b.readyState === WebSocket.OPEN || b.readyState === WebSocket.CONNECTING) {
        b.close(sanitizeCloseCode(code), reason?.toString() || "");
      }
    } catch {}
  });
  b.on("close", (code, reason) => {
    try {
      if (a.readyState === WebSocket.OPEN || a.readyState === WebSocket.CONNECTING) {
        a.close(sanitizeCloseCode(code), reason?.toString() || "");
      }
    } catch {}
  });
  a.on("error", () => {
    try { b.close(1011, "Peer error"); } catch {}
  });
  b.on("error", () => {
    try { a.close(1011, "Peer error"); } catch {}
  });
}

function serveStaticFile(req, res, urlPath) {
  if (!fs.existsSync(PUBLIC_DIR)) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", ...CORS_HEADERS });
    res.end("<!doctype html><title>LemonCode CN Relay</title><p>LemonCode CN Relay Online</p>");
    return;
  }
  let rel = urlPath === "/" || urlPath.startsWith("/p/") ? "index.html" : urlPath.replace(/^\/+/, "");
  let target = path.resolve(PUBLIC_DIR, rel);
  const rootResolved = path.resolve(PUBLIC_DIR);
  if (!target.startsWith(rootResolved + path.sep) && target !== path.join(rootResolved, "index.html")) {
    res.writeHead(403, CORS_HEADERS);
    res.end("Forbidden");
    return;
  }
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    if (!path.extname(rel)) {
      target = path.join(rootResolved, "index.html");
    }
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
      res.writeHead(404, CORS_HEADERS);
      res.end("Not Found");
      return;
    }
  }
  const ext = path.extname(target).toLowerCase();
  const mime = MIME_MAP[ext] || "application/octet-stream";
  const cacheCtl = urlPath.startsWith("/assets/")
    ? "public, max-age=31536000, immutable"
    : "no-cache";
  const acceptEncoding = String(req.headers["accept-encoding"] || "");
  const canGzip = /\bgzip\b/.test(acceptEncoding) && /\.(html|js|mjs|css|json|svg)$/i.test(ext);

  res.writeHead(200, {
    "Content-Type": mime,
    "Cache-Control": cacheCtl,
    ...(canGzip ? { "Content-Encoding": "gzip", Vary: "Accept-Encoding" } : {}),
    ...CORS_HEADERS,
  });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  const rawStream = fs.createReadStream(target);
  if (canGzip) {
    rawStream.pipe(zlib.createGzip({ level: 4 })).pipe(res);
  } else {
    rawStream.pipe(res);
  }
}

function handleHttpRequest(req, res) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }
  const parsed = new URL(req.url || "/", "https://cn-sync.doneapp.tech");
  const pathname = parsed.pathname;

  if (pathname === "/turbo/health" || pathname === "/health") {
    const body = JSON.stringify({
      ok: true,
      engine: "lemoncode-aliyun-cn-relay",
      version: "6.6.0",
      mode: "domestic-bgp-5g-low-latency",
      region: "cn-hangzhou",
      activeRooms: rooms.size,
    });
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS });
    res.end(req.method === "HEAD" ? undefined : body);
    return;
  }

  if (pathname === "/room-status") {
    const roomId = parsed.searchParams.get("roomId") || "";
    if (!ROOM_ID_RE.test(roomId)) {
      res.writeHead(400, { "Content-Type": "application/json", ...CORS_HEADERS });
      res.end(JSON.stringify({ ok: false, error: "Invalid roomId" }));
      return;
    }
    const room = rooms.get(roomId);
    const hostOnline = Boolean(room?.hostCtlWs && room.hostCtlWs.readyState === WebSocket.OPEN);
    const standbyCount = room ? room.standbyBridges.filter((w) => w.readyState === WebSocket.OPEN).length : 0;
    res.writeHead(200, { "Content-Type": "application/json", ...CORS_HEADERS });
    res.end(
      JSON.stringify({
        ok: true,
        hostOnline,
        standbyCount,
        pendingCount: room ? room.pendingBridges.size : 0,
      }),
    );
    return;
  }

  serveStaticFile(req, res, pathname);
}

const wss = new WebSocketServer({
  noServer: true,
  perMessageDeflate: false,
  maxPayload: 64 * 1024 * 1024,
});

function attachUpgradeHandler(server) {
  server.on("connection", (socket) => {
    try { socket.setNoDelay(true); socket.setKeepAlive(true, 10000); } catch {}
  });
  server.on("secureConnection", (tlsSocket) => {
    try { tlsSocket.setNoDelay(true); tlsSocket.setKeepAlive(true, 10000); } catch {}
  });

  // Server-side zombie host tunnel watchdog + standby pool keepalive:
  // proactively evict half-open TCP sockets within ~26s and keep 2 pre-warmed bridge sockets hot!
  setInterval(() => {
    const now = Date.now();
    for (const [, room] of rooms) {
      const ws = room.hostCtlWs;
      if (ws) {
        if (ws.readyState !== WebSocket.OPEN) {
          room.hostCtlWs = null;
        } else {
          const lastSeen = typeof ws.__lastSeen === "number" ? ws.__lastSeen : now;
          if (now - lastSeen > 26_000) {
            room.hostCtlWs = null;
            try { ws.terminate(); } catch {}
          } else {
            try { ws.ping(); } catch {}
          }
        }
      }
      if (room.standbyBridges.length > 0) {
        const aliveStandby = [];
        for (const sw of room.standbyBridges) {
          if (!sw || sw.readyState !== WebSocket.OPEN) continue;
          const lastSeen = typeof sw.__lastSeen === "number" ? sw.__lastSeen : now;
          if (now - lastSeen > 26_000) {
            try { sw.terminate(); } catch {}
            continue;
          }
          try { sw.ping(); } catch {}
          aliveStandby.push(sw);
        }
        room.standbyBridges = aliveStandby;
      }
      if (room.hostCtlWs && room.hostCtlWs.readyState === WebSocket.OPEN && room.standbyBridges.length < TARGET_STANDBY_POOL) {
        requestStandbyReplenish(room);
      }
    }
  }, 12_000).unref();

  server.on("upgrade", (req, socket, head) => {
    try { socket.setNoDelay(true); } catch {}
    const parsed = new URL(req.url || "/", "https://cn-sync.doneapp.tech");
    const pathname = parsed.pathname;

    // Lightweight racer WebSocket probe support (`race_qr_url` instant <35ms win!)
    if (pathname === "/turbo/pairing/state-ws") {
      wss.handleUpgrade(req, socket, head, (ws) => {
        ws.send(JSON.stringify({ state: "relay-ready", region: "cn-hangzhou" }));
      });
      return;
    }

    const roomId = parsed.searchParams.get("roomId") || "";
    if (!ROOM_ID_RE.test(roomId)) {
      socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
      socket.destroy();
      return;
    }
    const room = getOrCreateRoom(roomId);

    // 1. Desktop Host Control Tunnel
    if (pathname === "/ws/host-ctl") {
      const token = parsed.searchParams.get("hostToken") || "";
      if (!HOST_TOKEN_RE.test(token)) {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }
      if (room.hostToken && room.hostToken !== token) {
        if (room.hostCtlWs && room.hostCtlWs.readyState === WebSocket.OPEN) {
          socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
          socket.destroy();
          return;
        }
      }
      room.hostToken = token;

      wss.handleUpgrade(req, socket, head, (hostWs) => {
        if (room.hostCtlWs && room.hostCtlWs !== hostWs) {
          try { room.hostCtlWs.close(1000, "Superseded by newer host tunnel"); } catch {}
        }
        hostWs.__lastSeen = Date.now();
        room.hostCtlWs = hostWs;
        for (const waiter of room.hostWaiters) {
          try { waiter(true); } catch {}
        }
        room.hostWaiters.clear();

        hostWs.send(JSON.stringify({ type: "relay.ready", roomId, region: "cn-hangzhou", standbyPool: TARGET_STANDBY_POOL }));

        hostWs.on("pong", () => {
          hostWs.__lastSeen = Date.now();
        });
        hostWs.on("message", (data, isBinary) => {
          hostWs.__lastSeen = Date.now();
          if (isBinary) return;
          try {
            const msg = JSON.parse(data.toString());
            if (msg?.type === "ping") {
              hostWs.send(JSON.stringify({ type: "pong", ts: Date.now() }));
            }
          } catch {}
        });

        const clearHost = () => {
          if (room.hostCtlWs === hostWs) {
            room.hostCtlWs = null;
          }
        };
        hostWs.on("close", clearHost);
        hostWs.on("error", clearHost);
      });
      return;
    }

    // 1b. Pre-Warmed Desktop Standby Bridge Pool (eliminates per-reconnect TCP+TLS handshake!)
    if (pathname === "/ws/host-bridge-standby") {
      const token = parsed.searchParams.get("hostToken") || "";
      if (!room.hostToken || token !== room.hostToken) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (standbyWs) => {
        standbyWs.__lastSeen = Date.now();
        standbyWs.__claimed = false;
        room.standbyBridges = room.standbyBridges.filter((w) => w && w.readyState === WebSocket.OPEN);
        while (room.standbyBridges.length >= TARGET_STANDBY_POOL + 1) {
          const evicted = room.standbyBridges.shift();
          try { evicted?.close(1000, "Standby pool rotated"); } catch {}
        }
        room.standbyBridges.push(standbyWs);

        const onPong = () => {
          standbyWs.__lastSeen = Date.now();
        };
        const removeFromPool = () => {
          if (standbyWs.__claimed) return;
          const idx = room.standbyBridges.indexOf(standbyWs);
          if (idx !== -1) room.standbyBridges.splice(idx, 1);
        };
        standbyWs.__cleanupStandby = () => {
          standbyWs.off("pong", onPong);
          standbyWs.off("close", removeFromPool);
          standbyWs.off("error", removeFromPool);
        };
        standbyWs.on("pong", onPong);
        standbyWs.on("close", removeFromPool);
        standbyWs.on("error", removeFromPool);
      });
      return;
    }

    // 2. Desktop Outbound Per-Client Bridge Socket
    if (pathname === "/ws/host-bridge") {
      const token = parsed.searchParams.get("hostToken") || "";
      const connId = parsed.searchParams.get("connId") || "";
      if (!room.hostToken || token !== room.hostToken) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }
      const pending = room.pendingBridges.get(connId);
      if (!pending) {
        socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
        socket.destroy();
        return;
      }
      room.pendingBridges.delete(connId);
      clearTimeout(pending.timer);
      pending.bridged = true;

      wss.handleUpgrade(req, socket, head, (hostBridgeWs) => {
        const mobileWs = pending.mobileWs;
        for (const frame of pending.earlyFrames) {
          if (hostBridgeWs.readyState === WebSocket.OPEN) {
            hostBridgeWs.send(frame.data, { binary: frame.isBinary });
          }
        }
        pending.earlyFrames.length = 0;
        pipeWebSockets(hostBridgeWs, mobileWs);
      });
      return;
    }

    // 3. Mobile 5G / Cross-Network Pairing (`/ws/pair`) or Data (`/ws`) Socket
    if (pathname === "/ws/pair" || pathname === "/ws") {
      wss.handleUpgrade(req, socket, head, async (mobileWs) => {
        /** @type {Array<{ data: Buffer | string, isBinary: boolean }>} */
        const earlyFrames = [];
        let bridged = false;

        const onEarlyMsg = (data, isBinary) => {
          if (!bridged && earlyFrames.length < 256) {
            earlyFrames.push({ data, isBinary });
          }
        };
        mobileWs.on("message", onEarlyMsg);

        if (!room.hostCtlWs || room.hostCtlWs.readyState !== WebSocket.OPEN) {
          const online = await waitForHostOnline(room, 3500);
          if (!online || !room.hostCtlWs || room.hostCtlWs.readyState !== WebSocket.OPEN) {
            try { mobileWs.close(4004, "Desktop host offline"); } catch {}
            return;
          }
        }

        const connId = crypto.randomUUID();
        const kind = pathname === "/ws/pair" ? "pair" : "data";
        const query = parsed.search.startsWith("?") ? parsed.search.slice(1) : parsed.search;
        const ua = String(req.headers["user-agent"] || "Android LemonCode 5G").slice(0, 200);

        // FAST PATH: Claim a pre-warmed standby host bridge (0 TCP/TLS handshake -> 1 RTT `bridge.open`!)
        let standbyWs = null;
        while (room.standbyBridges.length > 0) {
          const candidate = room.standbyBridges.shift();
          if (candidate && candidate.readyState === WebSocket.OPEN) {
            standbyWs = candidate;
            break;
          }
        }
        if (standbyWs) {
          standbyWs.__claimed = true;
          try { standbyWs.__cleanupStandby?.(); } catch {}
          bridged = true;
          mobileWs.off("message", onEarlyMsg);
          try {
            standbyWs.send(JSON.stringify({ type: "claim_bridge", kind, query, ua }));
            for (const frame of earlyFrames) {
              if (standbyWs.readyState === WebSocket.OPEN) {
                standbyWs.send(frame.data, { binary: frame.isBinary });
              }
            }
            earlyFrames.length = 0;
            pipeWebSockets(standbyWs, mobileWs);
            requestStandbyReplenish(room);
            return;
          } catch {
            try { standbyWs.terminate(); } catch {}
            // Fall through to on-demand spawn_bridge if standby send failed
            bridged = false;
            mobileWs.on("message", onEarlyMsg);
          }
        }

        // FALLBACK PATH: On-demand `spawn_bridge` (safe 9s cellular handshake budget)
        const dispatchedHostWs = room.hostCtlWs;
        const timer = setTimeout(() => {
          const p = room.pendingBridges.get(connId);
          if (p && !p.bridged) {
            room.pendingBridges.delete(connId);
            if (dispatchedHostWs && room.hostCtlWs === dispatchedHostWs) {
              const silenceMs = Date.now() - (typeof dispatchedHostWs.__lastSeen === "number" ? dispatchedHostWs.__lastSeen : 0);
              if (silenceMs > 20_000) {
                room.hostCtlWs = null;
                try { dispatchedHostWs.terminate(); } catch {}
              }
            }
            try { p.mobileWs.close(4008, "Desktop bridge spawn timeout"); } catch {}
          }
        }, 9000);

        const entry = {
          mobileWs,
          earlyFrames,
          timer,
          get bridged() { return bridged; },
          set bridged(v) {
            bridged = v;
            if (v) mobileWs.off("message", onEarlyMsg);
          },
        };
        room.pendingBridges.set(connId, entry);

        mobileWs.once("close", () => {
          const p = room.pendingBridges.get(connId);
          if (p) {
            clearTimeout(p.timer);
            room.pendingBridges.delete(connId);
          }
        });

        try {
          room.hostCtlWs.send(
            JSON.stringify({
              type: "spawn_bridge",
              connId,
              kind,
              query,
              ua,
            }),
          );
        } catch {
          clearTimeout(timer);
          room.pendingBridges.delete(connId);
          try { mobileWs.close(4004, "Desktop host disconnected"); } catch {}
        }
      });
      return;
    }

    socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
    socket.destroy();
  });
}

let server;
if (fs.existsSync(CERT_PATH) && fs.existsSync(KEY_PATH)) {
  server = https.createServer(
    {
      cert: fs.readFileSync(CERT_PATH),
      key: fs.readFileSync(KEY_PATH),
      minVersion: "TLSv1.2",
    },
    handleHttpRequest,
  );
  // Hot-reload renewed TLS certs every 12h without dropping connections
  setInterval(() => {
    try {
      server.setSecureContext({
        cert: fs.readFileSync(CERT_PATH),
        key: fs.readFileSync(KEY_PATH),
      });
    } catch {}
  }, 12 * 3600 * 1000).unref();
} else {
  server = http.createServer(handleHttpRequest);
}

attachUpgradeHandler(server);
server.listen(PORT, "0.0.0.0", () => {
  console.log(`[lemoncode-cn-relay] listening on 0.0.0.0:${PORT} (TLS=${fs.existsSync(CERT_PATH)})`);
});
