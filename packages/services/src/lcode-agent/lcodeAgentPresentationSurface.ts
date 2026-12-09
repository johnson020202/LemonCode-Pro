import type { ServiceAuthorityMode } from "@lcode/shared";
export type LCodeAgentPresentationSurface = "desktop";
interface LCodeAgentPresentationHostFacts {
    runtimeSurface?: "desktop_local_host" | "remote_workspace_host";
    serviceAuthorityMode?: ServiceAuthorityMode;
    desktopContextPromptEnabled?: boolean;
}
export function resolveLCodeAgentPresentationSurface(facts: LCodeAgentPresentationHostFacts): LCodeAgentPresentationSurface | undefined {
    const isDesktopHost = facts.runtimeSurface === "desktop_local_host" ||
        facts.serviceAuthorityMode === "desktop-attached-remote";
    if (!isDesktopHost || facts.desktopContextPromptEnabled === false) {
        return undefined;
    }
    return "desktop";
}
