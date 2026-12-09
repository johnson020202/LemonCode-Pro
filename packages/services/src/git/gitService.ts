import { deleteBranchRequest } from "./repo/gitBranchDeletion.js";
import { resolve } from "node:path";
import { gitCommitRequestSchema, gitCreateTagRequestSchema, gitCreateTagResultSchema, gitGenerateCommitMessageRequestSchema, gitPublishStateSchema, gitPublicationRequestSchema, gitPushRequestSchema, gitRepositoryRequestSchema, gitRemoteListResultSchema, gitTagListResultSchema, type GitBranchComparison, type GitFileChange, type GitChangeSectionId } from "@lcode/shared";
import { GitPublishRepo } from "./repo/gitPublishRepo.js";
import { commitWithPublishState } from "./gitServiceCommit.js";
import { readOptionalBranchComparison } from "./gitBranchComparisonRead.js";
import { isPathInWorkspaceScope, normalizeGitPath, toWorkspaceRelativeGitPath } from "./config.js";
import { filterCommitMessageFilesByCurrentSession } from "./commitMessageFileScope.js";
import type { IGitService } from "./git.js";
import { GitReviewWorkspaceState } from "./gitReviewWorkspaceState.js";
import type { GitCommitMessageGenerator } from "./gitCommitMessageGenerator.js";
import { CommitReviewService, type MutationJournalReader } from "./commitReviewService.js";
import { CommitReviewRepo } from "./repo/commitReviewRepo.js";
import { createGitCommandProvider, type GitCommandProvider } from "./providers/gitCommandProvider.js";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import { createGitCliRepo, type GitBranchComparisonChange, type GitBranchComparisonSnapshot, type GitCliRepo, type GitStatusEntry, type GitStatusSnapshot } from "./repo/gitCliRepo.js";
const logger = createServiceLogger("git-commit-review");
function toAbsolutePath(repoRoot: string, repoRelativePath: string): string {
    return resolve(repoRoot, ...normalizeGitPath(repoRelativePath).split("/"));
}
function matchesWorkspaceScope(workspaceInRepoPath: string, entry: { path: string; originalPath: string | null; }): boolean {
    return (isPathInWorkspaceScope(entry.path, workspaceInRepoPath) ||
        (entry.originalPath ? isPathInWorkspaceScope(entry.originalPath, workspaceInRepoPath) : false));
}
function buildFileChange(snapshot: GitStatusSnapshot, entry: GitStatusEntry, section: GitChangeSectionId, added: number, removed: number): GitFileChange {
    return {
        path: toAbsolutePath(snapshot.resolution.repoRoot, entry.path),
        repoRelativePath: entry.path,
        workspaceRelativePath: toWorkspaceRelativeGitPath(entry.path, snapshot.summary.workspaceInRepoPath),
        x: entry.x ?? undefined,
        y: entry.y ?? undefined,
        kind: entry.kind,
        section,
        added,
        removed,
        isStaged: section === "staged",
        isUntracked: section === "untracked",
        isConflicted: section === "conflicted",
    };
}
function shouldIncludeUntrackedChange(entry: GitStatusEntry, stat: { added: number; removed: number; }): boolean {
    return entry.path.endsWith("/") || stat.added > 0 || stat.removed > 0;
}
function toChangeForSource(snapshot: GitStatusSnapshot, entry: GitStatusEntry, sourceId: "unstaged" | "staged"): GitFileChange | null {
    if (!matchesWorkspaceScope(snapshot.summary.workspaceInRepoPath, entry)) {
        return null;
    }
    if (sourceId === "staged") {
        if (entry.isUntracked || entry.isConflicted || !entry.x || entry.x === ".") {
            return null;
        }
        const stat = snapshot.stagedStats.get(entry.path) ?? { added: 0, removed: 0, };
        return buildFileChange(snapshot, entry, "staged", stat.added, stat.removed);
    }
    if (entry.isConflicted) {
        return buildFileChange(snapshot, entry, "conflicted", 0, 0);
    }
    if (entry.isUntracked) {
        const stat = snapshot.untrackedStats.get(entry.path) ?? { added: 0, removed: 0, };
        if (!shouldIncludeUntrackedChange(entry, stat)) {
            return null;
        }
        return buildFileChange(snapshot, entry, "untracked", stat.added, stat.removed);
    }
    if (!entry.y || entry.y === ".") {
        return null;
    }
    const stat = snapshot.unstagedStats.get(entry.path) ?? { added: 0, removed: 0, };
    return buildFileChange(snapshot, entry, "unstaged", stat.added, stat.removed);
}
function getChangesForSource(snapshot: GitStatusSnapshot, sourceId: "unstaged" | "staged"): GitFileChange[] {
    return snapshot.entries
        .map((entry) => toChangeForSource(snapshot, entry, sourceId))
        .filter((entry): entry is GitFileChange => Boolean(entry));
}
function toBranchComparisonChange(snapshot: GitBranchComparisonSnapshot, change: GitBranchComparisonChange): GitFileChange | null {
    if (!matchesWorkspaceScope(snapshot.resolution.workspaceInRepoPath, change)) {
        return null;
    }
    return {
        path: toAbsolutePath(snapshot.resolution.repoRoot, change.path),
        repoRelativePath: change.path,
        workspaceRelativePath: toWorkspaceRelativeGitPath(change.path, snapshot.resolution.workspaceInRepoPath),
        kind: change.kind,
        section: "branch",
        added: change.added,
        removed: change.removed,
        isStaged: false,
        isUntracked: false,
        isConflicted: false,
    };
}
const COMMIT_MESSAGE_DIFF_FILE_LIMIT = 8;
function getCommitMessageDiffQueries(files: readonly GitFileChange[], includeUnstaged: boolean): Array<{ path: string; sourceId: "unstaged" | "staged"; }> {
    const queries: Array<{ path: string; sourceId: "unstaged" | "staged"; }> = [];
    for (const file of files.slice(0, COMMIT_MESSAGE_DIFF_FILE_LIMIT)) {
        if (file.section === "staged") {
            queries.push({ path: file.path, sourceId: "staged" });
            continue;
        }
        if (!includeUnstaged) {
            continue;
        }
        queries.push({ path: file.path, sourceId: "unstaged" });
    }
    return queries;
}
export function createGitService(options?: {
    repo?: GitCliRepo;
    commandProvider?: GitCommandProvider;
    commitMessageGenerator?: GitCommitMessageGenerator;
    mutationJournalReader?: MutationJournalReader;
    reviewStateDataDir?: string;
}): IGitService {
    const command = options?.commandProvider ?? createGitCommandProvider();
    const repo = options?.repo ?? createGitCliRepo({ commandProvider: command });
    const publish = new GitPublishRepo(repo, command);
    const reviewWorkspace = new GitReviewWorkspaceState(options?.reviewStateDataDir);
    const reviews = new CommitReviewService(new CommitReviewRepo(repo, command), options?.commitMessageGenerator, options?.mutationJournalReader);
    return {
        getReviewWorkspace: (params) => reviewWorkspace.read(params),
        updateReviewWorkspace: (params) => reviewWorkspace.update(params),
        onDynamicReviewWorkspace: (params) => reviewWorkspace.subscribe(params),
        async getCommitReview(params) {
            return reviews.read(params);
        },
        async getRepositorySummary(params) {
            const status = await repo.getStatus(params.workspacePath);
            return status.summary;
        },
        async getWorkspaceRepositoryInfo(params) {
            return await repo.getWorkspaceRepositoryInfo(params.workspacePath);
        },
        deleteBranch: (params) => deleteBranchRequest(repo, params),
        getLocalBranches: (params) => repo.listLocalBranches(params.workspacePath),
        async getCommitGraph(params) {
            const snapshot = await repo.getCommitGraph(params.workspacePath, params.maxCount, params.skip);
            return { commits: snapshot.commits, hasMore: snapshot.hasMore, };
        },
        async switchBranch(params) {
            return await repo.switchBranch(params.workspacePath, params.targetBranchName);
        },
        async createBranchAndSwitch(params) {
            return await repo.createBranchAndSwitch(params.workspacePath, params.branchName, params.startPoint);
        },
        async getChanges(params) {
            const status = await repo.getStatus(params.workspacePath);
            return getChangesForSource(status, params.sourceId);
        },
        async getIgnoredPaths(params) {
            return await repo.getIgnoredPaths(params.workspacePath, params.paths);
        },
        async getDiff(params) {
            return await repo.getDiff(params);
        },
        async getBranchComparison(params): Promise<GitBranchComparison> {
            const comparison = await repo.getBranchComparison(params.workspacePath);
            return {
                baseRef: comparison.baseRef,
                headRef: comparison.headRef,
                comparisonLabel: comparison.comparisonLabel,
                changes: comparison.changes
                    .map((change) => toBranchComparisonChange(comparison, change))
                    .filter((change): change is GitFileChange => Boolean(change)),
            };
        },
        async stagePaths(params) {
            await repo.stage(params.workspacePath, params.paths);
        },
        async unstagePaths(params) {
            await repo.unstage(params.workspacePath, params.paths);
        },
        async discardPaths(params) {
            await repo.discard(params.workspacePath, params.paths, params.staged ?? false);
        },
        async generateCommitMessage(input) {
            const params = gitGenerateCommitMessageRequestSchema.parse(input);
            if (!options?.commitMessageGenerator) {
                throw new Error("Commit message generation is not available.");
            }
            const includeUnstaged = (params as { includeUnstaged?: boolean; }).includeUnstaged ?? true;
            const status = await repo.getStatus(params.workspacePath);
            const unstagedChanges = includeUnstaged ? getChangesForSource(status, "unstaged") : [];
            const stagedChanges = getChangesForSource(status, "staged");
            const files = filterCommitMessageFilesByCurrentSession({
                files: [...unstagedChanges, ...stagedChanges],
                workspacePath: params.workspacePath,
                repoRoot: status.resolution.repoRoot,
                workspaceInRepoPath: status.resolution.workspaceInRepoPath,
                currentSessionFilePaths: params.currentSessionFilePaths,
                excludedFilePaths: params.excludedFilePaths,
            });
            if (files.length === 0) {
                throw new Error("There are no changes available to commit.");
            }
            let reviewError: string | undefined;
            if (params.review && reviews) {
                try {
                    return await reviews.generate({
                        ...params,
                        includeUnstaged,
                        paths: [...new Set(files.map((file) => file.path))],
                    });
                }
                catch (error) {
                    logger.warn(undefined, "\u63D0\u4EA4\u5BA1\u6838\u751F\u6210\u5931\u8D25\uFF0C\u7EE7\u7EED\u751F\u6210\u65E0\u63D0\u4EA4\u6743\u9650\u7684\u7EAA\u8981", { fileCount: files.length, errorName: error instanceof Error ? error.name : "unknown", });
                    reviewError = error instanceof Error ? error.message : "\u63D0\u4EA4\u5BA1\u6838\u4E0D\u53EF\u7528\uFF0C\u8BF7\u6539\u7528\u624B\u52A8\u63D0\u4EA4\u3002";
                }
            }
            const diffQueries = getCommitMessageDiffQueries(files, includeUnstaged);
            const diffResults = await Promise.allSettled(diffQueries.map((query) => repo.getDiff({ workspacePath: params.workspacePath, path: query.path, sourceId: query.sourceId, })));
            const diffs = diffResults.flatMap((result) => result.status === "fulfilled" && (result.value.patch || result.value.summary)
                ? [result.value]
                : []);
            try {
                const generated = await options.commitMessageGenerator.generate({
                    workspacePath: params.workspacePath,
                    ...(params.workspaceIdentity ? { workspaceIdentity: params.workspaceIdentity } : {}),
                    ...(params.locale ? { locale: params.locale } : {}),
                    branchName: status.summary.branchName,
                    files,
                    diffs,
                    ...(params.conversationContext
                        ? { conversationContext: params.conversationContext }
                        : {}),
                });
                return { ...generated, ...(reviewError ? { reviewError } : {}) };
            }
            catch (error) {
                if (!reviewError)
                    throw error;
                logger.warn(undefined, "\u63D0\u4EA4\u5BA1\u6838\u4E0E\u7EAA\u8981\u751F\u6210\u5747\u5931\u8D25", { fileCount: files.length, errorName: error instanceof Error ? error.name : "unknown", });
                return {
                    message: "",
                    providerId: "",
                    model: "",
                    reviewError: `${reviewError}\n提交纪要生成失败：${error instanceof Error ? error.message : "\u6A21\u578B\u4E0D\u53EF\u7528"}`,
                };
            }
        },
        async commit(params) {
            return commitWithPublishState(repo, reviews, publish.state, gitCommitRequestSchema.parse(params));
        },
        async push(params) {
            return publish.push(gitPushRequestSchema.parse(params));
        },
        async getPublishState(params) {
            const { workspacePath, sourceBranch } = gitPublicationRequestSchema.parse(params);
            const state = await publish.state.capture(workspacePath, sourceBranch);
            return gitPublishStateSchema.parse(state);
        },
        async listRemotes(params) {
            return gitRemoteListResultSchema.parse(await publish.listRemotes(gitRepositoryRequestSchema.parse(params)));
        },
        async listTags(params) {
            return gitTagListResultSchema.parse(await publish.listTags(gitRepositoryRequestSchema.parse(params)));
        },
        async createTag(params) {
            return gitCreateTagResultSchema.parse(await publish.createTag(gitCreateTagRequestSchema.parse(params)));
        },
        async getIdentity(params) {
            return await repo.getIdentity(params.workspacePath);
        },
        async refresh(params) {
            const statusPromise = repo.getStatus(params.workspacePath);
            const identityPromise = params.includeIdentity
                ? repo.getIdentity(params.workspacePath)
                : Promise.resolve(null);
            const [status, identity, branchComparisonResult] = await Promise.all([ statusPromise, identityPromise, readOptionalBranchComparison(repo, params), ]);
            const branchComparisonSnapshot = branchComparisonResult.snapshot;
            const branchComparison: GitBranchComparison | null = branchComparisonSnapshot
                ? {
                    baseRef: branchComparisonSnapshot.baseRef,
                    headRef: branchComparisonSnapshot.headRef,
                    comparisonLabel: branchComparisonSnapshot.comparisonLabel,
                    changes: branchComparisonSnapshot.changes
                        .map((change) => toBranchComparisonChange(branchComparisonSnapshot, change))
                        .filter((change): change is GitFileChange => Boolean(change)),
                }
                : null;
            return {
                summary: status.summary,
                identity,
                unstagedChanges: getChangesForSource(status, "unstaged"),
                stagedChanges: getChangesForSource(status, "staged"),
                branchComparison,
                branchComparisonError: branchComparisonResult.error,
            };
        },
    };
}
