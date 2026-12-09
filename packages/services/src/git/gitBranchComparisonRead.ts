import type { GitRefreshRequest } from "@lcode/shared";
import type { GitBranchComparisonSnapshot, GitCliRepo } from "./repo/gitCliRepo.js";
export async function readOptionalBranchComparison(
  repo: GitCliRepo,
  params: GitRefreshRequest,
): Promise<{ snapshot: GitBranchComparisonSnapshot | null; error?: string }> {
  if (!params.includeBranchComparison) return { snapshot: null };
  try {
    return { snapshot: await repo.getBranchComparison(params.workspacePath) };
  } catch (error) {
    return { snapshot: null, error: error instanceof Error ? error.message || error.name : String(error), };
  }
}
