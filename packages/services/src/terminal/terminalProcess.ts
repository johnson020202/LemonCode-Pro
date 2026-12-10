import { constants } from "node:fs";
import { access, chmod, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { homedir, release } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import type { IPty } from "node-pty";
import type { RuntimeTerminalEnvironmentLease, TerminalWindowsPtyInfo } from "./terminal.js";
const require = createRequire(import.meta.url);
export type TerminalPtyModule = Pick<typeof import("node-pty"), "spawn">;
type PtySpawnOptions = Parameters<TerminalPtyModule["spawn"]>[2];
let nodePtyModulePromise: Promise<TerminalPtyModule> | null = null;
let helperPreparation: Promise<void> | null = null;
function createTurboPtyModule(turboPort: number): TerminalPtyModule {
  return {
    spawn(shell, _args, options) {
      const dataListeners = new Set<(data: string) => void>();
      const exitListeners = new Set<(e: { exitCode: number; signal?: number }) => void>();
      const pendingWrites: string[] = [];
      let cols = options?.cols ?? 100;
      let rows = options?.rows ?? 30;
      let ptyId: string | null = null;
      let pid = 1;
      let ws: WebSocket | null = null;
      let killed = false;
      let exited = false;
      const fireExit = (exitCode: number) => {
        if (exited) return;
        exited = true;
        for (const fn of exitListeners) fn({ exitCode });
      };
      const cleanEnv: Record<string, string> = {};
      for (const [k, v] of Object.entries(options?.env ?? {})) {
        if (typeof v === "string") cleanEnv[k] = v;
      }
      void (async () => {
        try {
          const resp = await fetch(`http://127.0.0.1:${turboPort}/turbo/pty/create`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              cwd: typeof options?.cwd === "string" ? options.cwd : undefined,
              shell,
              cols,
              rows,
              env: cleanEnv,
            }),
          });
          if (!resp.ok) throw new Error(`Turbo PTY HTTP ${resp.status}`);
          const created = (await resp.json()) as { id: string; pid: number };
          if (killed) {
            void fetch(`http://127.0.0.1:${turboPort}/turbo/pty/dispose`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ id: created.id }),
            }).catch(() => {});
            fireExit(0);
            return;
          }
          ptyId = created.id;
          // 原生 PTY 协议的 pid 只读；异步握手后更新 getter 背后的状态。
          pid = created.pid || 1;
          const sock = new WebSocket(`ws://127.0.0.1:${turboPort}/turbo/pty/ws/${encodeURIComponent(ptyId)}`);
          ws = sock;
          sock.addEventListener("open", () => {
            while (pendingWrites.length > 0) {
              const chunk = pendingWrites.shift();
              if (chunk !== undefined && sock.readyState === WebSocket.OPEN) sock.send(chunk);
            }
          });
          sock.addEventListener("message", (ev) => {
            try {
              const msg = JSON.parse(String(ev.data)) as { kind: string; data?: string; exit_code?: number };
              if (msg.kind === "data" && typeof msg.data === "string") {
                for (const fn of dataListeners) fn(msg.data);
              } else if (msg.kind === "exit") {
                fireExit(typeof msg.exit_code === "number" ? msg.exit_code : 0);
              }
            } catch {}
          });
          sock.addEventListener("close", () => fireExit(0));
          sock.addEventListener("error", () => fireExit(1));
        } catch {
          fireExit(1);
        }
      })();
      const ptyObj: IPty = {
        get pid() { return pid; },
        get cols() { return cols; },
        get rows() { return rows; },
        process: shell,
        handleFlowControl: false,
        onData(listener) {
          dataListeners.add(listener);
          return { dispose: () => { dataListeners.delete(listener); } };
        },
        onExit(listener) {
          exitListeners.add(listener);
          return { dispose: () => { exitListeners.delete(listener); } };
        },
        write(data) {
          if (killed || exited) return;
          // Turbo 网关消费 UTF-8 文本；缓冲区和直接发送走同一编码路径。
          const text = typeof data === "string" ? data : data.toString("utf8");
          if (ws && ws.readyState === WebSocket.OPEN) ws.send(text);
          else pendingWrites.push(text);
        },
        resize(nextCols, nextRows) {
          cols = nextCols;
          rows = nextRows;
          if (!ptyId || killed || exited) return;
          void fetch(`http://127.0.0.1:${turboPort}/turbo/pty/resize`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ id: ptyId, cols: nextCols, rows: nextRows }),
          }).catch(() => {});
        },
        clear() {},
        kill() {
          if (killed) return;
          killed = true;
          try { ws?.close(); } catch {}
          if (ptyId) {
            void fetch(`http://127.0.0.1:${turboPort}/turbo/pty/dispose`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ id: ptyId }),
            }).catch(() => {});
          }
          fireExit(0);
        },
        pause() {},
        resume() {},
      };
      return ptyObj;
    },
  };
}

