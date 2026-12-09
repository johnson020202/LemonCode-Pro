import { downloadLCodeBuiltinRelease, type LCodeBuiltinRelease } from "@lcode/provider-node";
import type { ApiClient } from "@lcode/shared";
interface FetchLCodeBuiltinRemoteReleaseOptions {
    readonly apiClient: ApiClient;
    readonly endpointOrigin: string;
    readonly appVersion: string;
    readonly platform: string;
    readonly signal?: AbortSignal;
}
export async function fetchLCodeBuiltinRemoteRelease(options: FetchLCodeBuiltinRemoteReleaseOptions): Promise<LCodeBuiltinRelease | null> {
    return downloadLCodeBuiltinRelease({
        endpointOrigin: options.endpointOrigin,
        appVersion: options.appVersion,
        platform: options.platform,
        signal: options.signal,
        request: (url, init) => options.apiClient.request(url, init),
    });
}
