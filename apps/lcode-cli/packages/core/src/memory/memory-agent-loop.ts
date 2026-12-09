import type { ModelInputMessage, ModelMessageContent, Model, ModelReasoningContentBlock, ModelRequest, ModelToolCall, ModelToolContract } from "@lcode/contracts";
import { modelContentForToolResult, isErrorForToolResult } from "../runtime/helpers/tool-result.js";
import { projectMessagesForModelMediaPolicy } from "../runtime/helpers/media-budget.js";
import { isRuntimeReadOnlyBashCommand } from "../tool/handlers/bash-semantics.js";
import type { ExecutableToolCall, ToolExecutionResult } from "../tool/types.js";
import { resolveSafeMemoryFilePath } from "./memory-file-path.js";
import { auxiliaryModelOptions } from "../model/auxiliary-model-options.js";
interface MemoryAgentLoopResult { failedToolCalls: number; messages: ModelInputMessage[]; turns: number; }
interface MemoryAgentToolPolicyInput {
    rootDir: string;
    toolCall: ModelToolCall;
    tools: readonly ModelToolContract[];
    workingDirectory: string;
    workspaceRoot: string;
}
type MemoryAgentToolPolicyDecision = { allowed: true; } | { allowed: false; reason: string; };
const MEMORY_AGENT_READ_ONLY_TOOLS = new Set(["Read", "Grep", "Glob"]);
export async function runMemoryAgentLoop(input: {
    abortSignal?: AbortSignal;
    executeTool: (toolCall: ExecutableToolCall, options: { abortSignal?: AbortSignal; }) => Promise<ToolExecutionResult>;
    maxTurns: number;
    messages: readonly ModelInputMessage[];
    model: Model;
    rootDir: string;
    tools: readonly ModelToolContract[];
    workingDirectory: string;
    workspaceRoot: string;
}): Promise<MemoryAgentLoopResult> {
    const messages = input.messages.map(cloneModelMessage);
    let turns = 0;
    let failedToolCalls = 0;
    for (; turns < input.maxTurns; turns += 1) {
        input.abortSignal?.throwIfAborted();
        const mediaProjection = projectMessagesForModelMediaPolicy(messages.map(cloneModelMessage), input.model.properties.inputFormat);
        const request: ModelRequest = {
            abortSignal: input.abortSignal,
            messages: mediaProjection.messages,
            options: auxiliaryModelOptions(input.model),
            tools: input.tools as ModelToolContract[],
        };
        const response = await input.model.generateText(request);
        input.abortSignal?.throwIfAborted();
        const toolCalls = response.toolCalls ?? [];
        messages.push(createAssistantMessage(response.text, response.reasoning, toolCalls));
        if (toolCalls.length === 0) {
            turns += 1;
            break;
        }
        for (const toolCall of toolCalls) {
            input.abortSignal?.throwIfAborted();
            const decision = evaluateMemoryAgentToolPolicy({
                rootDir: input.rootDir,
                toolCall,
                tools: input.tools,
                workingDirectory: input.workingDirectory,
                workspaceRoot: input.workspaceRoot,
            });
            if (!decision.allowed) {
                failedToolCalls += 1;
                messages.push({
                    content: decision.reason,
                    isError: true,
                    role: "tool",
                    toolCallId: toolCall.id,
                    toolName: toolCall.name,
                });
                continue;
            }
            const result = await input.executeTool({ id: toolCall.id, input: toolCall.input, name: toolCall.name }, { abortSignal: input.abortSignal });
            input.abortSignal?.throwIfAborted();
            const isError = isErrorForToolResult(result);
            if (isError)
                failedToolCalls += 1;
            messages.push({
                content: modelContentForToolResult(result),
                isError,
                role: "tool",
                toolCallId: toolCall.id,
                toolName: toolCall.name,
            });
        }
    }
    return { failedToolCalls, messages, turns };
}
function evaluateMemoryAgentToolPolicy(input: MemoryAgentToolPolicyInput): MemoryAgentToolPolicyDecision {
    const contract = input.tools.find((tool) => tool.name === input.toolCall.name);
    if (!contract)
        return denyUnavailableMemoryAgentTool(input.toolCall.name);
    if (input.toolCall.name === "Agent" ||
        input.toolCall.name.startsWith("mcp__") ||
        contract.sideEffectScope === "network")
        return denyMemoryAgentTool(input.rootDir);
    if (input.toolCall.name === "Write" || input.toolCall.name === "Edit") {
        return isContainedMarkdownMutation(input)
            ? { allowed: true }
            : denyMemoryAgentTool(input.rootDir);
    }
    if (input.toolCall.name === "Bash") {
        const command = stringProperty(input.toolCall.input, "command");
        if (command &&
            isRuntimeReadOnlyBashCommand(command, { workingDirectory: input.workingDirectory, workspaceRoot: input.workspaceRoot, })) {
            return { allowed: true };
        }
        return denyMemoryAgentBash(input.rootDir);
    }
    if (MEMORY_AGENT_READ_ONLY_TOOLS.has(input.toolCall.name)) {
        return { allowed: true };
    }
    return denyMemoryAgentTool(input.rootDir);
}
function isContainedMarkdownMutation(input: MemoryAgentToolPolicyInput): boolean {
    const filePath = stringProperty(input.toolCall.input, "file_path");
    if (!filePath?.endsWith(".md"))
        return false;
    try {
        return (resolveSafeMemoryFilePath({
            filePath,
            rootDir: input.rootDir,
            workingDirectory: input.workingDirectory,
            workspaceRoot: input.workspaceRoot,
        }) !== undefined);
    }
    catch {
        return false;
    }
}
function createAssistantMessage(text: string, reasoning: readonly ModelReasoningContentBlock[] | undefined, toolCalls: readonly ModelToolCall[]): ModelInputMessage {
    return { content: assistantContent(text, reasoning), role: "assistant", toolCalls: toolCalls.map((call) => ({ ...call })), };
}
function assistantContent(text: string, reasoning: readonly ModelReasoningContentBlock[] | undefined): ModelMessageContent {
    if (!reasoning?.length)
        return text;
    return [
        ...reasoning.map((block) => ({ ...block, providerOptions: block.providerOptions ? { ...block.providerOptions } : undefined, })),
        ...(text ? [{ text, type: "text" as const }] : []),
    ];
}
function cloneModelMessage(message: ModelInputMessage): ModelInputMessage {
    return {
        ...message,
        cacheControl: message.cacheControl ? { ...message.cacheControl } : undefined,
        content: Array.isArray(message.content)
            ? message.content.map((block) => ({ ...block }))
            : message.content,
        toolCalls: message.toolCalls?.map((call) => ({ ...call })),
    };
}
function stringProperty(value: unknown, property: string): string | undefined {
    if (!value || typeof value !== "object" || Array.isArray(value))
        return undefined;
    const propertyValue = (value as Record<string, unknown>)[property];
    return typeof propertyValue === "string" ? propertyValue : undefined;
}
function denyMemoryAgentBash(rootDir: string): MemoryAgentToolPolicyDecision {
    return {
        allowed: false,
        reason: `Only read-only shell commands are permitted in this context (ls, find, grep, cat, stat, wc, head, tail, and similar). Automatic deletion is not supported; files in ${rootDir} must be removed by the user in an external editor.`,
    };
}
function denyMemoryAgentTool(rootDir: string): MemoryAgentToolPolicyDecision {
    return { allowed: false, reason: `only Read, Grep, Glob, read-only Bash, and Edit/Write within ${rootDir} are allowed`, };
}
function denyUnavailableMemoryAgentTool(toolName: string): MemoryAgentToolPolicyDecision {
    return { allowed: false, reason: `<tool_use_error>Error: No such tool available: ${toolName}</tool_use_error>`, };
}
