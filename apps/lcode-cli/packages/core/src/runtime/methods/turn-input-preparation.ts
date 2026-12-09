import { runtimeInputMetadata } from "../../agent/runtime-input-presentation.js";
import { HookEventName, formatLocalIsoDate } from "../deps.js";
import type { HookRunResult, MessageId, MessagePart, TurnState } from "../deps.js";
import { buildDateChangeReminderBody, buildRuntimeUserEntriesFromTurn, buildUserContentFromTurn, logResolvedTurnAttachments, resolveTurnAttachments, runtimeMetadataForSyntheticUserMessageSource } from "../helpers/index.js";
import type { ExecuteTurnOptions } from "../types.js";
import type { AgentRuntimeInternal } from "../internal.js";
import { buildReferencedSessionContextReminderBody } from "../../session-context/read-session-context.js";
import { maybeStartSessionTitleGeneration } from "./session-title.js";
import type { TraceContext, TurnId } from "../deps.js";
export async function prepareTurnInput(this: AgentRuntimeInternal, context: {
    attachments: TurnState["attachments"];
    displayInput: string;
    input: string;
    options: ExecuteTurnOptions | undefined;
    turnAbortSignal: AbortSignal;
    turnId: TurnId;
    turnTraceContext: TraceContext;
    userMessageId: MessageId;
    userPromptHookResult: HookRunResult;
}): Promise<boolean> {
    const { attachments, displayInput, input, options, turnAbortSignal, turnId, turnTraceContext, userMessageId, userPromptHookResult, } = context;
    let shouldRetryTitleGenerationAfterTurn = false;
    this.injectHookAdditionalContextIntoMessageHistory(HookEventName.UserPromptSubmit, userPromptHookResult.additionalContexts);
    injectReferencedSessionContextReminderIntoMessageHistory.call(this, input, options);
    injectDateChangeReminderIntoMessageHistory.call(this);
    const resolvedAttachments = await resolveTurnAttachments(attachments, {
        abortSignal: turnAbortSignal,
        artifactStore: this.artifactStore,
        fileSystemPort: this.fileSystemPort,
        imageProcessorPort: this.imageProcessorPort,
        sessionId: this.sessionId,
        traceContext: turnTraceContext,
        turnId,
        workingDirectory: this.workingDirectory,
    });
    logResolvedTurnAttachments(this.logger, turnTraceContext, resolvedAttachments);
    const sharedContextRefs = options?.sharedContextRefs ?? options?.intent?.sharedContextRefs;
    if (sharedContextRefs && sharedContextRefs.length > 0) {
        const [reference] = sharedContextRefs;
        if (!reference || reference.kind !== "shared_context_import") {
            throw new Error("invalid shared context reference");
        }
        if (!this.sessionStore)
            throw new Error("shared context import storage is unavailable");
        const alreadyHydrated = this.messageHistory
            .borrowReadOnlyRuntimeEntries()
            .some((entry) => entry.kind !== "attachment" && entry.metadata?.source === "shared_context");
        if (!alreadyHydrated) {
            const importedMessages = await this.sessionStore.messages({ sessionID: this.sessionId, });
            const contextMessage = importedMessages.find((message) => message.info.role === "user" &&
                message.info.source === "shared_context" &&
                message.info.metadata &&
                typeof message.info.metadata === "object" &&
                (message.info.metadata as Record<string, unknown>).contextId === reference.context_id);
            const contextText = contextMessage?.parts
                .filter((part): part is Extract<MessagePart, { type: "text"; }> => part.type === "text")
                .map((part) => part.text)
                .join("\n")
                .trim();
            if (!contextText)
                throw new Error("shared context content is unavailable");
            this.messageHistory.addUser(contextText, runtimeMetadataForSyntheticUserMessageSource("shared_context"));
        }
    }
    await this.persistPendingModelChangeTimeline(turnTraceContext);
    if (options?.skipInputRecord !== true && options?.inputVisibility === "model-only") {
        const inputSource = options.inputSource ?? "goal-continuation";
        const userContent = buildUserContentFromTurn(input, resolvedAttachments);
        this.messageHistory.addUser(userContent, runtimeInputMetadata(options.inputPresentation) ??
            runtimeMetadataForSyntheticUserMessageSource(inputSource));
        await this.persistSyntheticUserNoticeForSession({
            messageID: userMessageId,
            metadata: {
                ...(options.targetId ? { targetId: options.targetId } : {}),
                ...(options.inputPresentation ? { inputPresentation: options.inputPresentation } : {}),
                visibility: "model-only",
            },
            sessionId: this.sessionId,
            source: inputSource,
            text: input,
            traceContext: turnTraceContext,
            visibility: "model-only",
        });
    }
    else if (options?.skipInputRecord !== true) {
        this.messageHistory.addEntries(buildRuntimeUserEntriesFromTurn(input, resolvedAttachments, { browserAmbientContext: options?.browserAmbientContext, }).map((entry) => {
            const metadata = runtimeInputMetadata(options?.inputPresentation);
            return entry.kind !== "attachment" && metadata ? { ...entry, metadata } : entry;
        }));
        await this.persistUserPrompt(userMessageId, displayInput, resolvedAttachments, turnTraceContext, {
            intent: options?.intent,
            inputPresentation: options?.inputPresentation,
            sessionInputId: options?.intent?.queueItemId,
            sourceCommandId: options?.inputId,
            ...(options?.epilogueStart === undefined ? {} : { epilogueStart: options.epilogueStart }),
        });
        const titleGenerationStarted = maybeStartSessionTitleGeneration.call(this, displayInput, userMessageId, turnTraceContext, { deferIfProviderRuntimeHeadersRefresh: true, });
        shouldRetryTitleGenerationAfterTurn = !titleGenerationStarted;
    }
    if (options?.inputVisibility !== "model-only") {
        await this.injectPluginReferenceReminderFromTurn(displayInput, turnTraceContext, options?.toolDisallowlist);
    }
    return shouldRetryTitleGenerationAfterTurn;
}
function injectDateChangeReminderIntoMessageHistory(this: AgentRuntimeInternal): void {
    const currentDate = formatLocalIsoDate(this.now());
    const previousDate = this.lastEmittedLocalDate;
    this.lastEmittedLocalDate = currentDate;
    if (!previousDate || previousDate === currentDate) {
        return;
    }
    this.messageHistory.addAttachment("date_change", buildDateChangeReminderBody(previousDate, currentDate));
}
function injectReferencedSessionContextReminderIntoMessageHistory(this: AgentRuntimeInternal, input: string, options?: ExecuteTurnOptions): void {
    if (options?.inputVisibility === "model-only")
        return;
    const reminderBody = buildReferencedSessionContextReminderBody(input);
    if (!reminderBody)
        return;
    this.messageHistory.addAttachment("referenced_session_context", reminderBody);
}
