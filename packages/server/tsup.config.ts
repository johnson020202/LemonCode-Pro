import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { defineConfig } from "tsup";
const { loadBuiltinProviderConfig } = await import(pathToFileURL(resolve(import.meta.dirname, "../../scripts/builtin-provider-config.mjs")).href);
const { stageThirdPartyNotices } = await import(pathToFileURL(resolve(import.meta.dirname, "../../scripts/third-party-notices.mjs")).href);
const rootPackageJsonPath = resolve(import.meta.dirname, "../../package.json");
const { version } = JSON.parse(readFileSync(rootPackageJsonPath, "utf-8"));
const { environment: lcodeEnv, content: lcodeBuiltinProviderConfigJson } = await loadBuiltinProviderConfig();
export const SERVER_HTTP_DEFINES = {
    __LCODE_VERSION__: JSON.stringify(version),
    __LCODE_ENV__: JSON.stringify(lcodeEnv),
    __LCODE_BUILTIN_PROVIDER_CONFIG_JSON__: JSON.stringify(lcodeBuiltinProviderConfigJson),
};
function createSharedDefines() {
    return SERVER_HTTP_DEFINES;
}
export const SERVER_HTTP_EXTERNAL_DEPENDENCIES = [
    "ssh2",
    "node-pty",
    "undici",
    "axios",
    "form-data",
    "combined-stream",
    "proxy-from-env",
    "follow-redirects",
    "node-forge",
    "yaml",
    "yazl",
    "yauzl",
];
export default defineConfig({
    onSuccess: async () => {
        await stageThirdPartyNotices(resolve(import.meta.dirname, "dist"));
    },
    entry: { "entry-http": "src/entry-http.ts" },
    outDir: "dist",
    format: "esm",
    platform: "node",
    target: "node22",
    noExternal: [ "@lcode/shared", "@lcode/rpc", "@lcode/services", "@lcode/services/node", "@lcode/client", ],
    external: SERVER_HTTP_EXTERNAL_DEPENDENCIES,
    define: createSharedDefines(),
    tsconfig: "tsconfig.build.json",
});
