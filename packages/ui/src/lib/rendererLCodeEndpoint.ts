import { buildRuntimeLCodeEndpointUrls, LCODE_ENV, type RuntimeLCodeEndpointEnv } from "@lcode/shared";
interface RendererImportMetaEnv { VITE_LCODE_BASE_URL?: string; VITE_LCODE_ENDPOINT_ORIGIN?: string; }
function readRendererImportMetaEnv(): RendererImportMetaEnv {
    return ((import.meta as ImportMeta & { env?: RendererImportMetaEnv; }).env ??
        {}) as RendererImportMetaEnv;
}
function createRendererLCodeEndpointEnv(env: RendererImportMetaEnv = readRendererImportMetaEnv()): RuntimeLCodeEndpointEnv {
    return { LCODE_ENV, LCODE_BASE_URL: env.VITE_LCODE_BASE_URL, LCODE_ENDPOINT_ORIGIN: env.VITE_LCODE_ENDPOINT_ORIGIN, };
}
export const RENDERER_LCODE_ENDPOINT_URLS = buildRuntimeLCodeEndpointUrls(createRendererLCodeEndpointEnv());
