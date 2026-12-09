interface RootStartupGateState {
    isResolvingStartupAuthState: boolean;
    isResolvingProviderStartupState: boolean;
    isRestoring: boolean;
    isBootstrappingInitialWorkspace: boolean;
}
interface RootStartupLoadingVisibilityState extends RootStartupGateState { isDesktop: boolean | undefined; welcomeScreenOpen: boolean; }
interface FallbackWorkspaceCreateState { isMounted: boolean; activeWorkspacePath: string | null; }
interface ProviderStartupSyncState { providerFamilyDomainMigrationComplete: boolean; modelSelectionViewHydrated: boolean; }
interface ProviderStartupResolutionState { providerStartupSyncPending: boolean; providerAvailabilityStartupCheckCompleted: boolean; }
export function shouldBlockRootRender(state: RootStartupGateState): boolean {
    return (state.isResolvingStartupAuthState ||
        state.isResolvingProviderStartupState ||
        state.isRestoring ||
        state.isBootstrappingInitialWorkspace);
}
export function shouldShowRootStartupLoading(state: RootStartupLoadingVisibilityState): boolean {
    return Boolean(state.isDesktop) && !state.welcomeScreenOpen && shouldBlockRootRender(state);
}
export interface WebStartupFallbackVisibilityState { isDesktop: boolean | undefined; hasWorkspaceShell: boolean; isSettingsTabActive: boolean; }
export function shouldRenderWebStartupFallback(state: WebStartupFallbackVisibilityState): boolean {
    return !state.isDesktop && !state.hasWorkspaceShell && !state.isSettingsTabActive;
}
export function shouldEnableProviderAvailabilityLoginEntryGuard(): boolean {
    return true;
}
export function shouldResolveProviderStartupState(state: ProviderStartupResolutionState): boolean {
    return state.providerStartupSyncPending || !state.providerAvailabilityStartupCheckCompleted;
}
export function shouldOpenFallbackWorkspaceAfterCreate(state: FallbackWorkspaceCreateState): boolean {
    return state.isMounted && !state.activeWorkspacePath;
}
export function isProviderStartupSyncPending(state: ProviderStartupSyncState): boolean {
    return !state.providerFamilyDomainMigrationComplete || !state.modelSelectionViewHydrated;
}
