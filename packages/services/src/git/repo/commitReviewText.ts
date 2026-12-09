import type { GitCommandExecutionOptions, GitCommandProvider } from "../providers/gitCommandProvider.js";
export async function readCommitReviewHead(command: GitCommandProvider, cwd: string): Promise<string | null> {
    const result = await command.run({ cwd, args: ["rev-parse", "--verify", "HEAD"] });
    if (result.exitCode === 0)
        return result.stdout.trim();
    const unborn = await command.run({ cwd, args: ["symbolic-ref", "-q", "HEAD"] });
    if (unborn.exitCode !== 0 || result.timedOut)
        throw new Error("\u65E0\u6CD5\u8BFB\u53D6 Git HEAD\u3002");
    const exists = await command.run({ cwd, args: ["show-ref", "--verify", "--quiet", unborn.stdout.trim()], });
    if (exists.exitCode !== 1 || exists.timedOut)
        throw new Error("\u65E0\u6CD5\u8BFB\u53D6 Git HEAD\u3002");
    return null;
}
export function parseCommitReviewTreeEntries(raw: string) {
    return new Map(raw
        .split("\0")
        .filter(Boolean)
        .map((line) => {
        const tab = line.indexOf("\t");
        const [mode, type, oid] = line.slice(0, tab).split(" ");
        if (type !== "blob" || (mode !== "100644" && mode !== "100755"))
            throw new Error("\u63D0\u4EA4\u5BA1\u6838\u4EC5\u652F\u6301\u666E\u901A\u6587\u672C\u6587\u4EF6\uFF0C\u4E0D\u652F\u6301\u7B26\u53F7\u94FE\u63A5\u6216\u5B50\u6A21\u5757\u3002");
        return [line.slice(tab + 1), { mode: mode!, oid: oid! }] as const;
    }));
}
export async function readCommitReviewText(git: (args: string[], options?: Partial<GitCommandExecutionOptions>) => Promise<string>, oid: string): Promise<string> {
    const content = await git(["cat-file", "blob", oid], { maxOutputBytes: 1048576 });
    if (content.includes("\0") ||
        (await git(["hash-object", "--stdin"], { stdin: content })).trim() !== oid) {
        throw new Error("\u63D0\u4EA4\u5BA1\u6838\u4EC5\u652F\u6301\u53EF\u5B8C\u6574\u8BFB\u53D6\u7684 UTF-8 \u6587\u672C\uFF0C\u4E8C\u8FDB\u5236\u4E0D\u80FD\u6309\u884C\u62C6\u5206\u3002");
    }
    return content;
}
