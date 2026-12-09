import type { Locale, SkillScope } from "@lcode/shared";
interface SkillDisplayCandidate { name: string; description: string; path: string; scope: SkillScope; pluginName?: string; }
const OFFICIAL_BUILTIN_PLUGIN_NAMES = new Set([
    "android-emulator",
    "browser",
    "browser-use",
    "document-skills",
    "documents",
    "pdf",
    "presentations",
    "spreadsheets",
    "ios-simulator",
    "skill-creator",
    "plugin-creator",
    "superpowers",
    "lcode-guide",
]);
const OFFICIAL_PLUGIN_PATH_MARKERS = [
    "/zcode-plugins-official/",
    "\\zcode-plugins-official\\",
    "/android-emulator-plugin/",
    "/browser-use-plugin/",
    "/document-skills-plugin/",
    "/documents-plugin/",
    "/pdf-plugin/",
    "/presentations-plugin/",
    "/spreadsheets-plugin/",
    "/ios-simulator-plugin/",
    "/skill-creator-plugin/",
    "/plugin-creator-plugin/",
    "/superpowers-plugin/",
    "/lcode-guide-plugin/",
];
const BUILTIN_SKILL_DESCRIPTIONS: Record<string, Record<Locale, string>> = {
    "android-dev": {
        "zh-CN": "\u901A\u8FC7 android-emulator MCP \u5DE5\u5177\u6784\u5EFA\u3001\u8FD0\u884C\u3001\u68C0\u67E5\u5E76\u8F7B\u91CF\u81EA\u52A8\u5316 Android \u5E94\u7528\u3002",
        "en-US": "Build, run, inspect, and lightly automate Android apps through the android-emulator MCP tools.",
    },
    brainstorming: {
        "zh-CN": "\u5728\u4EFB\u4F55\u521B\u9020\u6027\u5DE5\u4F5C\u524D\u4F7F\u7528\uFF1A\u521B\u5EFA\u529F\u80FD\u3001\u6784\u5EFA\u7EC4\u4EF6\u3001\u589E\u52A0\u80FD\u529B\u6216\u4FEE\u6539\u884C\u4E3A\uFF1B\u5148\u63A2\u7D22\u7528\u6237\u610F\u56FE\u3001\u9700\u6C42\u548C\u8BBE\u8BA1\u3002",
        "en-US": "Use before any creative work, including creating features, building components, adding functionality, or modifying behavior. Explores user intent, requirements, and design before implementation.",
    },
    "control-browser": {
        "zh-CN": "\u63A7\u5236 LCode \u5185\u7F6E\u6D4F\u89C8\u5668\uFF0C\u7528\u4E8E\u6253\u5F00\u3001\u68C0\u67E5\u3001\u70B9\u51FB\u3001\u8F93\u5165\u3001\u622A\u56FE\u6216\u9A8C\u8BC1\u7F51\u9875\u548C\u672C\u5730\u5F00\u53D1\u9875\u9762\u3002",
        "en-US": "Control LCode's built-in browser to open, inspect, click, type, screenshot, or verify webpages and local development targets.",
    },
    "dispatching-parallel-agents": {
        "zh-CN": "\u9762\u5BF9 2 \u4E2A\u4EE5\u4E0A\u5F7C\u6B64\u72EC\u7ACB\u3001\u65E0\u5171\u4EAB\u72B6\u6001\u6216\u987A\u5E8F\u4F9D\u8D56\u7684\u4EFB\u52A1\u65F6\u4F7F\u7528\u3002",
        "en-US": "Use when facing 2+ independent tasks that can be worked on without shared state or sequential dependencies.",
    },
    docx: {
        "zh-CN": "\u5B8C\u6574\u7684 DOCX \u6587\u6863\u521B\u5EFA\u3001\u7F16\u8F91\u4E0E\u5206\u6790\u80FD\u529B\uFF0C\u652F\u6301\u4FEE\u8BA2\u3001\u6279\u6CE8\u3001\u683C\u5F0F\u4FDD\u6301\u548C\u6587\u672C\u63D0\u53D6\u3002\u9002\u7528\u4E8E\u521B\u5EFA\u65B0\u6587\u6863\u3001\u4FEE\u6539\u5185\u5BB9\u3001\u5904\u7406\u4FEE\u8BA2\u3001\u6DFB\u52A0\u6279\u6CE8\u6216\u5176\u5B83\u4E13\u4E1A Word \u6587\u6863\u4EFB\u52A1\u3002",
        "en-US": "Create, edit, and analyze DOCX documents with revisions, comments, formatting preservation, and text extraction. Use for new documents, edits, revision handling, comments, and professional Word document work.",
    },
    "dynamic-workflows": {
        "zh-CN": "\u7F16\u5199\u3001\u8C03\u8BD5\u6216\u91CD\u65B0\u63D0\u4EA4 CreateWorkflow \u7684 dynamic workflow \u811A\u672C\u65F6\u4F7F\u7528\uFF1A\u5982\u4F55\u8BBE\u8BA1\u5B50\u4EE3\u7406\u62D3\u6251\u3001\u5B9A\u4E49\u7ED3\u679C\u7C7B\u578B\u3001\u6309\u6587\u4EF6\u6216 git \u6247\u51FA\u3001\u7528 world.run \u547D\u4EE4\u505A\u95E8\u63A7\u68C0\u67E5\u3001\u7528 EvalWorkflowSnippet \u9884\u68C0\u7247\u6BB5\u3001\u5199 planner-reviewer \u5FAA\u73AF\u3001\u7528 report() \u4FDD\u4F4F\u5DF2\u5B8C\u6210\u7684\u5DE5\u4F5C\u3001\u628A\u4EA7\u7269\u53D1\u5E03\u7ED9\u7528\u6237\uFF0C\u4EE5\u53CA run \u8F6C\u5165\u540E\u53F0\u540E\u8BE5\u600E\u4E48\u5904\u7406\u3002",
        "en-US": "Use when writing, debugging, or resubmitting a dynamic-workflow script for CreateWorkflow: choosing subagent topology, typing subagent results, fanning out over files or git, gating loops on world.run commands, testing pieces with EvalWorkflowSnippet, planner-reviewer loops, report() salvage, publishing artifacts the user opens, and handling a backgrounded run.",
    },
    "executing-plans": {
        "zh-CN": "\u5DF2\u6709\u4E66\u9762\u5B9E\u73B0\u8BA1\u5212\uFF0C\u5E76\u8981\u5728\u5E26\u8BC4\u5BA1\u68C0\u67E5\u70B9\u7684\u72EC\u7ACB\u4F1A\u8BDD\u4E2D\u6267\u884C\u65F6\u4F7F\u7528\u3002",
        "en-US": "Use when you have a written implementation plan to execute in a separate session with review checkpoints.",
    },
    "finishing-a-development-branch": {
        "zh-CN": "\u5B9E\u73B0\u5DF2\u5B8C\u6210\u3001\u6D4B\u8BD5\u901A\u8FC7\u3001\u9700\u8981\u51B3\u5B9A\u5982\u4F55\u5408\u5E76\u3001\u53D1 PR \u6216\u6E05\u7406\u5206\u652F\u65F6\u4F7F\u7528\u3002",
        "en-US": "Use when implementation is complete, tests pass, and you need to decide how to integrate the work through merge, PR, or cleanup.",
    },
    "ios-dev": {
        "zh-CN": "\u901A\u8FC7 ios-simulator MCP \u5DE5\u5177\u6784\u5EFA\u3001\u8FD0\u884C\u3001\u68C0\u67E5\u5E76\u8F7B\u91CF\u81EA\u52A8\u5316 iOS \u6A21\u62DF\u5668\u5E94\u7528\u3002",
        "en-US": "Build, run, inspect, and lightly automate iOS Simulator apps through the ios-simulator MCP tools.",
    },
    pdf: {
        "zh-CN": "\u4E13\u4E1A PDF \u5DE5\u5177\u96C6\uFF0C\u8986\u76D6\u62A5\u544A\u3001\u521B\u610F\u89C6\u89C9\u3001\u5B66\u672F LaTeX \u548C\u73B0\u6709 PDF \u5904\u7406\u56DB\u6761\u751F\u4EA7\u7EBF\u3002\u53EF\u6309\u6587\u6863\u7C7B\u578B\u81EA\u52A8\u8DEF\u7531\uFF0C\u652F\u6301\u62A5\u544A\u3001\u6D77\u62A5\u3001\u8BBA\u6587\u3001\u7B80\u5386\u3001\u63D0\u53D6\u3001\u5408\u5E76\u3001\u62C6\u5206\u3001\u8868\u5355\u586B\u5199\u548C\u683C\u5F0F\u8F6C\u6362\u7B49\u4EFB\u52A1\u3002",
        "en-US": "Professional PDF toolkit for reports, creative visuals, academic LaTeX, and existing-PDF workflows. Supports reports, posters, papers, resumes, extraction, merge, split, forms, and conversion.",
    },
    pptx: {
        "zh-CN": "\u68C0\u67E5\u5E76\u7A84\u8303\u56F4\u66F4\u65B0\u4ECE PPTX \u9884\u89C8\u533A\u9009\u62E9\u7684\u5143\u7D20\u3002\u901A\u8FC7\u5B8C\u6574\u6587\u4EF6\u6307\u7EB9\u548C OOXML \u5B9A\u4F4D\u6821\u9A8C shape \u6587\u672C\u6216\u8868\u683C\u5355\u5143\u683C\uFF0C\u51B2\u7A81\u65F6\u505C\u6B62\u800C\u4E0D\u731C\u6D4B\u3002",
        "en-US": "Inspect and narrowly update elements selected in PPTX Preview Pane. Verifies the whole-file fingerprint and OOXML locator for shape or table-cell text, and stops on conflicts instead of guessing.",
    },
    "receiving-code-review": {
        "zh-CN": "\u6536\u5230\u4EE3\u7801\u8BC4\u5BA1\u53CD\u9988\u3001\u51C6\u5907\u5B9E\u73B0\u5EFA\u8BAE\u524D\u4F7F\u7528\uFF1B\u5C24\u5176\u5F53\u53CD\u9988\u4E0D\u6E05\u695A\u6216\u6280\u672F\u4E0A\u53EF\u7591\u65F6\uFF0C\u9700\u8981\u4E25\u8C28\u9A8C\u8BC1\u800C\u975E\u76F2\u76EE\u540C\u610F\u3002",
        "en-US": "Use when receiving code review feedback before implementing suggestions, especially when feedback is unclear or technically questionable.",
    },
    "requesting-code-review": {
        "zh-CN": "\u5B8C\u6210\u4EFB\u52A1\u3001\u5B9E\u73B0\u91CD\u5927\u529F\u80FD\u6216\u5408\u5E76\u524D\uFF0C\u7528\u4E8E\u8BF7\u6C42\u4EE3\u7801\u8BC4\u5BA1\u4EE5\u786E\u8BA4\u6EE1\u8DB3\u9700\u6C42\u3002",
        "en-US": "Use when completing tasks, implementing major features, or before merging to verify work meets requirements.",
    },
    "plugin-creator": {
        "zh-CN": "\u521B\u5EFA\u3001\u6821\u9A8C LCode \u63D2\u4EF6\uFF0C\u5E76\u6307\u5BFC\u672C\u5730\u5B89\u88C5\u4E0E\u66F4\u65B0\u3002",
        "en-US": "Create and validate LCode plugins, and guide local installation and updates.",
    },
    "skill-creator": {
        "zh-CN": "\u521B\u5EFA\u65B0\u6280\u80FD\u3001\u7F16\u8F91\u73B0\u6709\u6280\u80FD\u5E76\u8FED\u4EE3\u63AA\u8F9E\u3002\u9002\u7528\u4E8E\u4ECE\u96F6\u7F16\u5199 SKILL.md\u3001\u6539\u8FDB\u5DF2\u6709\u6280\u80FD\u3001\u628A\u91CD\u590D\u5DE5\u4F5C\u6D41\u6C89\u6DC0\u4E3A\u53EF\u590D\u7528\u6280\u80FD\uFF0C\u6216\u4F18\u5316\u6280\u80FD\u63CF\u8FF0\u4EE5\u63D0\u5347\u89E6\u53D1\u53EF\u9760\u6027\u3002",
        "en-US": "Create new skills, edit existing skills, and iterate wording. Use for writing SKILL.md from scratch, improving skills, capturing repeated workflows, or tuning descriptions for reliable triggering.",
    },
    "subagent-driven-development": {
        "zh-CN": "\u5728\u5F53\u524D\u4F1A\u8BDD\u4E2D\u6267\u884C\u5305\u542B\u72EC\u7ACB\u4EFB\u52A1\u7684\u5B9E\u73B0\u8BA1\u5212\u65F6\u4F7F\u7528\u3002",
        "en-US": "Use when executing implementation plans with independent tasks in the current session.",
    },
    "systematic-debugging": {
        "zh-CN": "\u9047\u5230\u4EFB\u4F55 bug\u3001\u6D4B\u8BD5\u5931\u8D25\u6216\u5F02\u5E38\u884C\u4E3A\u65F6\uFF0C\u5728\u63D0\u51FA\u4FEE\u590D\u524D\u4F7F\u7528\u3002",
        "en-US": "Use when encountering any bug, test failure, or unexpected behavior, before proposing fixes.",
    },
    "test-driven-development": {
        "zh-CN": "\u5B9E\u73B0\u4EFB\u4F55\u529F\u80FD\u6216 bugfix \u65F6\uFF0C\u5728\u7F16\u5199\u5B9E\u73B0\u4EE3\u7801\u524D\u4F7F\u7528\u3002",
        "en-US": "Use when implementing any feature or bugfix, before writing implementation code.",
    },
    "using-git-worktrees": {
        "zh-CN": "\u5F00\u59CB\u9700\u8981\u9694\u79BB\u7684\u529F\u80FD\u5DE5\u4F5C\u6216\u6267\u884C\u5B9E\u73B0\u8BA1\u5212\u524D\u4F7F\u7528\uFF0C\u786E\u4FDD\u5B58\u5728\u9694\u79BB workspace\uFF0C\u4F18\u5148\u4F7F\u7528\u539F\u751F\u5DE5\u5177\uFF0C\u5426\u5219\u56DE\u9000 git worktree\u3002",
        "en-US": "Use when starting feature work that needs isolation or before executing implementation plans. Ensures an isolated workspace exists via native tools or git worktree fallback.",
    },
    "using-superpowers": {
        "zh-CN": "\u5F00\u59CB\u4EFB\u4F55\u5BF9\u8BDD\u65F6\u4F7F\u7528\uFF1B\u8BF4\u660E\u5982\u4F55\u67E5\u627E\u548C\u4F7F\u7528\u6280\u80FD\uFF0C\u5E76\u8981\u6C42\u5728\u4EFB\u4F55\u56DE\u590D\u5305\u62EC\u6F84\u6E05\u95EE\u9898\u524D\u8C03\u7528 Skill \u5DE5\u5177\u3002",
        "en-US": "Use when starting any conversation. Establishes how to find and use skills, requiring Skill tool invocation before any response including clarifying questions.",
    },
    "verification-before-completion": {
        "zh-CN": "\u51C6\u5907\u58F0\u660E\u5DE5\u4F5C\u5B8C\u6210\u3001\u5DF2\u4FEE\u590D\u6216\u6D4B\u8BD5\u901A\u8FC7\u524D\u4F7F\u7528\uFF1B\u8981\u6C42\u5148\u8FD0\u884C\u9A8C\u8BC1\u547D\u4EE4\u5E76\u786E\u8BA4\u8F93\u51FA\uFF0C\u5148\u6709\u8BC1\u636E\u518D\u4E0B\u7ED3\u8BBA\u3002",
        "en-US": "Use before claiming work is complete, fixed, or passing. Requires running verification commands and confirming output before success claims.",
    },
    "web-gui-tester": {
        "zh-CN": "\u4F7F\u7528 LCode Browser Use \u5BF9\u7F51\u9875\u548C\u672C\u5730 Web \u524D\u7AEF\u6267\u884C\u7EAF GUI \u9ED1\u76D2\u6D4B\u8BD5\uFF0C\u901A\u8FC7\u771F\u5B9E\u7528\u6237\u4EA4\u4E92\u3001DOM \u8BED\u4E49\u8BC1\u636E\u548C\u622A\u56FE\u9A8C\u8BC1\u529F\u80FD\u3001\u4EA4\u4E92\u4E0E\u54CD\u5E94\u5F0F\u5E03\u5C40\u3002",
        "en-US": "Run pure GUI black-box tests against websites and local web frontends with LCode Browser Use, combining real user interactions, semantic DOM evidence, and inspected screenshots.",
    },
    "writing-plans": {
        "zh-CN": "\u5DF2\u6709\u89C4\u683C\u6216\u591A\u6B65\u9AA4\u4EFB\u52A1\u9700\u6C42\uFF0C\u5728\u52A8\u4EE3\u7801\u524D\u7528\u4E8E\u7F16\u5199\u5B9E\u73B0\u8BA1\u5212\u3002",
        "en-US": "Use when you have a spec or requirements for a multi-step task, before touching code.",
    },
    "writing-skills": {
        "zh-CN": "\u521B\u5EFA\u65B0\u6280\u80FD\u3001\u7F16\u8F91\u73B0\u6709\u6280\u80FD\u6216\u5728\u53D1\u5E03\u524D\u9A8C\u8BC1\u6280\u80FD\u662F\u5426\u6709\u6548\u65F6\u4F7F\u7528\u3002",
        "en-US": "Use when creating new skills, editing existing skills, or verifying skills work before deployment.",
    },
};
export function resolveSkillSourceLabel(scope: SkillScope, locale?: Locale): string {
    if (locale === "zh-CN") {
        if (scope === "workspace")
            return "\u5DE5\u4F5C\u533A";
        if (scope === "plugin")
            return "\u63D2\u4EF6";
        return "\u7528\u6237";
    }
    if (scope === "workspace")
        return "Workspace";
    if (scope === "plugin")
        return "Plugin";
    return "User";
}
export function resolveSkillDisplayDescription(skill: SkillDisplayCandidate, locale?: Locale): string {
    const localized = isOfficialBuiltinSkill(skill)
        ? BUILTIN_SKILL_DESCRIPTIONS[skill.name]?.[locale ?? "en-US"]
        : undefined;
    return localized ?? skill.description;
}
function isOfficialBuiltinSkill(skill: SkillDisplayCandidate): boolean {
    if (skill.scope !== "plugin") {
        return false;
    }
    const pluginName = skill.pluginName?.trim();
    if (pluginName && OFFICIAL_BUILTIN_PLUGIN_NAMES.has(pluginName)) {
        return true;
    }
    const normalizedPath = skill.path.replaceAll("\\", "/");
    return OFFICIAL_PLUGIN_PATH_MARKERS.some((marker) => normalizedPath.includes(marker));
}
