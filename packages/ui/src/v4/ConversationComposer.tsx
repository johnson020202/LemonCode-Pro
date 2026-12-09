import { getLocalTtftObserver } from "@/v4/telemetry/localTtftObserver.js";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { cn } from "@/components/lib/utils.js";
import { TID_CHAT_ATTACHMENT_BUTTON, TID_CHAT_ATTACHMENT_MENU_ITEM, TID_V4_COMPOSER, TID_V4_COMPOSER_CLEAR_QUEUE_SEND, TID_V4_COMPOSER_INPUT, TID_V4_COMPOSER_KEEP_QUEUE_SEND, TID_V4_COMPOSER_SEND, TID_V4_PAUSED_QUEUE_SEND_DIALOG, TID_V4_ATTACHMENT, TID_V4_ATTACHMENT_UPLOAD_PROGRESS, TID_V4_ATTACHMENT_UPLOAD_RETRY, TID_V4_STOP, testId, type PlanIdentitySnapshot, type LCodeProvider } from "@lcode/shared";
import type { AttachmentRef, ConversationSnapshot, SessionConfigState } from "@lcode/shared/lcode-protocol-v4";
import { ArrowUpIcon, ClipboardPenLineIcon, InfoIcon, RotateCcwIcon, SquareIcon, XIcon } from "lucide-react";
import { ControlHintTooltip } from "@/ControlHintTooltip.js";
import { ChatErrorBanner, resolveChatErrorBannerDisplayMessage, shouldSuppressChatErrorBanner } from "@/ChatErrorBanner.js";
import { Attachment, Attachments, AttachmentInfo, AttachmentPreview } from "@/components/ai-elements/attachments.js";
import { Button } from "@/components/ui/button.js";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog.js";
import { Spinner } from "@/components/ui/spinner.js";
import { ImagePreviewDialog } from "@/components/ai-elements/image-preview-dialog.js";
import { ChatMediaAttachmentPreviewDialog, type ChatMediaAttachmentPreviewTarget } from "@/ChatMediaAttachmentPreviewDialog.js";
import type { LexicalChatInputHandle } from "@/LexicalChatInput.js";
import type { EditorState } from "lexical";
import { ChatPromptEditor } from "@/prompt-editor/ChatPromptEditor.js";
import { usePromptEditorDragState } from "@/prompt-editor/usePromptEditorDragState.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { advanceComposerDraftRevision } from "@/v4/composer/composerDraftRevision.js";
import type { AppSlashCommand } from "@/slashCommandHelpers.js";
import { useOptionalServices } from "@/hooks/useServices.js";
import { ConversationCommitMessageButton } from "@/v4/composer/ConversationCommitMessageButton.js";
import { logger } from "@/logger.js";
import { runUserAction, startUserAction } from "@/lib/userActionTelemetry.js";
import { useLCodeSessionStore } from "@/store/lcodeSessionStore.js";
import type { ComposerMentionPrefill } from "@/store/lcodeSessionStoreTypes.js";
import { FileDisplayIcon, resolveFileDisplayDescriptor } from "@/lib/fileDisplay.js";
import { isImageChatComposerAttachment, isPdfChatComposerAttachment, isMediaChatComposerAttachment, isVideoChatComposerAttachment, type ChatComposerAttachment } from "@/lib/chatAttachments.js";
import { resolveChatPlaceholderKey } from "@/lib/chatPlaceholder.js";
import { resolveChatEnterShortcut } from "@/lib/mobileTextInput.js";
import { isCoarseTouchDevice } from "@/lib/pickerFocus.js";
import { isEditorSurfaceHidden } from "@/prompt-editor/editorFocus.js";
import { appendPromptHistoryEntry } from "@/lib/promptHistory.js";
import { persistPromptHistoryEntries, readPromptHistoryEntries } from "@/lib/promptHistoryStorage.js";
import { WORKSPACE_FILE_ADD_TO_CHAT_EVENT, readWorkspaceFileDragPayload, isWorkspaceFileAddToChatEvent } from "@/lib/workspaceFileDrag.js";
import { appendWorkspaceFileMentionToComposer } from "@/lib/workspaceFileComposer.js";
import { resolveProviderBaseURL } from "@/lib/registryProviderView.js";
import type { ModelSelectionView } from "@lcode/services";
import type { ModelSelectionState } from "@/hooks/useModelSelectionView.js";
import type { LCodeUiError } from "@/lib/lcodeUiError.js";
import { resolveComposerAutoFocus, type ComposerAutoFocusOptions } from "@/v4/composer/composerAutoFocus.js";
import { V4_DRAFT_SCOPE_ROOT, type V4ComposerDraft } from "@/v4/composer/composerDraftStore.js";
import { resolveOppositeFollowupDelivery, resolveFollowupModifierTooltip, shouldEnableModifiedEnterSubmit, shouldReverseFollowupDeliveryForPointer } from "@/v4/composer/followupModeSettings.js";
import { isAppleKeyboardPlatform } from "@/lib/keyboardShortcuts.js";
import { ComposerStatusBarSlotContext } from "@/v4/composer/composerStatusBarSlot.js";
import { usePrimaryFollowupModifier } from "@/v4/composer/usePrimaryFollowupModifier.js";
import { consumeV4ComposerDraftWorkspaceTransferRequest } from "@/v4/composer/composerDraftWorkspaceTransfer.js";
import { useComposerAttachments } from "@/v4/composer/useComposerAttachments.js";
import type { ConversationDropTargetController } from "@/v4/composer/conversationDropTarget.js";
import { SESSION_REFERENCE_ARM_DELAY_MS, SESSION_REFERENCE_DRAG_MIME, buildSessionReferenceMention, canAcceptSessionReference, hasSessionReferenceMention, parseSessionReferenceDragPayload, resolveSessionReferenceDragOverPayload, type SessionReferenceDragPayload } from "@/v4/sessionReferenceDragDrop.js";
import { WORKBENCH_SESSION_DRAG_MIME, resolveWorkbenchDropSide } from "@/v4/workbenchDragDrop.js";
import { CodeCommentAttachmentChip } from "@/v4/composer/CodeCommentAttachmentChip.js";
import { removeCodeCommentPreview } from "@/v4/composer/codeCommentPreviewSync.js";
import { countComposerPromptContexts, serializeComposerPromptContexts } from "@/v4/composer/composerPromptContexts.js";
import { useCodeCommentContexts } from "@/v4/composer/useCodeCommentContexts.js";
import { useWebElementContexts } from "@/v4/composer/useWebElementContexts.js";
import { usePptxElementReferences } from "@/v4/composer/usePptxElementReferences.js";
import { PptxElementReferenceChip } from "@/v4/composer/PptxElementReferenceChip.js";
import { useOpenPptxElementReference } from "@/v4/composer/useOpenPptxElementReference.js";
import type { CodeViewerSource } from "@/lib/codeViewer.js";
import { useConversationSelectionReferences } from "@/v4/composer/useConversationSelectionReferences.js";
import { ConversationBackgroundWorkTrigger } from "@/v4/composer/ConversationBackgroundWorkTrigger.js";
import { PromptLibraryControl } from "@/chat-input-toolbar/PromptLibraryControl.js";
import { V4ComposerCuaEntry } from "@/v4/composer/V4ComposerCuaEntry.js";
import { V4ComposerModeSwitch, V4ComposerModelControls, type ModelSelectionSource } from "@/v4/composer/V4ComposerToolbar.js";
import { resolveV4ComposerConfigPickerState, type V4ComposerConfigPicker } from "@/v4/composer/configPickerState.js";
import { WebElementContextAttachmentChip } from "@/v4/composer/WebElementContextAttachmentChip.js";
import { ConversationSelectionReferenceChip } from "@/v4/composer/ConversationSelectionReferenceChip.js";
import type { AttachmentPutFn } from "@/v4/composer/attachmentUpload.js";
import { useScopedConversationTelemetrySupervisor } from "@/v4/telemetry/ConversationTelemetryAttachment.js";
import type { ConversationPromptTelemetrySeed } from "@/v4/telemetry/conversationTelemetrySupervisor.js";
import type { ComposerSubmissionConfig } from "@/v4/composer/composerSubmissionConfig.js";
import { buildV4ConversationPromptTelemetryExtraDetail } from "@/v4/telemetry/conversationPromptTelemetry.js";
import { resolveAttachableShareContext } from "@/lib/conversationShareContext.js";
import { ExecutionSwitchStatus } from "@/v4/ExecutionSwitchStatus.js";
const MODEL_SELECTION_LOADING_STATE: ModelSelectionState = { status: "loading" };
export interface ConversationComposerSendOptions {
    submission?: ComposerSubmissionConfig | null;
    heldQueueDisposition?: "clearQueueAndSend" | "keepQueueAndSend";
    expectedHeldQueueItemIds?: readonly string[];
    attachments?: AttachmentRef[];
    contextAttachmentCount?: number;
    telemetrySeed?: ConversationPromptTelemetrySeed;
    requestedDelivery?: "startNow" | "queue" | "guide";
    sharedContextRefs?: Array<{ kind: "shared_context_import"; context_id: string; }>;
}
export type ConversationComposerSendResult = "sent" | "blocked" | "confirmationRequired";
function getComposerAttachmentTypeLabel(filename: string, mimeType: string): string {
    const leaf = filename.split(/[\\/]/u).at(-1) ?? filename;
    const dotIndex = leaf.lastIndexOf(".");
    if (dotIndex > 0 && dotIndex < leaf.length - 1) {
        return leaf.slice(dotIndex + 1).toUpperCase();
    }
    return (mimeType.split("/").at(-1) ?? mimeType).toUpperCase();
}
interface ExternalTextInsertRequest {
    requestId: number;
    text: string;
    mention?: ComposerMentionPrefill;
    mode?: "replace" | "prepend-if-missing" | "append";
}
function restorePersistedComposerDraftIntoInput({ draft, inputApi, onEditorStateError, }: {
    draft: Pick<V4ComposerDraft, "editorStateJson" | "mention" | "text">;
    inputApi: Pick<LexicalChatInputHandle, "getMarkdown" | "setEditorStateJson" | "setMention" | "setText">;
    onEditorStateError?: (error: unknown) => void;
}): string {
    if (draft.editorStateJson) {
        try {
            inputApi.setEditorStateJson(draft.editorStateJson);
            return inputApi.getMarkdown();
        }
        catch (error) {
            onEditorStateError?.(error);
        }
    }
    if (draft.mention && draft.text.startsWith(draft.mention.markdown)) {
        inputApi.setMention(draft.mention, draft.text.slice(draft.mention.markdown.length));
        return draft.text;
    }
    inputApi.setText(draft.text);
    return draft.text;
}
function applyExternalTextInsertRequestToComposer({ appliedRequestId, inputApi, request, requestFocus, scheduleDraftPersist, updateText, }: {
    appliedRequestId: number | null;
    inputApi: Pick<LexicalChatInputHandle, "getMarkdown" | "appendText" | "prependMentionIfMissing" | "setMention" | "setText" | "setTextWithPluginMentions"> | null;
    request: ExternalTextInsertRequest | null | undefined;
    requestFocus: () => void;
    scheduleDraftPersist: () => void;
    updateText: (text: string) => void;
}): number | null {
    if (!request || request.requestId === appliedRequestId) {
        return appliedRequestId;
    }
    if (!inputApi) {
        return appliedRequestId;
    }
    if (request.mode === "append") {
        inputApi.appendText(`${inputApi.getMarkdown() ? "\n\n" : ""}${request.text}`);
        updateText(inputApi.getMarkdown());
        scheduleDraftPersist();
        requestFocus();
        return request.requestId;
    }
    if (request.mode === "prepend-if-missing" && request.mention) {
        if (!inputApi.prependMentionIfMissing(request.mention)) {
            return request.requestId;
        }
        updateText(inputApi.getMarkdown());
        scheduleDraftPersist();
        requestFocus();
        return request.requestId;
    }
    if (request.mention && request.text.startsWith(request.mention.markdown)) {
        inputApi.setMention(request.mention, request.text.slice(request.mention.markdown.length));
    }
    else if (request.text.includes("](plugin://")) {
        inputApi.setTextWithPluginMentions(request.text);
    }
    else {
        inputApi.setText(request.text);
    }
    updateText(request.text);
    scheduleDraftPersist();
    requestFocus();
    return request.requestId;
}
export interface ComposerRestoreRequest {
    requestId: number;
    sessionId: string;
    workspaceKey: string;
    inputKind: "sendText" | "sendGoalCommand";
    text: string;
    attachments: readonly AttachmentRef[];
    config?: Pick<V4ComposerDraft, "mode" | "planEnabled" | "modelSelection">;
}
function applyComposerRestoreRequestToComposer({ appliedRequestId, currentSessionId, currentWorkspaceKey, hasDraftContent, inputApi, request, requestFocus, restoreSessionOwnedAttachments, restoreDraftConfig, scheduleDraftPersist, updateText, }: {
    appliedRequestId: number | null;
    currentSessionId: string | null;
    currentWorkspaceKey: string;
    hasDraftContent: boolean;
    inputApi: Pick<LexicalChatInputHandle, "setText"> | null;
    request: ComposerRestoreRequest | null | undefined;
    requestFocus: () => void;
    restoreSessionOwnedAttachments: (attachments: readonly AttachmentRef[]) => boolean;
    restoreDraftConfig?: (config: NonNullable<ComposerRestoreRequest["config"]>) => void;
    scheduleDraftPersist: () => void;
    updateText: (text: string) => void;
}): number | null {
    if (!request || request.requestId === appliedRequestId) {
        return appliedRequestId;
    }
    if (request.sessionId !== currentSessionId ||
        request.workspaceKey !== currentWorkspaceKey ||
        hasDraftContent ||
        !inputApi) {
        return appliedRequestId;
    }
    if (!restoreSessionOwnedAttachments(request.attachments)) {
        return appliedRequestId;
    }
    inputApi.setText(request.text);
    updateText(request.text);
    if (request.config)
        restoreDraftConfig?.(request.config);
    scheduleDraftPersist();
    requestFocus();
    return request.requestId;
}
function arePromptHistoryEntriesEqual(left: readonly string[], right: readonly string[]): boolean {
    return left.length === right.length && left.every((entry, index) => entry === right[index]);
}
interface ConversationComposerProps {
    snapshot: ConversationSnapshot | null;
    sessionId?: string | null;
    skillCatalogSessionId?: string | null;
    draftMode?: boolean;
    draftConfig?: Partial<SessionConfigState>;
    composerDraft: V4ComposerDraft;
    updateComposerContent: (content: Pick<V4ComposerDraft, "text" | "editorStateJson" | "mention">) => void;
    replaceComposerDraft: (draft: Omit<V4ComposerDraft, "updatedAt">) => void;
    submissionReady?: boolean;
    createSubmissionFromComposer?: () => ComposerSubmissionConfig | null;
    telemetryDraftConfig?: Partial<SessionConfigState>;
    contextHeader?: ReactNode;
    centered?: boolean;
    blockingRequestId?: string | null;
    disabled?: boolean;
    autoFocusEnabled?: boolean;
    workspacePath: string;
    workspaceIdentity?: string;
    executionWorkspacePath?: string;
    executionWorkspaceIdentity?: string;
    executionSourceFolderPaths?: readonly string[];
    remoteSessionId?: string;
    modelSelectionView?: ModelSelectionView | null;
    modelSelectionState?: ModelSelectionState;
    modelSelectionReload?: () => void;
    attachmentSessionId?: string | null;
    attachmentPut: AttachmentPutFn;
    onRuntimeRestart?: (listener: () => void) => () => void;
    onRuntimeLifecycle?: (listener: (state: "available" | "unavailable") => void) => () => void;
    provider?: LCodeProvider;
    telemetryVisible?: boolean;
    readPlanIdentitySnapshot?: () => PlanIdentitySnapshot;
    onSendText: (text: string, options?: ConversationComposerSendOptions) => Promise<ConversationComposerSendResult | void>;
    onTextChange?: (text: string) => void;
    onDraftStateChange?: (state: { hasContent: boolean; busy: boolean; }) => void;
    onStop: () => void;
    onGenerateCommitSummary?: () => void;
    commitSummaryPending?: boolean;
    onSelectModel: (provider: string, model: string, sourceModel: ModelSelectionSource | null) => void;
    onSelectThought: (thought: string, modelContext: { provider: string; model: string; }) => void;
    onSelectSpeed: (speed: string, modelContext: { provider: string; model: string; }) => void;
    onSwitchMode: (mode: string) => void;
    onOpenRunningBackgroundWorks?: () => void;
    backgroundWorkOpenTarget?: "panel" | "workflow-run";
    runningSubagentCount?: number;
    onRecoverCustomModelSelection?: (value: string, sourceModel: ModelSelectionSource | null) => Promise<void> | void;
    onSendCompressionCommand?: (command: string) => void;
    error?: LCodeUiError | null;
    onDismissError?: () => void;
    onOpenModelSettings?: () => void;
    onOpenCodeViewer?: (source: CodeViewerSource) => void;
    listenAddToChatEvents?: boolean;
    externalTextInsertRequest?: ExternalTextInsertRequest | null;
    onExternalTextInsertApplied?: (requestId: number) => void;
    composerRestoreRequest?: ComposerRestoreRequest | null;
    onComposerRestoreApplied?: (requestId: number) => void;
    suppressGoalCommands?: boolean;
    appSlashCommands?: readonly AppSlashCommand[];
    onDropTargetControllerChange?: (controller: ConversationDropTargetController | null) => void;
    sessionReferenceDropEnabled?: boolean;
    sessionReferenceTargetSessionId?: string | null;
}
function formatAttachmentLineCount(attachment: ChatComposerAttachment, locale: string): string {
    const formatter = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    return formatter.format(typeof attachment.lineCount === "number" ? attachment.lineCount : 0);
}
function ConversationComposerImpl({ snapshot, sessionId = null, skillCatalogSessionId = sessionId, draftMode = false, draftConfig, composerDraft, updateComposerContent, replaceComposerDraft, submissionReady = true, createSubmissionFromComposer, telemetryDraftConfig, contextHeader, centered = false, blockingRequestId = null, disabled = false, autoFocusEnabled = true, workspacePath, workspaceIdentity, executionWorkspacePath, executionWorkspaceIdentity, executionSourceFolderPaths, remoteSessionId, modelSelectionView = null, modelSelectionState = MODEL_SELECTION_LOADING_STATE, modelSelectionReload, attachmentSessionId = null, attachmentPut, onRuntimeRestart, onRuntimeLifecycle, provider, telemetryVisible = true, readPlanIdentitySnapshot, onSendText, onTextChange, onDraftStateChange, onStop, onGenerateCommitSummary, commitSummaryPending = false, onSelectModel, onSelectThought, onSelectSpeed, onSwitchMode, onOpenRunningBackgroundWorks, backgroundWorkOpenTarget = "panel", runningSubagentCount = 0, onRecoverCustomModelSelection, onSendCompressionCommand, error, onDismissError, onOpenModelSettings, onOpenCodeViewer, listenAddToChatEvents = true, externalTextInsertRequest = null, onExternalTextInsertApplied, composerRestoreRequest = null, onComposerRestoreApplied, suppressGoalCommands = false, appSlashCommands, onDropTargetControllerChange, sessionReferenceDropEnabled = false, sessionReferenceTargetSessionId = sessionId, }: ConversationComposerProps) {
    const { intl, locale } = useLCodeIntl();
    const services = useOptionalServices();
    const conversationTelemetry = useScopedConversationTelemetrySupervisor({ workspacePath, ...(workspaceIdentity ? { workspaceIdentity } : {}), ...(remoteSessionId ? { remoteSessionId } : {}), });
    const draftScopeId = sessionId ?? V4_DRAFT_SCOPE_ROOT;
    const workspaceKey = workspaceIdentity?.trim() || workspacePath;
    const draftResetVersion = useLCodeSessionStore((state) => state.getWorkspaceState(workspacePath, workspaceIdentity).draftResetVersion ?? 0);
    const renderedDraftResetRef = useRef(draftResetVersion);
    renderedDraftResetRef.current = draftResetVersion;
    const lastDraftResetRef = useRef({ workspaceKey, version: draftResetVersion });
    const draftWasResetRef = useRef(false);
    draftWasResetRef.current =
        lastDraftResetRef.current.workspaceKey === workspaceKey &&
            lastDraftResetRef.current.version !== draftResetVersion;
    const configPickerScopeKey = `${workspaceKey}\0${draftScopeId}`;
    const [text, setText] = useState("");
    const [pending, setPending] = useState(false);
    const [configPickerState, setConfigPickerState] = useState<{ scopeKey: string; activePicker: V4ComposerConfigPicker | null; }>(() => ({ scopeKey: configPickerScopeKey, activePicker: null, }));
    if (configPickerState.scopeKey !== configPickerScopeKey) {
        setConfigPickerState({ scopeKey: configPickerScopeKey, activePicker: null, });
    }
    const activeConfigPicker = configPickerState.scopeKey === configPickerScopeKey ? configPickerState.activePicker : null;
    const handleConfigPickerOpenChange = useCallback((picker: V4ComposerConfigPicker, open: boolean) => {
        setConfigPickerState((current) => {
            if (current.scopeKey !== configPickerScopeKey) {
                return current;
            }
            return {
                scopeKey: current.scopeKey,
                activePicker: resolveV4ComposerConfigPickerState(current.activePicker, picker, open),
            };
        });
    }, [configPickerScopeKey]);
    const [heldQueueConfirmation, setHeldQueueConfirmation] = useState<{
        queueItemIds: readonly string[];
        telemetrySeed: ConversationPromptTelemetrySeed;
        requestedDelivery?: "startNow" | "queue" | "guide";
    } | null>(null);
    const [sendTooltipOpen, setSendTooltipOpen] = useState(false);
    const textRef = useRef("");
    const contentRevisionRef = useRef(0);
    const pendingRef = useRef(false);
    const [statusBarSlot, setStatusBarSlot] = useState<HTMLDivElement | null>(null);
    const statusBarConfig = useMemo(() => draftMode
        ? null
        : { position: "inside" as const, slotRef: setStatusBarSlot }, [draftMode]);
    const snapshotRef = useRef(snapshot);
    snapshotRef.current = snapshot;
    const activeShareContext = resolveAttachableShareContext(snapshot?.sharedContextImport);
    const pendingShareContext = activeShareContext?.status === "pending" ? activeShareContext : null;
    const inputApiRef = useRef<LexicalChatInputHandle | null>(null);
    const sessionReferenceTimerRef = useRef<number | null>(null);
    const sessionReferencePayloadRef = useRef<SessionReferenceDragPayload | null>(null);
    const sessionReferencePhaseRef = useRef<"candidate" | "armed" | null>(null);
    const sessionReferenceSelectionRef = useRef<EditorState | null>(null);
    const reportedErrorKeysRef = useRef(new Set<string>());
    const primaryModifierPressed = usePrimaryFollowupModifier();
    const appleKeyboardPlatform = isAppleKeyboardPlatform();
    const enterSubmits = true;
    const sendShortcut = resolveChatEnterShortcut({ enterSubmits });
    const updateText = useCallback((next: string) => {
        if (textRef.current === next)
            return;
        textRef.current = next;
        contentRevisionRef.current += 1;
        advanceComposerDraftRevision(workspacePath, workspaceIdentity);
        setText(next);
        onTextChange?.(next);
    }, [onTextChange, workspaceIdentity, workspacePath]);
    const clearSessionReferenceDrag = useCallback(() => {
        if (sessionReferenceTimerRef.current !== null && typeof window !== "undefined") {
            window.clearTimeout(sessionReferenceTimerRef.current);
        }
        sessionReferenceTimerRef.current = null;
        sessionReferencePayloadRef.current = null;
        sessionReferencePhaseRef.current = null;
        sessionReferenceSelectionRef.current = null;
    }, []);
    const [sessionReferenceVersion, setSessionReferenceVersion] = useState(0);
    const setSessionReferencePhase = useCallback((phase: "candidate" | "armed" | null) => {
        if (sessionReferencePhaseRef.current === phase)
            return;
        sessionReferencePhaseRef.current = phase;
        setSessionReferenceVersion((value) => value + 1);
    }, []);
    const resetSessionReferenceDrag = useCallback(() => {
        const hadState = Boolean(sessionReferenceTimerRef.current !== null ||
            sessionReferencePayloadRef.current ||
            sessionReferencePhaseRef.current ||
            sessionReferenceSelectionRef.current);
        clearSessionReferenceDrag();
        if (hadState) {
            setSessionReferenceVersion((value) => value + 1);
        }
    }, [clearSessionReferenceDrag]);
    const canAcceptCurrentSessionReference = useCallback((payload: SessionReferenceDragPayload): boolean => {
        if (!sessionReferenceDropEnabled || disabled || snapshot?.inputRouting.mode === "reject") {
            return false;
        }
        return canAcceptSessionReference(payload, { sessionId: sessionReferenceTargetSessionId, workspacePath, workspaceIdentity, remoteSessionId, });
    }, [
        disabled,
        remoteSessionId,
        sessionReferenceTargetSessionId,
        sessionReferenceDropEnabled,
        snapshot?.inputRouting.mode,
        workspaceIdentity,
        workspacePath,
    ]);
    useEffect(() => {
        const cancel = () => resetSessionReferenceDrag();
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape")
                cancel();
        };
        window.addEventListener("blur", cancel);
        window.addEventListener("dragend", cancel, true);
        window.addEventListener("keydown", handleKeyDown, true);
        return () => {
            window.removeEventListener("blur", cancel);
            window.removeEventListener("dragend", cancel, true);
            window.removeEventListener("keydown", handleKeyDown, true);
        };
    }, [resetSessionReferenceDrag]);
    useEffect(() => {
        resetSessionReferenceDrag();
        return resetSessionReferenceDrag;
    }, [
        disabled,
        remoteSessionId,
        resetSessionReferenceDrag,
        sessionId,
        sessionReferenceDropEnabled,
        sessionReferenceTargetSessionId,
        snapshot?.inputRouting.mode,
        workspaceIdentity,
        workspacePath,
    ]);
    const resolveSessionReferencePayload = useCallback((event: DragEvent<HTMLElement>): SessionReferenceDragPayload | null => {
        if (Array.from(event.dataTransfer.types ?? []).includes(WORKBENCH_SESSION_DRAG_MIME) &&
            resolveWorkbenchDropSide(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY)) {
            return null;
        }
        const payload = resolveSessionReferenceDragOverPayload(event.dataTransfer);
        return payload && canAcceptCurrentSessionReference(payload) ? payload : null;
    }, [canAcceptCurrentSessionReference]);
    const armSessionReference = useCallback((payload: SessionReferenceDragPayload) => {
        if (sessionReferenceTimerRef.current !== null || sessionReferencePhaseRef.current === "armed") {
            return;
        }
        sessionReferenceTimerRef.current =
            typeof window === "undefined"
                ? null
                : window.setTimeout(() => {
                    sessionReferenceTimerRef.current = null;
                    if (sessionReferencePayloadRef.current?.nonce !== payload.nonce)
                        return;
                    sessionReferencePhaseRef.current = "armed";
                    setSessionReferenceVersion((value) => value + 1);
                }, SESSION_REFERENCE_ARM_DELAY_MS);
    }, []);
    const handleSessionReferenceDragOver = useCallback((event: DragEvent<HTMLElement>) => {
        const payload = resolveSessionReferencePayload(event);
        if (!payload) {
            if (Array.from(event.dataTransfer.types ?? []).includes(SESSION_REFERENCE_DRAG_MIME)) {
                resetSessionReferenceDrag();
            }
            return false;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        const previous = sessionReferencePayloadRef.current;
        if (previous?.nonce !== payload.nonce) {
            clearSessionReferenceDrag();
            sessionReferencePayloadRef.current = payload;
            sessionReferenceSelectionRef.current = inputApiRef.current?.getEditorState() ?? null;
            setSessionReferencePhase("candidate");
            armSessionReference(payload);
        }
        else if (sessionReferencePhaseRef.current === null) {
            setSessionReferencePhase("candidate");
            armSessionReference(payload);
        }
        return true;
    }, [
        armSessionReference,
        clearSessionReferenceDrag,
        inputApiRef,
        resetSessionReferenceDrag,
        resolveSessionReferencePayload,
        setSessionReferencePhase,
    ]);
    const handleSessionReferenceDragLeave = useCallback((event: DragEvent<HTMLElement>) => {
        const hasReferenceType = Array.from(event.dataTransfer.types ?? []).includes(SESSION_REFERENCE_DRAG_MIME);
        if (!hasReferenceType && !sessionReferencePayloadRef.current)
            return false;
        const nextTarget = event.relatedTarget;
        if (nextTarget instanceof Node && event.currentTarget.contains(nextTarget))
            return true;
        resetSessionReferenceDrag();
        return true;
    }, [resetSessionReferenceDrag]);
    const commitSessionReference = useCallback((payload: SessionReferenceDragPayload): boolean => {
        if (sessionReferencePayloadRef.current?.nonce !== payload.nonce) {
            resetSessionReferenceDrag();
            return true;
        }
        if (!canAcceptCurrentSessionReference(payload)) {
            resetSessionReferenceDrag();
            return true;
        }
        if (sessionReferencePhaseRef.current !== "armed") {
            resetSessionReferenceDrag();
            return true;
        }
        const api = inputApiRef.current;
        if (!api) {
            resetSessionReferenceDrag();
            return true;
        }
        try {
            const currentMarkdown = api.getMarkdown() ?? textRef.current;
            if (!hasSessionReferenceMention(currentMarkdown, payload.sessionId)) {
                api.insertMention(buildSessionReferenceMention(payload), sessionReferenceSelectionRef.current ?? undefined);
            }
            api.focus();
        }
        catch (error) {
            logger.warn(`[v4-composer] 会话引用插入失败: ${String(error)}`);
        }
        finally {
            resetSessionReferenceDrag();
        }
        return true;
    }, [canAcceptCurrentSessionReference, inputApiRef, resetSessionReferenceDrag]);
    const handleSessionReferenceDrop = useCallback((event: DragEvent<HTMLElement>) => {
        if (Array.from(event.dataTransfer.types ?? []).includes(WORKBENCH_SESSION_DRAG_MIME) &&
            resolveWorkbenchDropSide(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY)) {
            resetSessionReferenceDrag();
            return false;
        }
        const payload = parseSessionReferenceDragPayload(event.dataTransfer);
        if (!payload) {
            if (Array.from(event.dataTransfer.types ?? []).includes(SESSION_REFERENCE_DRAG_MIME)) {
                event.preventDefault();
                resetSessionReferenceDrag();
                return true;
            }
            return false;
        }
        event.preventDefault();
        return commitSessionReference(payload);
    }, [commitSessionReference, resetSessionReferenceDrag]);
    const handleSessionReferencePointerMove = useCallback((payload: SessionReferenceDragPayload, _clientX: number, _clientY: number) => {
        if (!canAcceptCurrentSessionReference(payload)) {
            resetSessionReferenceDrag();
            return;
        }
        if (sessionReferencePayloadRef.current?.nonce !== payload.nonce) {
            clearSessionReferenceDrag();
            sessionReferencePayloadRef.current = payload;
            sessionReferenceSelectionRef.current = inputApiRef.current?.getEditorState() ?? null;
            setSessionReferencePhase("candidate");
            armSessionReference(payload);
        }
    }, [
        armSessionReference,
        canAcceptCurrentSessionReference,
        clearSessionReferenceDrag,
        inputApiRef,
        resetSessionReferenceDrag,
        setSessionReferencePhase,
    ]);
    const handleSessionReferencePointerLeave = useCallback((payload: SessionReferenceDragPayload) => {
        if (sessionReferencePayloadRef.current?.nonce !== payload.nonce)
            return;
        resetSessionReferenceDrag();
    }, [resetSessionReferenceDrag]);
    const handleSessionReferencePointerDrop = useCallback((payload: SessionReferenceDragPayload, _clientX: number, _clientY: number) => commitSessionReference(payload), [commitSessionReference]);
    const attachmentsApi = useComposerAttachments({
        workspacePath,
        workspaceIdentity,
        remoteSessionId,
        scopeId: draftScopeId,
        attachmentSessionId,
        attachmentPut,
        onRuntimeRestart,
        onRuntimeLifecycle,
        disabled,
        listenAddToChatEvents: listenAddToChatEvents && !disabled,
    });
    const { externalFileDragging, workspaceFileDragging } = usePromptEditorDragState({ enableExternalFileDrop: true, enableWorkspaceFileDrop: true, });
    const handleConversationDragOver = useCallback((event: DragEvent<HTMLElement>) => {
        if (handleSessionReferenceDragOver(event))
            return;
        attachmentsApi.handleDragOverComposer(event);
    }, [attachmentsApi.handleDragOverComposer, handleSessionReferenceDragOver]);
    const handleConversationDragLeave = useCallback((event: DragEvent<HTMLElement>) => {
        if (handleSessionReferenceDragLeave(event))
            return;
        attachmentsApi.handleDragLeaveComposer(event);
    }, [attachmentsApi.handleDragLeaveComposer, handleSessionReferenceDragLeave]);
    const handleConversationDrop = useCallback((event: DragEvent<HTMLElement>) => {
        if (handleSessionReferenceDrop(event))
            return;
        const workspaceFilePayload = readWorkspaceFileDragPayload(event.dataTransfer);
        if (workspaceFilePayload) {
            event.preventDefault();
            attachmentsApi.handleDropComposer(event);
            appendWorkspaceFileMentionToComposer({
                inputApiRef,
                currentMarkdown: inputApiRef.current?.getMarkdown() ?? textRef.current,
                payload: workspaceFilePayload,
                workspacePath,
                workspaceIdentity,
                onTextChange: updateText,
            });
            return;
        }
        attachmentsApi.handleDropComposer(event);
    }, [ attachmentsApi.handleDropComposer, handleSessionReferenceDrop, updateText, workspaceIdentity, workspacePath, ]);
    const sessionReferencePhase = sessionReferencePhaseRef.current;
    const sessionReferencePayload = sessionReferencePayloadRef.current;
    const conversationDragKind = sessionReferencePhase
        ? "session-reference"
        : workspaceFileDragging
            ? "workspace"
            : externalFileDragging
                ? "attachment"
                : (attachmentsApi.composerDragKind ??
                    (attachmentsApi.isDraggingOverComposer ? "attachment" : null));
    const dropTargetController = useMemo<ConversationDropTargetController>(() => ({
        active: conversationDragKind !== null &&
            (conversationDragKind !== "session-reference" || sessionReferencePhase === "armed"),
        kind: conversationDragKind,
        phase: conversationDragKind === "session-reference"
            ? (sessionReferencePhase ?? undefined)
            : undefined,
        sessionReferenceTitle: conversationDragKind === "session-reference"
            ? sessionReferencePayload?.display?.title
            : undefined,
        onDragOver: handleConversationDragOver,
        onDragLeave: handleConversationDragLeave,
        onDrop: handleConversationDrop,
        onPointerDragMove: handleSessionReferencePointerMove,
        onPointerDragLeave: handleSessionReferencePointerLeave,
        onPointerDrop: handleSessionReferencePointerDrop,
    }), [
        conversationDragKind,
        handleConversationDragLeave,
        handleConversationDragOver,
        handleConversationDrop,
        handleSessionReferencePointerDrop,
        handleSessionReferencePointerLeave,
        handleSessionReferencePointerMove,
        sessionReferencePayload,
        sessionReferencePhase,
        sessionReferenceVersion,
    ]);
    useEffect(() => {
        onDropTargetControllerChange?.(dropTargetController);
        return () => onDropTargetControllerChange?.(null);
    }, [dropTargetController, onDropTargetControllerChange]);
    const [attachmentPreviewIndex, setAttachmentPreviewIndex] = useState(0);
    const [attachmentPreviewOpen, setAttachmentPreviewOpen] = useState(false);
    const [pdfAttachmentPreview, setPdfAttachmentPreview] = useState<ChatMediaAttachmentPreviewTarget | null>(null);
    const [pdfAttachmentPreviewOpen, setPdfAttachmentPreviewOpen] = useState(false);
    const attachmentPreviewTitle = intl.formatMessage({ id: "chat.attachments.preview.open", });
    const videoAttachmentPreviewTitle = intl.formatMessage({ id: "chat.attachments.preview.openVideo", });
    const hasAttachments = attachmentsApi.hasAttachments;
    const { contexts: webElementContexts, hasContexts: hasWebElementContexts, removeContext: removeWebElementContext, clearContexts: clearWebElementContexts, } = useWebElementContexts({ workspacePath, workspaceIdentity, listenAddToChatEvents: listenAddToChatEvents && !disabled, scopeId: draftScopeId, });
    const { references: pptxElementReferences, hasReferences: hasPptxElementReferences, removeReference: removePptxElementReference, clearReferences: clearPptxElementReferences, } = usePptxElementReferences({
        workspacePath,
        workspaceIdentity,
        remoteSessionId,
        listenAddToChatEvents: listenAddToChatEvents && !disabled,
        scopeId: draftScopeId,
    });
    const openPptxElementReference = useOpenPptxElementReference({ workspacePath, workspaceIdentity, remoteSessionId, onOpenCodeViewer, });
    const { references: conversationSelectionReferences, limitReason: conversationSelectionLimitReason, removeReference: removeConversationSelectionReference, clearReferences: clearConversationSelectionReferences, } = useConversationSelectionReferences({ sessionId, workspaceKey });
    const hasConversationSelectionReferences = conversationSelectionReferences.length > 0;
    const draftScopeRef = useRef(draftScopeId);
    const draftTargetRef = useRef({ workspacePath, workspaceIdentity, scopeId: draftScopeId, });
    const ownerDraftRef = useRef({ draft: composerDraft, workspacePath, workspaceIdentity, scopeId: draftScopeId, });
    const draftPersistTimerRef = useRef<number | null>(null);
    const suppressDraftPersistRef = useRef(false);
    const snapshotDraftOfEditor = useCallback((): { text: string; editorStateJson?: string; } => {
        const currentText = textRef.current;
        let editorStateJson: string | undefined;
        try {
            const editorState = inputApiRef.current?.getEditorState();
            editorStateJson = editorState ? JSON.stringify(editorState.toJSON()) : undefined;
        }
        catch (error) {
            logger.warn(`[v4-composer] 草稿 editorState 序列化失败: ${String(error)}`);
        }
        return currentText.trim()
            ? { text: currentText, ...(editorStateJson ? { editorStateJson } : {}) }
            : { text: "" };
    }, []);
    const persistDraftNow = useCallback((scopeId: string) => {
        if (suppressDraftPersistRef.current)
            return;
        if (scopeId === V4_DRAFT_SCOPE_ROOT &&
            (useLCodeSessionStore.getState().getWorkspaceState(workspacePath, workspaceIdentity)
                .draftResetVersion ?? 0) !== renderedDraftResetRef.current)
            return;
        const content = snapshotDraftOfEditor();
        if (scopeId === draftScopeRef.current) {
            updateComposerContent(content);
            return;
        }
    }, [snapshotDraftOfEditor, updateComposerContent, workspaceIdentity, workspacePath]);
    const scheduleDraftPersist = useCallback(() => {
        if (typeof window === "undefined")
            return;
        if (draftPersistTimerRef.current !== null) {
            window.clearTimeout(draftPersistTimerRef.current);
        }
        draftPersistTimerRef.current = window.setTimeout(() => {
            draftPersistTimerRef.current = null;
            persistDraftNow(draftScopeRef.current);
        }, 350);
    }, [persistDraftNow]);
    const draftFocusVersion = useLCodeSessionStore((state) => state.getWorkspaceState(workspacePath, workspaceIdentity).draftFocusVersion);
    const pendingFocusRef = useRef(false);
    const programmaticFocusRef = useRef(false);
    const sendTriggerRef = useRef<"button" | "shortcut">("shortcut");
    const reversePointerDeliveryRef = useRef(false);
    const appliedComposerRestoreRequestRef = useRef<number | null>(null);
    const appliedExternalTextInsertRequestRef = useRef<number | null>(null);
    const composerSurfaceRef = useRef<HTMLDivElement>(null);
    const focusFrameRef = useRef<number | null>(null);
    const focusOptsRef = useRef<ComposerAutoFocusOptions>({ autoFocusEnabled, disabled, isCoarseTouchDevice: isCoarseTouchDevice(), });
    focusOptsRef.current = { autoFocusEnabled, disabled, isCoarseTouchDevice: isCoarseTouchDevice(), };
    const flushPendingFocus = useCallback(() => {
        if (!pendingFocusRef.current)
            return;
        const decide = () => resolveComposerAutoFocus({
            ...focusOptsRef.current,
            isCoarseTouchDevice: isCoarseTouchDevice(),
            isSurfaceHidden: isEditorSurfaceHidden(composerSurfaceRef.current),
        });
        const decision = decide();
        if (decision === "skip") {
            pendingFocusRef.current = false;
            return;
        }
        if (decision !== "focus-now" || !inputApiRef.current)
            return;
        if (focusFrameRef.current !== null)
            cancelAnimationFrame(focusFrameRef.current);
        const focus = () => {
            focusFrameRef.current = null;
            if (!pendingFocusRef.current)
                return;
            const currentDecision = decide();
            if (currentDecision === "defer")
                return;
            pendingFocusRef.current = false;
            if (currentDecision !== "focus-now")
                return;
            programmaticFocusRef.current = true;
            inputApiRef.current?.focus();
        };
        if (typeof requestAnimationFrame === "function")
            focusFrameRef.current = requestAnimationFrame(focus);
        else
            focus();
    }, []);
    const requestComposerFocus = useCallback(() => {
        if (resolveComposerAutoFocus(focusOptsRef.current) === "skip") {
            pendingFocusRef.current = false;
            return;
        }
        pendingFocusRef.current = true;
        flushPendingFocus();
    }, [flushPendingFocus]);
    useEffect(() => () => {
        pendingFocusRef.current = false;
        if (focusFrameRef.current !== null)
            cancelAnimationFrame(focusFrameRef.current);
        focusFrameRef.current = null;
    }, [draftScopeId, workspaceKey]);
    useEffect(() => {
        const previous = lastDraftResetRef.current;
        lastDraftResetRef.current = { workspaceKey, version: draftResetVersion };
        if (previous.workspaceKey !== workspaceKey ||
            previous.version === draftResetVersion ||
            sessionId)
            return;
        if (draftPersistTimerRef.current !== null)
            window.clearTimeout(draftPersistTimerRef.current);
        draftPersistTimerRef.current = null;
        inputApiRef.current?.clear();
        updateText("");
        attachmentsApi.clearAttachments();
        replaceComposerDraft({ ...ownerDraftRef.current.draft, text: "", editorStateJson: undefined, mention: undefined, });
        requestComposerFocus();
    }, [
        workspaceKey,
        draftResetVersion,
        sessionId,
        updateText,
        attachmentsApi.clearAttachments,
        replaceComposerDraft,
        requestComposerFocus,
    ]);
    const handleCodeCommentRemoved = useCallback((comment: Parameters<typeof removeCodeCommentPreview>[0]) => {
        removeCodeCommentPreview(comment, services?.broadcastService);
    }, [services?.broadcastService]);
    const { contexts: codeCommentContexts, hasContexts: hasCodeCommentContexts, removeContext: removeCodeCommentContext, clearContexts: clearCodeCommentContexts, getContexts: getCodeCommentContexts, } = useCodeCommentContexts({
        listenAddToChatEvents: listenAddToChatEvents && !disabled,
        onContextRemoved: handleCodeCommentRemoved,
        requestFocus: requestComposerFocus,
        scopeKey: `${workspaceKey}\0${draftScopeId}`,
    });
    useEffect(() => {
        if (!composerRestoreRequest)
            return;
        const applyRequest = () => {
            const nextAppliedRequestId = applyComposerRestoreRequestToComposer({
                appliedRequestId: appliedComposerRestoreRequestRef.current,
                currentSessionId: sessionId,
                currentWorkspaceKey: workspaceKey,
                hasDraftContent: textRef.current.length > 0 ||
                    attachmentsApi.attachments.length > 0 ||
                    codeCommentContexts.length > 0 ||
                    webElementContexts.length > 0 ||
                    pptxElementReferences.length > 0 ||
                    conversationSelectionReferences.length > 0,
                inputApi: inputApiRef.current,
                request: composerRestoreRequest,
                requestFocus: requestComposerFocus,
                restoreSessionOwnedAttachments: attachmentsApi.restoreSessionOwnedAttachments,
                restoreDraftConfig: (config) => replaceComposerDraft({
                    ...ownerDraftRef.current.draft,
                    ...config,
                    text: composerRestoreRequest.text,
                    editorStateJson: undefined,
                    mention: undefined,
                }),
                scheduleDraftPersist,
                updateText,
            });
            const appliedNow = nextAppliedRequestId === composerRestoreRequest.requestId &&
                appliedComposerRestoreRequestRef.current !== composerRestoreRequest.requestId;
            appliedComposerRestoreRequestRef.current = nextAppliedRequestId;
            if (appliedNow)
                onComposerRestoreApplied?.(composerRestoreRequest.requestId);
            return nextAppliedRequestId === composerRestoreRequest.requestId;
        };
        if (applyRequest())
            return;
        if (typeof requestAnimationFrame !== "function")
            return;
        const frame = requestAnimationFrame(applyRequest);
        return () => cancelAnimationFrame(frame);
    }, [
        attachmentsApi.attachments.length,
        attachmentsApi.restoreSessionOwnedAttachments,
        codeCommentContexts.length,
        composerRestoreRequest,
        conversationSelectionReferences.length,
        onComposerRestoreApplied,
        replaceComposerDraft,
        requestComposerFocus,
        scheduleDraftPersist,
        sessionId,
        updateText,
        webElementContexts.length,
        pptxElementReferences.length,
        workspaceKey,
    ]);
    useEffect(() => {
        const previousTarget = draftTargetRef.current;
        const targetChanged = previousTarget.scopeId !== draftScopeId ||
            previousTarget.workspacePath !== workspacePath ||
            previousTarget.workspaceIdentity !== workspaceIdentity;
        if (!targetChanged && (suppressDraftPersistRef.current || draftWasResetRef.current))
            return;
        let transferredDraft: ReturnType<typeof snapshotDraftOfEditor> | null = null;
        if (targetChanged && !suppressDraftPersistRef.current) {
            if (draftPersistTimerRef.current !== null) {
                window.clearTimeout(draftPersistTimerRef.current);
                draftPersistTimerRef.current = null;
            }
            const previousDraft = snapshotDraftOfEditor();
            const shouldTransferDraft = previousTarget.scopeId === V4_DRAFT_SCOPE_ROOT &&
                draftScopeId === V4_DRAFT_SCOPE_ROOT &&
                consumeV4ComposerDraftWorkspaceTransferRequest({
                    sourceWorkspacePath: previousTarget.workspacePath,
                    sourceWorkspaceIdentity: previousTarget.workspaceIdentity,
                    targetWorkspacePath: workspacePath,
                    targetWorkspaceIdentity: workspaceIdentity,
                });
            if (shouldTransferDraft) {
                replaceComposerDraft({ ...ownerDraftRef.current.draft, ...previousDraft });
                transferredDraft = previousDraft;
            }
        }
        draftScopeRef.current = draftScopeId;
        draftTargetRef.current = { workspacePath, workspaceIdentity, scopeId: draftScopeId, };
        const draft = transferredDraft ?? composerDraft;
        const restoreDraftInto = (api: LexicalChatInputHandle) => {
            if (!draft) {
                if (textRef.current) {
                    api.clear();
                    updateText("");
                }
                return;
            }
            updateText(restorePersistedComposerDraftIntoInput({
                draft,
                inputApi: api,
                onEditorStateError: (error) => {
                    logger.warn(`[v4-composer] 草稿 editorState 恢复失败，退纯文本: ${String(error)}`);
                },
            }));
        };
        const resetAtRestore = renderedDraftResetRef.current;
        const applyDraft = () => {
            if (draftScopeId === V4_DRAFT_SCOPE_ROOT &&
                (useLCodeSessionStore.getState().getWorkspaceState(workspacePath, workspaceIdentity)
                    .draftResetVersion ?? 0) !== resetAtRestore)
                return;
            const api = inputApiRef.current;
            if (!api)
                return;
            restoreDraftInto(api);
            requestComposerFocus();
        };
        if (typeof requestAnimationFrame === "function") {
            const frame = requestAnimationFrame(applyDraft);
            return () => cancelAnimationFrame(frame);
        }
        applyDraft();
        return undefined;
    }, [
        draftScopeId,
        persistDraftNow,
        requestComposerFocus,
        snapshotDraftOfEditor,
        updateText,
        updateComposerContent,
        workspaceIdentity,
        workspacePath,
        replaceComposerDraft,
    ]);
    useEffect(() => {
        ownerDraftRef.current = { draft: composerDraft, workspacePath, workspaceIdentity, scopeId: draftScopeId, };
    }, [composerDraft, draftScopeId, workspaceIdentity, workspacePath]);
    useEffect(() => {
        if (!externalTextInsertRequest)
            return;
        const applyRequest = () => {
            const nextAppliedRequestId = applyExternalTextInsertRequestToComposer({
                appliedRequestId: appliedExternalTextInsertRequestRef.current,
                inputApi: inputApiRef.current,
                request: externalTextInsertRequest,
                requestFocus: requestComposerFocus,
                scheduleDraftPersist,
                updateText,
            });
            const applied = nextAppliedRequestId === externalTextInsertRequest.requestId;
            appliedExternalTextInsertRequestRef.current = nextAppliedRequestId;
            if (applied) {
                onExternalTextInsertApplied?.(externalTextInsertRequest.requestId);
            }
            return applied;
        };
        if (applyRequest())
            return;
        if (typeof requestAnimationFrame !== "function")
            return;
        const frame = requestAnimationFrame(applyRequest);
        return () => cancelAnimationFrame(frame);
    }, [ externalTextInsertRequest, onExternalTextInsertApplied, requestComposerFocus, scheduleDraftPersist, updateText, ]);
    const lastFocusVersionRef = useRef(draftFocusVersion);
    useEffect(() => {
        if (lastFocusVersionRef.current === draftFocusVersion)
            return;
        lastFocusVersionRef.current = draftFocusVersion;
        requestComposerFocus();
    }, [draftFocusVersion, requestComposerFocus]);
    useEffect(() => {
        flushPendingFocus();
    }, [disabled, flushPendingFocus]);
    useEffect(() => {
        if (typeof window === "undefined")
            return;
        const flush = () => persistDraftNow(draftScopeRef.current);
        window.addEventListener("pagehide", flush);
        window.addEventListener("blur", flush);
        return () => {
            flush();
            window.removeEventListener("pagehide", flush);
            window.removeEventListener("blur", flush);
            if (draftPersistTimerRef.current !== null) {
                window.clearTimeout(draftPersistTimerRef.current);
                draftPersistTimerRef.current = null;
            }
        };
    }, [persistDraftNow]);
    const [promptHistory, setPromptHistory] = useState<readonly string[]>(() => readPromptHistoryEntries(workspacePath));
    useEffect(() => {
        setPromptHistory(readPromptHistoryEntries(workspacePath));
    }, [workspacePath]);
    const mode = snapshot?.inputRouting.mode ?? "startNow";
    const modifiedEnterSubmits = shouldEnableModifiedEnterSubmit({ inputRoutingMode: mode, });
    const canStop = Boolean(snapshot?.control.canStop);
    const modifiedEnterReversesDelivery = modifiedEnterSubmits && canStop;
    const hasText = text.trim().length > 0;
    const hasDraftToSubmit = hasText ||
        hasAttachments ||
        hasCodeCommentContexts ||
        hasWebElementContexts ||
        hasPptxElementReferences ||
        hasConversationSelectionReferences ||
        Boolean(pendingShareContext);
    const hasComposerDraftContent = text.length > 0 ||
        hasAttachments ||
        hasCodeCommentContexts ||
        hasWebElementContexts ||
        hasPptxElementReferences ||
        hasConversationSelectionReferences ||
        Boolean(pendingShareContext);
    useEffect(() => {
        onDraftStateChange?.({ hasContent: hasComposerDraftContent, busy: pending, });
    }, [hasComposerDraftContent, onDraftStateChange, pending]);
    const routingAllowsSend = draftMode || (snapshot !== null && mode !== "reject");
    const attachmentsReady = !attachmentsApi.hasUnreadyAttachments;
    const canSend = !disabled &&
        !pending &&
        hasDraftToSubmit &&
        routingAllowsSend &&
        attachmentsReady &&
        submissionReady;
    const showStopControl = canStop && !hasDraftToSubmit;
    useEffect(() => {
        if (!canSend)
            setSendTooltipOpen(false);
    }, [canSend]);
    const submit = useCallback(async (heldQueueDisposition?: "clearQueueAndSend" | "keepQueueAndSend", expectedHeldQueueItemIds?: readonly string[], existingTelemetrySeed?: ConversationPromptTelemetrySeed, requestedDelivery?: "startNow" | "queue" | "guide") => {
        const trimmed = textRef.current.trim();
        const submittedQueueItemIds = snapshotRef.current?.queue.items.map((item) => item.queueItemId) ?? [];
        const hasPendingAttachments = attachmentsApi.attachments.length > 0;
        const currentCodeCommentContexts = getCodeCommentContexts();
        const hasPendingCodeCommentContexts = currentCodeCommentContexts.length > 0;
        const currentWebElementContexts = webElementContexts;
        const hasPendingWebElementContexts = currentWebElementContexts.length > 0;
        const currentPptxElementReferences = pptxElementReferences;
        const hasPendingPptxElementReferences = currentPptxElementReferences.length > 0;
        const currentConversationSelections = conversationSelectionReferences;
        const hasPendingConversationSelections = currentConversationSelections.length > 0;
        const submittedShareContext = pendingShareContext;
        const submittedDraft = snapshotDraftOfEditor();
        let cleanupRevision = contentRevisionRef.current;
        const submission = createSubmissionFromComposer?.() ?? null;
        const submittedAttachmentIds = attachmentsApi.attachments.map((item) => item.id);
        if ((!trimmed &&
            !hasPendingAttachments &&
            !hasPendingCodeCommentContexts &&
            !hasPendingWebElementContexts &&
            !hasPendingPptxElementReferences &&
            !hasPendingConversationSelections &&
            !submittedShareContext) ||
            pendingRef.current ||
            !submissionReady ||
            (createSubmissionFromComposer !== undefined && submission === null) ||
            attachmentsApi.hasUnreadyAttachments) {
            return;
        }
        const sendAction = startUserAction({
            featureId: "conversation.composer.message",
            action: "send",
            trigger: sendTriggerRef.current === "button" ? "button" : "shortcut",
            workspaceKind: workspaceIdentity?.trim() ? "remote" : "local",
        });
        pendingRef.current = true;
        setPending(true);
        const telemetryConfig = telemetryDraftConfig ?? snapshotRef.current?.config ?? draftConfig;
        let telemetrySeed: ConversationPromptTelemetrySeed;
        if (existingTelemetrySeed) {
            telemetrySeed = existingTelemetrySeed;
            if (telemetrySeed.localTtft)
                getLocalTtftObserver()?.confirmation(telemetrySeed.localTtft, false);
        }
        else {
            const freshSeed: ConversationPromptTelemetrySeed = {
                sendTime: Date.now(),
                localTtft: !workspaceIdentity?.trim()
                    ? getLocalTtftObserver()?.start(workspacePath, (snapshotRef.current !== null &&
                        snapshotRef.current.inputRouting.mode !== "startNow") ||
                        false, trimmed.startsWith("/"))
                    : undefined,
                extraDetail: buildV4ConversationPromptTelemetryExtraDetail({
                    askMode: telemetryConfig?.mode,
                    modelName: telemetryConfig?.model,
                    configProvider: telemetryConfig?.provider,
                    agentProvider: provider,
                    providerBaseURL: resolveProviderBaseURL(telemetryConfig?.provider, modelSelectionView),
                    planIdentitySnapshot: readPlanIdentitySnapshot?.(),
                }),
            };
            const sendTrigger = sendTriggerRef.current;
            sendTriggerRef.current = "shortcut";
            telemetrySeed =
                conversationTelemetry?.recordSendClick({ sessionId: sessionId ?? null, seed: freshSeed, trigger: sendTrigger, }) ?? freshSeed;
        }
        let promptHistoryBeforeSend: readonly string[] | null = null;
        let promptHistoryAfterAppend: readonly string[] | null = null;
        let promptHistoryWasPersisted = false;
        let draftSubmissionClaimed = false;
        let editorClearedOptimistically = false;
        const claimSubmittedDraft = () => {
            if (draftPersistTimerRef.current !== null) {
                window.clearTimeout(draftPersistTimerRef.current);
                draftPersistTimerRef.current = null;
            }
            suppressDraftPersistRef.current = true;
            updateComposerContent({ text: "" });
            draftSubmissionClaimed = true;
        };
        const restoreSubmittedDraft = () => {
            if (!draftSubmissionClaimed)
                return;
            if (contentRevisionRef.current === cleanupRevision) {
                updateComposerContent(submittedDraft);
            }
            suppressDraftPersistRef.current = false;
            draftSubmissionClaimed = false;
            if (editorClearedOptimistically && contentRevisionRef.current === cleanupRevision) {
                if (submittedDraft.editorStateJson) {
                    inputApiRef.current?.setEditorStateJson(submittedDraft.editorStateJson);
                }
                else {
                    inputApiRef.current?.setText(submittedDraft.text);
                }
                updateText(submittedDraft.text);
                editorClearedOptimistically = false;
            }
        };
        const finalizeSubmittedDraft = () => {
            if (!draftSubmissionClaimed)
                return;
            suppressDraftPersistRef.current = false;
            draftSubmissionClaimed = false;
        };
        const rollbackPromptHistory = () => {
            if (!promptHistoryWasPersisted || !promptHistoryBeforeSend || !promptHistoryAfterAppend) {
                return;
            }
            const currentPromptHistory = readPromptHistoryEntries(workspacePath);
            if (arePromptHistoryEntriesEqual(currentPromptHistory, promptHistoryAfterAppend)) {
                persistPromptHistoryEntries(workspacePath, promptHistoryBeforeSend);
                setPromptHistory(promptHistoryBeforeSend);
                return;
            }
            setPromptHistory(currentPromptHistory);
        };
        try {
            const readyAttachmentRefs = await attachmentsApi.prepareForSend();
            if (readyAttachmentRefs === null) {
                if (telemetrySeed.localTtft)
                    getLocalTtftObserver()?.exclude(telemetrySeed.localTtft, "rejected");
                conversationTelemetry?.settleSendResult({
                    seed: telemetrySeed,
                    sessionId: sessionId ?? null,
                    status: "fail",
                    reasonCode: "attachment_not_ready",
                });
                sendAction.fail({ failureStage: "attachment_not_ready" });
                return;
            }
            const promptText = serializeComposerPromptContexts(trimmed, {
                codeComments: currentCodeCommentContexts,
                conversationSelections: currentConversationSelections,
                webElements: currentWebElementContexts,
                pptxElements: currentPptxElementReferences,
            });
            const contextAttachmentCount = countComposerPromptContexts({
                codeComments: currentCodeCommentContexts,
                conversationSelections: currentConversationSelections,
                webElements: currentWebElementContexts,
                pptxElements: currentPptxElementReferences,
            }) + (submittedShareContext ? 1 : 0);
            if (trimmed) {
                promptHistoryBeforeSend = readPromptHistoryEntries(workspacePath);
                promptHistoryAfterAppend = appendPromptHistoryEntry(promptHistoryBeforeSend, trimmed);
                if (!arePromptHistoryEntriesEqual(promptHistoryBeforeSend, promptHistoryAfterAppend)) {
                    persistPromptHistoryEntries(workspacePath, promptHistoryAfterAppend);
                    promptHistoryWasPersisted = true;
                    setPromptHistory(promptHistoryAfterAppend);
                }
            }
            claimSubmittedDraft();
            if (draftMode || requestedDelivery === "startNow") {
                inputApiRef.current?.clear();
                updateText("");
                cleanupRevision = contentRevisionRef.current;
                editorClearedOptimistically = true;
            }
            const sendResult = await onSendText(promptText, {
                submission,
                telemetrySeed,
                ...(requestedDelivery ? { requestedDelivery } : {}),
                ...(heldQueueDisposition ? { heldQueueDisposition } : {}),
                ...(expectedHeldQueueItemIds ? { expectedHeldQueueItemIds } : {}),
                ...(readyAttachmentRefs.length > 0 ? { attachments: readyAttachmentRefs } : {}),
                ...(contextAttachmentCount > 0 ? { contextAttachmentCount } : {}),
                ...(submittedShareContext
                    ? {
                        sharedContextRefs: [
                            {
                                kind: "shared_context_import" as const,
                                context_id: submittedShareContext.contextId,
                            },
                        ],
                    }
                    : {}),
            });
            if (sendResult === "blocked") {
                if (telemetrySeed.localTtft)
                    getLocalTtftObserver()?.exclude(telemetrySeed.localTtft, "rejected");
                rollbackPromptHistory();
                restoreSubmittedDraft();
                conversationTelemetry?.settleSendResult({
                    seed: telemetrySeed,
                    sessionId: sessionId ?? null,
                    status: "fail",
                    reasonCode: "blocked",
                });
                sendAction.reject({ resultSource: "authority_ack", admissionResult: "rejected" });
                return;
            }
            if (sendResult === "confirmationRequired") {
                if (telemetrySeed.localTtft)
                    getLocalTtftObserver()?.confirmation(telemetrySeed.localTtft, true);
                rollbackPromptHistory();
                restoreSubmittedDraft();
                const latestQueueItemIds = snapshotRef.current?.queue.items.map((item) => item.queueItemId) ?? [];
                setHeldQueueConfirmation({
                    telemetrySeed: { ...telemetrySeed, queueConfirmed: true },
                    ...(requestedDelivery ? { requestedDelivery } : {}),
                    queueItemIds: latestQueueItemIds.length > 0 ? latestQueueItemIds : submittedQueueItemIds,
                });
                sendAction.noop();
                return;
            }
            setHeldQueueConfirmation(null);
            await attachmentsApi.adoptSentAttachments(submittedAttachmentIds);
            if (contentRevisionRef.current === cleanupRevision) {
                inputApiRef.current?.clear();
                updateText("");
            }
            attachmentsApi.clearAttachments(submittedAttachmentIds);
            currentCodeCommentContexts.forEach(removeCodeCommentContext);
            currentWebElementContexts.forEach((context) => removeWebElementContext(context.id));
            currentPptxElementReferences.forEach((reference) => removePptxElementReference(reference.id));
            currentConversationSelections.forEach((reference) => removeConversationSelectionReference(reference.id));
            finalizeSubmittedDraft();
            sendAction.complete({ resultSource: "authority_ack", admissionResult: "accepted" });
        }
        catch (error) {
            rollbackPromptHistory();
            restoreSubmittedDraft();
            if (telemetrySeed.localTtft)
                getLocalTtftObserver()?.exclude(telemetrySeed.localTtft, "failed");
            logger.warn(`[v4-composer] 发送失败: ${String(error)}`);
            conversationTelemetry?.settleSendResult({
                seed: telemetrySeed,
                sessionId: sessionId ?? null,
                status: "fail",
                reasonCode: "composer_error",
            });
            sendAction.fail({ failureStage: "composer_send" });
        }
        finally {
            pendingRef.current = false;
            setPending(false);
        }
    }, [
        attachmentsApi,
        conversationSelectionReferences,
        conversationTelemetry,
        draftConfig,
        draftMode,
        createSubmissionFromComposer,
        submissionReady,
        getCodeCommentContexts,
        telemetryDraftConfig,
        modelSelectionView,
        onSendText,
        pendingShareContext,
        provider,
        readPlanIdentitySnapshot,
        removeCodeCommentContext,
        removeConversationSelectionReference,
        removePptxElementReference,
        removeWebElementContext,
        sessionId,
        snapshotDraftOfEditor,
        updateText,
        updateComposerContent,
        webElementContexts,
        pptxElementReferences,
        workspaceIdentity,
        workspacePath,
    ]);
    const handleEditorChange = useCallback((value: string) => {
        conversationTelemetry?.recordComposerTextChange(value);
        updateText(value);
        updateComposerContent({ text: value });
        scheduleDraftPersist();
    }, [conversationTelemetry, scheduleDraftPersist, updateComposerContent, updateText]);
    const handleEditorFocus = useCallback(() => {
        conversationTelemetry?.recordComposerFocus();
        if (programmaticFocusRef.current) {
            programmaticFocusRef.current = false;
            return;
        }
        conversationTelemetry?.recordComposerFocusClick({ sessionId: sessionId ?? null, });
    }, [conversationTelemetry, sessionId]);
    const handleEditorSubmit = useCallback((value: string) => {
        textRef.current = value;
        const reverseDelivery = reversePointerDeliveryRef.current;
        reversePointerDeliveryRef.current = false;
        const followupMode = snapshotRef.current?.config.followupMode;
        void submit(undefined, undefined, undefined, reverseDelivery && followupMode ? resolveOppositeFollowupDelivery(followupMode) : undefined);
        return false;
    }, [submit]);
    const handleModifiedEditorSubmit = useCallback((value: string) => {
        const followupMode = snapshotRef.current?.config.followupMode;
        textRef.current = value;
        void submit(undefined, undefined, undefined, followupMode ? resolveOppositeFollowupDelivery(followupMode) : undefined);
        return false;
    }, [submit]);
    const handleClearQueueSend = useCallback(() => {
        if (!heldQueueConfirmation)
            return;
        void submit("clearQueueAndSend", heldQueueConfirmation.queueItemIds, heldQueueConfirmation.telemetrySeed, heldQueueConfirmation.requestedDelivery);
    }, [heldQueueConfirmation, submit]);
    const handleKeepQueueSend = useCallback(() => {
        if (!heldQueueConfirmation)
            return;
        void submit("keepQueueAndSend", heldQueueConfirmation.queueItemIds, heldQueueConfirmation.telemetrySeed, heldQueueConfirmation.requestedDelivery);
    }, [heldQueueConfirmation, submit]);
    const handleStopClick = useCallback(() => {
        runUserAction({
            input: { featureId: "conversation.composer.message", action: "stop", trigger: "button" },
            operation: onStop,
            completed: { resultSource: "optimistic_projection" },
            failureStage: "stop_generation",
        });
    }, [onStop]);
    const handleSendButtonClick = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
        sendTriggerRef.current = "button";
        reversePointerDeliveryRef.current = shouldReverseFollowupDeliveryForPointer({
            enabled: modifiedEnterReversesDelivery,
            metaKey: event.metaKey,
            ctrlKey: event.ctrlKey,
            isApplePlatform: appleKeyboardPlatform,
        });
    }, [appleKeyboardPlatform, modifiedEnterReversesDelivery]);
    useEffect(() => {
        if (!listenAddToChatEvents || typeof window === "undefined") {
            return;
        }
        const handleWorkspaceFileAddToChat = (event: Event) => {
            if (!isWorkspaceFileAddToChatEvent(event)) {
                return;
            }
            event.preventDefault();
            appendWorkspaceFileMentionToComposer({
                inputApiRef,
                currentMarkdown: inputApiRef.current?.getMarkdown() ?? textRef.current,
                payload: event.detail,
                workspacePath: executionWorkspacePath ?? workspacePath,
                workspaceIdentity: executionWorkspacePath ? executionWorkspaceIdentity : workspaceIdentity,
                onTextChange: updateText,
            });
        };
        window.addEventListener(WORKSPACE_FILE_ADD_TO_CHAT_EVENT, handleWorkspaceFileAddToChat);
        return () => {
            window.removeEventListener(WORKSPACE_FILE_ADD_TO_CHAT_EVENT, handleWorkspaceFileAddToChat);
        };
    }, [
        listenAddToChatEvents,
        updateText,
        workspaceIdentity,
        workspacePath,
        executionWorkspacePath,
        executionWorkspaceIdentity,
    ]);
    const placeholder = intl.formatMessage({
        id: resolveChatPlaceholderKey({ hasHistoryMessages: (snapshot?.rows.totalCount ?? 0) > 0, isTaskProcessing: canStop, compactNewTask: false, }),
    });
    const sendTooltipTitle = intl.formatMessage({ id: mode === "enqueue" ? "chat.queue.enqueue" : "chat.send", });
    const modifierTooltip = resolveFollowupModifierTooltip({
        enabled: modifiedEnterReversesDelivery,
        canSend,
        modifierPressed: primaryModifierPressed,
        followupMode: snapshot?.config.followupMode,
        isApplePlatform: appleKeyboardPlatform,
    });
    const resolvedSendTooltipTitle = modifierTooltip
        ? intl.formatMessage({ id: modifierTooltip.titleId })
        : sendTooltipTitle;
    const resolvedSendTooltipShortcut = modifierTooltip?.shortcut ?? sendShortcut;
    const stopTooltipTitle = intl.formatMessage({ id: "chat.stop" });
    const visibleError = error && !shouldSuppressChatErrorBanner(error) ? error : null;
    useEffect(() => {
        if (!visibleError || !conversationTelemetry || !telemetryVisible)
            return;
        const telemetryKey = [
            visibleError.taskId ?? sessionId ?? "",
            visibleError.code ?? "",
            visibleError.traceId ?? "",
            visibleError.message,
        ].join(":");
        if (reportedErrorKeysRef.current.has(telemetryKey))
            return;
        reportedErrorKeysRef.current.add(telemetryKey);
        conversationTelemetry.reportVisibleChatError({
            errorKey: telemetryKey,
            displayMessage: resolveChatErrorBannerDisplayMessage(visibleError, intl),
            error: visibleError,
        });
    }, [conversationTelemetry, intl, sessionId, telemetryVisible, visibleError]);
    const attachmentAction = useMemo(() => ({
        label: intl.formatMessage({ id: "chat.composer.attachment" }),
        menuItemTestId: TID_CHAT_ATTACHMENT_MENU_ITEM,
        onSelect: () => runUserAction({
            input: { featureId: "conversation.composer.attachment", action: "add", trigger: "button", },
            operation: attachmentsApi.openAttachmentPicker,
            completed: { resultSource: "local_commit" },
            failureStage: "attachment_picker",
        }),
        testId: TID_CHAT_ATTACHMENT_BUTTON,
    }), [intl, attachmentsApi.openAttachmentPicker]);
    const composerAttachments = attachmentsApi.attachments;
    const orderedComposerAttachments = useMemo(() => {
        const media: (typeof composerAttachments)[number][] = [];
        const files: (typeof composerAttachments)[number][] = [];
        for (const attachment of composerAttachments) {
            (isMediaChatComposerAttachment(attachment) ? media : files).push(attachment);
        }
        return [...media, ...files];
    }, [composerAttachments]);
    const composerMediaPreviewItems = useMemo(() => composerAttachments.flatMap((attachment) => attachment.objectUrl && isMediaChatComposerAttachment(attachment)
        ? [
            {
                alt: attachment.filename,
                filename: attachment.filename,
                mediaType: attachment.mimeType,
                src: attachment.objectUrl,
            },
        ]
        : []), [composerAttachments]);
    const topContentNode = useMemo(() => {
        if (composerAttachments.length === 0 &&
            codeCommentContexts.length === 0 &&
            webElementContexts.length === 0 &&
            pptxElementReferences.length === 0 &&
            conversationSelectionReferences.length === 0) {
            return null;
        }
        return (<div className="flex max-w-full flex-col items-start gap-2">
        {composerAttachments.length > 0 ? (<Attachments variant="inline" className="flex max-w-full flex-wrap gap-2" data-composer-file-attachments-row="true">
            {orderedComposerAttachments.map((attachment) => {
                    const isClipboardTextAttachment = attachment.sourceKind === "clipboard-text";
                    const isMediaAttachment = isMediaChatComposerAttachment(attachment);
                    const isVideoAttachment = isVideoChatComposerAttachment(attachment);
                    const isPdfAttachment = isPdfChatComposerAttachment(attachment);
                    const mediaType = attachment.objectUrl
                        ? attachment.mimeType
                        : attachment.mimeType.startsWith("image/")
                            ? "application/octet-stream"
                            : attachment.mimeType;
                    const canPreviewImageAttachment = Boolean(attachment.objectUrl) && isImageChatComposerAttachment(attachment);
                    const canPreviewVideoAttachment = Boolean(attachment.objectUrl) && isVideoAttachment;
                    const canPreviewPdfAttachment = Boolean(attachment.objectUrl) && isPdfAttachment;
                    const fileDisplayDescriptor = resolveFileDisplayDescriptor(attachment.localPath ?? attachment.filename);
                    const uploadStatusLabel = attachment.uploadStatus === "uploading"
                        ? intl.formatMessage({ id: "chat.attachments.upload.uploading" }, { progress: String(attachment.uploadProgress) })
                        : attachment.uploadStatus === "failed"
                            ? intl.formatMessage({ id: "chat.attachments.upload.failed" }, { message: attachment.uploadError ?? "unknown" })
                            : intl.formatMessage({ id: `chat.attachments.upload.${attachment.uploadStatus}`, });
                    const showUploadStatus = !attachment.localZeroCopy &&
                        (attachment.uploadStatus !== "ready" || attachment.showComplete);
                    return (<Attachment key={attachment.id} variant={isMediaAttachment ? "grid" : "inline"} data-composer-attachment-kind={isVideoAttachment
                            ? "video"
                            : isMediaAttachment
                                ? "image"
                                : isPdfAttachment
                                    ? "pdf"
                                    : "file"} data-testid={testId(TID_V4_ATTACHMENT, attachment.id)} data-upload-status={attachment.uploadStatus} className={isMediaAttachment
                            ? "relative size-12 overflow-hidden rounded-lg bg-surface after:pointer-events-none after:absolute after:inset-0 after:rounded-lg after:border after:border-border after:content-['']"
                            : "h-12 w-fit max-w-full min-w-0 gap-2 rounded-lg border border-border bg-surface p-1.5 pr-6 [--attachment-bg:var(--color-surface)] hover:bg-surface-hover"} data={{
                            id: attachment.id,
                            type: "file",
                            filename: attachment.filename,
                            ...(isClipboardTextAttachment
                                ? {
                                    description: intl.formatMessage({ id: "chat.attachments.clipboardText.description", }, { lineCount: formatAttachmentLineCount(attachment, locale), }),
                                    displayName: intl.formatMessage({ id: "chat.attachments.clipboardText", }),
                                    sourceKind: "clipboard-text" as const,
                                }
                                : {}),
                            mediaType,
                            url: attachment.objectUrl ?? "",
                        }} onRemove={() => attachmentsApi.removeAttachment(attachment.id)} onOpen={canPreviewImageAttachment || canPreviewVideoAttachment
                            ? () => {
                                const previewIndex = composerMediaPreviewItems.findIndex((item) => item.src === attachment.objectUrl);
                                if (previewIndex < 0)
                                    return;
                                setAttachmentPreviewIndex(previewIndex);
                                setAttachmentPreviewOpen(true);
                            }
                            : canPreviewPdfAttachment
                                ? () => {
                                    setPdfAttachmentPreview({
                                        filename: attachment.filename,
                                        mediaType: "application/pdf",
                                        url: attachment.objectUrl,
                                    });
                                    setPdfAttachmentPreviewOpen(true);
                                }
                                : undefined} openLabel={canPreviewVideoAttachment
                            ? videoAttachmentPreviewTitle
                            : canPreviewImageAttachment
                                ? attachmentPreviewTitle
                                : canPreviewPdfAttachment
                                    ? intl.formatMessage({ id: "chat.attachments.preview.openPdf" })
                                    : undefined}>
                  <div className={cn("relative shrink-0", isMediaAttachment ? "size-full" : "size-9 rounded-md bg-background")}>
                    <AttachmentPreview className={cn(isMediaAttachment ? "size-full rounded-none" : "size-9 rounded-md")} fallbackIcon={isClipboardTextAttachment ? (<ClipboardPenLineIcon className="size-3.5 text-muted-foreground"/>) : (<FileDisplayIcon src={fileDisplayDescriptor.fileIconSrc} size={16} className="size-4 shrink-0"/>)}/>
                    {showUploadStatus && isMediaAttachment ? (<span data-testid={testId(TID_V4_ATTACHMENT_UPLOAD_PROGRESS, attachment.id)} role={attachment.uploadStatus === "failed" ? "alert" : "status"} aria-label={uploadStatusLabel} className="absolute inset-0 grid place-items-center rounded-lg bg-background/85 text-[7px] font-semibold text-foreground">
                        <svg aria-hidden="true" className="absolute inset-0 size-full -rotate-90 text-brand" viewBox="0 0 24 24">
                          <circle className="stroke-border" cx="12" cy="12" fill="none" pathLength="100" r="9" strokeWidth="2"/>
                          <circle className={attachment.uploadStatus === "failed"
                                ? "stroke-destructive"
                                : "stroke-current"} cx="12" cy="12" fill="none" pathLength="100" r="9" strokeDasharray={`${attachment.uploadProgress} 100`} strokeLinecap="round" strokeWidth="2"/>
                        </svg>
                        <span className="relative">
                          {attachment.uploadStatus === "failed"
                                ? "!"
                                : `${attachment.uploadProgress}%`}
                        </span>
                      </span>) : null}
                  </div>
                  {!isMediaAttachment ? (isClipboardTextAttachment ? (<AttachmentInfo className="max-w-48 text-ui-base text-foreground"/>) : (<div className="min-w-0 max-w-40 flex-1">
                        <span className="block truncate text-ui-base font-medium text-foreground" title={attachment.filename}>
                          {attachment.filename}
                        </span>
                        <span className="block truncate text-ui-sm font-normal text-foreground-subtle">
                          {getComposerAttachmentTypeLabel(attachment.filename, attachment.mimeType)}
                        </span>
                      </div>)) : null}
                  {showUploadStatus && !isMediaAttachment ? (<span data-testid={testId(TID_V4_ATTACHMENT_UPLOAD_PROGRESS, attachment.id)} role={attachment.uploadStatus === "failed" ? "alert" : "status"} title={uploadStatusLabel} className={cn("max-w-28 truncate text-ui-sm font-normal text-foreground-subtle", attachment.uploadStatus === "failed" && "text-destructive")}>
                      {attachment.uploadStatus === "uploading"
                                ? `${attachment.uploadProgress}%`
                                : uploadStatusLabel}
                    </span>) : null}
                  {attachment.uploadStatus === "failed" ? (<button type="button" data-testid={testId(TID_V4_ATTACHMENT_UPLOAD_RETRY, attachment.id)} aria-label={intl.formatMessage({ id: "chat.attachments.upload.retry", })} title={uploadStatusLabel} className="grid size-5 shrink-0 place-items-center rounded-md text-destructive hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-input-border-focused" onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                attachmentsApi.retryAttachment(attachment.id);
                            }}>
                      <RotateCcwIcon className="size-3"/>
                    </button>) : null}
                  <Button type="button" variant="ghost" size="icon-xs" data-composer-attachment-remove={attachment.id} aria-label={intl.formatMessage({ id: "chat.attachments.remove", })} className="absolute right-0.5 top-0.5 z-20 size-3.5 rounded-full bg-primary p-0 text-primary-foreground opacity-0 transition-opacity hover:bg-primary/80 hover:text-primary-foreground group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            attachmentsApi.removeAttachment(attachment.id);
                        }}>
                    <XIcon className="size-2.5"/>
                  </Button>
                </Attachment>);
                })}
          </Attachments>) : null}
        {codeCommentContexts.length > 0 ||
                webElementContexts.length > 0 ||
                pptxElementReferences.length > 0 ||
                conversationSelectionReferences.length > 0 ? (<div className="flex max-w-full flex-wrap items-center gap-2" data-composer-context-attachments-row="true">
            <CodeCommentAttachmentChip comments={codeCommentContexts} onRemove={removeCodeCommentContext} onRemoveAll={clearCodeCommentContexts}/>
            <WebElementContextAttachmentChip contexts={webElementContexts} onRemove={removeWebElementContext} onRemoveAll={clearWebElementContexts}/>
            <PptxElementReferenceChip references={pptxElementReferences} onOpen={onOpenCodeViewer ? openPptxElementReference : undefined} onRemove={removePptxElementReference} onRemoveAll={clearPptxElementReferences}/>
            <ConversationSelectionReferenceChip references={conversationSelectionReferences} onRemove={removeConversationSelectionReference} onRemoveAll={clearConversationSelectionReferences}/>
          </div>) : null}
      </div>);
    }, [
        attachmentPreviewTitle,
        attachmentsApi,
        clearCodeCommentContexts,
        clearConversationSelectionReferences,
        clearWebElementContexts,
        clearPptxElementReferences,
        codeCommentContexts,
        composerAttachments,
        composerMediaPreviewItems,
        orderedComposerAttachments,
        intl,
        locale,
        removeCodeCommentContext,
        removeConversationSelectionReference,
        removeWebElementContext,
        removePptxElementReference,
        conversationSelectionReferences,
        pendingShareContext,
        webElementContexts,
        pptxElementReferences,
        onOpenCodeViewer,
        openPptxElementReference,
    ]);
    const composerUsage = snapshot?.usage ?? null;
    const handleSelectModelTrace = useCallback((nextProvider: string, nextModel: string, sourceModel: ModelSelectionSource | null) => runUserAction({
        input: { featureId: "conversation.composer.config", action: "change_model", trigger: "select", },
        operation: () => onSelectModel(nextProvider, nextModel, sourceModel),
        completed: { resultSource: "optimistic_projection" },
        failureStage: "model_change",
    }), [onSelectModel]);
    const modelControlsNode = useMemo(() => (<V4ComposerModelControls workspacePath={workspacePath} workspaceIdentity={workspaceIdentity} modelSelectionView={modelSelectionView} modelSelectionState={modelSelectionState} modelSelectionReload={modelSelectionReload} sessionId={sessionId ?? null} provider={provider} draftMode={draftMode} draftConfig={draftConfig} usage={composerUsage} sessionSnapshot={snapshot} disabled={disabled} activeConfigPicker={activeConfigPicker} onConfigPickerOpenChange={handleConfigPickerOpenChange} onSelectModel={handleSelectModelTrace} onSelectThought={onSelectThought} onSelectSpeed={onSelectSpeed} onSwitchMode={onSwitchMode} onRecoverCustomModelSelection={onRecoverCustomModelSelection} onSendCompressionCommand={onSendCompressionCommand}/>), [
        workspacePath,
        workspaceIdentity,
        modelSelectionView,
        modelSelectionState,
        modelSelectionReload,
        sessionId,
        provider,
        draftMode,
        draftConfig,
        composerUsage,
        snapshot?.control.phase,
        snapshot?.rows.window,
        snapshot?.sessionId,
        snapshot?.subagents,
        snapshot?.workflowRuns,
        disabled,
        activeConfigPicker,
        handleConfigPickerOpenChange,
        handleSelectModelTrace,
        onSelectThought,
        onSelectSpeed,
        onSwitchMode,
        onRecoverCustomModelSelection,
        onSendCompressionCommand,
    ]);
    const submitControlNode = useMemo(() => (<div className="flex shrink-0 items-center gap-1">
        {showStopControl ? (<ControlHintTooltip title={stopTooltipTitle} shortcut="Esc">
            <Button type="button" variant="secondary" size="icon-md" onClick={handleStopClick} data-testid={TID_V4_STOP} aria-label={stopTooltipTitle}>
              <SquareIcon className="size-4 fill-current"/>
              <span className="sr-only">{stopTooltipTitle}</span>
            </Button>
          </ControlHintTooltip>) : (<ControlHintTooltip title={resolvedSendTooltipTitle} shortcut={resolvedSendTooltipShortcut} open={Boolean(modifierTooltip) || sendTooltipOpen} onOpenChange={setSendTooltipOpen}>
            <Button type="submit" size="icon-md" disabled={!canSend} onClick={handleSendButtonClick} data-testid={TID_V4_COMPOSER_SEND} aria-label={resolvedSendTooltipTitle} className="cursor-pointer gap-1 rounded-lg bg-brand text-ui-base text-foreground-inverse hover:bg-brand/80">
              {pending ? <Spinner className="size-4"/> : <ArrowUpIcon className="size-4"/>}
              <span className="sr-only">{resolvedSendTooltipTitle}</span>
            </Button>
          </ControlHintTooltip>)}
        <ConversationCommitMessageButton onClick={onGenerateCommitSummary} pending={commitSummaryPending} disabled={disabled || showStopControl}/>
      </div>), [
        canSend,
        onGenerateCommitSummary,
        commitSummaryPending,
        activeConfigPicker,
        composerUsage,
        snapshot?.control.phase,
        snapshot?.rows.window,
        snapshot?.sessionId,
        snapshot?.subagents,
        snapshot?.workflowRuns,
        disabled,
        draftConfig,
        draftMode,
        handleStopClick,
        handleSendButtonClick,
        handleConfigPickerOpenChange,
        mode,
        handleSelectModelTrace,
        modelSelectionReload,
        modelSelectionState,
        modelSelectionView,
        onSelectThought,
        onSelectSpeed,
        onRecoverCustomModelSelection,
        onSendCompressionCommand,
        onSwitchMode,
        pending,
        provider,
        modifierTooltip,
        resolvedSendTooltipShortcut,
        resolvedSendTooltipTitle,
        sendTooltipOpen,
        sendShortcut,
        sendTooltipTitle,
        sessionId,
        showStopControl,
        stopTooltipTitle,
        workspaceIdentity,
        workspacePath,
    ]);
    const handleInsertPromptLibraryItem = useCallback((promptText: string) => {
        const api = inputApiRef.current;
        if (!api)
            return;
        const current = api.getText();
        if (current.trim().length > 0) {
            api.appendText(`\n${promptText}`);
        }
        else {
            api.setText(promptText);
        }
        api.focus();
    }, []);
    const leadingActionsNode = useMemo(() => (<>
        <V4ComposerModeSwitch workspacePath={workspacePath} workspaceIdentity={workspaceIdentity} provider={provider} draftConfig={draftConfig} disabled={disabled} activeConfigPicker={activeConfigPicker} onConfigPickerOpenChange={handleConfigPickerOpenChange} onSwitchMode={onSwitchMode}/>
        <PromptLibraryControl disabled={disabled} onInsertPrompt={handleInsertPromptLibraryItem}/>
        
        <V4ComposerCuaEntry workspacePath={workspacePath} workspaceIdentity={workspaceIdentity} remoteSessionId={remoteSessionId} currentSessionBusy={canStop}/>
        <ConversationBackgroundWorkTrigger backgroundWorks={snapshot?.backgroundWorks ?? []} runningSubagentCount={runningSubagentCount} onOpen={onOpenRunningBackgroundWorks} openTarget={backgroundWorkOpenTarget}/>
      </>), [
        activeConfigPicker,
        canStop,
        disabled,
        draftConfig,
        handleConfigPickerOpenChange,
        handleInsertPromptLibraryItem,
        backgroundWorkOpenTarget,
        onOpenRunningBackgroundWorks,
        onSwitchMode,
        provider,
        remoteSessionId,
        runningSubagentCount,
        snapshot?.backgroundWorks,
        workspaceIdentity,
        workspacePath,
    ]);
    const isBlockedByInteraction = blockingRequestId !== null;
    return (<div ref={composerSurfaceRef} data-testid={TID_V4_COMPOSER} data-input-routing={mode} aria-hidden={isBlockedByInteraction ? true : undefined} style={isBlockedByInteraction ? { display: "none" } : undefined} className={cn("chat-composer-region z-20 w-full shrink-0 @container/composer", centered && "max-w-2xl")}>
      
      <input ref={attachmentsApi.attachmentInputRef} type="file" multiple className="hidden" onChange={attachmentsApi.handleAttachmentInputChange}/>
      {visibleError ? (<div className="mb-6 w-full shrink-0">
          <ChatErrorBanner error={visibleError} onDismiss={onDismissError} onOpenModelSettings={onOpenModelSettings}/>
        </div>) : null}
      <div className={cn("chat-composer-input-surface w-full", contextHeader && "rounded-2xl bg-surface shadow-xl/5")}>
        {contextHeader ? (<div className="p-1.5 flex min-w-0 flex-wrap items-center gap-0">{contextHeader}</div>) : null}
        {conversationSelectionLimitReason ? (<div role="alert" className="mb-2 w-full rounded-lg border border-[var(--color-warning)]/30 bg-[var(--color-warning)]/10 px-3 py-2 text-ui-base text-foreground">
            {intl.formatMessage({ id: `chat.selections.limit.${conversationSelectionLimitReason}`, })}
          </div>) : null}
        {snapshot?.executionFailover ? (<ExecutionSwitchStatus state={snapshot.executionFailover} currentSelection={snapshot.config.modelSelection} modelSelectionView={modelSelectionView}/>) : null}
        <ComposerStatusBarSlotContext.Provider value={statusBarSlot}>
          <ChatPromptEditor workspacePath={workspacePath} workspaceIdentity={workspaceIdentity} fileWorkspacePath={executionWorkspacePath} fileWorkspaceIdentity={executionWorkspaceIdentity} fileSourceFolderPaths={executionSourceFolderPaths} taskId={sessionId} skillCatalogSessionId={skillCatalogSessionId} placeholder={placeholder} disabled={disabled || mode === "reject"} submitting={pending} submitDisabled={pending || !routingAllowsSend || !attachmentsReady || !submissionReady} allowSubmitWhenEmpty={hasCodeCommentContexts ||
            hasAttachments ||
            hasWebElementContexts ||
            hasPptxElementReferences ||
            hasConversationSelectionReferences} enterSubmits={enterSubmits} onModifiedSubmit={modifiedEnterSubmits ? handleModifiedEditorSubmit : undefined} submitLabel={sendTooltipTitle} showSlashButton showMentionButton topContent={topContentNode} attachmentAction={attachmentAction} inputTestId={TID_V4_COMPOSER_INPUT} inputApiRef={inputApiRef} promptHistory={promptHistory} excludedSlashCommandNames={suppressGoalCommands ? ["goal"] : undefined} appSlashCommands={appSlashCommands} enableMentionPanel leadingActions={leadingActionsNode} trailingActions={modelControlsNode} submitControl={submitControlNode} className="p-0" onChange={handleEditorChange} onFocus={handleEditorFocus} onSubmit={handleEditorSubmit} onWhiteboardMentionSelected={attachmentsApi.handleWhiteboardMentionSelected} onPaste={attachmentsApi.handlePaste} statusBar={statusBarConfig}/>
        </ComposerStatusBarSlotContext.Provider>
        {attachmentsApi.attachmentError ? (<p className="flex items-start gap-2 p-3 text-ui-base text-warning">
            <InfoIcon className="mt-0.5 size-4 shrink-0"/>
            <span>{attachmentsApi.attachmentError}</span>
          </p>) : null}
      </div>
      <ImagePreviewDialog initialIndex={attachmentPreviewIndex} items={composerMediaPreviewItems} onOpenChange={setAttachmentPreviewOpen} open={attachmentPreviewOpen}/>
      <ChatMediaAttachmentPreviewDialog attachment={pdfAttachmentPreview} open={pdfAttachmentPreviewOpen} onOpenChange={(open) => {
            setPdfAttachmentPreviewOpen(open);
            if (!open)
                setPdfAttachmentPreview(null);
        }}/>
      <Dialog open={heldQueueConfirmation !== null} onOpenChange={(open) => {
            if (!open && !pendingRef.current) {
                if (heldQueueConfirmation?.telemetrySeed.localTtft)
                    getLocalTtftObserver()?.exclude(heldQueueConfirmation.telemetrySeed.localTtft, "cancelled");
                setHeldQueueConfirmation(null);
            }
        }}>
        <DialogContent data-testid={TID_V4_PAUSED_QUEUE_SEND_DIALOG} showCloseButton={false} className="max-w-xl gap-6 p-6 sm:p-8">
          <DialogClose asChild>
            <Button type="button" variant="ghost" size="icon-md" disabled={pending} aria-label={intl.formatMessage({ id: "common.close" })} className="absolute top-4 right-4">
              <XIcon className="size-5"/>
            </Button>
          </DialogClose>
          <DialogHeader className="gap-3 pr-8">
            <DialogTitle className="text-xl font-semibold sm:text-2xl">
              {intl.formatMessage({ id: "chat.queue.sendConfirm.title" })}
            </DialogTitle>
            <DialogDescription className="text-ui-base sm:text-ui-lg">
              {intl.formatMessage({ id: "chat.queue.sendConfirm.description" }, { count: String(heldQueueConfirmation?.queueItemIds.length ?? 0), })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-3 sm:gap-3">
            <Button type="button" variant="destructive" size="lg" data-testid={TID_V4_COMPOSER_CLEAR_QUEUE_SEND} disabled={pending} className="min-w-32 rounded-full" onClick={handleClearQueueSend}>
              {intl.formatMessage({ id: "chat.queue.sendConfirm.clear" })}
            </Button>
            <Button type="button" size="lg" data-testid={TID_V4_COMPOSER_KEEP_QUEUE_SEND} disabled={pending} className="min-w-32 rounded-full" onClick={handleKeepQueueSend}>
              {pending ? <Spinner className="size-4"/> : null}
              {intl.formatMessage({ id: "chat.queue.sendConfirm.keep" })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>);
}
export const ConversationComposer = memo(ConversationComposerImpl);
