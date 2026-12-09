import type { GitFileMutationJournal } from "@lcode/shared";
import type { GitCommandExecutionOptions } from "../providers/gitCommandProvider.js";
export async function canonicalizeCommitReviewJournal(journal: GitFileMutationJournal, paths: string[], git: (args: string[], options?: Partial<GitCommandExecutionOptions>) => Promise<string>, text: (oid: string) => Promise<string>): Promise<GitFileMutationJournal> {
    const attrs = (await git(["check-attr", "-z", "filter", "--", ...paths])).split("\0");
    for (let index = 2; index < attrs.length; index += 3) {
        if (attrs[index] !== "unspecified" && attrs[index] !== "unset")
            return { complete: false, mutations: [] };
    }
    const mutations: GitFileMutationJournal["mutations"] = [];
    for (const mutation of journal.mutations) {
        if (!paths.includes(mutation.path))
            continue;
        const canonical = async (content: string | null) => content === null
            ? null
            : text((await git(["hash-object", "-w", `--path=${mutation.path}`, "--stdin"], { stdin: content, })).trim());
        mutations.push({
            ...mutation,
            beforeContent: await canonical(mutation.beforeContent),
            afterContent: await canonical(mutation.afterContent),
        });
    }
    return { ...journal, mutations };
}
