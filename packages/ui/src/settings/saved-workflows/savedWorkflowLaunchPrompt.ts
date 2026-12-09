function isZh(locale: string): boolean {
    return locale.toLowerCase().startsWith("zh");
}
export function buildSavedWorkflowRevisePrompt(input: { name: string; path: string; locale: string; scope?: "project" | "global"; }): string {
    const globalReminderZh = input.scope === "global" ? "\u5B83\u662F\u5168\u5C40\u5DE5\u4F5C\u6D41\uFF0C\u4FDD\u5B58\u65F6\u4FDD\u6301 scope: \"global\"\u3002" : "";
    const globalReminderEn = input.scope === "global" ? "It is a global workflow; keep scope: \"global\" when saving. " : "";
    return isZh(input.locale)
        ? `请修订已保存的工作流「${input.name}」（${input.path}）：${globalReminderZh}`
        : `Please revise the saved workflow "${input.name}" (${input.path}): ${globalReminderEn}`;
}
export function buildSavedWorkflowCreatePrompt(locale: string, scope?: "project" | "global"): string {
    if (scope === "global") {
        return isZh(locale)
            ? "\u5E2E\u6211\u8BBE\u8BA1\u4E00\u4E2A\u5DE5\u4F5C\u6D41\uFF0C\u8DD1\u901A\u540E\u7528 SaveWorkflow \u4FDD\u5B58\u4E3A\u5168\u5C40\u5DE5\u4F5C\u6D41\uFF08scope: \"global\"\uFF09\uFF1A"
            : "Help me design a workflow and save it as a global workflow (scope: \"global\") with SaveWorkflow once it works: ";
    }
    return isZh(locale)
        ? "\u5E2E\u6211\u8BBE\u8BA1\u4E00\u4E2A\u5DE5\u4F5C\u6D41\uFF0C\u8DD1\u901A\u540E\u4FDD\u5B58\u5230\u672C\u9879\u76EE\uFF1A"
        : "Help me design a workflow and save it to this project once it works: ";
}
export function buildSavedWorkflowPromotePrompt(input: { name: string; path: string; locale: string; }): string {
    if (isZh(input.locale)) {
        return [
            `请把已保存的项目工作流「${input.name}」（${input.path}）提升为全局工作流。全局工作流对所有项目可见、在任何项目里都能运行，所以它不能依赖本仓库的任何东西。请按下面的步骤做：`,
            "1. \u8BFB\u53D6\u8FD9\u4E2A\u6587\u4EF6\uFF0C\u7406\u89E3\u5B83\u7684\u56E0\u679C\u7ED3\u6784\uFF08\u54EA\u4E9B\u5B50\u4EE3\u7406\u3001\u4EC0\u4E48\u987A\u5E8F\u3001\u4EC0\u4E48\u4EA4\u63A5\uFF09\u3002",
            "2. \u627E\u51FA\u6240\u6709\u5F15\u7528\u672C\u4ED3\u5E93\u7684\u5730\u65B9\uFF1A\u5177\u4F53\u8DEF\u5F84\u3001\u547D\u4EE4\u3001\u76EE\u5F55\u7ED3\u6784\u3001\u547D\u540D\u7EA6\u5B9A\u3001\u5206\u652F\u540D\u7B49\u3002",
            "3. \u628A\u5B83\u4EEC\u62BD\u6210 `args` \u58F0\u660E\uFF08\u5E26\u8BF4\u660E\u4E0E\u5408\u7406\u9ED8\u8BA4\u503C\uFF09\uFF0C\u6216\u6539\u6210\u4E0D\u4F9D\u8D56\u9879\u76EE\u7684\u4E2D\u6027\u8868\u8FF0\uFF1B\u4FDD\u6301\u56E0\u679C\u7ED3\u6784\u4E0D\u53D8\u3002",
            "4. \u7528 SaveWorkflow \u4EE5 scope: \"global\" \u4FDD\u5B58\u3002\u540D\u5B57\u53EF\u4EE5\u6CBF\u7528\uFF0C\u4E5F\u53EF\u4EE5\u53D6\u4E00\u4E2A\u66F4\u8D34\u5207\u7684\u540D\u5B57\u3002\u4E0D\u8981\u6539\u52A8\u539F\u6765\u7684\u9879\u76EE\u5DE5\u4F5C\u6D41\u6587\u4EF6\u3002",
            "5. \u6700\u540E\u7528\u51E0\u53E5\u8BDD\u603B\u7ED3\u4F60\u6982\u62EC\u4E86\u4EC0\u4E48\u3001\u54EA\u4E9B\u70B9\u88AB\u62BD\u6210\u4E86\u53C2\u6570\u3002",
            "\u5982\u679C\u8FD9\u4E2A\u5DE5\u4F5C\u6D41\u672C\u8D28\u4E0A\u5C31\u7ED1\u5B9A\u5728\u8FD9\u4E2A\u9879\u76EE\u4E0A\u3001\u65E0\u6CD5\u6709\u610F\u4E49\u5730\u6982\u62EC\uFF0C\u8BF7\u8BF4\u660E\u539F\u56E0\u5E76\u505C\u4E0B\uFF0C\u4E0D\u8981\u4FDD\u5B58\u3002",
        ].join("\n");
    }
    return [
        `Promote the saved project workflow "${input.name}" (${input.path}) to a global workflow. Global workflows are visible to every project and can run from any of them, so it must not depend on anything in this repository. Follow these steps:`,
        "1. Read the file and understand its causal structure (which subagents, in what order, with what hand-offs).",
        "2. Find everything that refers to this repository: concrete paths, commands, directory layout, naming conventions, branch names, and so on.",
        "3. Lift those into `args` declarations (with descriptions and sensible defaults) or rewrite them in project-neutral terms, keeping the causal structure intact.",
        "4. Save it with SaveWorkflow using scope: \"global\". Keep the name or pick a better one. Do not modify the original project workflow file.",
        "5. Finish with a short summary of what you generalized and which points became arguments.",
        "If the workflow is inherently bound to this project and cannot be generalized meaningfully, say why and stop without saving.",
    ].join("\n");
}
