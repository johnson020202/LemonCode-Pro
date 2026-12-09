import { useMemo } from "react";
import type { LCodeAgentWorkspaceTarget } from "@lcode/services";
import type { AutomationWorkspaceOption } from "@/settings/automationWorkspaceOptions.js";
import type { SavedWorkflowProjectTarget } from "@/settings/saved-workflows/savedWorkflowContract.js";
import type { SavedWorkflowLaunchTarget } from "@/settings/saved-workflows/useSavedWorkflowLauncher.js";
interface SavedWorkflowProjectTargets {
    target: LCodeAgentWorkspaceTarget;
    projectTarget: SavedWorkflowProjectTarget;
    launchTarget: SavedWorkflowLaunchTarget;
}
export function useSavedWorkflowProjectTargets(project: Pick<AutomationWorkspaceOption, "workspacePath" | "workspaceIdentity">, remoteSessionId: string | null): SavedWorkflowProjectTargets {
    const target = useMemo<LCodeAgentWorkspaceTarget>(() => ({
        workspacePath: project.workspacePath,
        ...(project.workspaceIdentity?.trim()
            ? { workspaceIdentity: project.workspaceIdentity }
            : {}),
        ...(remoteSessionId ? { remoteSessionId } : {}),
    }), [project.workspacePath, project.workspaceIdentity, remoteSessionId]);
    const projectTarget = useMemo<SavedWorkflowProjectTarget>(() => ({ workspacePath: project.workspacePath, ...(project.workspaceIdentity ? { workspaceIdentity: project.workspaceIdentity } : {}), }), [project.workspacePath, project.workspaceIdentity]);
    const launchTarget = useMemo<SavedWorkflowLaunchTarget>(() => ({
        workspacePath: project.workspacePath,
        ...(project.workspaceIdentity ? { workspaceIdentity: project.workspaceIdentity } : {}),
        ...(remoteSessionId ? { remoteSessionId } : {}),
    }), [project.workspacePath, project.workspaceIdentity, remoteSessionId]);
    return { target, projectTarget, launchTarget };
}
