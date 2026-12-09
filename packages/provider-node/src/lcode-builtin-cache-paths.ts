import { createHash } from "node:crypto";
import { join } from "node:path";
export function resolveLCodeBuiltinClientPlatform(): string {
    const target = process.platform === "win32" ? "windows" : process.platform;
    const arch = process.arch === "arm64" ? "aarch64" : process.arch === "x64" ? "x86_64" : process.arch;
    return `${target}-${arch}`;
}
export interface LCodeBuiltinCachePathOptions {
    readonly environmentConfigRoot: string;
    readonly platform: string;
    readonly appVersion: string;
    readonly lcodeEndpointOrigin: string;
}
export interface LCodeBuiltinCachePaths { readonly activeFilePath: string; readonly controlFilePath: string; }
export function resolveLCodeBuiltinCachePaths(options: LCodeBuiltinCachePathOptions): LCodeBuiltinCachePaths {
    const platform = normalizeSegment(options.platform, "platform");
    const appVersion = normalizeSegment(options.appVersion, "appVersion");
    const endpointKey = createLCodeBuiltinEndpointKey(options.lcodeEndpointOrigin);
    const directory = join(options.environmentConfigRoot, "runtime", "provider", platform, appVersion, endpointKey);
    return { activeFilePath: join(directory, "lcode-builtin.json"), controlFilePath: join(directory, "lcode-builtin-refresh.json"), };
}
export function createLCodeBuiltinEndpointKey(lcodeEndpointOrigin: string): string {
    const normalized = normalizeLCodeBuiltinEndpointOrigin(lcodeEndpointOrigin);
    const digest = createHash("sha256").update(normalized).digest("hex").slice(0, 32);
    return `endpoint-${digest}`;
}
export function normalizeLCodeBuiltinEndpointOrigin(value: string): string {
    const normalized = value.trim();
    if (!normalized)
        throw new Error("LCode Built-in Endpoint Origin \u4E0D\u80FD\u4E3A\u7A7A");
    const url = new URL(normalized);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new Error("LCode Built-in Endpoint Origin \u53EA\u652F\u6301 HTTP(S)");
    }
    return url.origin;
}
function normalizeSegment(value: string, name: string): string {
    const normalized = value.trim();
    if (!normalized || normalized === "." || normalized === ".." || /[\\/]/u.test(normalized)) {
        throw new Error(`LCode Built-in ${name} 不是合法路径段`);
    }
    return normalized;
}
