import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { pdfJsCMapsPlugin } from "../ui/vite/pdfJsCMapsPlugin.js";
import { thirdPartyNoticesVitePlugin } from "../../scripts/third-party-notices.mjs";
import { resolveRuntimeLCodeEndpointOrigin, pickProductEndpointEnv, resolveZaiOAuthClientId, resolveZaiOAuthOrigin } from "@lcode/shared/lcodeEndpoint";
import { assertRuntimeDevelopmentDataRoot, resolveServerPort, resolveServerProxyHost, resolveWebPort } from "../../scripts/runtime-development-env.mjs";
const HERE = fileURLToPath(new URL(".", import.meta.url));
const REPO_ROOT = resolve(HERE, "../..");
const { version } = JSON.parse(readFileSync(resolve(REPO_ROOT, "package.json"), "utf-8"));
function resolveLCodeEnv(value: string | undefined): "test" | "production" {
  return value?.trim().toLowerCase() === "production" ? "production" : "test";
}
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, REPO_ROOT, ""), ...process.env };
  const lcodeEnv = resolveLCodeEnv(env.LCODE_ENV);
  const endpointEnv = { ...env, LCODE_ENV: lcodeEnv, };
  const lcodeEndpointOrigin = resolveRuntimeLCodeEndpointOrigin(endpointEnv);
  const zaiOAuthOrigin = resolveZaiOAuthOrigin(endpointEnv);
  const zaiOAuthClientId = resolveZaiOAuthClientId(endpointEnv);
  assertRuntimeDevelopmentDataRoot(process.env);
  const serverPort = resolveServerPort(process.env);
  const webPort = resolveWebPort(process.env);
  const serverProxyHost = resolveServerProxyHost(process.env);
  return {
    plugins: [pdfJsCMapsPlugin(), react(), tailwindcss(), thirdPartyNoticesVitePlugin()],
    resolve: { alias: { "@": resolve(__dirname, "../ui/src"), "d3-path": resolve(__dirname, "../../node_modules/d3-path/src/index.js"), }, },
    server: {
      port: webPort,
      host: "localhost",
      strictPort: true,
      proxy: {
        "/api/v1/oauth/token": { target: lcodeEndpointOrigin, changeOrigin: true, secure: true, },
        "/ws": { target: `ws://${serverProxyHost}:${serverPort}`, ws: true },
        "/api": { target: `http://${serverProxyHost}:${serverPort}` },
      },
    },
    optimizeDeps: { include: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"], },
    worker: { rollupOptions: { treeshake: false, }, },
    define: {
      __LCODE_ENDPOINT_ENV__: JSON.stringify(pickProductEndpointEnv(env)),
      __LCODE_VERSION__: JSON.stringify(version),
      __LCODE_COMMIT__: JSON.stringify(env.LCODE_COMMIT || "unknown"),
      __LCODE_ENV__: JSON.stringify(lcodeEnv),
      "import.meta.env.VITE_LCODE_BASE_URL": JSON.stringify(lcodeEndpointOrigin),
      "import.meta.env.VITE_LCODE_ENDPOINT_ORIGIN": JSON.stringify(lcodeEndpointOrigin),
      "import.meta.env.VITE_ZAI_OAUTH_CLIENT_ID": JSON.stringify(zaiOAuthClientId),
      "import.meta.env.VITE_ZAI_OAUTH_ORIGIN": JSON.stringify(zaiOAuthOrigin),
    },
    build: { sourcemap: mode === "production" ? "hidden" : true, },
  };
});
