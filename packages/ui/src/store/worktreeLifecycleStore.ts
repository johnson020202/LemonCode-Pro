import { create } from "zustand";
export const useWorktreeLifecycleStore = create<{ revisions: Record<string, number>; invalidate(workspacePath: string, workspaceIdentity?: string): void; }>((set) => ({
    revisions: {},
    invalidate: (workspacePath, workspaceIdentity) => set((state) => {
        const scope = workspaceIdentity?.trim() || workspacePath;
        return { revisions: { ...state.revisions, [scope]: (state.revisions[scope] ?? 0) + 1 } };
    }),
}));
