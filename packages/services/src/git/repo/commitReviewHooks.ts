import { open, writeFile } from "node:fs/promises";
import type { GitCommandProvider } from "../providers/gitCommandProvider.js";
import { ensureGitCommandSucceeded } from "./gitCliHelpers.js";
const MAX_MESSAGE_BYTES = 1048576;
export async function runCommitReviewHook(command: GitCommandProvider, cwd: string, index: string, name: string, args: string[] = []) {
    const result = await command.run({
        cwd,
        args: ["hook", "run", "--ignore-missing", name, ...(args.length ? ["--", ...args] : [])],
        env: { GIT_INDEX_FILE: index, GIT_EDITOR: ":" },
        maxOutputBytes: MAX_MESSAGE_BYTES,
    });
    ensureGitCommandSucceeded(`提交 Hook ${name}`, result);
}
async function readMessage(path: string) {
    const file = await open(path, "r");
    try {
        if (!(await file.stat()).isFile())
            throw new Error("Hook \u63D0\u4EA4\u6D88\u606F\u6587\u4EF6\u4E0D\u662F\u666E\u901A\u6587\u4EF6\u3002");
        const buffer = Buffer.alloc(MAX_MESSAGE_BYTES + 1);
        let bytes = 0;
        while (bytes < buffer.length) {
            const { bytesRead } = await file.read(buffer, bytes, buffer.length - bytes, bytes);
            if (!bytesRead)
                break;
            bytes += bytesRead;
        }
        if (bytes > MAX_MESSAGE_BYTES)
            throw new Error("Hook \u63D0\u4EA4\u6D88\u606F\u5185\u5BB9\u8D85\u9650\u3002");
        const content = buffer.subarray(0, bytes);
        const message = content.toString("utf8");
        if (message.includes("\0") || !Buffer.from(message).equals(content))
            throw new Error("Hook \u63D0\u4EA4\u6D88\u606F\u5FC5\u987B\u4E3A UTF-8 \u6587\u672C\u3002");
        return message;
    }
    finally {
        await file.close();
    }
}
export async function prepareCommitReviewMessage(command: GitCommandProvider, cwd: string, index: string, tree: string, path: string, message: string, assertCurrent: () => Promise<void>) {
    const assertUnchanged = async () => {
        const result = await command.run({ cwd, args: ["write-tree"], env: { GIT_INDEX_FILE: index } });
        ensureGitCommandSucceeded("git review Hook tree", result);
        if (result.stdout.trim() !== tree)
            throw new Error("Hook \u5DF2\u4FEE\u6539\u51BB\u7ED3\u63D0\u4EA4\u8865\u4E01\uFF0C\u8BF7\u91CD\u65B0\u5BA1\u6838\u540E\u63D0\u4EA4\u3002");
        await assertCurrent();
    };
    await runCommitReviewHook(command, cwd, index, "pre-commit");
    await assertUnchanged();
    await writeFile(path, `${message.trim()}\n`);
    for (const [name, args] of [ ["prepare-commit-msg", [path, "message"]], ["commit-msg", [path]], ] as const) {
        await runCommitReviewHook(command, cwd, index, name, [...args]);
        await assertUnchanged();
    }
    const cleaned = await command.run({ cwd, args: ["stripspace"], stdin: await readMessage(path), maxOutputBytes: MAX_MESSAGE_BYTES, });
    ensureGitCommandSucceeded("git review message", cleaned);
    if (!cleaned.stdout.trim())
        throw new Error("Hook \u5904\u7406\u540E\u7684\u63D0\u4EA4\u6D88\u606F\u4E3A\u7A7A\uFF0C\u8BF7\u586B\u5199\u5E76\u91CD\u65B0\u63D0\u4EA4\u3002");
    await writeFile(path, cleaned.stdout);
}
