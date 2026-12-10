import { SessionEventType, traceContextToLogContext } from "../deps.js";
import type { MessageId, MessageWithParts, ModelSelection, SessionInfo, SessionTitleSource, TraceContext } from "../deps.js";
import type { AgentTelemetryCausation } from "@lcode/contracts";
import type { AgentRuntimeInternal } from "../internal.js";
import { persistFallbackGoalSummaryTitle, persistGeneratedGoalSummaryTitle } from "./goal-summary-title.js";
import { SESSION_TITLE_QUERY_SOURCE, generateTitleCandidate, normalizeTitleInput } from "./title-generation-sidecar.js";
const GENERATED_TITLE_EXPECTED_SOURCES: readonly SessionTitleSource[] = [ "default", "first_input", "generated", ];
const MIN_GENERATED_TITLE_INPUT_CHARS = 2;
const MIN_FOLLOWUP_TITLE_INPUT_CHARS = 4;
const TRIVIAL_FOLLOWUP_RE = /^(?:继续|好的|好|行|嗯|是的|可以|收到|谢谢|感谢|明白|ok|okay|yes|yep|sure|go|continue|next|done|thanks|thx|1|2|3)[。！!?.？\s]*$/iu;
const inFlightTitleGeneration = new WeakSet<AgentRuntimeInternal>();
const lastTitleGenerationTurn = new WeakMap<AgentRuntimeInternal, number>();
export function maybeStartSessionTitleGeneration(this: AgentRuntimeInternal, input: string, messageID: MessageId, traceContext: TraceContext, options?: { deferIfProviderRuntimeHeadersRefresh?: boolean; goalSummaryTargetID?: string; }): boolean {
    return maybeStartSessionTitleGenerationFromSeed.call(this, input, {
        deferIfProviderRuntimeHeadersRefresh: options?.deferIfProviderRuntimeHeadersRefresh,
        goalSummaryTargetID: options?.goalSummaryTargetID,
        messageID,
        traceContext,
    });
}
export function maybeStartDeferredSessionTitleGeneration(this: AgentRuntimeInternal, input: string, messageID: MessageId, traceContext: TraceContext): boolean {
    return maybeStartSessionTitleGenerationFromSeed.call(this, input, { messageID, traceContext, });
}
export function maybeStartSessionTitleGenerationFromExternalInput(this: AgentRuntimeInternal, input: string, options?: { goalSummaryTargetID?: string; traceContext?: TraceContext; }): void {
    maybeStartSessionTitleGenerationFromSeed.call(this, input, {
        bypassShortInputGuard: true,
        goalSummaryTargetID: options?.goalSummaryTargetID,
        traceContext: options?.traceContext ?? this.rootTraceContext,
    });
}
function maybeStartSessionTitleGenerationFromSeed(this: AgentRuntimeInternal, input: string, options: {
    deferIfProviderRuntimeHeadersRefresh?: boolean;
    goalSummaryTargetID?: string;
    messageID?: MessageId;
    traceContext: TraceContext;
    bypassShortInputGuard?: boolean;
}): boolean {
    if (!shouldAttemptSessionTitleGeneration(this, input, { bypassShortInputGuard: options.bypassShortInputGuard, })) {
        return false;
    }
    // 标题生成侧车内部已自带 `refreshRuntimeHeadersBeforeAttempt`，无需因等待整轮长任务结束而延迟，
    // 保证首轮与多轮对话发起后 1~2 秒内侧边栏就能即时刷新简洁中文主题。
    this.sessionTitleGenerationAttempted = true;
    inFlightTitleGeneration.add(this);
    lastTitleGenerationTurn.set(this, this.turnNumber);
    const causation = this.agentTelemetry.captureCausation();
    const generation = generateAndPersistSessionTitle
        .call(this, input, options.messageID, options.traceContext, { causation, goalSummaryTargetID: options.goalSummaryTargetID, })
        .catch(async (error) => {
        this.logger?.warn("Session title generation failed", {
            ...traceContextToLogContext(options.traceContext),
            errorMessage: error instanceof Error ? error.message : String(error),
            event: "session_title_generation.failed",
            module: "core.runtime",
            status: "failed",
        });
        if (options.goalSummaryTargetID) {
            await persistFallbackGoalSummaryTitle.call(this, {
                objective: input,
                reason: "session_title_generation_failed",
                targetID: options.goalSummaryTargetID,
                traceContext: options.traceContext,
            });
        }
    })
        .finally(() => {
        inFlightTitleGeneration.delete(this);
    });
    void this.trackResidencyBlockingWork(generation).catch((error) => {
        this.logger?.warn("Session title fallback persistence failed", {
            ...traceContextToLogContext(options.traceContext),
            errorMessage: error instanceof Error ? error.message : String(error),
            event: "session_title_generation.fallback_failed",
            module: "core.runtime",
            status: "failed",
        });
    });
    return true;
}
function shouldAttemptSessionTitleGeneration(runtime: AgentRuntimeInternal, input: string, options: { bypassShortInputGuard?: boolean; } = {}): boolean {
    if (inFlightTitleGeneration.has(runtime))
        return false;
    if (runtime.config.titleGeneration?.enabled === false)
        return false;
    if (!runtime.config.titleGeneration)
        return false;
    if (!runtime.sessionStore)
        return false;
    if (runtime.config.parentSessionId)
        return false;
    if (runtime.config.taskType && runtime.config.taskType !== "interactive")
        return false;
    if (lastTitleGenerationTurn.get(runtime) === runtime.turnNumber && runtime.sessionTitleGenerationAttempted)
        return false;
    const normalizedInput = normalizeTitleInput(input);
    if (normalizedInput.length === 0)
        return false;
    if (runtime.turnNumber === 0) {
        return (options.bypassShortInputGuard ||
            Array.from(normalizedInput).length >= MIN_GENERATED_TITLE_INPUT_CHARS);
    }
    // 后续轮次：过滤“继续/好的/ok”等无新主题信息的短指令；其余有实质内容的对话自动重新归纳中文主题，
    // 让左侧任务栏标题随对话发展实时变化（用户手动重命名 titleSource="custom" 时永不覆盖）。
    if (TRIVIAL_FOLLOWUP_RE.test(normalizedInput))
        return false;
    return (options.bypassShortInputGuard ||
        Array.from(normalizedInput).length >= MIN_FOLLOWUP_TITLE_INPUT_CHARS);
}
async function generateAndPersistSessionTitle(this: AgentRuntimeInternal, input: string, messageID: MessageId | undefined, traceContext: TraceContext, options: { causation?: AgentTelemetryCausation; goalSummaryTargetID?: string; } = {}): Promise<void> {
    const initialSession = await this.sessionStore?.getSession(this.sessionId);
    if (!initialSession || initialSession.parentID || initialSession.taskType !== "interactive") {
        return;
    }
    if (await shouldSkipGeneratedTitleForFirstQueryEdit.call(this, initialSession, messageID, traceContext)) {
        return;
    }
    const shouldPersistSessionTitle = initialSession.titleSource !== "custom";
    if (!shouldPersistSessionTitle && !options.goalSummaryTargetID) {
        this.logger?.debug("Session title generation skipped", {
            ...traceContextToLogContext(traceContext),
            event: "session_title_generation.skipped",
            module: "core.runtime",
            reason: "custom_title",
        });
        return;
    }
    if (options.goalSummaryTargetID) {
        this.logger?.info("Goal summary title generation started", {
            ...traceContextToLogContext(traceContext),
            event: "goal_summary_title_generation.started",
            module: "core.runtime",
            querySource: SESSION_TITLE_QUERY_SOURCE,
            status: "started",
            targetId: options.goalSummaryTargetID,
        });
    }
    const titleContextInput = await buildMultiTurnTitleContext.call(this, initialSession, input);
    let generated: { modelSelection: ModelSelection; title: string; traceContext: TraceContext; } | null = null;
    try {
        generated = await generateTitleCandidate.call(this, titleContextInput, { causation: options.causation, messageID, querySource: SESSION_TITLE_QUERY_SOURCE, traceContext, });
    }
    catch (error) {
        this.logger?.warn("Session title model call failed, applying local Chinese topic fallback", {
            ...traceContextToLogContext(traceContext),
            errorMessage: error instanceof Error ? error.message : String(error),
            event: "session_title_generation.fallback_local",
            module: "core.runtime",
        });
        generated = null;
    }
    if (!generated) {
        if (shouldPersistSessionTitle) {
            const fallbackTitle = synthesizeConciseChineseTitle(input);
            if (fallbackTitle && fallbackTitle !== initialSession.title?.trim()) {
                await persistGeneratedSessionTitle.call(this, {
                    messageID,
                    modelSelection: this.config.titleGeneration?.modelSelection ?? this.getSessionModelSelection(),
                    title: fallbackTitle,
                    traceContext,
                });
            }
        }
        if (options.goalSummaryTargetID) {
            await persistFallbackGoalSummaryTitle.call(this, {
                objective: input,
                reason: "session_title_empty",
                targetID: options.goalSummaryTargetID,
                traceContext,
            });
        }
        return;
    }
    if (shouldPersistSessionTitle) {
        await persistGeneratedSessionTitle.call(this, {
            messageID,
            modelSelection: generated.modelSelection,
            title: generated.title,
            traceContext: generated.traceContext,
        });
    }
    if (options.goalSummaryTargetID) {
        await persistGeneratedGoalSummaryTitle.call(this, { targetID: options.goalSummaryTargetID, title: generated.title, traceContext: generated.traceContext, });
    }
}
export async function setCustomSessionTitle(this: AgentRuntimeInternal, input: { title: string; traceContext: TraceContext; }): Promise<void> {
    const previous = await this.sessionStore?.getSession(this.sessionId);
    const previousTitle = previous?.title ?? "";
    await this.sessionStore?.updateSession({ id: this.sessionId, title: input.title, titleSource: "custom", });
    await this.appendEvent(this.createEvent(SessionEventType.SessionTitleUpdated, { previousTitle, source: "custom", title: input.title, }, input.traceContext), input.traceContext);
}
async function persistGeneratedSessionTitle(this: AgentRuntimeInternal, input: { messageID: MessageId | undefined; modelSelection: ModelSelection | undefined; title: string; traceContext: TraceContext; }): Promise<void> {
    const session = await getSessionForGeneratedTitle.call(this, input.messageID, input.traceContext);
    if (!session)
        return;
    if (session.titleSource === "custom") {
        this.logger?.debug("Session title generation skipped", {
            ...traceContextToLogContext(input.traceContext),
            event: "session_title_generation.skipped",
            module: "core.runtime",
            reason: "custom_title",
        });
        return;
    }
    const previousTitle = session.title;
    const updated = await this.sessionStore?.updateSession({
        expectedTitleSources: GENERATED_TITLE_EXPECTED_SOURCES,
        id: this.sessionId,
        title: input.title,
        ...(input.messageID ? { titleMessageID: input.messageID } : {}),
        titleSource: "generated",
    });
    if (!updated || updated.title !== input.title || updated.titleSource !== "generated") {
        this.logger?.debug("Session title generation skipped", {
            ...traceContextToLogContext(input.traceContext),
            event: "session_title_generation.skipped",
            module: "core.runtime",
            reason: "title_source_changed",
        });
        return;
    }
    await this.appendEvent(this.createEvent(SessionEventType.SessionTitleUpdated, { ...(input.messageID ? { messageID: input.messageID } : {}), previousTitle, source: "generated", title: input.title, }, input.traceContext), input.traceContext);
}
async function getSessionForGeneratedTitle(this: AgentRuntimeInternal, messageID: MessageId | undefined, traceContext: TraceContext): Promise<SessionInfo | null> {
    const session = await this.sessionStore?.getSession(this.sessionId);
    if (!session || session.parentID || session.taskType !== "interactive")
        return null;
    if (await shouldSkipGeneratedTitleForFirstQueryEdit.call(this, session, messageID, traceContext)) {
        return null;
    }
    return session;
}
async function shouldSkipGeneratedTitleForFirstQueryEdit(this: AgentRuntimeInternal, session: SessionInfo, messageID: MessageId | undefined, traceContext: TraceContext): Promise<boolean> {
    if (!(await isSuppressedByFirstQueryEdit.call(this, session, messageID)))
        return false;
    this.logger?.debug("Session title generation skipped", {
        ...traceContextToLogContext(traceContext),
        event: "session_title_generation.skipped",
        module: "core.runtime",
        reason: "first_query_edited",
    });
    return true;
}
async function isSuppressedByFirstQueryEdit(this: AgentRuntimeInternal, session: SessionInfo, messageID: MessageId | undefined): Promise<boolean> {
    if (messageID && session.revert?.targetMessageID === messageID)
        return true;
    return hasEditedFirstVisibleUserQuery.call(this, session);
}
async function hasEditedFirstVisibleUserQuery(this: AgentRuntimeInternal, session: SessionInfo): Promise<boolean> {
    const revert = session.revert;
    if (revert?.kind !== "conversation_rewind" || !revert.targetMessageID)
        return false;
    const keptMessageIds = new Set(revert.keptMessageIDs ?? []);
    if (keptMessageIds.size === 0)
        return true;
    const messages = await this.sessionStore?.messages({ sessionID: this.sessionId });
    if (!messages)
        return false;
    return !messages.some((message) => keptMessageIds.has(message.info.id) && isVisibleRealUserMessage(message));
}
function extractUserMessagePlainText(message: MessageWithParts): string {
    const parts = Array.isArray(message.parts) ? message.parts : [];
    const texts: string[] = [];
    for (const part of parts) {
        if (part && typeof part === "object" && "type" in part && part.type === "text" && "text" in part && typeof part.text === "string") {
            const t = part.text.trim();
            if (t) texts.push(t);
        }
    }
    return texts.join(" ").replace(/\s+/g, " ").trim();
}
async function buildMultiTurnTitleContext(this: AgentRuntimeInternal, session: SessionInfo, currentInput: string): Promise<string> {
    if (this.turnNumber <= 0) {
        return currentInput;
    }
    const messages = await this.sessionStore?.messages({ sessionID: this.sessionId }).catch(() => undefined);
    const recentUserTexts: string[] = [];
    if (Array.isArray(messages)) {
        for (const msg of messages) {
            if (!isVisibleRealUserMessage(msg)) continue;
            const txt = extractUserMessagePlainText(msg);
            if (!txt || TRIVIAL_FOLLOWUP_RE.test(txt)) continue;
            recentUserTexts.push(txt.slice(0, 220));
        }
    }
    const trimmedCurrent = currentInput.trim().slice(0, 320);
    if (trimmedCurrent && recentUserTexts[recentUserTexts.length - 1] !== trimmedCurrent) {
        recentUserTexts.push(trimmedCurrent);
    }
    const windowTexts = recentUserTexts.slice(-4);
    const lines: string[] = [];
    if (session.title?.trim()) {
        lines.push(`当前标题：${session.title.trim()}`);
    }
    lines.push("最近用户对话内容（按时间顺序，最后一条为最新焦点）：");
    windowTexts.forEach((txt, idx) => {
        lines.push(`${idx + 1}. ${txt}`);
    });
    return lines.join("\n");
}
function isVisibleRealUserMessage(message: MessageWithParts): boolean {
    const info = message.info;
    return info.role === "user" && info.synthetic !== true && info.visibility !== "model-only";
}
function synthesizeConciseChineseTitle(rawInput: string): string | null {
    const firstLine = rawInput
        .replace(/```[\s\S]*?```/g, " ")
        .replace(/https?:\/\/\S+/g, " ")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line.length > 0) ?? "";
    if (!firstLine)
        return null;
    let text = firstLine
        .replace(/^(?:你好|您好|hi|hello|hey|哈喽|请问|麻烦|请|帮我|帮忙|能不能|可以|现在|刚才|我想要|我希望|我需要|我想|我们要|试着|给我|替我|顺便|还有|另外|换个话题|接下来|下一步|现在我们改聊|改聊|聊一下)[，,、：:\s]*/iu, "")
        .replace(/^(?:排查一下|分析一下|解决一下|修复一下|优化一下|升级一下|实现一下|设计一下|写一下|看下|看一下|看看|测试一下|验证一下|查一下|找一下)[，,、：:\s]*/u, "")
        .replace(/[，,。！？!?;；：:]+.*$/u, (match, offset) => (offset >= 6 ? "" : match))
        .replace(/\s+/g, " ")
        .replace(/^[\s"'`“”‘’]+|[\s"'`“”‘’。！!?.？，,、：:]+$/g, "")
        .trim();
    if (!text)
        text = firstLine.trim();
    const chars = Array.from(text);
    if (chars.length < 2)
        return null;
    return chars.length > 14 ? chars.slice(0, 14).join("").trim() : text;
}
