import { loadBootstrapModule } from "./bootstrap-loader.js";
import { loadCliDotenv } from "./env.js";
import { createCliProviderRefreshReporter } from "./provider-runtime-env.js";
import { resolveResumeSession } from "./resume.js";
import type { CliResumeRequest, RunDependencies } from "./cli-types.js";
type ProviderRegistryRuntime = Awaited<ReturnType<NonNullable<RunDependencies["startProcessProviderRegistryRuntime"]>>>;
interface TuiProcessRuntimeState {
    providerRegistryRuntimePromise: Promise<ProviderRegistryRuntime> | undefined;
    shutdownTelemetry: (() => Promise<void>) | undefined;
}
export const createTuiProcessRuntimeState = (): TuiProcessRuntimeState => ({ providerRegistryRuntimePromise: undefined, shutdownTelemetry: undefined, });
export async function prepareTuiAppRuntime(deps: RunDependencies, version: string, request: CliResumeRequest, state: TuiProcessRuntimeState) {
    const env = deps.env ?? process.env;
    const workingDirectory = (deps.cwd ?? process.cwd)();
    const dotenvResult = (deps.loadDotenv ?? loadCliDotenv)({ cwd: workingDirectory, env, });
    if (dotenvResult.error) {
        throw new Error(`Failed to load environment file: ${dotenvResult.path}`, { cause: dotenvResult.error, });
    }
    const sessionId = await resolveResumeSession(request, workingDirectory, env, deps);
    const bootstrapModule = deps.createLCodeApp ? undefined : await loadBootstrapModule();
    const createAppFactory = deps.createLCodeApp ?? bootstrapModule?.createLCodeApp;
    if (!createAppFactory)
        throw new Error("LCode app factory is unavailable.");
    const prepareTelemetry = deps.prepareLCodeTelemetryEnv ?? bootstrapModule?.prepareLCodeTelemetryEnv;
    if (prepareTelemetry) {
        state.shutdownTelemetry =
            deps.shutdownLCodeTelemetry ?? bootstrapModule?.shutdownLCodeTelemetry;
    }
    const appEnv = prepareTelemetry
        ? await prepareTelemetry(env, { cliVersion: version, productVersion: env.LCODE_APP_VERSION, })
        : env;
    const startProviderRegistryRuntime = deps.startProcessProviderRegistryRuntime ??
        bootstrapModule?.startProcessProviderRegistryRuntime;
    if (!startProviderRegistryRuntime) {
        throw new Error("Provider Registry runtime is unavailable.");
    }
    state.providerRegistryRuntimePromise ??= startProviderRegistryRuntime(appEnv, deps.skipUserConfig
        ? {}
        : {
            standalone: {
                ...createCliProviderRefreshReporter(),
                ...(deps.userConfigPath ? { legacyCliUserConfigFilePath: deps.userConfigPath } : {}),
            },
        });
    const providerRegistryRuntime = await state.providerRegistryRuntimePromise;
    const configuredDefaultModelSelection = providerRegistryRuntime?.modelSelectionConfigRepository
        ? await providerRegistryRuntime.modelSelectionConfigRepository.read()
        : providerRegistryRuntime?.configuredDefaultModelSelection;
    return {
        appEnv,
        configuredDefaultModelSelection,
        createAppFactory,
        providerRegistryRuntime,
        sessionId,
        workingDirectory,
    };
}
