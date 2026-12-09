import type { ILCodeSessionService } from "@lcode/services";
import { logger } from "@/logger.js";
import { useLCodeSessionStore } from "@/store/lcodeSessionStore.js";
interface DeferredDraftRuntimeChangeParams {
    logScope: string;
    reason: string;
    workspacePath?: string | null;
    workspaceIdentity?: string | null;
    lcodeSessionService: Pick<ILCodeSessionService, "closeSession">;
}
export async function invalidateDeferredDraftSessionForRuntimeChange(params: DeferredDraftRuntimeChangeParams): Promise<void> {
    if (!params.workspacePath) {
        return;
    }
    const workspaceIdentity = params.workspaceIdentity?.trim() || undefined;
    const store = useLCodeSessionStore.getState();
    const draftSessionId = store.getWorkspaceState(params.workspacePath, workspaceIdentity).draftSessionId;
    store.invalidateDraftRuntime(params.workspacePath, workspaceIdentity);
    if (!draftSessionId) {
        return;
    }
    try {
        await params.lcodeSessionService.closeSession({
            workspacePath: params.workspacePath,
            ...(workspaceIdentity ? { workspaceIdentity } : {}),
            sessionId: draftSessionId,
        });
        logger.info(`[${params.logScope}] invalidated deferred draft session after runtime change`, {
            draftSessionId,
            reason: params.reason,
            workspaceIdentity: workspaceIdentity ?? null,
            workspacePath: params.workspacePath,
        });
    }
    catch (error) {
        logger.warn(`[${params.logScope}] close deferred draft session after runtime change failed`, {
            draftSessionId,
            reason: params.reason,
            workspaceIdentity: workspaceIdentity ?? null,
            workspacePath: params.workspacePath,
            error: error instanceof Error ? error.message : String(error),
        });
    }
}
export async function invalidateDeferredDraftSessionForSkillChange(params: Omit<DeferredDraftRuntimeChangeParams, "logScope">): Promise<void> {
    await invalidateDeferredDraftSessionForRuntimeChange({ ...params, logScope: "skills" });
}
