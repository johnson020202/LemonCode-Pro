import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { androidNdkToolchain } from "./build-native.mjs";

test("explicit NDK uses the API 26 aarch64 compiler and the matching archiver", () => {
  const { compiler, archiver } = androidNdkToolchain({
    env: { ANDROID_NDK_HOME: "/opt/custom-ndk", ANDROID_SDK_ROOT: "/ignored" },
    host: "linux",
  });
  assert.equal(
    compiler,
    "/opt/custom-ndk/toolchains/llvm/prebuilt/linux-x86_64/bin/aarch64-linux-android26-clang",
  );
  assert.equal(archiver, "/opt/custom-ndk/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-ar");
});

test("default NDK is the version pinned in the SDK", () => {
  const { compiler } = androidNdkToolchain({ env: { ANDROID_HOME: "/sdk" }, host: "darwin" });
  assert.equal(
    compiler,
    resolve(
      "/sdk/ndk/27.2.12479018/toolchains/llvm/prebuilt/darwin-x86_64/bin/aarch64-linux-android26-clang",
    ),
  );
});

test("missing SDK or NDK configuration produces actionable feedback", () => {
  assert.throws(() => androidNdkToolchain({ env: {}, host: "linux" }), /ANDROID_NDK_HOME/);
});

test("APK verifier rejects missing Turbo JNI and unexpected ABIs", async () => {
  const { verifyNativeLayout } = await import("./verify-apk.mjs");
  const manifest = {
    abi: "arm64-v8a",
    nodePath: "libusr_bin_node_bin.so",
    links: [{ path: "usr/bin/node", soname: "libusr_bin_node_bin.so" }],
  };
  const node = "lib/arm64-v8a/libusr_bin_node_bin.so";
  const turbo = "lib/arm64-v8a/liblcode_turbo.so";
  assert.doesNotThrow(() => verifyNativeLayout(manifest, [node, turbo]));
  assert.throws(() => verifyNativeLayout(manifest, [node]), /Turbo JNI/);
  assert.throws(() => verifyNativeLayout(manifest, [node, turbo, "lib/x86_64/v.so"]), /ABI/);
  assert.throws(
    () => verifyNativeLayout({ ...manifest, nodePath: undefined }, [node, turbo]),
    /Node/,
  );
});
