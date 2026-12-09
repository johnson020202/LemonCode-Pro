import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { gitCommitReviewSelectionSchema, gitCommitReviewReadSchema, gitFileMutationJournalSchema, type GitCommitRequest, type GitCommitReview, type GitCommitResult, type GitFileMutationJournal, type Locale } from "@lcode/shared";
import { createServiceLogger } from "#src/logger/serviceLogger.js";
import { COMMIT_REVIEW_PROMPT_DATA_CHARS } from "./commitReviewModel.js";
import type { GitCommitMessageGenerator } from "./gitCommitMessageGenerator.js";
import { mergedSessionCommitPlan, planSessionCommits, type SessionCommitPlan } from "./commitReviewPlanner.js";
import type { CommitReviewRepo, CommitReviewSnapshot } from "./repo/commitReviewRepo.js";
import { normalizeInputPath } from "./repo/gitCliHelpers.js";
export type MutationJournalReader = (params: { workspacePath: string; workspaceIdentity?: string; paths: string[]; }) => Promise<GitFileMutationJournal>;
type ReviewRepo = Pick<CommitReviewRepo, "capture" | "describe" | "assertCurrent" | "commit" | "canonicalizeJournal"> & Partial<Pick<CommitReviewRepo, "recoverCommit">>;
interface ReviewEntry {
    key: string;
    workspacePath: string;
    snapshot: CommitReviewSnapshot;
    plan: SessionCommitPlan;
    review: GitCommitReview;
    done: Map<string, GitCommitResult>;
    pending?: Promise<GitCommitResult>;
}
const key = (params: { workspacePath: string; workspaceIdentity?: string; }) => params.workspaceIdentity?.trim() || params.workspacePath;
const logger = createServiceLogger("git-commit-review");
export class CommitReviewService {
    private readonly entries = new Map<string, ReviewEntry>();
    constructor(private readonly repo: ReviewRepo, private readonly model: Pick<GitCommitMessageGenerator, "review"> | undefined, private readonly journal?: MutationJournalReader) { }
    async generate(params: { workspacePath: string; workspaceIdentity?: string; locale?: Locale; paths: string[]; includeUnstaged: boolean; }) {
        if (!this.model)
            throw new Error("\u63D0\u4EA4\u5BA1\u6838\u751F\u6210\u4E0D\u53EF\u7528\uFF0C\u8BF7\u9009\u62E9\u53EF\u7528\u6A21\u578B\u3002");
        const snapshot = await this.repo.capture(params.workspacePath, params.paths, params.includeUnstaged);
        let journal: GitFileMutationJournal = { complete: false, mutations: [] };
        if (params.includeUnstaged && this.journal) {
            try {
                journal = gitFileMutationJournalSchema.parse(await this.journal({ ...params, paths: snapshot.paths.map((path) => resolve(snapshot.resolution.repoRoot, path)), }));
                journal.mutations = await Promise.all(journal.mutations.map(async (mutation) => ({ ...mutation, path: await normalizeInputPath(snapshot.resolution, mutation.path), })));
                journal = await this.repo.canonicalizeJournal(snapshot, journal);
            }
            catch {
                logger.warn(undefined, "\u63D0\u4EA4\u4FEE\u6539\u8BC1\u636E\u4E0D\u53EF\u7528\uFF0C\u8F6C\u4E3A\u5408\u5E76\u5BA1\u6838");
                journal = { complete: false, mutations: [] };
            }
        }
        let plan = snapshot.hasModeChanges
            ? mergedSessionCommitPlan(snapshot.files, "unattributed-write")
            : planSessionCommits(snapshot.files, journal);
        let groups = await this.describe(plan);
        if (JSON.stringify({ groups, warnings: plan.warnings }).length > COMMIT_REVIEW_PROMPT_DATA_CHARS) {
            plan = mergedSessionCommitPlan(snapshot.files, "review-truncated");
            groups = await this.describe(plan);
        }
        const output = await this.model.review({ ...params, groups, warnings: plan.warnings, });
        if (output.decision === "merge") {
            const priorWarnings = plan.warnings;
            plan = mergedSessionCommitPlan(snapshot.files, "ai-recommended-merge");
            plan.warnings.push(...priorWarnings);
            groups = await this.describe(plan);
            groups[0]!.message = output.mergedMessage;
        }
        else {
            for (const group of groups) {
                group.message = output.messages.find((item) => item.id === group.id)!.message;
                if (output.decision === "needsConfirmation" || output.warnings.length > 0)
                    group.requiresConfirmation = true;
            }
        }
        const warnings = [...new Set([...plan.warnings, ...output.warnings])];
        const review: GitCommitReview = { id: randomUUID(), mode: plan.mode, groups, warnings };
        await this.repo.assertCurrent(snapshot);
        while (this.entries.size >= 16) {
            const oldest = [...this.entries].find(([, value]) => !value.pending)?.[0];
            if (!oldest)
                throw new Error("\u63D0\u4EA4\u5BA1\u6838\u6B63\u5728\u8FDB\u884C\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002");
            this.entries.delete(oldest);
        }
        this.entries.set(review.id, {
            key: key(params),
            workspacePath: resolve(params.workspacePath),
            snapshot,
            plan,
            review,
            done: new Map(),
        });
        logger.info(undefined, "\u5DF2\u751F\u6210\u51BB\u7ED3\u63D0\u4EA4\u5BA1\u6838", { mode: review.mode, groupCount: groups.length });
        return { message: groups[0]!.message, providerId: output.providerId, model: output.model, review, };
    }
    private async describe(plan: SessionCommitPlan) {
        return Promise.all(plan.groups.map(async (group) => ({ ...group, files: await this.repo.describe(group.files), message: "", })));
    }
    read(params: { workspacePath: string; workspaceIdentity?: string; reviewId: string; }) {
        params = gitCommitReviewReadSchema.parse(params);
        const entry = this.entries.get(params.reviewId);
        if (!entry ||
            entry.key !== key(params) ||
            entry.workspacePath !== resolve(params.workspacePath))
            return null;
        const position = entry.review.groups.findIndex((group) => !entry.done.has(group.id));
        return { review: structuredClone(entry.review), position: position < 0 ? entry.review.groups.length : position, };
    }
    async commit(params: GitCommitRequest, assertBeforeCommit?: () => Promise<void>): Promise<GitCommitResult> {
        const selected = gitCommitReviewSelectionSchema.parse(params.review);
        const recovered = await this.repo.recoverCommit?.(params);
        if (recovered)
            return recovered;
        const entry = this.entries.get(selected.id);
        if (!entry ||
            entry.key !== key(params) ||
            entry.workspacePath !== resolve(params.workspacePath))
            throw new Error("\u5BA1\u6838\u5DF2\u5931\u6548\u6216 workspace \u4E0D\u5339\u914D\uFF0C\u8BF7\u91CD\u65B0\u751F\u6210\u3002");
        const done = entry.done.get(selected.groupId);
        if (done)
            return done;
        if (entry.pending) {
            await entry.pending;
            return this.commit(params, assertBeforeCommit);
        }
        const next = entry.review.groups.find((group) => !entry.done.has(group.id));
        if (!next || next.id !== selected.groupId)
            throw new Error("\u5FC5\u987B\u6309\u5BA1\u6838\u987A\u5E8F\u63D0\u4EA4\uFF0C\u4E0D\u80FD\u8DF3\u8FC7\u4F9D\u8D56\u5019\u9009\u3002");
        if (next.requiresConfirmation && !selected.acknowledged)
            throw new Error("\u8BF7\u5148\u786E\u8BA4\u5DF2\u4EBA\u5DE5\u68C0\u67E5\u5408\u5E76\u8303\u56F4\u53CA AI \u8B66\u544A\u3002");
        const planned = entry.plan.groups.find((group) => group.id === next.id)!;
        entry.pending = Promise.resolve()
            .then(async () => {
            await assertBeforeCommit?.();
            return this.repo.commit(entry.snapshot, planned.files, params.message, {
                reviewId: selected.id,
                groupId: selected.groupId,
                workspacePath: params.workspacePath,
                workspaceIdentity: params.workspaceIdentity,
            });
        })
            .then((result) => {
            const committed = { ...result, summary: entry.snapshot.summary };
            entry.done.set(next.id, committed);
            logger.info(undefined, "\u5BA1\u6838\u5019\u9009\u5DF2\u63D0\u4EA4", { groupId: next.id, commitHash: result.commitHash, });
            return committed;
        });
        try {
            return await entry.pending;
        }
        finally {
            entry.pending = undefined;
        }
    }
}
