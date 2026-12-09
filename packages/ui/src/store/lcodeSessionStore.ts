import { create } from "zustand";
import { shouldExposeE2EStoreBridge } from "@/lib/e2eStoreBridge.js";
import { type LCodeSessionStoreState } from "./lcodeSessionStoreTypes.js";
import { getWorkspaceState } from "./lcodeSessionStoreSelectors.js";
import { createNavigationSlice } from "./lcodeSessionStoreNavigation.js";
import { createTaskSlice } from "./lcodeSessionStoreTaskSlice.js";
import { createWorkspaceSlice } from "./lcodeSessionStoreWorkspaceSlice.js";
import { uiMemoryDiagnosticsRegistry } from "@/lib/memoryDiagnostics.js";
export const useLCodeSessionStore = create<LCodeSessionStoreState>()((set, get) => ({
    workspaces: {},
    ...createNavigationSlice(set, get),
    ...createWorkspaceSlice(set),
    ...createTaskSlice(set),
    getWorkspaceState: (workspacePath: string, workspaceIdentity?: string) => getWorkspaceState(get(), workspacePath, workspaceIdentity),
}));
type LCodeSessionStoreE2EBridge = typeof useLCodeSessionStore;
declare global {
    interface Window { __lcodeSessionStoreE2E?: LCodeSessionStoreE2EBridge; }
}
if (shouldExposeE2EStoreBridge()) {
    window.__lcodeSessionStoreE2E = useLCodeSessionStore;
}
export * from "./lcodeSessionStoreTypes.js";
export * from "./lcodeSessionStoreSelectors.js";
export type { TaskNavigationHistory, TaskNavEntry, WorkspaceNavEntry } from "@/lib/taskNavigationHistory.js";
uiMemoryDiagnosticsRegistry.register("sessionStore", () => ({ workspaces: Object.keys(useLCodeSessionStore.getState().workspaces).length, }));