export async function loadNodePtyModule(): Promise<TerminalPtyModule> {
  const turboPort = Number(process.env.LCODE_TURBO_PORT || 0);
  if (Number.isInteger(turboPort) && turboPort > 0) {
    return createTurboPtyModule(turboPort);
  }
  if (!nodePtyModulePromise) {
    nodePtyModulePromise = import("node-pty").catch((error: unknown) => {
      nodePtyModulePromise = null;
      throw new Error(`node-pty is unavailable in this runtime: ${errorMessage(error)}`);
    });
  }
  return nodePtyModulePromise;
}
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
export function resolveTerminalWindowsPtyInfo(): TerminalWindowsPtyInfo | undefined {
  if (process.platform !== "win32") return undefined;
  const buildNumber = Number.parseInt(release().split(".")[2] ?? "", 10);
  return { backend: "conpty", buildNumber: Number.isFinite(buildNumber) ? buildNumber : undefined };
}
async function isExecutable(command: string): Promise<boolean> {
  const candidates = /[\\/]/.test(command)
    ? [command]
    : (process.env.PATH?.split(delimiter) ?? []).filter(Boolean).map((dir) => join(dir, command));
  for (const candidate of candidates) {
    try {
      await access(candidate, constants.X_OK);
      if ((await stat(candidate)).isFile()) return true;
    } catch {
    }
  }
  return false;
}
function resolveNodePtySpawnHelperPath(): string | null {
  if (process.platform !== "darwin") return null;
  try {
    const utils = require("node-pty/lib/utils") as { loadNativeModule(name: string): { dir: string }; };
    const native = utils.loadNativeModule("pty");
    const unixTerminalPath = require.resolve("node-pty/lib/unixTerminal.js");
    return resolve(dirname(unixTerminalPath), `${native.dir}/spawn-helper`)
      .replace("app.asar", "app.asar.unpacked")
      .replace("node_modules.asar", "node_modules.asar.unpacked");
  } catch {
    return null;
  }
}
export async function ensureNodePtySpawnHelperExecutable(): Promise<void> {
  if (process.platform !== "darwin") return;
  helperPreparation ??= (async () => {
    const helperPath = resolveNodePtySpawnHelperPath();
    if (!helperPath) return;
    try {
      await stat(helperPath);
    } catch {
      return;
    }
    try {
      await access(helperPath, constants.X_OK);
      return;
    } catch {
    }
    try {
      await chmod(helperPath, 0o755);
      await access(helperPath, constants.X_OK);
    } catch (error) {
      throw new Error(
        `node-pty spawn-helper is not executable: ${helperPath}. ${errorMessage(error)}`,
      );
    }
  })().catch((error) => {
    helperPreparation = null;
    throw error;
  });
  await helperPreparation;
}
function isUtf8Locale(value: string | undefined): boolean {
  return /utf-?8/i.test(value ?? "");
}
function isMissingOrCLocale(value: string | undefined): boolean {
  const normalized = (value ?? "").trim().toUpperCase();
  return normalized === "" || normalized === "C" || normalized === "POSIX";
}
const DARWIN_GUI_FALLBACK_PATHS = [ "/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin", "/usr/local/sbin", "/usr/bin", "/bin", "/usr/sbin", "/sbin", ] as const;
function mergePathEntries(entries: readonly (string | undefined)[]): string {
  const seen = new Set<string>();
  for (const value of entries) {
    for (const entry of value?.split(delimiter) ?? []) {
      const trimmed = entry.trim();
      if (trimmed) seen.add(trimmed);
    }
  }
  return [...seen].join(delimiter);
}
export function resolveTerminalEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const nextEnv = { ...env };
  const fallbackLocale =
    [env.LC_ALL, env.LC_CTYPE, env.LANG].find(isUtf8Locale) ??
    (process.platform === "darwin" ? "en_US.UTF-8" : "C.UTF-8");
  if (process.platform === "darwin") {
    nextEnv.PATH = mergePathEntries([env.PATH, ...DARWIN_GUI_FALLBACK_PATHS]);
  }
  nextEnv.TERM = "xterm-256color";
  nextEnv.COLORTERM = nextEnv.COLORTERM?.trim() || "truecolor";
  if (nextEnv.CI === "1" && env.TERM === "dumb") delete nextEnv.CI;
  if (isMissingOrCLocale(nextEnv.LANG)) nextEnv.LANG = fallbackLocale;
  if (isMissingOrCLocale(nextEnv.LC_CTYPE)) nextEnv.LC_CTYPE = fallbackLocale;
  if (nextEnv.LC_ALL !== undefined && isMissingOrCLocale(nextEnv.LC_ALL)) {
    nextEnv.LC_ALL = fallbackLocale;
  }
  return nextEnv;
}
export function applyTerminalEnvironment(
  base: NodeJS.ProcessEnv,
  overlay: RuntimeTerminalEnvironmentLease["envOverlay"],
  platform = process.platform,
): NodeJS.ProcessEnv {
  const env = overlay.base === "empty" ? {} : { ...base };
  const remove = (key: string) => {
    for (const name of Object.keys(env)) {
      if (platform === "win32" ? name.toUpperCase() === key.toUpperCase() : name === key)
        delete env[name];
    }
  };
  for (const key of overlay.unset ?? []) remove(key);
  for (const [key, value] of Object.entries(overlay.set ?? {})) {
    remove(key);
    env[key] = value;
  }
  return env;
}
export function spawnTerminalProcess(params: { nodePty: TerminalPtyModule; shell: string; cols: number; rows: number; cwd: string; env: NodeJS.ProcessEnv; }): IPty {
  const { nodePty, shell, cols, rows, cwd, env } = params;
  const base = { name: "xterm-256color", cols, rows, cwd, env, encoding: "utf8", } satisfies PtySpawnOptions;
  if (process.platform !== "win32") return nodePty.spawn(shell, [], base);
  try {
    return nodePty.spawn(shell, [], { ...base, useConpty: true, useConptyDll: true });
  } catch (error) {
    if (
      !/conpty\.node module handle|conpty\.node module file name|cannot find conpty\.dll|error code:\s*126/i.test(
        errorMessage(error),
      )
    ) {
      throw error;
    }
    return nodePty.spawn(shell, [], { ...base, useConpty: true, useConptyDll: false });
  }
}
export async function resolveTerminalShell(): Promise<string> {
  const androidBash = process.env.LCODE_ANDROID_RUNTIME_ROOT
    ? join(process.env.LCODE_ANDROID_RUNTIME_ROOT, "usr/bin/bash")
    : undefined;
  const candidates =
    process.platform === "win32"
      ? ["pwsh.exe", "powershell.exe", process.env.ComSpec, "cmd.exe"]
      : [androidBash, process.env.SHELL, "/bin/zsh", "/bin/bash", "/bin/sh", "/system/bin/sh"];
  for (const candidate of candidates) {
    if (candidate && (await isExecutable(candidate))) return candidate;
  }
  throw new Error("No usable shell found for terminal startup");
}
export async function resolveTerminalCwd(cwd?: string, managed = false): Promise<string> {
  const candidates = managed ? [cwd] : [cwd, process.env.HOME, homedir(), "/"];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      if ((await stat(candidate)).isDirectory()) return candidate;
    } catch {
    }
  }
  throw new Error("No usable working directory found for terminal startup");
}
