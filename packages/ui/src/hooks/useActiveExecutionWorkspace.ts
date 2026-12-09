import { useEffect, useState } from "react";
import type { LCodeWorkspaceRef } from "@lcode/shared";
import type { WorktreeBinding } from "@lcode/services";
import { useLCodeSessionService } from "./useLCodeSessionService.js";
import { useWorkspaceServices } from "./useWorkspaceServices.js";
import { useWorktreeLifecycleStore } from "@/store/worktreeLifecycleStore.js";
export function useActiveExecutionWorkspace(workspacePath: string, workspaceIdentity: string | undefined, taskId: string | null, remoteSessionId?: string | null) {
    const service = useLCodeSessionService(workspacePath, remoteSessionId, workspaceIdentity);
    const { worktreeService } = useWorkspaceServices(workspacePath, remoteSessionId, workspaceIdentity);
    const scope = JSON.stringify([ workspaceIdentity?.trim() || workspacePath, workspacePath, remoteSessionId ?? null, taskId, ]);
    const lifecycleRevision = useWorktreeLifecycleStore((state) => state.revisions[workspaceIdentity?.trim() || workspacePath] ?? 0);
    const generation = lifecycleRevision;
    const [state, setState] = useState<{
        scope: string;
        generation: number;
        service?: typeof service;
        worktreeService?: typeof worktreeService;
        workspace?: LCodeWorkspaceRef;
        binding?: WorktreeBinding;
        error?: string;
    }>({ scope, generation });
    useEffect(() => {
        if (!taskId)
            return;
        let cancelled = false;
        void (async () => {
            const [snapshot, binding] = await Promise.allSettled([
                service.readSession({
                    workspacePath,
                    workspaceIdentity,
                    sessionId: taskId,
                    messageLimit: 1,
                }),
                worktreeService?.getBinding({ workspacePath, workspaceIdentity, taskId }) ??
                    Promise.resolve(null),
            ]);
            if (snapshot.status === "rejected")
                throw snapshot.reason;
            const workspace = snapshot.value.session.workspace;
            if (workspace.executionBindingId &&
                (binding.status === "rejected" || !binding.value || binding.value.status !== "ready"))
                throw new Error("\u5DE5\u4F5C\u6811\u5C1A\u672A\u5C31\u7EEA\uFF0C\u8BF7\u5728\u4F1A\u8BDD\u4E2D\u6062\u590D\u6216\u68C0\u67E5\u5B9E\u9645\u6267\u884C\u76EE\u5F55\u3002");
            if (!cancelled)
                setState({
                    scope,
                    generation,
                    service,
                    worktreeService,
                    workspace,
                    ...(binding.status === "fulfilled" && binding.value ? { binding: binding.value } : {}),
                });
        })().catch((error: unknown) => {
            if (!cancelled)
                setState({
                    scope,
                    generation,
                    service,
                    worktreeService,
                    error: error instanceof Error ? error.message : String(error),
                });
        });
        return () => {
            cancelled = true;
        };
    }, [service, worktreeService, workspacePath, workspaceIdentity, taskId, scope, generation]);
    if (!taskId)
        return {
            workspace: { workspacePath, ...(workspaceIdentity ? { workspaceIdentity } : {}), } as LCodeWorkspaceRef,
            binding: undefined,
            pending: false,
        };
    return state.scope === scope &&
        state.generation === generation &&
        state.service === service &&
        state.worktreeService === worktreeService
        ? { ...state, pending: !state.workspace && !state.error }
        : { workspace: undefined, binding: undefined, pending: true };
}
