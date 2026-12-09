import type { WorktreeIntegration } from "@lcode/services";
import type { GitPublishState, GitRemoteInfo, GitTagInfo, GitUnsupportedTagInfo } from "@lcode/shared";
import { freezePublishPlan, validatePublishOptions, type PublishOptions, type PublishPlan } from "@/git-action-menu/publishModel.js";
export function worktreePublicationPlan(input: {
  operation: Pick<WorktreeIntegration, "status" | "targetPath" | "targetBranch" | "repositoryPath">;
  workspaceIdentity?: string;
  state: GitPublishState;
  options: PublishOptions;
  remotes: GitRemoteInfo[];
  tags: GitTagInfo[];
  unsupportedTags?: GitUnsupportedTagInfo[];
}): { plan: PublishPlan; error?: never } | { error: string; plan?: never } {
  const { operation, state, options, tags } = input;
  if (
    operation.status !== "published" ||
    !state.headCommitHash ||
    state.branchName !== operation.targetBranch
  )
    return { error: "worktree.publishTargetChanged" };
  const invalid = validatePublishOptions(options, { ...input, withCommit: false });
  if (invalid) return { error: `git.publish.error.${invalid}` };
  return {
    plan: freezePublishPlan({
      request: {
        workspacePath: operation.repositoryPath ?? operation.targetPath,
        workspaceIdentity: input.workspaceIdentity,
        sourceBranch: operation.targetBranch,
      },
      options,
      state,
      tags,
      files: [],
    }),
  };
}
