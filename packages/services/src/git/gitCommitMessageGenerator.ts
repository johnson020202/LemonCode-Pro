import type { GitCommitMessageConversationContext, GitDiffResult, GitFileChange, Locale, LCodeWorkspaceGenerateTextParams } from "@lcode/shared";
import type { ServiceLogger } from "#src/logger/serviceLogger.js";
import { buildCommitReviewPrompt, parseCommitReviewModelOutput, type CommitReviewModelInput } from "./commitReviewModel.js";
import { validateGeneratedGitCommitMessage } from "./gitCommitMessageValidation.js";
const MAX_FILE_SUMMARY_CHARS = 12000;
const MAX_DIFF_FILES = 8;
const MAX_DIFF_CHARS = 12000;
const MAX_DIFF_CHARS_PER_FILE = 2000;
const MAX_CONVERSATION_CONTEXT_MESSAGES = 12;
const MAX_CONVERSATION_CONTEXT_CHARS = 4000;
const MAX_CONVERSATION_CONTEXT_CHARS_PER_MESSAGE = 600;
const COMMIT_MESSAGE_QUERY_SOURCE = "git_commit_message";
interface GitCommitMessageCurrentModelProvider {
    readCurrentModel(params: { workspacePath: string; workspaceIdentity?: string; }): Promise<LCodeWorkspaceGenerateTextParams["selection"] | null>;
}
interface GitCommitMessageTextGenerator {
    generateText(params: {
        workspacePath: string;
        workspaceIdentity?: string;
        selection: LCodeWorkspaceGenerateTextParams["selection"];
        prompt: string;
        querySource: string;
    }): Promise<{ text: string; selection: LCodeWorkspaceGenerateTextParams["selection"]; }>;
}
interface GitCommitMessageGeneratorOptions {
    currentModelProvider: GitCommitMessageCurrentModelProvider;
    textGenerator: GitCommitMessageTextGenerator;
    logger?: ServiceLogger;
}
class GitCommitMessageGenerationError extends Error {
    constructor(message: string, readonly reason: "model-unavailable" | "request-failed" | "invalid-output", readonly detail?: string) {
        super(message);
        this.name = "GitCommitMessageGenerationError";
    }
}
export class GitCommitMessageGenerator {
    constructor(private readonly options: GitCommitMessageGeneratorOptions) { }
    async review(params: CommitReviewModelInput) {
        const selection = await this.resolveCurrentModel(params);
        const raw = await this.complete({ ...params, selection, prompt: buildCommitReviewPrompt(params), });
        return { ...parseCommitReviewModelOutput(raw, params.groups), providerId: selection.providerId, model: selection.modelId, };
    }
    async generate(params: {
        workspacePath: string;
        workspaceIdentity?: string;
        branchName: string | null;
        locale?: Locale;
        files: readonly GitFileChange[];
        diffs: readonly GitDiffResult[];
        conversationContext?: GitCommitMessageConversationContext;
    }): Promise<{ message: string; providerId: string; model: string; }> {
        const selection = await this.resolveCurrentModel(params);
        const prompt = buildGitCommitMessageGenerationPrompt({
            branchName: params.branchName,
            locale: params.locale,
            files: params.files,
            diffs: params.diffs,
            conversationContext: params.conversationContext,
        });
        this.options.logger?.info(undefined, "\u5F00\u59CB\u751F\u6210 Git \u63D0\u4EA4\u6D88\u606F", {
            workspacePath: params.workspacePath,
            workspaceIdentity: params.workspaceIdentity,
            providerId: selection.providerId,
            model: selection.modelId,
            fileCount: params.files.length,
            diffCount: params.diffs.length,
            conversationMessageCount: params.conversationContext?.messages.length ?? 0,
            conversationOmittedMessageCount: params.conversationContext?.omittedMessageCount ?? 0,
        });
        const rawMessage = await this.complete({ workspacePath: params.workspacePath, workspaceIdentity: params.workspaceIdentity, selection, prompt, });
        const validation = validateGeneratedGitCommitMessage(rawMessage);
        if (!validation.ok) {
            this.options.logger?.warn(undefined, "\u6A21\u578B\u8FD4\u56DE\u7684 Git \u63D0\u4EA4\u6D88\u606F\u672A\u901A\u8FC7\u683C\u5F0F\u6821\u9A8C", {
                workspacePath: params.workspacePath,
                providerId: selection.providerId,
                model: selection.modelId,
                reason: validation.reason,
                textLength: rawMessage.length,
            });
            throw new GitCommitMessageGenerationError("\u6A21\u578B\u6CA1\u6709\u8FD4\u56DE\u53EF\u7528\u7684 Conventional Commit \u63D0\u4EA4\u6D88\u606F\u3002", "invalid-output", validation.preview);
        }
        return { message: validation.message, providerId: selection.providerId, model: selection.modelId, };
    }
    private async resolveCurrentModel(params: { workspacePath: string; workspaceIdentity?: string; }): Promise<LCodeWorkspaceGenerateTextParams["selection"]> {
        const currentModel = await this.options.currentModelProvider.readCurrentModel({ workspacePath: params.workspacePath, workspaceIdentity: params.workspaceIdentity, });
        const modelId = currentModel?.modelId?.trim();
        const providerId = currentModel?.providerId?.trim();
        const options = currentModel?.options;
        if (!providerId || !modelId) {
            throw new GitCommitMessageGenerationError("\u672A\u8BFB\u53D6\u5230\u5F53\u524D\u6A21\u578B\u3002", "model-unavailable");
        }
        return {
            providerId,
            modelId,
            ...(options
                ? { options: { ...options, }, }
                : {}),
        };
    }
    private async complete(params: {
        workspacePath: string;
        workspaceIdentity?: string;
        selection: LCodeWorkspaceGenerateTextParams["selection"];
        prompt: string;
    }): Promise<string> {
        try {
            const result = await this.options.textGenerator.generateText({
                workspacePath: params.workspacePath,
                ...(params.workspaceIdentity ? { workspaceIdentity: params.workspaceIdentity } : {}),
                selection: params.selection,
                prompt: params.prompt,
                querySource: COMMIT_MESSAGE_QUERY_SOURCE,
            });
            return normalizeModelText(result.text);
        }
        catch (error) {
            if (error instanceof GitCommitMessageGenerationError) {
                throw error;
            }
            throw new GitCommitMessageGenerationError("\u6A21\u578B\u8BF7\u6C42\u5931\u8D25\u3002", "request-failed", error instanceof Error ? error.message : String(error));
        }
    }
}
function buildGitCommitMessageGenerationPrompt(params: {
    branchName: string | null;
    locale?: Locale;
    files: readonly GitFileChange[];
    diffs: readonly GitDiffResult[];
    conversationContext?: GitCommitMessageConversationContext;
}): string {
    const normalizedBranchName = params.branchName?.trim() || "(detached or unknown)";
    const language = resolveCommitMessageLanguage(params.locale);
    const lines: string[] = [];
    let fileSummaryChars = 0;
    for (const file of params.files) {
        const line = `- ${file.kind} ${file.repoRelativePath} (+${file.added}/-${file.removed})`;
        if (fileSummaryChars + line.length + 1 > MAX_FILE_SUMMARY_CHARS)
            break;
        lines.push(line);
        fileSummaryChars += line.length + 1;
    }
    const omittedFileCount = params.files.length - lines.length;
    const fileSummary = lines.join("\n");
    const diffSummary = buildDiffSummary(params.diffs);
    const conversationSummary = buildConversationContextSummary(params.conversationContext);
    return [
        "Write exactly one Git commit message for the workspace changes below.",
        "Return only the commit message text.",
        "",
        "Hard requirements:",
        "- The first line must be a valid Conventional Commit subject.",
        "- Use one of: feat, fix, docs, style, refactor, perf, test, build, ci, chore, revert.",
        "- Keep the Conventional Commit type and optional scope in English.",
        "- Write the subject and any body in the current language.",
        "- Keep the subject under 72 characters.",
        "- Use the current session conversation context only to infer user intent.",
        "- Do not mention the conversation, chat, prompt, or user request explicitly.",
        "- Do not explain your reasoning.",
        "- Do not wrap the subject in Markdown inline code, bold markers, quotes, or a code fence.",
        "- Do not repeat these instructions.",
        "",
        `Current branch: ${normalizedBranchName}`,
        `Current language: ${language}`,
        "",
        "Current session conversation context:",
        conversationSummary || "(not provided)",
        "",
        "Changed files:",
        `Total selected file entries: ${params.files.length}; +${params.files.reduce((sum, file) => sum + file.added, 0)}/-${params.files.reduce((sum, file) => sum + file.removed, 0)}. Excerpts below may omit files to fit the content budget; do not claim full review.`,
        fileSummary || "- (no file summary available)",
        omittedFileCount > 0 ? `- ... ${omittedFileCount} more files` : "",
        "",
        "Diff excerpts:",
        diffSummary || "(diff unavailable; infer only from the changed file summary)",
    ]
        .filter((line) => line !== "")
        .join("\n");
}
function resolveCommitMessageLanguage(locale?: Locale): "Chinese" | "English" {
    const candidate = locale ?? readRuntimeLocale();
    return candidate?.toLowerCase().startsWith("zh") ? "Chinese" : "English";
}
function readRuntimeLocale(): string | undefined {
    try {
        return Intl.DateTimeFormat().resolvedOptions().locale;
    }
    catch {
        return undefined;
    }
}
function buildDiffSummary(diffs: readonly GitDiffResult[]): string {
    let totalChars = 0;
    const chunks: string[] = [];
    for (const diff of diffs.slice(0, MAX_DIFF_FILES)) {
        const header = `--- ${diff.path}`;
        const body = diff.patch?.trim() || diff.summary?.trim() || "(diff unavailable)";
        const remainingChars = MAX_DIFF_CHARS - totalChars;
        if (remainingChars <= 0) {
            break;
        }
        const clippedBody = clipText(body, Math.min(MAX_DIFF_CHARS_PER_FILE, remainingChars), "...diff truncated...");
        const chunk = `${header}\n${clippedBody}`;
        chunks.push(chunk);
        totalChars += chunk.length;
    }
    return chunks.join("\n\n");
}
function buildConversationContextSummary(context: GitCommitMessageConversationContext | undefined): string {
    const messages = context?.messages ?? [];
    if (messages.length === 0) {
        return "";
    }
    const chunks: string[] = [];
    let totalChars = 0;
    const omittedMessageCount = (context?.omittedMessageCount ?? 0) +
        Math.max(0, messages.length - MAX_CONVERSATION_CONTEXT_MESSAGES);
    if (omittedMessageCount > 0) {
        chunks.push(`- ${omittedMessageCount} earlier messages omitted`);
    }
    for (const message of messages.slice(-MAX_CONVERSATION_CONTEXT_MESSAGES)) {
        const content = normalizeConversationContextText(message.content);
        if (!content) {
            continue;
        }
        const role = message.role === "assistant" ? "Assistant" : "User";
        const clippedContent = clipText(content, MAX_CONVERSATION_CONTEXT_CHARS_PER_MESSAGE, "...message truncated...");
        const nextChunk = `${role}: ${clippedContent}`;
        const remainingChars = MAX_CONVERSATION_CONTEXT_CHARS - totalChars;
        if (remainingChars <= 0) {
            break;
        }
        const clippedChunk = clipText(nextChunk, remainingChars, "...conversation truncated...");
        chunks.push(clippedChunk);
        totalChars += clippedChunk.length + 1;
    }
    return chunks.join("\n");
}
function normalizeConversationContextText(value: string): string {
    return value
        .replace(/\r\n?/gu, "\n")
        .replace(/[ \t]+\n/gu, "\n")
        .replace(/\n{3,}/gu, "\n\n")
        .trim();
}
function clipText(value: string, maxChars: number, marker: string): string {
    if (value.length <= maxChars) {
        return value;
    }
    return `${value.slice(0, Math.max(0, maxChars - marker.length - 1)).trimEnd()}\n${marker}`;
}
function normalizeModelText(value: unknown): string {
    if (typeof value !== "string" || !value.trim()) {
        throw new Error("\u6A21\u578B\u54CD\u5E94\u7F3A\u5C11\u6587\u672C\u5185\u5BB9\u3002");
    }
    return value.trim();
}
