import { open, readFile, rename, rm } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import ignoreFactory from "ignore";
import type { Ignore } from "ignore";
import type { ServiceLogger } from "../logger/serviceLogger.js";
export const WORKSPACE_FILE_SEARCH_IGNORE_FILE_NAME = ".lcodeignore";
const GITIGNORE_FILE_NAME = ".gitignore";
type WorkspaceFileIgnoreLogger = Pick<ServiceLogger, "info" | "warn">;
type WorkspaceFileSearchIgnoreRulesSource = "file" | "created-from-gitignore" | "created-from-template" | "fallback-gitignore" | "fallback-builtin";
interface WorkspaceFileSearchIgnoreRules { matcher: Ignore; source: WorkspaceFileSearchIgnoreRulesSource; }
interface WorkspaceFileSearchIgnoreContent { content: string; source: "file" | "template"; }
const BUILTIN_IGNORE_LINES = [
    ".git/",
    ".hg/",
    ".svn/",
    "node_modules/",
    "bower_components/",
    "jspm_packages/",
    "__pycache__/",
    "site-packages/",
    "venv/",
    "coverage/",
    "htmlcov/",
    "lcov-report/",
    "cmakefiles/",
    "cmake-build-*/",
    "bazel-*/",
    "pods/",
    "deriveddata/",
    "storybook-static/",
    "playwright-report/",
    "test-results/",
    "allure-results/",
    "allure-report/",
    "cdk.out/",
    "*.egg-info/",
    "*.dist-info/",
    "eggs/",
    "pip-wheel-metadata/",
    "wheels/",
];
const TEMPLATE_HEADER = [
    "# LCode \u5DE5\u4F5C\u533A\u6587\u4EF6\u641C\u7D22\u5FFD\u7565\u89C4\u5219\uFF08.lcodeignore\uFF09",
    "# \u8BED\u6CD5\u4E0E .gitignore \u4E00\u81F4\uFF0C\u53EA\u5F71\u54CD LCode \u7684 @ \u6587\u4EF6\u5019\u9009 / Command Center / \u6587\u4EF6\u6811\u641C\u7D22\uFF0C",
    "# \u4E0D\u5F71\u54CD\u6587\u4EF6\u6811\u6D4F\u89C8\u3001\u4E0A\u4F20\u6216 Agent \u6587\u4EF6\u8BBF\u95EE\u3002",
    "# \u4FEE\u6539 .gitignore \u4E0D\u4F1A\u81EA\u52A8\u540C\u6B65\u5230\u672C\u6587\u4EF6\uFF1B\u53EF\u5728\u8BBE\u7F6E\u9875\u300C\u4ECE .gitignore \u540C\u6B65\u300D\u3002",
    "",
];
const WORKSPACE_FILE_SEARCH_IGNORE_SYNC_MARKER = "# ===== \u2191 \u4EE5\u4E0A\u540C\u6B65\u81EA .gitignore\uFF08\u300C\u4ECE .gitignore \u540C\u6B65\u300D\u53EA\u91CD\u5199\u4EE5\u4E0A\u90E8\u5206\uFF09=====";
const WORKSPACE_FILE_SEARCH_IGNORE_DEFAULTS_MARKER = "# ----- \u2191 \u4EE5\u4E0A\u4E3A LCode \u9ED8\u8BA4\u6392\u9664\u89C4\u5219\uFF08\u81EA\u5B9A\u4E49\u89C4\u5219\u8BF7\u5199\u5728\u672C\u884C\u4E0B\u65B9\uFF0C\u4E0D\u4F1A\u88AB\u540C\u6B65/\u6062\u590D\u6539\u52A8\uFF09-----";
const CUSTOM_SECTION_HINT = "# \u81EA\u5B9A\u4E49\u89C4\u5219\u5199\u5728\u4E0B\u65B9\uFF08\u672C\u884C\u63D0\u793A\u53EF\u5220\u9664\uFF09";
function buildBuiltinDefaultsSection(gitignoreContent: string | null): string {
    if (gitignoreContent === null) {
        return BUILTIN_IGNORE_LINES.join("\n");
    }
    const declared = new Set<string>();
    for (const rawLine of gitignoreContent.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#") || line.startsWith("!")) {
            continue;
        }
        declared.add(line);
        declared.add(line.replace(/\/$/, ""));
    }
    const deduped = BUILTIN_IGNORE_LINES.filter((line) => {
        const bare = line.replace(/\/$/, "");
        return !declared.has(line) && !declared.has(bare);
    });
    return deduped.join("\n");
}
function buildWorkspaceFileSearchIgnoreTemplate(gitignoreContent: string | null): string {
    const gitignoreSection = gitignoreContent !== null && gitignoreContent.trim().length > 0
        ? gitignoreContent.endsWith("\n")
            ? gitignoreContent
            : `${gitignoreContent}\n`
        : `${TEMPLATE_HEADER.join("\n")}\n`;
    return [
        gitignoreSection,
        WORKSPACE_FILE_SEARCH_IGNORE_SYNC_MARKER,
        buildBuiltinDefaultsSection(gitignoreContent),
        WORKSPACE_FILE_SEARCH_IGNORE_DEFAULTS_MARKER,
        CUSTOM_SECTION_HINT,
        "",
    ].join("\n");
}
interface SplitWorkspaceFileSearchIgnoreSections { gitignoreSection: string; defaultsSection: string; customSection: string; }
function splitWorkspaceFileSearchIgnoreSections(content: string): SplitWorkspaceFileSearchIgnoreSections | null {
    const lines = content.split(/\r?\n/);
    const syncIndex = lines.findIndex((line) => line.trim() === WORKSPACE_FILE_SEARCH_IGNORE_SYNC_MARKER);
    const defaultsIndex = lines.findIndex((line) => line.trim() === WORKSPACE_FILE_SEARCH_IGNORE_DEFAULTS_MARKER);
    if (syncIndex === -1 || defaultsIndex === -1 || defaultsIndex <= syncIndex) {
        return null;
    }
    return {
        gitignoreSection: lines.slice(0, syncIndex).join("\n"),
        defaultsSection: lines
            .slice(syncIndex + 1, defaultsIndex)
            .join("\n")
            .trim(),
        customSection: lines
            .slice(defaultsIndex + 1)
            .join("\n")
            .replace(/^\n+/, ""),
    };
}
function syncWorkspaceFileSearchIgnoreFromGitignore(currentContent: string, gitignoreContent: string | null): string {
    const sections = splitWorkspaceFileSearchIgnoreSections(currentContent);
    if (!sections) {
        return buildWorkspaceFileSearchIgnoreTemplate(gitignoreContent);
    }
    const gitignoreSection = gitignoreContent !== null && gitignoreContent.trim().length > 0
        ? gitignoreContent.endsWith("\n")
            ? gitignoreContent
            : `${gitignoreContent}\n`
        : `${TEMPLATE_HEADER.join("\n")}\n`;
    return [
        gitignoreSection,
        WORKSPACE_FILE_SEARCH_IGNORE_SYNC_MARKER,
        sections.defaultsSection,
        WORKSPACE_FILE_SEARCH_IGNORE_DEFAULTS_MARKER,
        sections.customSection,
    ]
        .join("\n")
        .replace(/\n+$/, "\n");
}
function resetWorkspaceFileSearchIgnoreDefaults(currentContent: string, gitignoreContent: string | null): string {
    const sections = splitWorkspaceFileSearchIgnoreSections(currentContent);
    if (!sections) {
        return buildWorkspaceFileSearchIgnoreTemplate(gitignoreContent);
    }
    return [
        sections.gitignoreSection,
        WORKSPACE_FILE_SEARCH_IGNORE_SYNC_MARKER,
        buildBuiltinDefaultsSection(sections.gitignoreSection),
        WORKSPACE_FILE_SEARCH_IGNORE_DEFAULTS_MARKER,
        sections.customSection,
    ]
        .join("\n")
        .replace(/\n+$/, "\n");
}
const createIgnoreMatcher: () => Ignore = ignoreFactory as unknown as () => Ignore;
function buildIgnoreMatcher(content: string): Ignore {
    return createIgnoreMatcher().add(content);
}
function isNotFoundError(error: unknown): boolean {
    return (error as { code?: unknown; } | null)?.code === "ENOENT";
}
async function readOptionalFile(path: string): Promise<string | null> {
    try {
        return await readFile(path, "utf8");
    }
    catch (error) {
        if (isNotFoundError(error)) {
            return null;
        }
        throw error;
    }
}
async function atomicWriteIgnoreFile(path: string, content: string): Promise<void> {
    const directory = dirname(path);
    const tempPath = resolve(directory, `.${basename(path)}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`);
    let handle: Awaited<ReturnType<typeof open>> | undefined;
    try {
        handle = await open(tempPath, "wx", 420);
        await handle.writeFile(content, "utf8");
        await handle.sync();
        await handle.close();
        handle = undefined;
        await rename(tempPath, path);
    }
    catch (error) {
        await handle?.close().catch(() => undefined);
        await rm(tempPath, { force: true }).catch(() => undefined);
        throw error;
    }
}
export async function loadWorkspaceFileSearchIgnoreRules(rootPath: string, logger?: WorkspaceFileIgnoreLogger): Promise<WorkspaceFileSearchIgnoreRules> {
    const ignorePath = resolve(rootPath, WORKSPACE_FILE_SEARCH_IGNORE_FILE_NAME);
    const degradeToInMemory = async (reason: string, error: unknown): Promise<WorkspaceFileSearchIgnoreRules> => {
        const gitignoreContent = await readOptionalFile(resolve(rootPath, GITIGNORE_FILE_NAME)).catch(() => null);
        if (gitignoreContent !== null) {
            logger?.warn(undefined, `[workspace-file-ignore] ${reason}，降级为运行时使用 .gitignore 规则`, error);
            return { matcher: buildIgnoreMatcher(gitignoreContent), source: "fallback-gitignore", };
        }
        logger?.warn(undefined, `[workspace-file-ignore] ${reason}，降级为内置默认忽略规则`, error);
        const template = buildWorkspaceFileSearchIgnoreTemplate(null);
        return { matcher: buildIgnoreMatcher(template), source: "fallback-builtin", };
    };
    let existing: string | null;
    try {
        existing = await readOptionalFile(ignorePath);
    }
    catch (error) {
        return degradeToInMemory(`读取 ${WORKSPACE_FILE_SEARCH_IGNORE_FILE_NAME} 失败`, error);
    }
    if (existing !== null) {
        return { matcher: buildIgnoreMatcher(existing), source: "file" };
    }
    const gitignoreContent = await readOptionalFile(resolve(rootPath, GITIGNORE_FILE_NAME)).catch(() => null);
    const initialContent = buildWorkspaceFileSearchIgnoreTemplate(gitignoreContent);
    try {
        await atomicWriteIgnoreFile(ignorePath, initialContent);
    }
    catch (error) {
        logger?.warn(undefined, `[workspace-file-ignore] 自动创建 ${WORKSPACE_FILE_SEARCH_IGNORE_FILE_NAME} 失败，降级为运行时使用${gitignoreContent !== null ? ".gitignore" : "\u5185\u7F6E\u9ED8\u8BA4"}规则`, error);
        return { matcher: buildIgnoreMatcher(initialContent), source: gitignoreContent !== null ? "fallback-gitignore" : "fallback-builtin", };
    }
    logger?.info(undefined, `[workspace-file-ignore] 已自动创建 ${WORKSPACE_FILE_SEARCH_IGNORE_FILE_NAME}（来源：${gitignoreContent !== null ? ".gitignore \u62F7\u8D1D" : "\u9ED8\u8BA4\u6A21\u677F"}）`);
    return { matcher: buildIgnoreMatcher(initialContent), source: gitignoreContent !== null ? "created-from-gitignore" : "created-from-template", };
}
export function isWorkspaceFileSearchPathIgnored(rules: WorkspaceFileSearchIgnoreRules, relativePath: string, type: "file" | "directory"): boolean {
    return type === "directory"
        ? rules.matcher.ignores(`${relativePath}/`)
        : rules.matcher.ignores(relativePath);
}
export async function readWorkspaceFileSearchIgnore(rootPath: string): Promise<WorkspaceFileSearchIgnoreContent> {
    const ignorePath = resolve(rootPath, WORKSPACE_FILE_SEARCH_IGNORE_FILE_NAME);
    const existing = await readOptionalFile(ignorePath);
    if (existing !== null) {
        return { content: existing, source: "file" };
    }
    const gitignoreContent = await readOptionalFile(resolve(rootPath, GITIGNORE_FILE_NAME)).catch(() => null);
    return { content: buildWorkspaceFileSearchIgnoreTemplate(gitignoreContent), source: "template", };
}
type WorkspaceFileSearchIgnoreTransform = "sync-gitignore" | "reset-defaults";
export async function transformWorkspaceFileSearchIgnore(rootPath: string, transform: WorkspaceFileSearchIgnoreTransform): Promise<{ content: string; }> {
    const ignorePath = resolve(rootPath, WORKSPACE_FILE_SEARCH_IGNORE_FILE_NAME);
    const existing = await readOptionalFile(ignorePath).catch(() => null);
    const gitignoreContent = await readOptionalFile(resolve(rootPath, GITIGNORE_FILE_NAME)).catch(() => null);
    const currentContent = existing ?? buildWorkspaceFileSearchIgnoreTemplate(gitignoreContent);
    const content = transform === "sync-gitignore"
        ? syncWorkspaceFileSearchIgnoreFromGitignore(currentContent, gitignoreContent)
        : resetWorkspaceFileSearchIgnoreDefaults(currentContent, gitignoreContent);
    return { content };
}
export async function writeWorkspaceFileSearchIgnore(rootPath: string, content: string): Promise<void> {
    const ignorePath = resolve(rootPath, WORKSPACE_FILE_SEARCH_IGNORE_FILE_NAME);
    await atomicWriteIgnoreFile(ignorePath, content);
}
