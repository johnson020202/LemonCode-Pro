import { useMemo } from "react";
import type { LCodeConfigOption } from "@lcode/shared";
import { selectWorkspaceLCodeState, useLCodeSessionStore } from "@/store/lcodeSessionStore.js";
function workflowSubagentProviderNameLookup(configOptions: readonly LCodeConfigOption[] | null | undefined): ((providerId: string) => string | undefined) | undefined {
    const entries = configOptions?.find((option) => option.category === "model")?.options;
    if (entries === undefined) {
        return undefined;
    }
    const names = new Map<string, string>();
    for (const entry of entries) {
        const providerId = entry.modelProviderId?.trim();
        const providerName = entry.modelProviderName?.trim();
        if (!providerId || !providerName || providerName === providerId) {
            continue;
        }
        if (!names.has(providerId)) {
            names.set(providerId, providerName);
        }
    }
    return names.size === 0 ? undefined : (providerId: string) => names.get(providerId);
}
export function useWorkflowSubagentModelProviderName(workspacePath: string | undefined, workspaceIdentity?: string): ((providerId: string) => string | undefined) | undefined {
    const configOptions = useLCodeSessionStore((state) => workspacePath === undefined
        ? undefined
        : selectWorkspaceLCodeState(state, workspacePath, workspaceIdentity).configOptions);
    return useMemo(() => workflowSubagentProviderNameLookup(configOptions), [configOptions]);
}
