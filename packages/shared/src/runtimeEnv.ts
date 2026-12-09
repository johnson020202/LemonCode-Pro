export const LCODE_RUNTIME_ENV_KEY = "LCODE_RUNTIME_ENV";
export const LCODE_HTTP_PROXY_ENV_KEY = "LCODE_HTTP_PROXY";
export const LCODE_NO_PROXY_ENV_KEY = "LCODE_NO_PROXY";
export const LCODE_REMOTE_RUNTIME_NETWORK_AUTHORITY_ENV_KEY = "LCODE_REMOTE_RUNTIME_NETWORK_AUTHORITY";
export const LCODE_REMOTE_HTTP_PROXY_ENV_KEY = "LCODE_REMOTE_HTTP_PROXY";
export const LCODE_REMOTE_NO_PROXY_ENV_KEY = "LCODE_REMOTE_NO_PROXY";
export const LCODE_AGENT_CA_CERT_ENV_KEY = "LCODE_AGENT_CA_CERT";
export const LCODE_TOOL_ENV_PASSTHROUGH_ENV_KEY = "LCODE_TOOL_ENV_PASSTHROUGH_JSON";
export const LCODE_DESKTOP_CONTEXT_PROMPT_ENABLED_ENV = "LCODE_DESKTOP_CONTEXT_PROMPT_ENABLED";
export const LCODE_CUA_PRODUCT_HELPER_ENV_KEY = "LCODE_CUA_PRODUCT_HELPER";
export const LCODE_CUA_BROKER_SOCKET_ENV_KEY = "LCODE_CUA_PERMISSION_BROKER_SOCKET";
export const LCODE_CUA_NODE_REPL_HOST_ENV_KEY = "LCODE_CUA_NODE_REPL_HOST";
export const LCODE_CUA_DEV_MODE_ENV_KEY = "LCODE_CUA_DEV_MODE";
export type LCodeRuntimeEnv = "development" | "production" | "test";
type EnvRecord = Record<string, string | undefined>;
export function isCuaDevModeRequested(env: EnvRecord = process.env): boolean {
    const explicit = env[LCODE_CUA_DEV_MODE_ENV_KEY]?.trim().toLowerCase();
    return explicit === "1" || explicit === "true" || explicit === "on";
}
export function isLCodeCuaInternalFeatureEnabled(env: EnvRecord = process.env): boolean {
    if (isCuaDevModeRequested(env))
        return true;
    const explicit = env[LCODE_CUA_PRODUCT_HELPER_ENV_KEY]?.trim().toLowerCase();
    return explicit === "1" || explicit === "true" || explicit === "on";
}
const SANITIZED_RUNTIME_ENV_KEYS = [
    "NODE_ENV",
    "ELECTRON_RUN_AS_NODE",
    "NODE_NO_WARNINGS",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "NODE_EXTRA_CA_CERTS",
    "SSL_CERT_FILE",
    "SSL_CERT_DIR",
    "REQUESTS_CA_BUNDLE",
    "CURL_CA_BUNDLE",
    "GIT_SSL_CAINFO",
    LCODE_REMOTE_RUNTIME_NETWORK_AUTHORITY_ENV_KEY,
    LCODE_REMOTE_HTTP_PROXY_ENV_KEY,
    LCODE_REMOTE_NO_PROXY_ENV_KEY,
    LCODE_CUA_BROKER_SOCKET_ENV_KEY,
    "LCODE_CUA_PERMISSION_BROKER_CAPABILITY",
    "LCODE_CUA_PERMISSION_BROKER_TOKEN",
    "LCODE_CUA_PERMISSION_BROKER_REFRESH_MARKER",
    "LCODE_CUA_PLUGIN_AUTHORITY",
    "OTEL_EXPORTER_OTLP_ENDPOINT",
    "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT",
    "OTEL_EXPORTER_OTLP_HEADERS",
    "OTEL_EXPORTER_OTLP_TRACES_HEADERS",
    "OTEL_EXPORTER_OTLP_METRICS_ENDPOINT",
    "OTEL_EXPORTER_OTLP_METRICS_HEADERS",
    "OTEL_SERVICE_NAME",
    "OTEL_RESOURCE_ATTRIBUTES",
    "OTEL_EXPORTER_OTLP_COMPRESSION",
    "LCODE_MODEL_TELEMETRY_ENABLED",
    "LCODE_TELEMETRY_DEVICE_MID",
    "LCODE_TELEMETRY_USER_ID",
    "LCODE_TELEMETRY_USER_ID_HASH",
    "LCODE_TELEMETRY_USER_SUBJECT_ID",
    "LCODE_TELEMETRY_IDENTITY_STATE",
    "LCODE_TELEMETRY_RUNTIME_SURFACE",
    "LCODE_TELEMETRY_RUNTIME_DISTRIBUTION",
] as const;
const NON_TOOL_PASSTHROUGH_RUNTIME_ENV_KEYS = [
    "NODE_ENV",
    "ELECTRON_RUN_AS_NODE",
    "NODE_NO_WARNINGS",
    LCODE_CUA_BROKER_SOCKET_ENV_KEY,
    "LCODE_CUA_PERMISSION_BROKER_CAPABILITY",
    "LCODE_CUA_PERMISSION_BROKER_REFRESH_MARKER",
    "LCODE_CUA_PLUGIN_AUTHORITY",
    LCODE_REMOTE_RUNTIME_NETWORK_AUTHORITY_ENV_KEY,
    LCODE_REMOTE_HTTP_PROXY_ENV_KEY,
    LCODE_REMOTE_NO_PROXY_ENV_KEY,
] as const;
const SANITIZED_PACKAGE_MANAGER_ENV_PATTERN = /^(npm_config|yarn|pnpm)_(http_proxy|https_proxy|proxy|all_proxy|no_proxy|cafile|ca)$/i;
export function normalizeLCodeRuntimeEnv(value: string | undefined): LCodeRuntimeEnv | undefined {
    const normalized = value?.trim().toLowerCase();
    if (normalized === "development" || normalized === "production" || normalized === "test") {
        return normalized;
    }
    return undefined;
}
export function resolveLCodeRuntimeEnv(env: Record<string, string | undefined>, fallback: LCodeRuntimeEnv = "production"): LCodeRuntimeEnv {
    return normalizeLCodeRuntimeEnv(env[LCODE_RUNTIME_ENV_KEY]) ?? fallback;
}
export const LCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY = "LCODE_CUA_PLUGIN_AUTHORITY";
interface CapturedCuaBrokerCredentials { socket: string; pluginAuthority: string; refreshMarker?: string; }
let capturedCuaBrokerCredentials: Readonly<CapturedCuaBrokerCredentials> | undefined;
const capturedLCodeAgentTelemetryEnv: Record<string, string> = {};
function captureLCodeCuaBrokerCredentials(env: Record<string, string | undefined>): void {
    const socket = env[LCODE_CUA_BROKER_SOCKET_ENV_KEY]?.trim();
    const pluginAuthority = env[LCODE_CUA_PLUGIN_AUTHORITY_ENV_KEY]?.trim();
    const refreshMarker = env["LCODE_CUA_PERMISSION_BROKER_REFRESH_MARKER"]?.trim();
    if (socket && pluginAuthority) {
        capturedCuaBrokerCredentials = Object.freeze({ socket, pluginAuthority, ...(refreshMarker ? { refreshMarker } : {}), });
        return;
    }
    if (socket || pluginAuthority) {
        capturedCuaBrokerCredentials = undefined;
    }
}
function captureLCodeAgentTelemetryEnv(env: Record<string, string | undefined>): void {
    Object.assign(capturedLCodeAgentTelemetryEnv, readLCodeAgentTelemetryEnv(env));
}
export function readLCodeAgentTelemetryEnv(env: Record<string, string | undefined>): Record<string, string> {
    const telemetryEnv: Record<string, string> = {};
    for (const key of SANITIZED_RUNTIME_ENV_KEYS) {
        if (!isLCodeAgentTelemetryEnvKey(key))
            continue;
        const value = env[key]?.trim();
        if (value)
            telemetryEnv[key] = value;
    }
    return telemetryEnv;
}
export function getCapturedLCodeAgentTelemetryEnv(): Record<string, string> {
    return { ...capturedLCodeAgentTelemetryEnv };
}
export function getCapturedLCodeCuaBrokerCredentials(): { socket: string | undefined; pluginAuthority: string | undefined; refreshMarker?: string; } {
    return capturedCuaBrokerCredentials
        ? { ...capturedCuaBrokerCredentials }
        : { socket: undefined, pluginAuthority: undefined };
}
export function resetCapturedLCodeCuaBrokerCredentialsForTest(): void {
    capturedCuaBrokerCredentials = undefined;
}
export function resetCapturedLCodeAgentTelemetryEnvForTest(): void {
    for (const key of Object.keys(capturedLCodeAgentTelemetryEnv)) {
        delete capturedLCodeAgentTelemetryEnv[key];
    }
}
export function sanitizeLCodeRuntimeEnv<T extends Record<string, string | undefined>>(env: T): Record<string, string> {
    captureLCodeCuaBrokerCredentials(env);
    captureLCodeAgentTelemetryEnv(env);
    const sanitized: Record<string, string> = {};
    for (const [key, value] of Object.entries(env)) {
        if (value === undefined || shouldSanitizeLCodeRuntimeEnvKey(key)) {
            continue;
        }
        sanitized[key] = value;
    }
    return sanitized;
}
export function buildLCodeToolEnvPassthroughEnv(env: EnvRecord): Record<string, string> {
    const captured = readLCodeToolEnvPassthroughEnv(env);
    for (const [key, value] of Object.entries(env)) {
        if (value === undefined || !shouldCaptureLCodeToolEnvPassthroughKey(key)) {
            continue;
        }
        captured[key] = value;
    }
    return stringifyLCodeToolEnvPassthroughEnv(captured);
}
export function readLCodeToolEnvPassthroughEnv(env: EnvRecord): Record<string, string> {
    const raw = env[LCODE_TOOL_ENV_PASSTHROUGH_ENV_KEY];
    if (!raw) {
        return {};
    }
    try {
        const parsed = JSON.parse(raw) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            return {};
        }
        const captured: Record<string, string> = {};
        for (const [key, value] of Object.entries(parsed)) {
            if (typeof value === "string" &&
                /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) &&
                shouldCaptureLCodeToolEnvPassthroughKey(key)) {
                captured[key] = value;
            }
        }
        return captured;
    }
    catch {
        return {};
    }
}
export function sanitizeLCodeRuntimeEnvInPlace(env: Record<string, string | undefined>): void {
    captureLCodeCuaBrokerCredentials(env);
    captureLCodeAgentTelemetryEnv(env);
    for (const key of Object.keys(env)) {
        if (shouldSanitizeLCodeRuntimeEnvKey(key)) {
            delete env[key];
        }
    }
}
function isLCodeAgentTelemetryEnvKey(key: string): boolean {
    return (key.startsWith("OTEL_") ||
        key.startsWith("LCODE_TELEMETRY_") ||
        key === "LCODE_MODEL_TELEMETRY_ENABLED");
}
export function shouldSanitizeLCodeRuntimeEnvKey(key: string): boolean {
    const upperKey = key.toUpperCase();
    return (SANITIZED_RUNTIME_ENV_KEYS.some((candidate) => candidate === upperKey) ||
        SANITIZED_PACKAGE_MANAGER_ENV_PATTERN.test(key));
}
export function shouldCaptureLCodeToolEnvPassthroughKey(key: string): boolean {
    const upperKey = key.toUpperCase();
    if (isLCodeAgentTelemetryEnvKey(upperKey)) {
        return false;
    }
    if (NON_TOOL_PASSTHROUGH_RUNTIME_ENV_KEYS.some((candidate) => candidate === upperKey)) {
        return false;
    }
    return shouldSanitizeLCodeRuntimeEnvKey(key);
}
function stringifyLCodeToolEnvPassthroughEnv(captured: Record<string, string>): Record<string, string> {
    const entries = Object.entries(captured).sort(([left], [right]) => left.localeCompare(right));
    if (entries.length === 0) {
        return {};
    }
    return { [LCODE_TOOL_ENV_PASSTHROUGH_ENV_KEY]: JSON.stringify(Object.fromEntries(entries)), };
}
