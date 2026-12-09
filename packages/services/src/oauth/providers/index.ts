import { BIGMODEL_PROVIDER_ID, ZAI_PROVIDER_ID, type ApiClient } from "@lcode/shared";
import type { OAuthRuntimeConfig } from "../runtimeConfig.js";
import { BigModelProviderAdapter } from "./bigmodelProviderAdapter.js";
import type { OAuthProviderAdapter } from "./providerAdapter.js";
import { ZaiProviderAdapter } from "./zaiProviderAdapter.js";
export function createOAuthProviderAdapters(config: OAuthRuntimeConfig, options: { apiClient?: ApiClient; } = {}): OAuthProviderAdapter[] {
    const adapters: OAuthProviderAdapter[] = [];
    const apiClient = options.apiClient;
    if (!apiClient) {
        throw new Error("ApiClient \u6CE8\u5165\u7F3A\u5931\uFF1AOAuth provider adapters \u5FC5\u987B\u901A\u8FC7 Providers \u4F20\u5165 apiClient");
    }
    for (const providerConfig of config.providers) {
        switch (providerConfig.id) {
            case BIGMODEL_PROVIDER_ID:
                adapters.push(new BigModelProviderAdapter(providerConfig, apiClient));
                break;
            case ZAI_PROVIDER_ID:
                adapters.push(new ZaiProviderAdapter(providerConfig, apiClient));
                break;
            default:
                break;
        }
    }
    return adapters;
}
export type { OAuthProviderAdapter, OAuthProviderContext } from "./providerAdapter.js";
