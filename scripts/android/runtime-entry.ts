// 跨平台统一本地服务端入口（macOS / Windows / Android）：
// 1) 桌面端自动无损继承既有 ~/.lcode/v2 模型凭证、OAuth 多账号池、提示词库与历史项目至独立目录 ~/.lemoncode-pro；
// 2) 自动将个人与继承供应商接入本地 Rust LlmTurboRouter (/turbo/v1/{providerId})，享受 HTTP/2 连接池预热、
//    亚毫秒级确定性缓存与 429/5xx 毫秒级多 Key / 跨渠道自动无感故障切换。
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir, platform, userInfo } from "node:os";
import { join, resolve } from "node:path";
import { migrateHomeBrandDataRootSync } from "../../packages/shared/src/node.js";
import {
  createLocalServices,
  getAppConfigDir,
  getDataBaseDir,
  materializeLCodeBuiltinProviderConfig,
  setDataBaseDir,
} from "../../packages/services/src/node.js";
import { createHttpServer } from "../../packages/server/src/http.js";

function decryptLCodeV2Value(val: string, keyBuf: Buffer): string | null {
  const prefix = "enc:lcode:v2:";
  if (!val.startsWith(prefix)) return null;
  const parts = val.slice(prefix.length).split(".");
  if (parts.length !== 3) return null;
  const iv = Buffer.from(parts[0]!, "base64url");
  const tag = Buffer.from(parts[1]!, "base64url");
  const ct = Buffer.from(parts[2]!, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", keyBuf, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
}

function encryptV1Value(plainText: string, home: string): string {
  let username = "unknown";
  try {
    username = userInfo().username;
  } catch {}
  const secret =
    process.env.LCODE_CREDENTIAL_SECRET ||
    `lcode-credential-fallback:${platform()}:${home}:${username}`;
  const key = createHash("sha256").update(secret).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString("base64url")}.${tag.toString("base64url")}.${enc.toString("base64url")}`;
}

function bootstrapDesktopInheritedProfile(runtimeRoot: string, turboPort: number): void {
  const home = homedir();
  const proDataBase = join(home, ".lemoncode-pro");
  const explicitBase = process.env.LCODE_DATA_BASE_DIR?.trim();
  // Android 端显式传入应用私有 data 目录；桌面端（未传或传 ~/.lemoncode-pro）启用隔离目录并自动继承 ~/.lcode/v2
  if (explicitBase && resolve(explicitBase) !== resolve(proDataBase)) return;
  const srcV2 = join(home, ".lcode", "v2");
  const dstLcode = join(proDataBase, ".lcode");
  const dstV2 = join(dstLcode, "v2");
  mkdirSync(dstV2, { recursive: true });

  for (const fname of [
    "onboarding-record.json",
    "prompt-library.json",
    "sidebar-organization.json",
    "setting.json",
  ]) {
    const s = join(srcV2, fname);
    const d = join(dstV2, fname);
    if (existsSync(s) && !existsSync(d)) {
      try {
        copyFileSync(s, d);
      } catch {}
    }
  }
  const srcAgentsMd = join(home, ".lcode", "AGENTS.md");
  const dstAgentsMd = join(dstLcode, "AGENTS.md");
  if (existsSync(srcAgentsMd) && !existsSync(dstAgentsMd)) {
    try {
      copyFileSync(srcAgentsMd, dstAgentsMd);
    } catch {}
  }

  let oauthAccounts: Array<Record<string, any>> = [];
  const srcCredFile = join(srcV2, "credentials.json");
  const srcKeyFile = join(srcV2, "credentials.key");
  const dstCredFile = join(dstV2, "credentials.json");
  if (existsSync(srcCredFile) && existsSync(srcKeyFile)) {
    try {
      const keyJson = JSON.parse(readFileSync(srcKeyFile, "utf8")) as { key: string };
      const keyBuf = Buffer.from(keyJson.key, "base64url");
      const rawCreds = JSON.parse(readFileSync(srcCredFile, "utf8")) as Record<string, unknown>;
      const migratedCreds: Record<string, string> = existsSync(dstCredFile)
        ? (JSON.parse(readFileSync(dstCredFile, "utf8")) as Record<string, string>)
        : {};
      for (const [k, v] of Object.entries(rawCreds)) {
        if (typeof v === "string" && v.startsWith("enc:lcode:v2:")) {
          const pt = decryptLCodeV2Value(v, keyBuf);
          if (pt !== null) {
            migratedCreds[k] = encryptV1Value(pt, home);
            if (k === "model-provider-oauth-accounts-v1") {
              try {
                const parsed = JSON.parse(pt) as { accounts?: Array<Record<string, any>> };
                if (Array.isArray(parsed?.accounts)) oauthAccounts = parsed.accounts;
              } catch {}
            }
          }
        } else if (typeof v === "string" && !(k in migratedCreds)) {
          migratedCreds[k] = v;
        }
      }
      writeFileSync(dstCredFile, JSON.stringify(migratedCreds, null, 2) + "\n", { mode: 0o600 });
    } catch {}
  }

  const srcProvFile = join(srcV2, "provider_config.json");
  const dstUpstreamProvFile = join(dstV2, "provider_config.upstream.json");
  const dstProvFile = join(dstV2, "provider_config.json");
  if (existsSync(srcProvFile)) {
    try {
      const doc = JSON.parse(readFileSync(srcProvFile, "utf8")) as Record<string, any>;
      const cfg = doc?.config ?? {};
      const providerOrder: string[] = Array.isArray(cfg.providerOrder) ? [...cfg.providerOrder] : [];
      const rawRules: Array<Record<string, any>> = Array.isArray(
        cfg?.providerConfigRules?.providerRules,
      )
        ? cfg.providerConfigRules.providerRules
        : [];
      const ALLOWED = new Set([
        "group",
        "enabled",
        "access",
        "api",
        "builtinModelIds",
        "personalModelIds",
        "excludedModelIds",
        "modelOrder",
      ]);

      const existingClientRules: Array<Record<string, any>> = [];
      if (existsSync(dstProvFile)) {
        try {
          const prevDoc = JSON.parse(readFileSync(dstProvFile, "utf8")) as Record<string, any>;
          const prevRules = prevDoc?.config?.providerConfigRules?.providerRules;
          if (Array.isArray(prevRules)) {
            for (const pr of prevRules) {
              if (pr && typeof pr === "object" && typeof pr.providerId === "string") {
                existingClientRules.push(pr);
              }
            }
          }
        } catch {}
      }

      const upstreamRules: Array<Record<string, any>> = [];
      const seenIds = new Set<string>();
      for (const rule of rawRules) {
        if (!rule || typeof rule !== "object") continue;
        const rcfg = rule.config && typeof rule.config === "object" ? rule.config : {};
        const nextCfg: Record<string, unknown> = {};
        for (const [ck, cv] of Object.entries(rcfg)) {
          if (ALLOWED.has(ck)) nextCfg[ck] = cv;
        }
        if (Object.keys(nextCfg).length === 0) continue;
        if (typeof rule.providerId === "string") seenIds.add(rule.providerId);
        upstreamRules.push({ ...rule, config: nextCfg });
      }
      // Preserve custom providers created directly inside LemonCode Pro (never wipe on restart!)
      for (const existingRule of existingClientRules) {
        const pid = String(existingRule.providerId || "");
        if (!pid || seenIds.has(pid) || pid.startsWith("inherited-oauth-")) continue;
        const baseUrl = String(existingRule?.config?.api?.baseUrl || "");
        if (baseUrl.includes("/turbo/v1/")) continue;
        seenIds.add(pid);
        upstreamRules.push(existingRule);
        if (!providerOrder.includes(pid)) providerOrder.push(pid);
      }

      const WORKBUDDY_AI_PREFERRED_MODELS = [
        "deepseek-v4.1-flash",
        "deepseek-v4.1-flash-sg",
        "glm-5.4",
        "glm-5.3",
        "glm-5.3-flash",
        "minimax-m4",
        "minimax-m3.1-flash",
        "kimi-k3",
        "step-5",
        "hy4std",
        "hy4flash",
        "hy4flash-free",
        "auto",
        "max-model",
      ];
      // Officially retired upstream (`code: 11166`, offline since 2026-12-03)
      const WORKBUDDY_AI_RETIRED_MODELS = new Set(["gemini-4-hydrogen", "gemini-4-argon"]);

      const byChannel = new Map<
        string,
        { baseUrl: string; tokens: Array<Record<string, unknown>>; modelIds: string[] }
      >();
      for (const acc of oauthAccounts) {
        if (!acc?.enabled || acc?.authorizationStatus === "expired") continue;
        const token = acc?.grant?.access;
        const models: Array<Record<string, any>> = Array.isArray(acc?.models) ? acc.models : [];
        const baseUrl = models.find((m) => typeof m?.baseURL === "string")?.baseURL;
        if (!token || !baseUrl || !acc.channelId) continue;
        if (!byChannel.has(acc.channelId)) {
          byChannel.set(acc.channelId, { baseUrl, tokens: [], modelIds: [] });
        }
        const entry = byChannel.get(acc.channelId)!;
        entry.tokens.push({
          id: `key-oauth-${entry.tokens.length + 1}`,
          label: acc.displayName || `${acc.channelId} ${entry.tokens.length + 1}`,
          apiKey: token,
          enabled: true,
          uid: typeof acc?.grant?.uid === "string" ? acc.grant.uid : "",
          domain: typeof acc?.grant?.domain === "string" ? acc.grant.domain : "",
          channelId: String(acc.channelId),
          refreshToken: typeof acc?.grant?.refresh === "string" ? acc.grant.refresh : "",
          enterpriseId:
            typeof acc?.grant?.enterpriseId === "string" ? acc.grant.enterpriseId : "",
        });
        for (const m of models) {
          if (typeof m?.id === "string" && !entry.modelIds.includes(m.id)) {
            if (acc.channelId === "workbuddy-ai" && WORKBUDDY_AI_RETIRED_MODELS.has(m.id)) {
              continue;
            }
            entry.modelIds.push(m.id);
          }
        }
      }

      for (const [channelId, info] of byChannel.entries()) {
        const synthId = `inherited-oauth-${channelId}`;
        if (!upstreamRules.some((r) => r.providerId === synthId)) {
          const display =
            channelId === "workbuddy-ai"
              ? "WorkBuddy AI (OAuth)"
              : channelId === "workbuddy"
                ? "WorkBuddy (OAuth)"
                : `${channelId} (OAuth)`;
          const orderedModels =
            channelId === "workbuddy-ai"
              ? WORKBUDDY_AI_PREFERRED_MODELS.filter((m) => info.modelIds.includes(m))
              : info.modelIds;
          const excludedModels =
            channelId === "workbuddy-ai"
              ? info.modelIds.filter((m) => !WORKBUDDY_AI_PREFERRED_MODELS.includes(m))
              : [];
          upstreamRules.push({
            providerId: synthId,
            providerName: display,
            config: {
              group: "standard-personal",
              access: { type: "api-key", apiKey: info.tokens[0]!.apiKey, apiKeys: info.tokens },
              api: { type: "openai-chat-completions", baseUrl: info.baseUrl },
              personalModelIds: orderedModels,
              excludedModelIds: excludedModels,
              modelOrder: orderedModels,
            },
          });
          if (!providerOrder.includes(synthId)) providerOrder.push(synthId);
        }
      }

      // Write raw upstream definitions for Rust `LlmTurboRouter`
      const upstreamDoc = {
        ...doc,
        config: {
          ...cfg,
          providerOrder,
          providerConfigRules: { ...(cfg.providerConfigRules || {}), providerRules: upstreamRules },
        },
      };
      writeFileSync(dstUpstreamProvFile, JSON.stringify(upstreamDoc, null, 2) + "\n", {
        mode: 0o600,
      });

      // Strip Rust-only OAuth routing metadata (`uid`/`domain`/`channelId`/`refreshToken`/`enterpriseId`)
      // before writing `provider_config.json`, because `@lcode/provider` validates `apiKeys` with Zod `.strict()`!
      const sanitizeClientAccess = (access: Record<string, any> | undefined) => {
        if (!access || typeof access !== "object") return access;
        if (!Array.isArray(access.apiKeys)) return access;
        return {
          ...access,
          apiKeys: access.apiKeys.map((k: Record<string, any>) => ({
            id: k.id,
            ...(typeof k.label === "string" ? { label: k.label } : {}),
            apiKey: k.apiKey,
            ...(typeof k.enabled === "boolean" ? { enabled: k.enabled } : {}),
          })),
        };
      };

      // Route OpenAI-compatible channels through local Rust Turbo AI Router (`http://127.0.0.1:<turboPort>/turbo/v1/<providerId>`)
      const clientRules = upstreamRules.map((rule) => {
        const cleanAccess = sanitizeClientAccess(rule?.config?.access);
        if (
          turboPort > 0 &&
          rule?.config?.api?.type === "openai-chat-completions" &&
          typeof rule.providerId === "string"
        ) {
          return {
            ...rule,
            config: {
              ...rule.config,
              ...(cleanAccess ? { access: cleanAccess } : {}),
              api: {
                ...rule.config.api,
                baseUrl: `http://127.0.0.1:${turboPort}/turbo/v1/${encodeURIComponent(rule.providerId)}`,
              },
            },
          };
        }
        return cleanAccess
          ? { ...rule, config: { ...rule.config, access: cleanAccess } }
          : rule;
      });

      const clientDoc = {
        ...doc,
        config: {
          ...cfg,
          providerOrder,
          providerConfigRules: { ...(cfg.providerConfigRules || {}), providerRules: clientRules },
        },
      };
      writeFileSync(dstProvFile, JSON.stringify(clientDoc, null, 2) + "\n", { mode: 0o600 });
    } catch {}
  }

  setDataBaseDir(proDataBase);
  process.env.LCODE_DATA_BASE_DIR = proDataBase;
  process.env.LCODE_UPSTREAM_PROVIDER_CONFIG_FILE = dstUpstreamProvFile;
  process.env.LCODE_PERSONAL_PROVIDER_CONFIG_FILE = dstProvFile;
  process.env.LCODE_BUILTIN_PROVIDER_CONFIG_FILE = resolve(runtimeRoot, "lcode-builtin.json");
}

