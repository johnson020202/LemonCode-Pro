import type { GitCommitRequest, GitCommitResult } from "@lcode/shared";
import type { CommitReviewService } from "./commitReviewService.js";
import type { GitCliRepo } from "./repo/gitCliTypes.js";
import type { GitPublishStateReader } from "./repo/gitPublishState.js";
export async function commitWithPublishState(repo: GitCliRepo, reviews: CommitReviewService | null, state: GitPublishStateReader, params: GitCommitRequest): Promise<GitCommitResult> {
    const expected = params.expectedState;
    let committed: GitCommitResult;
    if (params.review) {
        if (!reviews)
            throw new Error("\u63D0\u4EA4\u5BA1\u6838\u4E0D\u53EF\u7528\u3002");
        committed = { ...(await reviews.commit(params, expected ? () => state.assertCurrent(params.workspacePath, expected) : undefined)), };
    }
    else {
        const summary = (await repo.getStatus(params.workspacePath)).summary;
        if (params.expectedState)
            await state.assertCurrent(params.workspacePath, params.expectedState);
        committed = {
            ...(await repo.commit(params.workspacePath, params.message, params.paths, { stagedOnly: params.stagedOnly, })),
            summary,
        };
    }
    try {
        repo.invalidate(params.workspacePath);
        committed = { ...committed, summary: (await repo.getStatus(params.workspacePath)).summary };
    }
    catch {
        committed.warning ??= "\u63D0\u4EA4\u5DF2\u6210\u529F\uFF0C\u4F46\u72B6\u6001\u5237\u65B0\u5931\u8D25\uFF0C\u8BF7\u5237\u65B0\u540E\u67E5\u770B\u3002";
    }
    if (params.expectedState) {
        try {
            const next = await state.capture(params.workspacePath);
            if (next.headCommitHash !== committed.commitHash ||
                next.branchName !== params.expectedState.branchName ||
                next.worktreeFingerprint !== params.expectedState.worktreeFingerprint) {
                throw new Error("HEAD\u3001\u5206\u652F\u6216\u5DE5\u4F5C\u6811\u5728\u63D0\u4EA4\u540E\u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u786E\u8BA4\u53D1\u5E03\u3002");
            }
            if (!committed.warning)
                committed.publishState = next;
        }
        catch (error) {
            committed.warning = [ committed.warning, `提交已成功，但${error instanceof Error ? error.message : String(error)}`, ]
                .filter(Boolean)
                .join("\n");
            delete committed.publishState;
        }
    }
    return committed;
}
