// Stage standalone cross-platform Desktop Runtime (`runtime/`) for macOS (.app) & Windows (.zip)
// Zero node_modules required: bundles `entry-http.mjs`, `lcode-builtin.json` (rev 34),
// `lcode.cjs` + lazy `ts-compiler.cjs`, all 8 official builtin plugins, and production `www/`.
import { cp, lstat, mkdir, rm } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { buildServerBundle } from "./android/build-runtime.mjs";
import {
  SERVER_CLI_PLUGINS,
  SERVER_EXTRA_PLUGINS,
  WEB_LEGAL_FILES,
} from "./android/runtime-package-contract.mjs";

const repoRoot = resolve(import.meta.dirname, "..");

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
  const name = basename(path);
  return name !== "node_modules" && name !== "test" && name !== "__tests__" && keepRuntimeFile(path);
}

export async function stageDesktopRuntime(targetDir) {
  const out = resolve(targetDir);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });

  const bundleDir = resolve(repoRoot, ".android-tools/runtime-bundle");
  await buildServerBundle({ root: repoRoot, outDir: bundleDir });

  // 1. Server bundle & builtin provider config (rev 34)
  await cp(join(bundleDir, "entry-http.mjs"), join(out, "entry-http.mjs"));
  await cp(join(bundleDir, "lcode-builtin.json"), join(out, "lcode-builtin.json"));

  // 2. Agent CLI (`lcode.cjs` + lazy `ts-compiler.cjs`)
  const cliDist = resolve(repoRoot, "apps/lcode-cli/packages/cli/dist");
  await cp(join(cliDist, "lcode.cjs"), join(out, "lcode.cjs"));
  try {
    await lstat(join(cliDist, "ts-compiler.cjs"));
    await cp(join(cliDist, "ts-compiler.cjs"), join(out, "ts-compiler.cjs"));
  } catch {}
  try {
    await lstat(join(cliDist, "provider"));
    await cp(join(cliDist, "provider"), join(out, "provider"), {
      recursive: true,
      filter: keepRuntimeFile,
    });
  } catch {}

  // 3. Official 8 builtin plugins (`packages/*`)
  const packagesOut = join(out, "packages");
  await mkdir(packagesOut, { recursive: true });
  for (const cliPlugin of SERVER_CLI_PLUGINS) {
    await cp(
      resolve(repoRoot, "apps/lcode-cli/packages", cliPlugin),
      join(packagesOut, cliPlugin),
      { recursive: true, filter: keepPluginFile },
    );
  }
  for (const extraPlugin of SERVER_EXTRA_PLUGINS) {
    await cp(
      resolve(repoRoot, "config/builtin-plugins", extraPlugin),
      join(packagesOut, extraPlugin),
      { recursive: true, filter: keepPluginFile },
    );
  }

  // 4. Shared production Web UI (`www/` + `www/legal/*`)
  const wwwOut = join(out, "www");
  await cp(resolve(repoRoot, "packages/web/dist"), wwwOut, {
    recursive: true,
    filter: keepRuntimeFile,
  });
  const legalOut = join(wwwOut, "legal");
  await mkdir(legalOut, { recursive: true });
  for (const name of WEB_LEGAL_FILES) {
    const srcFile = join(repoRoot, name);
    try {
      await lstat(srcFile);
      await cp(srcFile, join(legalOut, name));
    } catch {
      await cp(join(repoRoot, "NOTICE.md"), join(legalOut, name));
    }
  }
  console.info(`[desktop-runtime] Staged standalone runtime -> ${out}`);
}

const destArg = process.argv[2];
if (!destArg) {
  console.error("Usage: node scripts/stage-desktop-runtime.mjs <target-runtime-dir>");
  process.exit(1);
}
stageDesktopRuntime(destArg).catch((err) => {
  console.error(err);
  process.exit(1);
});
