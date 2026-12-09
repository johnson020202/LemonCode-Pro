import type { LCodeProvider } from "@lcode/shared";
export function resolveWorkspaceHeaderProvider(activeTaskProvider: LCodeProvider | null, selectedProvider: LCodeProvider): LCodeProvider {
    return activeTaskProvider ?? selectedProvider;
}
