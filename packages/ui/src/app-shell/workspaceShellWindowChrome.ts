interface WorkspaceShellWindowChromeOptions {
    isMacDesktop?: boolean;
    isWindowsDesktop?: boolean;
    isLinuxDesktop?: boolean;
    macOSMajorVersion?: number | null;
    isWindowsMaximized: boolean;
    supportsNativeRoundedCorners: boolean | null;
}
type WorkspaceShellPlatformRadiusOptions = Pick<WorkspaceShellWindowChromeOptions, "isMacDesktop" | "isWindowsDesktop" | "isLinuxDesktop" | "macOSMajorVersion">;
export function resolveWorkspaceShellPanelRadiusPx({ isMacDesktop, isWindowsDesktop, macOSMajorVersion, }: WorkspaceShellPlatformRadiusOptions): number {
    if (isWindowsDesktop)
        return 5;
    if (isMacDesktop)
        return (macOSMajorVersion ?? 0) >= 26 ? 12 : 6;
    return 12;
}
export function resolveWorkspaceShellResizeHandleInsetPx(options: WorkspaceShellPlatformRadiusOptions): number {
    return resolveWorkspaceShellPanelRadiusPx(options) + 4;
}
export function resolveWorkspaceShellWindowChromeClass({ isMacDesktop, isWindowsDesktop, isLinuxDesktop, macOSMajorVersion, supportsNativeRoundedCorners, }: WorkspaceShellWindowChromeOptions): string {
    if (isLinuxDesktop)
        return "rounded-xl border border-border";
    if (!isWindowsDesktop) {
        const radius = resolveWorkspaceShellPanelRadiusPx({ isMacDesktop, macOSMajorVersion });
        return radius === 6 ? "rounded-[6px] border border-border" : "rounded-xl border border-border";
    }
    if (supportsNativeRoundedCorners === null) {
        return "rounded-[5px] border border-border";
    }
    if (!supportsNativeRoundedCorners) {
        return "rounded-l-[5px] border border-border";
    }
    return "rounded-[5px] border border-border";
}
