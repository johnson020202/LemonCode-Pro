import { createGitCommandProvider } from "./providers/gitCommandProvider.js";
import type { WorktreeGitPort } from "../worktree/node.js";
export function createWorktreeGitPort(): WorktreeGitPort {
  return createGitCommandProvider();
}
