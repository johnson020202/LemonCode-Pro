import { createServer, type Server } from "node:http";
import { networkInterfaces } from "node:os";
import { timingSafeEqual } from "node:crypto";
const DEFAULT_TTL_MS = 5 * 60 * 1000;
const MAX_SNAPSHOT_BYTES = 32 * 1024 * 1024;
export interface DeviceSyncSnapshot { title: string; createdAt: number; updatedAt: number; messages: unknown[]; }
export interface DeviceSyncGrant { sessionId: string; workspaceKey: string; token: string; expiresAt: number; }
export interface DeviceSyncServerOptions {
  readSnapshot(sessionId: string): Promise<DeviceSyncSnapshot>;
  workspaceKeyOf(sessionId: string): Promise<string | null>;
  now?(): number;
  ttlMs?: number;
}
export interface DeviceSyncEndpoint { port: number; urls: string[]; }
export class DeviceSyncServer {
  private readonly grants = new Map<string, DeviceSyncGrant>();
  private server: Server | null = null;
  private readonly now: () => number;
  private readonly ttlMs: number;
  constructor(private readonly options: DeviceSyncServerOptions) {
    this.now = options.now ?? Date.now;
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  }
  grant(sessionId: string, workspaceKey: string, token: string): DeviceSyncGrant {
    const grant = { sessionId, workspaceKey, token, expiresAt: this.now() + this.ttlMs };
    this.grants.set(sessionId, grant);
    return grant;
  }
  revoke(sessionId: string): void {
    this.grants.delete(sessionId);
  }
  async listen(): Promise<DeviceSyncEndpoint> {
    if (this.server) return this.endpoint();
    const server = createServer((request, response) => {
      void this.handle(request, response).catch(() => {
        if (!response.headersSent) response.writeHead(500).end();
      });
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "0.0.0.0", () => {
        server.off("error", reject);
        resolve();
      });
    });
    this.server = server;
    return this.endpoint();
  }
  async close(): Promise<void> {
    const server = this.server;
    this.server = null;
    this.grants.clear();
    if (!server) return;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  private endpoint(): DeviceSyncEndpoint {
    const address = this.server?.address();
    const port = address && typeof address === "object" ? address.port : 0;
    return { port, urls: lanUrls(port) };
  }
  private async handle(
    request: import("node:http").IncomingMessage,
    response: import("node:http").ServerResponse,
  ): Promise<void> {
    const url = new URL(request.url ?? "/", "http://localhost");
    const match = /^\/sync\/sessions\/([^/]+)$/u.exec(url.pathname);
    if (request.method !== "GET" || !match) {
      response.writeHead(404).end();
      return;
    }
    const sessionId = decodeURIComponent(match[1] ?? "");
    const grant = this.grants.get(sessionId);
    if (!grant || grant.expiresAt <= this.now() || !bearerMatches(request.headers.authorization, grant.token)) {
      response.writeHead(401).end();
      return;
    }
    const workspaceKey = await this.options.workspaceKeyOf(sessionId);
    if (workspaceKey === null || workspaceKey !== grant.workspaceKey) {
      response.writeHead(404).end();
      return;
    }
    const snapshot = await this.options.readSnapshot(sessionId);
    const body = JSON.stringify(snapshot);
    if (Buffer.byteLength(body) > MAX_SNAPSHOT_BYTES) {
      response.writeHead(413).end();
      return;
    }
    this.grants.delete(sessionId);
    response.writeHead(200, { "content-type": "application/json" }).end(body);
  }
}
function bearerMatches(header: string | undefined, token: string): boolean {
  const provided = header?.startsWith("Bearer ") ? header.slice(7) : "";
  const left = Buffer.from(provided);
  const right = Buffer.from(token);
  return left.length === right.length && timingSafeEqual(left, right);
}
export function lanUrls(port: number): string[] {
  const urls: string[] = [];
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.internal || entry.family !== "IPv4") continue;
      urls.push(`http://${entry.address}:${port}/sync`);
    }
  }
  return urls;
}
