// 把精简并按 SHA-256 物理去重后的 Android 运行时 + Rust Turbo 原生引擎组装进 APK：
// - 可执行文件与共享库放入 jniLibs/arm64-v8a/lib*.so（按 SHA-256 哈希去重，消除重复的
//   libicudata / coreutils / git 物理拷贝，由 AndroidRuntime 在安装目录创建完整符号链接）；
// - 嵌入 liblcode_turbo.so（提供本机真实 POSIX /dev/ptmx PTY 终端、Trigram+SIMD 检索与 <5ms 扫码竞速）；
// - 其余数据文件打入 assets/runtime/runtime-payload.tar。
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { cp, lstat, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { promisify } from "node:util";
import {
  SERVER_CLI_PLUGINS,
  SERVER_EXTRA_PLUGINS,
  WEB_STAGING_PATH,
} from "./runtime-package-contract.mjs";

const run = promisify(execFile);
const repoRoot = resolve(import.meta.dirname, "../..");

function encodedName(path) {
  return `lib${path.replace(/[^A-Za-z0-9]+/gu, "_")}_bin.so`;
}

function keepRuntimeFile(path) {
  const name = basename(path);
  return (
    !name.endsWith(".map") &&
    !name.startsWith("._") &&
    name !== ".DS_Store" &&
    name !== ".android-generated"
  );
}

function keepPluginFile(path) {
  return basename(path) !== "node_modules" && keepRuntimeFile(path);
}

async function sha256File(filePath) {
  const buf = await readFile(filePath);
  return createHash("sha256").update(buf).digest("hex");
}

export async function packageRuntimeForApk({ root = repoRoot } = {}) {
  const source = resolve(
    process.env.LCODE_CACHED_ANDROID_RUNTIME || resolve(root, ".android-tools/android-runtime"),
  );
  const appDir = resolve(root, "apps/android/app/src/main");
  const jniDir = resolve(appDir, "jniLibs/arm64-v8a");
  const assetsDir = resolve(appDir, "assets/runtime");
  await rm(jniDir, { recursive: true, force: true });
  await rm(assetsDir, { recursive: true, force: true });
  await mkdir(jniDir, { recursive: true });
  await mkdir(assetsDir, { recursive: true });

  const usr = join(source, "usr");
  const entries = (await readdir(join(usr, "bin"))).sort();
  const libEntries = (await readdir(join(usr, "lib"))).sort();

  // SHA-256 deduplication map: sha256 -> canonical soname inside jniLibs/arm64-v8a
  const hashToSoname = new Map();
  const nativeFiles = [];
  const binaryMap = [];
  let dedupedBytes = 0;

  for (const name of entries) {
    const full = join(usr, "bin", name);
    const info = await stat(full);
    if (!info.isFile()) continue;
    const digest = await sha256File(full);
    let so = hashToSoname.get(digest);
    if (!so) {
      so = encodedName(`usr/bin/${name}`);
      await cp(full, join(jniDir, so), { dereference: true });
      hashToSoname.set(digest, so);
      nativeFiles.push(so);
    } else {
      dedupedBytes += info.size;
    }
    binaryMap.push({ path: `usr/bin/${name}`, soname: so, executable: true });
  }

  for (const name of libEntries) {
    const full = join(usr, "lib", name);
    const info = await stat(full);
    if (!info.isFile()) continue;
    const digest = await sha256File(full);
    let so = hashToSoname.get(digest);
    if (!so) {
      so = encodedName(`usr/lib/${name}`);
      await cp(full, join(jniDir, so), { dereference: true });
      hashToSoname.set(digest, so);
      nativeFiles.push(so);
    } else {
      dedupedBytes += info.size;
    }
    binaryMap.push({ path: `usr/lib/${name}`, soname: so, executable: false });
  }

  // Embed compiled Rust Turbo JNI shared library (`liblcode_turbo.so`)
  const turboSo = resolve(
    root,
    "turbo-engine/target/aarch64-linux-android/release/liblcode_turbo.so",
  );
  await cp(turboSo, join(jniDir, "liblcode_turbo.so"));
  nativeFiles.push("liblcode_turbo.so");

  // Package data files (`usr/etc`, `usr/libexec`, `server/*`, `server/www/*`)
  const dataRoot = resolve(root, ".android-tools/runtime-data");
  await rm(dataRoot, { recursive: true, force: true });
  await mkdir(dataRoot, { recursive: true });
  for (const name of await readdir(usr)) {
    if (name === "bin" || name === "lib" || name === "etc" || name === "libexec") continue;
    await cp(join(usr, name), join(dataRoot, name), {
      recursive: true,
      dereference: true,
      filter: keepRuntimeFile,
    });
  }
  await mkdir(join(dataRoot, "usr"), { recursive: true });
  for (const name of ["etc", "libexec"]) {
    await cp(join(usr, name), join(dataRoot, "usr", name), {
      recursive: true,
      dereference: true,
      filter: keepRuntimeFile,
    }).catch(() => {});
  }
  const runtimeBundle = resolve(root, ".android-tools/runtime-bundle");
  await cp(runtimeBundle, join(dataRoot, "server"), { recursive: true, filter: keepRuntimeFile });
  const cliDist = resolve(root, "apps/lcode-cli/packages/cli/dist");
  await cp(join(cliDist, "lcode.cjs"), join(dataRoot, "server/lcode.cjs"));
  try {
    await lstat(join(cliDist, "ts-compiler.cjs"));
    await cp(join(cliDist, "ts-compiler.cjs"), join(dataRoot, "server/ts-compiler.cjs"));
  } catch {}

  const serverPackagesDir = join(dataRoot, "server/packages");
  await mkdir(serverPackagesDir, { recursive: true });
  for (const cliPlugin of SERVER_CLI_PLUGINS) {
    await cp(
      resolve(root, "apps/lcode-cli/packages", cliPlugin),
      join(serverPackagesDir, cliPlugin),
      { recursive: true, filter: keepPluginFile },
    );
  }
  for (const extraPlugin of SERVER_EXTRA_PLUGINS) {
    await cp(
      resolve(root, "config/builtin-plugins", extraPlugin),
      join(serverPackagesDir, extraPlugin),
      { recursive: true, filter: keepPluginFile },
    );
  }
  await cp(resolve(root, WEB_STAGING_PATH), join(dataRoot, "server/www"), {
    recursive: true,
    filter: keepRuntimeFile,
  });
  await run("tar", ["-czf", join(assetsDir, "runtime-payload.tar"), "-C", dataRoot, "."], {
    env: { ...process.env, COPYFILE_DISABLE: "1" },
  });

  const payload = await readFile(join(assetsDir, "runtime-payload.tar"));
  const manifest = {
    schemaVersion: 1,
    abi: "arm64-v8a",
    nodePath: binaryMap.find((entry) => entry.path === "usr/bin/node")?.soname,
    links: binaryMap,
    payloadBytes: payload.length,
    payloadSha256: createHash("sha256").update(payload).digest("hex"),
    nativeLibs: nativeFiles.length,
    dedupedBytes,
  };
  await writeFile(
    join(assetsDir, "runtime-manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  packageRuntimeForApk()
    .then((manifest) =>
      console.info(
        `Android runtime packaged: ${manifest.nativeLibs} unique libs (deduped ${(manifest.dedupedBytes / (1024 * 1024)).toFixed(1)} MB), payload ${manifest.payloadBytes} bytes`,
      ),
    )
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
