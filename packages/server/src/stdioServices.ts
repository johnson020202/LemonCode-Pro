import { createLocalServices, type LCodeAgentCommandResolver } from "@lcode/services/node";
import { parseServiceAuthorityMode, LCODE_REMOTE_HTTP_PROXY_ENV_KEY, LCODE_REMOTE_NO_PROXY_ENV_KEY, LCODE_REMOTE_RUNTIME_NETWORK_AUTHORITY_ENV_KEY } from "@lcode/shared";
interface CreateStdioServicesOptions {
    env?: Record<string, string | undefined>;
    lcodeBuiltinProviderConfigFilePath: string;
    lcodeAgentCommandResolver?: LCodeAgentCommandResolver;
}
interface RemoteAgentNetworkOptions { httpProxy?: string; noProxy?: string; }
function resolveRemoteAgentNetworkFromEnv(env: Record<string, string | undefined>): RemoteAgentNetworkOptions | undefined {
    if (env[LCODE_REMOTE_RUNTIME_NETWORK_AUTHORITY_ENV_KEY]?.trim() !== "1") {
        return undefined;
    }
    return { httpProxy: env[LCODE_REMOTE_HTTP_PROXY_ENV_KEY]?.trim() || undefined, noProxy: env[LCODE_REMOTE_NO_PROXY_ENV_KEY]?.trim() || undefined, };
}
export function createStdioServices(options: CreateStdioServicesOptions) {
    const env = options.env ?? process.env;
    const authorityModeParseResult = parseServiceAuthorityMode(env);
    const remoteAgentNetwork = resolveRemoteAgentNetworkFromEnv(env);
    const services = createLocalServices({
        lcodeBuiltinProviderConfigFilePath: options.lcodeBuiltinProviderConfigFilePath,
        serviceAuthorityMode: authorityModeParseResult.mode,
        lcodeAgentCommandResolver: options.lcodeAgentCommandResolver,
        remoteAgentNetwork,
    });
    return { authorityModeParseResult, services, };
}
