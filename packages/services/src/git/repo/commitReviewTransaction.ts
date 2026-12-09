import { rename } from "node:fs/promises";
import type { GitCommandProvider } from "../providers/gitCommandProvider.js";
import { runCommitReviewHook } from "./commitReviewHooks.js";
import { ensureGitCommandSucceeded } from "./gitCliHelpers.js";
export async function publishReviewedCommitTransaction(command: GitCommandProvider, input: {
    cwd: string;
    candidateIndex: string;
    ref: string;
    commitHash: string;
    oldHead: string | null;
    lockPath: string;
    indexPath: string;
    completeReceipt?: (warning?: string) => Promise<void>;
}, markPublished: () => void) {
    let warning = await publishCommitReviewRef(command, input.cwd, input.candidateIndex, input.ref, input.commitHash, input.oldHead);
    markPublished();
    warning = await finishCommitReviewTransaction(command, input.cwd, input.candidateIndex, input.lockPath, input.indexPath, warning);
    try {
        await input.completeReceipt?.(warning);
    }
    catch {
        warning = [warning, "\u63D0\u4EA4\u5DF2\u4FDD\u5B58\uFF0C\u4F46\u6301\u4E45\u5316\u6536\u636E\u6536\u5C3E\u5931\u8D25\uFF0C\u8BF7\u5237\u65B0\u5E76\u91CD\u65B0\u6838\u5B9E\u3002"]
            .filter(Boolean)
            .join("\n");
    }
    return warning;
}
export async function publishCommitReviewRef(command: GitCommandProvider, cwd: string, index: string, ref: string, commitHash: string, oldHead: string | null) {
    try {
        const result = await command.run({
            cwd,
            args: ["update-ref", "-m", "lcode: reviewed commit", ref, commitHash, oldHead ?? ""],
            env: { GIT_INDEX_FILE: index, GIT_EDITOR: ":" },
            maxOutputBytes: 1048576,
        });
        ensureGitCommandSucceeded("git reviewed ref", result);
        return undefined;
    }
    catch (error) {
        const current = await command.run({ cwd, args: ["rev-parse", "--verify", ref] });
        if (current.exitCode !== 0 ||
            current.timedOut ||
            current.outputTruncated ||
            current.stdout.trim() !== commitHash)
            throw error;
        const detail = error instanceof Error ? error.message : String(error);
        return `提交已经成功，但引用通知未完成，请刷新并重新审核剩余改动：${detail}`;
    }
}
export async function finishCommitReviewTransaction(command: GitCommandProvider, cwd: string, index: string, lockPath: string, indexPath: string, warning?: string) {
    const warnings = warning ? [warning] : [];
    try {
        await rename(lockPath, indexPath);
    }
    catch {
        warnings.push("\u63D0\u4EA4\u5DF2\u7ECF\u6210\u529F\uFF0C\u4F46\u6682\u5B58\u533A\u66F4\u65B0\u5931\u8D25\uFF1B\u51C6\u5907\u597D\u7684 index.lock \u4FDD\u7559\uFF0C\u8BF7\u4EBA\u5DE5\u6062\u590D\u540E\u7EE7\u7EED\u3002");
    }
    const readIndexEntries = async (path: string) => {
        const result = await command.run({
            cwd,
            args: ["ls-files", "--stage", "-v", "-z"],
            env: { GIT_INDEX_FILE: path },
            maxOutputBytes: 32 * 1024 * 1024,
        });
        ensureGitCommandSucceeded("git reviewed post-commit index", result);
        return result.stdout;
    };
    let before: string[] | undefined;
    try {
        before = await Promise.all([readIndexEntries(index), readIndexEntries(indexPath)]);
    }
    catch {
        warnings.push("\u63D0\u4EA4\u5DF2\u6210\u529F\uFF0C\u4F46\u65E0\u6CD5\u6821\u9A8C\u6682\u5B58\u533A\uFF0C\u8BF7\u91CD\u65B0\u5BA1\u6838\u3002");
    }
    try {
        await runCommitReviewHook(command, cwd, index, "post-commit");
    }
    catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        warnings.push(`提交已经成功，但 post-commit Hook 未完成：${detail}`);
    }
    try {
        const after = await Promise.all([readIndexEntries(index), readIndexEntries(indexPath)]);
        if (!before || before.some((value, i) => value !== after[i]))
            warnings.push("\u63D0\u4EA4\u5DF2\u6210\u529F\uFF0C\u4F46 post-commit \u540E\u6682\u5B58\u533A\u5DF2\u53D8\u5316\uFF0C\u8BF7\u91CD\u65B0\u5BA1\u6838\u3002");
    }
    catch {
        warnings.push("\u63D0\u4EA4\u5DF2\u6210\u529F\uFF0C\u4F46\u65E0\u6CD5\u6821\u9A8C post-commit \u6682\u5B58\u533A\uFF0C\u8BF7\u91CD\u65B0\u5BA1\u6838\u3002");
    }
    return warnings.length ? warnings.join("\n") : undefined;
}
