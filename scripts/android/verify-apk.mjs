// 校验产出的 APK 确实包含可独立运行的运行时：
// - 只接受 arm64-v8a 原生库与 assets 运行时数据包；
// - manifest 里每个链接都能在 APK 的 lib/ 中找到对应 lib*.so；
// - 不含 source map；APK 签名由发布流程的 apksigner 单独校验；
// - 报告随包构建元数据，但 APK 内容检查不等同于真机功能验收。
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import {
  SERVER_CLI_PLUGINS,
  SERVER_EXTRA_PLUGINS,
  WEB_LEGAL_FILES,
} from "./runtime-package-contract.mjs";

const run = promisify(execFile);
const repoRoot = resolve(import.meta.dirname, "../..");

async function verifyRuntimePayload(path) {
  const list = await run("tar", ["-tzf", path], { maxBuffer: 8 * 1024 * 1024 });
  const entries = new Map(
    list.stdout
      .split("\n")
      .filter(Boolean)
      .map((file) => [file.replace(/^\.\//u, ""), file]),
  );
  const maps = [...entries.keys()].filter((file) => file.endsWith(".map"));
  if (maps.length)
    throw new Error(`Runtime payload contains source maps: ${maps.slice(0, 3).join(", ")}`);

  const indexEntry = "server/www/index.html";
  const required = [
    indexEntry,
    "server/entry-http.mjs",
    "server/lcode.cjs",
    ...WEB_LEGAL_FILES.map((file) => `server/www/legal/${file}`),
    ...[...SERVER_CLI_PLUGINS, ...SERVER_EXTRA_PLUGINS].map(
      (name) => `server/packages/${name}/.lcode-plugin/plugin.json`,
    ),
  ];
  const missing = required.filter((file) => !entries.has(file));
  if (missing.length)
    throw new Error(`Runtime payload missing required entries: ${missing.join(", ")}`);

  const { stdout: index } = await run("tar", ["-xOzf", path, entries.get(indexEntry)]);
  if (!/<html[\s>]/iu.test(index)) throw new Error("Runtime payload index is not HTML");
  const assets = new Set(
    Array.from(
      index.matchAll(/\b(?:src|href)=["'](?:\.\/|\/)?(assets\/[^"'?#]+)(?:[?#][^"']*)?["']/gu),
      (match) => match[1],
    ),
  );
  if (![...assets].some((file) => /\.m?js$/u.test(file))) {
    throw new Error("Runtime payload index does not reference a local JavaScript asset");
  }
  const missingAssets = [...assets].filter((file) => !entries.has(`server/www/${file}`));
  if (missingAssets.length) {
    throw new Error(`Runtime payload missing Web entry assets: ${missingAssets.join(", ")}`);
  }
  return assets.size;
}

export function verifyNativeLayout(manifest, entries) {
  const libPrefix = "lib/arm64-v8a/";
  const native = new Set(
    entries.filter((entry) => entry.startsWith("lib/") && !entry.endsWith("/")),
  );
  if (manifest.abi !== "arm64-v8a" || [...native].some((entry) => !entry.startsWith(libPrefix))) {
    throw new Error("Unexpected APK runtime ABI; expected only arm64-v8a");
  }
  if (!native.has(libPrefix + "liblcode_turbo.so")) {
    throw new Error("APK is missing the Turbo JNI library");
  }
  if (
    !manifest.nodePath ||
    !manifest.links.some(
      (link) => link.path === "usr/bin/node" && link.soname === manifest.nodePath,
    )
  ) {
    throw new Error("Runtime manifest is missing the Node executable mapping");
  }
  const missing = manifest.links
    .map((link) => libPrefix + link.soname)
    .filter((entry) => !native.has(entry));
  if (missing.length) {
    throw new Error(`Runtime links missing from APK: ${missing.slice(0, 5).join(", ")}`);
  }
}

export async function inspectApk(apkPath) {
  const work = await mkdtemp(join(tmpdir(), "lcode-apk-"));
  try {
    await run("unzip", ["-oq", apkPath, "-d", work]);
    const manifest = JSON.parse(
      await readFile(join(work, "assets/runtime/runtime-manifest.json"), "utf8"),
    );
    const entries = await run("unzip", ["-Z1", apkPath], { maxBuffer: 8 * 1024 * 1024 }).then(
      ({ stdout }) => stdout.split("\n"),
    );
    verifyNativeLayout(manifest, entries);
    if (!entries.includes("assets/runtime/runtime-payload.tar")) {
      throw new Error("APK is missing the runtime data payload");
    }
    if (entries.some((entry) => entry.startsWith("assets/www/"))) {
      throw new Error("Duplicate APK Web assets: frontend belongs only in runtime payload");
    }
    const maps = entries.filter((entry) => entry.endsWith(".map"));
    if (maps.length) throw new Error(`APK contains source maps: ${maps.slice(0, 3).join(", ")}`);
    const payloadPath = join(work, "assets/runtime/runtime-payload.tar");
    const payload = await readFile(payloadPath);
    const digest = createHash("sha256").update(payload).digest("hex");
    if (digest !== manifest.payloadSha256) {
      throw new Error("Runtime payload digest does not match its manifest");
    }
    const webEntryAssets = await verifyRuntimePayload(payloadPath);
    const metadataPath = join(work, "assets/android-build.json");
    let metadata = null;
    try {
      metadata = JSON.parse(await readFile(metadataPath, "utf8"));
    } catch {
      // 调试包允许缺少元数据；发布包在 Gradle 侧已强制要求。
    }
    const apk = await stat(apkPath);
    return {
      apk: apkPath,
      bytes: apk.size,
      abi: manifest.abi,
      nativeLibs: manifest.nativeLibs,
      linkedFiles: manifest.links.length,
      payloadBytes: manifest.payloadBytes,
      webEntryAssets,
      payloadSha256: digest,
      metadata,
    };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const apkPath = resolve(
    repoRoot,
    process.argv[2] || "apps/android/app/build/outputs/apk/debug/app-debug.apk",
  );
  inspectApk(apkPath)
    .then(async (report) => {
      await writeFile(
        resolve(repoRoot, ".android-tools/runtime-verification.json"),
        JSON.stringify(report, null, 2) + "\n",
      );
      console.info(JSON.stringify(report, null, 2));
    })
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
