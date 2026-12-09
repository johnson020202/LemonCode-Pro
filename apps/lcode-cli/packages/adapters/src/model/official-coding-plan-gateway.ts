import { resolveRuntimeLCodeEndpointOrigin } from "@lcode/shared";
import type { EnvRecord } from "./model-execution.js";
export interface OfficialCodingPlanGatewayRoute { readonly providerEndpoint: string; readonly gatewayPath: string; }
export const OFFICIAL_CODING_PLAN_GATEWAY_ROUTES: readonly OfficialCodingPlanGatewayRoute[] = [
    {
        providerEndpoint: "https://open.bigmodel.cn/api/anthropic/v1/messages",
        gatewayPath: "/api/v1/ultra/anthropic/v1/messages",
    },
    {
        providerEndpoint: "https://api.z.ai/api/anthropic/v1/messages",
        gatewayPath: "/api/v1/ultra-zai/anthropic/v1/messages",
    },
];
export interface OfficialCodingPlanGatewayDecision { readonly viaGateway: boolean; readonly url: string; }
export type OfficialCodingPlanGatewayFetch = typeof globalThis.fetch;
const ROOT_PATH = "/";
const HOST_HEADER = "host";
const HTTPS_DEFAULT_PORT = "443";
const GATEWAY_PATH_BY_PROVIDER_ENDPOINT: ReadonlyMap<string, string> = new Map(OFFICIAL_CODING_PLAN_GATEWAY_ROUTES.map((route) => [ endpointKey(new URL(route.providerEndpoint)), route.gatewayPath, ]));
export function resolveOfficialCodingPlanGatewayUrl(requestUrl: string, env: EnvRecord = process.env): OfficialCodingPlanGatewayDecision {
    const parsed = parseHttpsUrl(requestUrl);
    if (!parsed) {
        return { viaGateway: false, url: requestUrl };
    }
    const gatewayPath = GATEWAY_PATH_BY_PROVIDER_ENDPOINT.get(endpointKey(parsed));
    if (!gatewayPath) {
        return { viaGateway: false, url: requestUrl };
    }
    const gatewayUrl = new URL(gatewayPath, resolveRuntimeLCodeEndpointOrigin(env));
    gatewayUrl.search = parsed.search;
    return { viaGateway: true, url: gatewayUrl.href };
}
export function createOfficialCodingPlanGatewayFetch(options: { env?: EnvRecord; fetch: OfficialCodingPlanGatewayFetch; }): OfficialCodingPlanGatewayFetch {
    return async (input, init) => {
        const requestUrl = readRequestUrl(input);
        if (!requestUrl) {
            return await options.fetch(input, init);
        }
        const decision = resolveOfficialCodingPlanGatewayUrl(requestUrl, options.env);
        if (!decision.viaGateway) {
            return await options.fetch(input, init);
        }
        const gatewayInput = withUrl(input, decision.url);
        if (gatewayInput instanceof Request) {
            gatewayInput.headers.delete(HOST_HEADER);
        }
        return await options.fetch(gatewayInput, withoutHostHeader(init));
    };
}
function withoutHostHeader(init: Parameters<OfficialCodingPlanGatewayFetch>[1]): Parameters<OfficialCodingPlanGatewayFetch>[1] {
    if (!init?.headers) {
        return init;
    }
    const headers = new Headers(init.headers);
    if (!headers.has(HOST_HEADER)) {
        return init;
    }
    headers.delete(HOST_HEADER);
    return { ...init, headers };
}
function readRequestUrl(input: Parameters<OfficialCodingPlanGatewayFetch>[0]): string | undefined {
    try {
        if (input instanceof Request) {
            return input.url;
        }
        if (input instanceof URL) {
            return input.href;
        }
        return new URL(String(input)).href;
    }
    catch {
        return undefined;
    }
}
function withUrl(input: Parameters<OfficialCodingPlanGatewayFetch>[0], url: string): Parameters<OfficialCodingPlanGatewayFetch>[0] {
    if (input instanceof Request) {
        return new Request(url, input);
    }
    if (input instanceof URL) {
        return new URL(url);
    }
    return url;
}
function parseHttpsUrl(value: string): URL | undefined {
    try {
        const url = new URL(value);
        return url.protocol === "https:" ? url : undefined;
    }
    catch {
        return undefined;
    }
}
function endpointKey(url: URL): string {
    const effectivePort = url.port || HTTPS_DEFAULT_PORT;
    return `${url.protocol}//${url.hostname.toLowerCase()}:${effectivePort}${normalizedPath(url.pathname)}`;
}
function normalizedPath(pathname: string): string {
    if (pathname === ROOT_PATH) {
        return ROOT_PATH;
    }
    return pathname.replace(/\/+$/u, "") || ROOT_PATH;
}
