import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { resolve } from "node:path";

const target = "aarch64-linux-android";
const ndkVersion = "27.2.12479018";

export function androidNdkToolchain({ env = process.env, host = process.platform } = {}) {
  const hostTag = { linux: "linux-x86_64", darwin: "darwin-x86_64" }[host];
  if (!hostTag) throw new Error("The standalone Android build requires a Linux or macOS host");
  const sdk = env.ANDROID_SDK_ROOT || env.ANDROID_HOME;
  const ndk = env.ANDROID_NDK_HOME || (sdk && resolve(sdk, "ndk", ndkVersion));
  if (!ndk) {
    throw new Error(`Set ANDROID_NDK_HOME or install NDK ${ndkVersion} in ANDROID_SDK_ROOT`);
  }
  const bin = resolve(ndk, "toolchains", "llvm", "prebuilt", hostTag, "bin");
  return {
    compiler: resolve(bin, `${target}26-clang`),
    archiver: resolve(bin, "llvm-ar"),
  };
}

export async function buildAndroidNative({ root = resolve(import.meta.dirname, "../..") } = {}) {
  const { compiler, archiver } = androidNdkToolchain();
  for (const path of [compiler, archiver]) {
    await access(path, constants.X_OK).catch(() => {
      throw new Error(`Missing Android NDK tool: ${path}; verify your Android NDK installation`);
    });
  }
  const engine = resolve(root, "turbo-engine");
  // JNI 在手机上由 Bionic 加载；Cargo 与 C 依赖（如 ring）必须使用同一 NDK 目标。
  await new Promise((accept, reject) => {
    const child = spawn(
      "cargo",
      [
        "build",
        "--locked",
        "--release",
        "--lib",
        "--target",
        target,
        "--target-dir",
        resolve(engine, "target"),
      ],
      {
        cwd: engine,
        stdio: "inherit",
        env: {
          ...process.env,
          CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER: compiler,
          CC_aarch64_linux_android: compiler,
          AR_aarch64_linux_android: archiver,
        },
      },
    );
    child.on("error", (error) => {
      reject(
        error.code === "ENOENT"
          ? new Error("Install Rust and its aarch64-linux-android target before building")
          : error,
      );
    });
    child.on("close", (code, signal) => {
      if (code === 0) accept();
      else reject(new Error(`Android native build failed: ${code ?? signal}`));
    });
  });
}
