import type { ModelConnectivityResult } from "@lcode/shared";
import type { ProviderSettingsConnectivityTester } from "./providerFacadeServices.js";
interface FormalModelConnectivityInput {
    readonly workspacePath: string;
    readonly workspaceIdentity?: string;
    readonly mode?: "temporary";
    readonly selection: { readonly providerId: string; readonly modelId: string; };
}
type FormalModelConnectivityExecutor = (input: FormalModelConnectivityInput) => Promise<ModelConnectivityResult>;
export function createProviderSettingsConnectivityTester(dependencies: { readonly testModelConnectivity: FormalModelConnectivityExecutor; }): ProviderSettingsConnectivityTester {
    return async (input) => {
        try {
            return await dependencies.testModelConnectivity({
                workspacePath: input.workspacePath,
                ...(input.workspaceIdentity ? { workspaceIdentity: input.workspaceIdentity } : {}),
                ...(input.mode ? { mode: input.mode } : {}),
                selection: { providerId: input.providerId, modelId: input.modelId, },
            });
        }
        catch (error) {
            return { success: false, error: { message: error instanceof Error ? error.message : String(error) }, };
        }
    };
}
export type { ModelConnectivityResult };
