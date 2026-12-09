import { parseRemoteWorkspaceIdentity, type LCodeWorkspaceRef } from "@lcode/shared";
export function buildWorkspaceRef(input: { workspaceIdentity?: string; workspacePath: string; environmentRef?: LCodeWorkspaceRef["environmentRef"]; }): LCodeWorkspaceRef {
  const workspaceIdentity = input.workspaceIdentity?.trim() || undefined;
  return {
    workspaceIdentity,
    workspaceKey: workspaceIdentity ?? input.workspacePath,
    workspacePath: input.workspacePath,
    ...(input.environmentRef ? { environmentRef: input.environmentRef } : {}),
  };
}
export function originWorkspaceRef(workspace: LCodeWorkspaceRef): LCodeWorkspaceRef {
  return workspace.originWorkspacePath
    ? buildWorkspaceRef({ workspacePath: workspace.originWorkspacePath, workspaceIdentity: workspace.originWorkspaceIdentity, })
    : workspace;
}
export function resolveWorkspaceRefFromId(workspaceId: string): LCodeWorkspaceRef {
  const parsedRemote = parseRemoteWorkspaceIdentity(workspaceId);
  if (!parsedRemote) {
    if (workspaceId.startsWith("remote:")) {
      throw new Error(`Invalid remote workspace identity: ${workspaceId}`);
    }
    return buildWorkspaceRef({ workspacePath: workspaceId });
  }
  return buildWorkspaceRef({ workspaceIdentity: workspaceId, workspacePath: parsedRemote.workspacePath, });
}