async function main(): Promise<void> {
  const runtimeRoot = resolve(process.env.LCODE_ANDROID_RUNTIME_ROOT?.trim() || process.cwd());
  const turboPort = Number(process.env.LCODE_TURBO_PORT || 0);
  bootstrapDesktopInheritedProfile(runtimeRoot, turboPort);

  if (!process.env.LCODE_AGENT_SERVER_COMMAND?.trim()) {
    for (const candidate of [
      resolve(runtimeRoot, "lcode.cjs"),
      resolve(runtimeRoot, "server/lcode.cjs"),
    ]) {
      if (existsSync(candidate)) {
        process.env.LCODE_AGENT_SERVER_COMMAND = process.execPath;
        process.env.LCODE_AGENT_SERVER_ARGS_JSON = JSON.stringify([
          candidate,
          "app-server",
          "--stdio",
        ]);
        break;
      }
    }
  }
  const staticRoot = process.env.LCODE_WEB_STATIC_ROOT?.trim() || undefined;
  const port = Number(process.env.LCODE_SERVER_PORT || 0);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error("LCODE_SERVER_PORT must be a valid TCP port");
  }
  const content = await readFile(resolve(runtimeRoot, "lcode-builtin.json"), "utf8");
  migrateHomeBrandDataRootSync(getDataBaseDir());
  const lcodeBuiltinProviderConfigFilePath = await materializeLCodeBuiltinProviderConfig({
    environmentConfigRoot: getAppConfigDir(),
    content,
  });
  const authorityModeEnv = process.env.LCODE_SERVICE_AUTHORITY_MODE?.trim();
  const serviceAuthorityMode =
    authorityModeEnv === "desktop-local" ? ("desktop-local" as const) : undefined;
  const services = createLocalServices({
    lcodeBuiltinProviderConfigFilePath,
    providerProvisioningTargetEnabled: false,
    ...(serviceAuthorityMode ? { serviceAuthorityMode } : {}),
  });
  createHttpServer(services, port, {
    host: "127.0.0.1",
    ...(staticRoot ? { staticRoot, spaFallback: true } : {}),
  });

  if (turboPort > 0) {
    setTimeout(() => {
      void fetch(`http://127.0.0.1:${turboPort}/turbo/llm/reload`, { method: "POST" }).catch(
        () => {},
      );
    }, 600);

    // 后台低开销热同步：当原版 LCode 刷新 OAuth Token 或用户变更供应商配置时，15s 内自动同步到 LlmTurboRouter
    const srcV2 = join(homedir(), ".lcode", "v2");
    const watchFiles = [join(srcV2, "credentials.json"), join(srcV2, "provider_config.json")];
    const readStamp = (): string =>
      watchFiles
        .map((fp) => {
          try {
            return String(statSync(fp).mtimeMs);
          } catch {
            return "0";
          }
        })
        .join("|");
    let lastStamp = readStamp();
    setInterval(() => {
      const nextStamp = readStamp();
      if (nextStamp !== lastStamp) {
        lastStamp = nextStamp;
        try {
          bootstrapDesktopInheritedProfile(runtimeRoot, turboPort);
          void fetch(`http://127.0.0.1:${turboPort}/turbo/llm/reload`, { method: "POST" }).catch(
            () => {},
          );
        } catch {}
      }
    }, 15_000).unref();
  }
  console.info("[android-runtime] runtime ready");
}

void main().catch((error: unknown) => {
  console.error("[android-runtime] startup failed", error);
  process.exitCode = 1;
});
