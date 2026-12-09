import { materializeLCodeBuiltinProviderConfig } from "@lcode/services/node";
declare const __LCODE_BUILTIN_PROVIDER_CONFIG_JSON__: string | undefined;
interface MaterializeBundledLCodeBuiltinProviderConfigOptions { readonly environmentConfigRoot: string; readonly content: string; }
export function readBundledLCodeBuiltinProviderConfig(): string {
    if (typeof __LCODE_BUILTIN_PROVIDER_CONFIG_JSON__ !== "string") {
        throw new Error("\u5F53\u524D\u6784\u5EFA\u672A\u5D4C\u5165 LCode Built-in Provider Config");
    }
    return __LCODE_BUILTIN_PROVIDER_CONFIG_JSON__;
}
export async function materializeBundledLCodeBuiltinProviderConfig(options: MaterializeBundledLCodeBuiltinProviderConfigOptions): Promise<string> {
    return materializeLCodeBuiltinProviderConfig(options);
}
