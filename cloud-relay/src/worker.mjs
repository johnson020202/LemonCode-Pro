// LemonCode Pro v6.3.0 — Global 5G / WAN Anycast Edge Relay (Cloudflare Worker + Durable Objects)
// - Enables zero-config 5G / 4G cellular & cross-network QR code remote development from anywhere on Earth
// - Desktop makes outbound-only TLS 1.3 WSS connections (`/ws/host-ctl` + `/ws/host-bridge`), requiring 0 public IP or port-forwarding
// - Zero-copy raw binary + text WebSocket passthrough directly into Desktop's 4096-frame Ring-Replay & 0ms Epoch Takeover engine
// - Hosts full `@lcode/web` PWA static bundle via Cloudflare Workers Assets (`GET /` & `GET /p/:roomId`)

import { DurableObject } from "cloudflare:workers";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "*",
};

const ROOM_ID_RE = /^[A-Za-z0-9_-]{8,96}$/;
const HOST_TOKEN_RE = /^[A-Za-z0-9_-]{20,160}$/;

function sanitizeCloseCode(code) {
  if (typeof code !== "number") return 1000;
  if (code === 1000 || (code >= 3000 && code <= 4999)) return code;
  return 1000;
}

export class RelayRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.hostToken = null;
    this.hostCtlWs = null;
    this.hostWaiters = new Set();
    /** @type {Map<string, { mobileWs: WebSocket, earlyFrames: Array<string | ArrayBuffer>, kind: string, query: string, ua: string, timer: any, bridged: boolean }>} */
    this.pendingBridges = new Map();
    this.ctx.blockConcurrencyWhile(async () => {
      this.hostToken = (await this.ctx.storage.get("hostToken")) || null;
    });
  }

  async alarm() {
    // Cleanup room token after 24h of inactivity if no active control socket
    if (!this.hostCtlWs) {
      await this.ctx.storage.deleteAll();
      this.hostToken = null;
    }
  }

  async touchTtl() {
    await this.ctx.storage.setAlarm(Date.now() + 24 * 60 * 60 * 1000);
  }

  async fetch(request) {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (pathname === "/room-status") {
      return Response.json(
        {
          ok: true,
          hostOnline: this.hostCtlWs !== null,
          pendingCount: this.pendingBridges.size,
        },
        { headers: CORS_HEADERS },
      );
    }

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket Upgrade", { status: 426, headers: CORS_HEADERS });
    }

    if (pathname === "/ws/host-ctl") {
      return this.handleHostControl(request, url);
    }
    if (pathname === "/ws/host-bridge") {
      return this.handleHostBridge(request, url);
    }
    if (pathname === "/ws/pair") {
      return this.handleMobileClient(request, url, "pair");
    }
    if (pathname === "/ws") {
      return this.handleMobileClient(request, url, "data");
    }

    return new Response("Not Found", { status: 404, headers: CORS_HEADERS });
  }

  async handleHostControl(request, url) {
    const token =
      request.headers.get("x-host-token")?.trim() || url.searchParams.get("hostToken")?.trim() || "";
    if (!HOST_TOKEN_RE.test(token)) {
      return new Response("Invalid hostToken", { status: 400 });
    }
    if (this.hostToken === null) {
      this.hostToken = token;
      await this.ctx.storage.put("hostToken", token);
    } else if (this.hostToken !== token) {
      return new Response("Forbidden: room owned by another host token", { status: 403 });
    }
    await this.touchTtl();

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();

    // 0ms Instant Host Control Takeover
    if (this.hostCtlWs) {
      const stale = this.hostCtlWs;
      this.hostCtlWs = null;
      try {
        stale.close(1000, "superseded");
      } catch {}
    }
    this.hostCtlWs = server;

    server.addEventListener("message", (ev) => {
      if (typeof ev.data === "string" && ev.data.includes('"ping"')) {
        try {
          server.send('{"type":"pong"}');
        } catch {}
      }
    });

    const cleanup = () => {
      if (this.hostCtlWs === server) {
        this.hostCtlWs = null;
      }
    };
    server.addEventListener("close", cleanup);
    server.addEventListener("error", cleanup);

    try {
      server.send(JSON.stringify({ type: "host.ready", ts: Date.now() }));
    } catch {}

    // Wake any mobile clients that arrived while Desktop was briefly reconnecting
    for (const notify of this.hostWaiters) {
      try {
        notify(server);
      } catch {}
    }
    this.hostWaiters.clear();

    // Re-dispatch any unbridged pending mobile sockets
    for (const [connId, entry] of this.pendingBridges.entries()) {
      if (!entry.bridged) {
        this.dispatchSpawnBridge(server, connId, entry);
      }
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  dispatchSpawnBridge(ctlWs, connId, entry) {
    try {
      ctlWs.send(
        JSON.stringify({
          type: "spawn_bridge",
          connId,
          kind: entry.kind,
          query: entry.query,
          ua: entry.ua,
        }),
      );
      return true;
    } catch {
      return false;
    }
  }

  waitForHostControl(timeoutMs) {
    if (this.hostCtlWs) return Promise.resolve(this.hostCtlWs);
    return new Promise((resolve) => {
      const waiter = (ws) => {
        clearTimeout(timer);
        this.hostWaiters.delete(waiter);
        resolve(ws);
      };
      const timer = setTimeout(() => {
        this.hostWaiters.delete(waiter);
        resolve(null);
      }, timeoutMs);
      this.hostWaiters.add(waiter);
    });
  }

  async handleMobileClient(request, url, kind) {
    const pair = new WebSocketPair();
    const [client, mobileWs] = Object.values(pair);
    mobileWs.accept();

    const connId = crypto.randomUUID();
    const entry = {
      mobileWs,
      earlyFrames: [],
      kind,
      query: url.search.startsWith("?") ? url.search.slice(1) : url.search,
      ua: request.headers.get("user-agent") || "Mobile 5G Client",
      bridged: false,
      timer: null,
    };

    const onEarlyMessage = (ev) => {
      if (!entry.bridged && entry.earlyFrames.length < 128) {
        entry.earlyFrames.push(ev.data);
      }
    };
    const onEarlyClose = () => {
      if (!entry.bridged) {
        clearTimeout(entry.timer);
        this.pendingBridges.delete(connId);
      }
    };
    mobileWs.addEventListener("message", onEarlyMessage);
    mobileWs.addEventListener("close", onEarlyClose);
    mobileWs.addEventListener("error", onEarlyClose);
    entry._onEarlyMessage = onEarlyMessage;

    this.pendingBridges.set(connId, entry);
    entry.timer = setTimeout(() => {
      if (!entry.bridged) {
        this.pendingBridges.delete(connId);
        try {
          mobileWs.close(4007, "desktop bridge timeout");
        } catch {}
      }
    }, 10_000);

    // Wait up to 4s if Desktop host-ctl is mid-reconnect
    (async () => {
      const ctl = await this.waitForHostControl(4000);
      if (!ctl) {
        clearTimeout(entry.timer);
        this.pendingBridges.delete(connId);
        try {
          mobileWs.close(4004, "desktop offline");
        } catch {}
        return;
      }
      if (!this.dispatchSpawnBridge(ctl, connId, entry)) {
        clearTimeout(entry.timer);
        this.pendingBridges.delete(connId);
        try {
          mobileWs.close(1011, "host control send failed");
        } catch {}
      }
    })();

    return new Response(null, { status: 101, webSocket: client });
  }

  async handleHostBridge(request, url) {
    const token =
      request.headers.get("x-host-token")?.trim() || url.searchParams.get("hostToken")?.trim() || "";
    const connId = url.searchParams.get("connId")?.trim() || "";
    if (!this.hostToken || token !== this.hostToken) {
      return new Response("Forbidden", { status: 403 });
    }
    const entry = this.pendingBridges.get(connId);
    if (!entry || entry.bridged) {
      return new Response("Unknown or expired connId", { status: 404 });
    }

    entry.bridged = true;
    clearTimeout(entry.timer);
    this.pendingBridges.delete(connId);

    const pair = new WebSocketPair();
    const [client, hostWs] = Object.values(pair);
    hostWs.accept();

    const mobileWs = entry.mobileWs;
    if (entry._onEarlyMessage) {
      mobileWs.removeEventListener("message", entry._onEarlyMessage);
    }

    // Flush any early frames from mobile -> host
    for (const frame of entry.earlyFrames) {
      try {
        hostWs.send(frame);
      } catch {}
    }
    entry.earlyFrames.length = 0;

    // Zero-copy wire-speed bidirectional binary & text frame relay
    let closed = false;
    mobileWs.addEventListener("message", (ev) => {
      try {
        hostWs.send(ev.data);
      } catch {}
    });
    hostWs.addEventListener("message", (ev) => {
      try {
        mobileWs.send(ev.data);
      } catch {}
    });
    mobileWs.addEventListener("close", (ev) => {
      if (closed) return;
      closed = true;
      try {
        hostWs.close(sanitizeCloseCode(ev.code), ev.reason || "");
      } catch {}
    });
    hostWs.addEventListener("close", (ev) => {
      if (closed) return;
      closed = true;
      try {
        mobileWs.close(sanitizeCloseCode(ev.code), ev.reason || "");
      } catch {}
    });
    mobileWs.addEventListener("error", () => {
      if (closed) return;
      closed = true;
      try {
        hostWs.close(1011, "mobile error");
      } catch {}
    });
    hostWs.addEventListener("error", () => {
      if (closed) return;
      closed = true;
      try {
        mobileWs.close(1011, "host error");
      } catch {}
    });

    return new Response(null, { status: 101, webSocket: client });
  }
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const pathname = url.pathname;

    // 1. Edge Health & Desktop Settings "Test Connection" endpoint (<5ms at 300+ Global PoPs)
    if (pathname === "/turbo/health" || pathname === "/api/health") {
      return Response.json(
        {
          ok: true,
          engine: "lemoncode-pro-edge-relay",
          version: "6.3.0",
          mode: "5g-wan-lan-hybrid",
          colo: request.cf?.colo || "edge",
        },
        { headers: CORS_HEADERS },
      );
    }

    // 2. Instant Edge WebSocket Handshake Probe for Android JNI Happy-Eyeballs Racer (<15ms over 5G!)
    if (pathname === "/turbo/pairing/state-ws") {
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response("Expected WebSocket", { status: 426, headers: CORS_HEADERS });
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      try {
        server.send(JSON.stringify({ state: "edge-ready", colo: request.cf?.colo || "edge" }));
      } catch {}
      return new Response(null, { status: 101, webSocket: client });
    }

    // 3. Durable Object Room WebSockets & Room Status (`/ws/host-ctl`, `/ws/host-bridge`, `/ws/pair`, `/ws`, `/room-status`)
    if (
      pathname === "/ws/host-ctl" ||
      pathname === "/ws/host-bridge" ||
      pathname === "/ws/pair" ||
      pathname === "/ws" ||
      pathname === "/room-status"
    ) {
      const roomId = url.searchParams.get("roomId")?.trim() || "";
      if (!ROOM_ID_RE.test(roomId)) {
        return new Response("Missing or invalid roomId", { status: 400, headers: CORS_HEADERS });
      }
      const id = env.RELAY_ROOMS.idFromName(roomId);
      const stub = env.RELAY_ROOMS.get(id);
      return stub.fetch(request);
    }

    // 4. Static `@lcode/web` Mobile & Browser PWA (`GET /`, `GET /p/:roomId`, `GET /assets/*`)
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("LemonCode Pro 5G Edge Relay Ready", { status: 200, headers: CORS_HEADERS });
  },
};
