import { createHash } from "node:crypto";
import { copyFile, mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import type { GitCommandProvider, GitCommandExecutionOptions } from "../providers/gitCommandProvider.js";
import type { CommitReviewContent } from "../commitReviewPlanner.js";
import type { GitRepositorySummary, GitFileMutationJournal } from "@lcode/shared";
import { describeCommitReviewFiles } from "./commitReviewDiff.js";
import { assertCommitReviewPolicy } from "./commitReviewPolicy.js";
import { prepareCommitReviewMessage } from "./commitReviewHooks.js";
import { publishReviewedCommitTransaction } from "./commitReviewTransaction.js";
import { canonicalizeCommitReviewJournal } from "./commitReviewJournal.js";
import { batchGitPathspecs } from "./gitPathspecBatches.js";
import { readCommitReviewHead, readCommitReviewText, parseCommitReviewTreeEntries } from "./commitReviewText.js";
import { readCommitReviewWorktree } from "./commitReviewWorktree.js";
import { recoverReviewedCommit, prepareReviewCommitReceipt, type CommitReviewAuthorization } from "./commitReviewReceipt.js";
import type { GitCliRepo, GitResolvedRepository } from "./gitCliTypes.js";
import { normalizeInputPath, ensureRepositoryAvailable, ensureGitCommandSucceeded } from "./gitCliHelpers.js";
const MAX_TEXT_BYTES = 1048576;
const MAX_REVIEW_BYTES = 2097152;
const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
export interface CommitReviewSnapshot {
    worktreeVersion: string;
    hasModeChanges: boolean;
    summary: GitRepositorySummary;
    resolution: GitResolvedRepository;
    head: string | null;
    ref: string;
    paths: string[];
    includeUnstaged: boolean;
    version: string;
    files: CommitReviewContent[];
}
export class CommitReviewRepo {
    async recoverCommit(params: import("@lcode/shared").GitCommitRequest) {
        return recoverReviewedCommit(this.command, this.repo, params);
    }
    constructor(private readonly repo: GitCliRepo, private readonly command: GitCommandProvider) { }
    private async git(cwd: string, args: string[], options: Partial<GitCommandExecutionOptions> = {}) {
        const result = await this.command.run({ cwd, args: ["--literal-pathspecs", ...args], maxOutputBytes: MAX_REVIEW_BYTES, ...options, });
        ensureGitCommandSucceeded("git commit review", result);
        if (result.outputTruncated)
            throw new Error("\u63D0\u4EA4\u5BA1\u6838\u5185\u5BB9\u8D85\u9650\uFF0C\u8BF7\u7F29\u5C0F\u6587\u4EF6\u8303\u56F4\u3002");
        return result.stdout;
    }
    private async head(cwd: string): Promise<string | null> {
        return readCommitReviewHead(this.command, cwd);
    }
    private async gitPaths(cwd: string, args: string[], paths: string[], options: Partial<GitCommandExecutionOptions> = {}) {
        const outputs: string[] = [];
        for (const batch of batchGitPathspecs(paths))
            outputs.push(await this.git(cwd, [...args, "--", ...batch], options));
        return outputs.join("");
    }
    private async ref(cwd: string): Promise<string> {
        const result = await this.command.run({ cwd, args: ["symbolic-ref", "-q", "HEAD"] });
        if (result.exitCode === 0)
            return result.stdout.trim();
        if (result.exitCode === 1)
            return "HEAD";
        throw new Error("\u65E0\u6CD5\u8BFB\u53D6 Git \u5206\u652F\u5F15\u7528\u3002");
    }
    private async treeEntries(cwd: string, tree: string, paths: string[]) {
        return parseCommitReviewTreeEntries(await this.gitPaths(cwd, ["ls-tree", "-r", "-z", tree], paths));
    }
    private text(cwd: string, oid: string) {
        return readCommitReviewText((args, options) => this.git(cwd, args, options), oid);
    }
    private async indexPath(cwd: string) {
        const path = (await this.git(cwd, ["rev-parse", "--git-path", "index"])).trim();
        return isAbsolute(path) ? path : resolve(cwd, path);
    }
    private async writeIndexEntry(cwd: string, index: string, file: CommitReviewContent) {
        const env = { GIT_INDEX_FILE: index };
        if (file.content === null) {
            await this.git(cwd, ["update-index", "--force-remove", "--", file.path], { env });
        }
        else {
            const oid = (await this.git(cwd, ["hash-object", "-w", "--stdin"], { stdin: file.content })).trim();
            await this.git(cwd, ["update-index", "--add", "--cacheinfo", file.mode, oid, file.path], { env, });
        }
    }
    private async selectedTree(cwd: string, paths: string[], head: string | null, includeUnstaged: boolean): Promise<string> {
        const temp = await mkdtemp(join(tmpdir(), "lcode-review-index-"));
        try {
            const index = join(temp, "index");
            const env = { GIT_INDEX_FILE: index };
            await this.git(cwd, head ? ["read-tree", head] : ["read-tree", "--empty"], { env });
            if (includeUnstaged) {
                await this.gitPaths(cwd, ["add", "-A"], paths, { env });
            }
            else {
                const staged = await this.gitPaths(cwd, ["ls-files", "--stage", "-z"], paths);
                await this.gitPaths(cwd, ["update-index", "--force-remove"], paths, { env });
                for (const line of staged.split("\0").filter(Boolean)) {
                    const tab = line.indexOf("\t");
                    const [mode, oid, stage] = line.slice(0, tab).split(" ");
                    if (stage !== "0")
                        throw new Error("\u51B2\u7A81\u6587\u4EF6\u4E0D\u80FD\u81EA\u52A8\u5BA1\u6838\u63D0\u4EA4\u3002");
                    await this.git(cwd, ["update-index", "--add", "--cacheinfo", mode!, oid!, line.slice(tab + 1)], { env });
                }
            }
            return (await this.git(cwd, ["write-tree"], { env })).trim();
        }
        finally {
            await rm(temp, { recursive: true, force: true });
        }
    }
    private async version(resolution: GitResolvedRepository, paths: string[]) {
        const cwd = resolution.repoRoot;
        const [head, ref, staged, status] = await Promise.all([
            this.head(cwd),
            this.ref(cwd),
            this.gitPaths(cwd, ["ls-files", "--stage", "-z"], paths),
            this.gitPaths(cwd, ["status", "--porcelain=v2", "-z"], paths),
        ]);
        const contents = await readCommitReviewWorktree(cwd, paths, MAX_TEXT_BYTES);
        return {
            head,
            ref,
            version: digest(JSON.stringify([head, ref, staged, status, contents])),
            worktreeVersion: digest(JSON.stringify(contents)),
        };
    }
    async capture(workspacePath: string, inputPaths: string[], includeUnstaged: boolean): Promise<CommitReviewSnapshot> {
        if (inputPaths.length === 0)
            throw new Error("\u8BF7\u4E3A\u63D0\u4EA4\u5BA1\u6838\u9009\u62E9\u81F3\u5C11\u4E00\u4E2A\u6587\u4EF6\u3002");
        this.repo.invalidate(workspacePath);
        const status = await this.repo.getStatus(workspacePath);
        const resolution = ensureRepositoryAvailable(status.resolution, "commit review");
        const paths = [ ...new Set(await Promise.all(inputPaths.map((path) => normalizeInputPath(resolution, path)))), ].sort();
        for (const entry of status.entries) {
            if (!paths.includes(entry.path))
                continue;
            if (entry.isConflicted)
                throw new Error("\u51B2\u7A81\u6587\u4EF6\u9700\u8981\u5148\u4EBA\u5DE5\u89E3\u51B3\u3002");
            if (entry.originalPath)
                paths.push(entry.originalPath);
        }
        const cwd = resolution.repoRoot;
        const before = await this.version(resolution, paths);
        const head = await this.head(cwd);
        const ref = await this.ref(cwd);
        const tree = await this.selectedTree(cwd, paths, head, includeUnstaged);
        const base = head ?? (await this.git(cwd, ["mktree"], { stdin: "" })).trim();
        const [oldEntries, newEntries] = await Promise.all([ this.treeEntries(cwd, base, paths), this.treeEntries(cwd, tree, paths), ]);
        const files: CommitReviewContent[] = [];
        let hasModeChanges = false;
        let bytes = 0;
        for (const path of [...new Set([...oldEntries.keys(), ...newEntries.keys()])].sort()) {
            const old = oldEntries.get(path), next = newEntries.get(path);
            if (old?.oid === next?.oid && old?.mode === next?.mode)
                continue;
            if (old && next && old.mode !== next.mode)
                hasModeChanges = true;
            const [headContent, content] = await Promise.all([ old ? this.text(cwd, old.oid) : null, next ? this.text(cwd, next.oid) : null, ]);
            bytes += Buffer.byteLength(headContent ?? "") + Buffer.byteLength(content ?? "");
            if (bytes > MAX_REVIEW_BYTES)
                throw new Error("\u63D0\u4EA4\u5BA1\u6838\u5185\u5BB9\u8D85\u9650\uFF0C\u8BF7\u7F29\u5C0F\u6587\u4EF6\u8303\u56F4\u3002");
            files.push({
                path,
                headContent,
                content,
                mode: next?.mode ?? old!.mode,
                headMode: old?.mode ?? null,
            });
        }
        if (files.length === 0)
            throw new Error("\u6CA1\u6709\u53EF\u5BA1\u6838\u63D0\u4EA4\u7684\u6587\u4EF6\u6539\u52A8\u3002");
        if (before.version !== (await this.version(resolution, paths)).version)
            throw new Error("\u6355\u83B7\u5BA1\u6838\u5FEB\u7167\u65F6 Git \u53D1\u751F\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u5BA1\u6838\u3002");
        return {
            summary: status.summary,
            resolution,
            head,
            ref,
            paths,
            includeUnstaged,
            version: before.version,
            worktreeVersion: before.worktreeVersion,
            hasModeChanges,
            files,
        };
    }
    async describe(files: readonly CommitReviewContent[]) {
        return describeCommitReviewFiles(this.command, files);
    }
    async canonicalizeJournal(snapshot: CommitReviewSnapshot, journal: GitFileMutationJournal): Promise<GitFileMutationJournal> {
        const cwd = snapshot.resolution.repoRoot;
        return canonicalizeCommitReviewJournal(journal, snapshot.paths, (args, options) => this.git(cwd, args, options), (oid) => this.text(cwd, oid));
    }
    async assertCurrent(snapshot: CommitReviewSnapshot) {
        if (snapshot.version !== (await this.version(snapshot.resolution, snapshot.paths)).version)
            throw new Error("Git \u5185\u5BB9\u3001\u6682\u5B58\u533A\u6216 HEAD \u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u5BA1\u6838\u540E\u63D0\u4EA4\u3002");
    }
    async commit(snapshot: CommitReviewSnapshot, files: readonly CommitReviewContent[], message: string, authorization?: CommitReviewAuthorization): Promise<{ commitHash: string; warning?: string; }> {
        if (!message.trim() ||
            files.length === 0 ||
            files.some((file) => !snapshot.paths.includes(file.path)))
            throw new Error("\u975E\u6CD5\u5BA1\u6838\u63D0\u4EA4\u5019\u9009\u3002");
        const cwd = snapshot.resolution.repoRoot;
        await assertCommitReviewPolicy(this.command, cwd);
        const indexPath = await this.indexPath(cwd);
        const lockPath = `${indexPath}.lock`;
        const lock = await open(lockPath, "wx");
        let temp: string | undefined;
        let committed = false;
        let closed = false;
        try {
            temp = await mkdtemp(join(tmpdir(), "lcode-reviewed-commit-"));
            await this.assertCurrent(snapshot);
            const candidateIndex = join(temp, "candidate-index"), realIndex = join(temp, "real-index");
            await this.git(cwd, snapshot.head ? ["read-tree", snapshot.head] : ["read-tree", "--empty"], { env: { GIT_INDEX_FILE: candidateIndex }, });
            try {
                await copyFile(indexPath, realIndex);
            }
            catch (error) {
                if ((error as NodeJS.ErrnoException).code !== "ENOENT")
                    throw error;
                await this.git(cwd, ["read-tree", "--empty"], { env: { GIT_INDEX_FILE: realIndex } });
            }
            for (const file of files) {
                await this.writeIndexEntry(cwd, candidateIndex, file);
                const raw = await this.git(cwd, ["ls-files", "--stage", "-z", "--", file.path]);
                const record = raw.split("\0").find(Boolean);
                const oid = record?.split(" ")[1];
                const staged = oid ? await this.text(cwd, oid) : null;
                let nextStaged = staged;
                if (staged === file.headContent)
                    nextStaged = file.content;
                else if (staged !== file.content &&
                    staged !== snapshot.files.find((item) => item.path === file.path)?.content) {
                    if (staged === null || file.headContent === null || file.content === null)
                        throw new Error("\u6682\u5B58\u8865\u4E01\u4E0E\u62C6\u5206\u63D0\u4EA4\u51B2\u7A81\uFF0C\u8BF7\u4EBA\u5DE5\u5BA1\u9605\u3002");
                    const current = join(temp, "staged"), base = join(temp, "base"), next = join(temp, "next");
                    await Promise.all([
                        writeFile(current, staged),
                        writeFile(base, file.headContent),
                        writeFile(next, file.content),
                    ]);
                    const merged = await this.command.run({
                        cwd,
                        args: ["merge-file", "-p", current, base, next],
                        maxOutputBytes: MAX_TEXT_BYTES,
                    });
                    if (merged.exitCode !== 0 || merged.outputTruncated)
                        throw new Error("\u6682\u5B58\u8865\u4E01\u4E0E\u62C6\u5206\u63D0\u4EA4\u51B2\u7A81\uFF0C\u8BF7\u4EBA\u5DE5\u5BA1\u9605\u3002");
                    nextStaged = merged.stdout;
                }
                await this.writeIndexEntry(cwd, realIndex, { ...file, content: nextStaged });
            }
            const tree = (await this.git(cwd, ["write-tree"], { env: { GIT_INDEX_FILE: candidateIndex } })).trim();
            const messagePath = join(temp, "commit-message");
            await prepareCommitReviewMessage(this.command, cwd, candidateIndex, tree, messagePath, message, () => this.assertCurrent(snapshot));
            await lock.writeFile(await readFile(realIndex));
            await lock.sync();
            await lock.close();
            closed = true;
            await this.assertCurrent(snapshot);
            const commitHash = (await this.git(cwd, [
                "commit-tree",
                tree,
                ...(snapshot.head ? ["-p", snapshot.head] : []),
                "-F",
                messagePath,
            ])).trim();
            const completeReceipt = await prepareReviewCommitReceipt(this.command, authorization, snapshot, { commitHash, tree, indexPath: realIndex, });
            let warning = await publishReviewedCommitTransaction(this.command, {
                cwd,
                candidateIndex,
                ref: snapshot.ref,
                commitHash,
                oldHead: snapshot.head,
                lockPath,
                indexPath,
            }, () => {
                committed = true;
            });
            snapshot.head = commitHash;
            try {
                const nextVersion = await this.version(snapshot.resolution, snapshot.paths);
                if (nextVersion.head !== commitHash ||
                    nextVersion.ref !== snapshot.ref ||
                    nextVersion.worktreeVersion !== snapshot.worktreeVersion)
                    throw new Error("\u5DE5\u4F5C\u6811\u6216\u5F15\u7528\u5728\u63D0\u4EA4\u540E\u53D1\u751F\u53D8\u5316");
                snapshot.version = nextVersion.version;
            }
            catch {
                warning ??= "\u63D0\u4EA4\u5DF2\u6210\u529F\uFF0C\u4F46\u65E0\u6CD5\u66F4\u65B0\u5BA1\u6838\u5FEB\u7167\uFF0C\u8BF7\u5237\u65B0\u5E76\u91CD\u65B0\u5BA1\u6838\u5269\u4F59\u6539\u52A8\u3002";
            }
            try {
                await completeReceipt?.(warning);
            }
            catch {
                warning = [warning, "\u6301\u4E45\u5316\u6536\u636E\u672A\u5B8C\u6210\uFF0C\u8BF7\u4EBA\u5DE5\u6838\u5B9E\u6682\u5B58\u533A\u4E0E\u63D0\u4EA4\u3002"]
                    .filter(Boolean)
                    .join("\n");
            }
            if (warning)
                snapshot.version = "invalid";
            this.repo.invalidate(snapshot.resolution.workspacePath);
            return { commitHash, ...(warning ? { warning } : {}) };
        }
        finally {
            if (!closed)
                await lock.close();
            if (!committed)
                await rm(lockPath, { force: true });
            if (temp)
                await rm(temp, { recursive: true, force: true }).catch(() => { });
        }
    }
}
