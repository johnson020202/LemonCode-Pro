import type { OpenGitReview } from "@/v4/gitTurnReview.js";
import { useCallback, useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import type { GitChangeSourceId, GitRepositorySummary, LCodeProvider, LCodeTaskChangeSummary } from "@lcode/shared";
import type { CodeViewerSource } from "@/lib/codeViewer.js";
import type { AssistantPreviewCardsAutoOpenRequest } from "@/lib/assistantPreviewCards.js";
import type { OpenAutomationsMain } from "@/lib/taskNavigationHistory.js";
import type { MessageFileLinkTarget } from "@/components/ai-elements/message.js";
import type { OpenScopedSubagentSideTabRequest, OpenBackgroundBashSideTabRequest, OpenScopedSubagentDirectorySideTabRequest, OpenSelectionSideChatRequest, OpenScopedPlanDetailSideTabRequest, OpenScopedWorkflowArtifactSideTabRequest, OpenScopedWorkflowRunSideTabRequest, OpenScopedWorkflowActorSessionSideTabRequest, OpenScopedWorkflowRunDirectorySideTabRequest, OpenScopedWorkflowWorkspaceSideTabRequest, SyncSubagentSessionTabsRequest } from "@/lib/workspaceSidePane.js";
import { logger } from "@/logger.js";
import { effectiveFocusedPaneId, MAX_WORKBENCH_PANES, paneWorkspaceKey, usePaneLayoutStore, V4_PRIMARY_PANE_ID, type PaneSplitSide, type PaneWorkspaceScope, type SplitDirection } from "@/v4/paneLayoutStore.js";
import { collectWorkbenchLayout, dividerStyle, SPLIT_VAR_PREFIX } from "@/v4/workbenchLayout.js";
import { WorkbenchLeafPane, type WorkbenchShellBinding } from "@/v4/WorkbenchPane.js";
import { WorkbenchSplitDivider } from "@/v4/WorkbenchSplitDivider.js";
import type { ConversationDropTargetController } from "@/v4/composer/conversationDropTarget.js";
import type { ChatSearchResultHighlightRequest, ChatViewSummaryPanelVariant, ConversationFindMatchState } from "@/v4/legacyChatViewTypes.js";
import { closeWorkbenchGroupPane, selectWorkbenchGroupActiveBinding, selectWorkbenchGroupPaneBinding, useWorkbenchGroupStore, type WorkbenchSessionBinding } from "@/v4/workbenchGroupStore.js";
import type { WorkbenchSessionDragPayload } from "@/v4/workbenchDragDrop.js";
import { canPlaceWorkbenchSessionInSplit, placeWorkbenchSessionInSplit, type WorkbenchSessionTarget } from "@/v4/workbenchSessionPlacement.js";
function dragPayloadSessionTarget(payload: WorkbenchSessionDragPayload): WorkbenchSessionTarget {
    return {
        workspacePath: payload.workspacePath,
        ...(payload.workspaceIdentity?.trim() ? { workspaceIdentity: payload.workspaceIdentity } : {}),
        ...(payload.remoteSessionId ? { remoteSessionId: payload.remoteSessionId } : {}),
        sessionId: payload.sessionId,
    };
}
interface V4WorkspaceChatAreaProps {
    workspacePath: string;
    workspaceIdentity?: string;
    isDesktop?: boolean;
    readOnly?: boolean;
    foregroundEnabled?: boolean;
    remoteSessionId?: string;
    sessionId: string | null;
    activeSelectionSideChatSessionId?: string | null;
    provider?: LCodeProvider;
    onSessionCreated?: (sessionId: string) => void;
    onSessionDeleted?: () => void;
    draftComposerHeader?: ReactNode;
    onPrimaryDraftDropTargetControllerChange?: (controller: ConversationDropTargetController | null) => void;
    gitSummary?: GitRepositorySummary | null;
    gitDirtyFileCount?: number;
    gitWorktreeReviewSourceId?: GitChangeSourceId | null;
    gitWorktreeChangeSummary?: { added: number; removed: number; } | null;
    activeTaskChangeSummary?: LCodeTaskChangeSummary | null;
    summaryPanelVariantOverride?: ChatViewSummaryPanelVariant | null;
    onSummaryPanelVariantOverrideChange?: (variant: ChatViewSummaryPanelVariant | null) => void;
    onRefreshGit?: () => void;
    onOpenGitReview?: OpenGitReview;
    onPaneActiveSessionChange?: (scope: PaneWorkspaceScope, sessionId: string) => void;
    onOpenBrowserUrl?: (url: string) => void;
    onOpenAutomationsMain?: OpenAutomationsMain;
    onOpenCodeViewer?: (source: CodeViewerSource) => void;
    onAutoOpenAssistantPptx?: (request: AssistantPreviewCardsAutoOpenRequest) => void;
    onOpenFileLink?: (target: MessageFileLinkTarget) => void;
    onOpenBackgroundBash?: (request: OpenBackgroundBashSideTabRequest) => void;
    onOpenSubagentSession?: (request: OpenScopedSubagentSideTabRequest) => void;
    onOpenSubagentDirectory?: (request: OpenScopedSubagentDirectorySideTabRequest) => void;
    onSyncSubagentSessionTabs?: (request: SyncSubagentSessionTabsRequest) => void;
    onOpenSelectionSideChat?: (request: OpenSelectionSideChatRequest) => void;
    onOpenPlanDetail?: (request: OpenScopedPlanDetailSideTabRequest) => void;
    onOpenWorkflowRun?: (request: OpenScopedWorkflowRunSideTabRequest) => void;
    onOpenWorkflowArtifact?: (request: OpenScopedWorkflowArtifactSideTabRequest) => void;
    onOpenWorkflowRunDirectory?: (request: OpenScopedWorkflowRunDirectorySideTabRequest) => void;
    onOpenWorkflowActorSession?: (request: OpenScopedWorkflowActorSessionSideTabRequest) => void;
    onOpenWorkflowWorkspace?: (request: OpenScopedWorkflowWorkspaceSideTabRequest) => void;
    conversationFindQuery?: string;
    conversationFindActiveIndex?: number;
    conversationFindNavigationRequestId?: number;
    onConversationFindMatchStateChange?: (state: ConversationFindMatchState) => void;
    searchResultHighlightRequest?: ChatSearchResultHighlightRequest | null;
    onSearchResultHighlightDone?: (requestId: number) => void;
}
export function V4WorkspaceChatArea({ workspacePath, workspaceIdentity, isDesktop = false, readOnly = false, foregroundEnabled = true, remoteSessionId, sessionId, activeSelectionSideChatSessionId = null, provider, onSessionCreated, onSessionDeleted, draftComposerHeader, onPrimaryDraftDropTargetControllerChange, gitSummary, gitDirtyFileCount, gitWorktreeReviewSourceId, gitWorktreeChangeSummary, activeTaskChangeSummary, summaryPanelVariantOverride, onSummaryPanelVariantOverrideChange, onRefreshGit, onOpenGitReview, onPaneActiveSessionChange, onOpenBrowserUrl, onOpenAutomationsMain, onOpenCodeViewer, onAutoOpenAssistantPptx, onOpenFileLink, onOpenSubagentSession, onOpenBackgroundBash, onOpenSubagentDirectory, onSyncSubagentSessionTabs, onOpenSelectionSideChat, onOpenPlanDetail, onOpenWorkflowRun, onOpenWorkflowArtifact, onOpenWorkflowRunDirectory, onOpenWorkflowActorSession, onOpenWorkflowWorkspace, conversationFindQuery = "", conversationFindActiveIndex = -1, conversationFindNavigationRequestId = 0, onConversationFindMatchStateChange, searchResultHighlightRequest, onSearchResultHighlightDone, }: V4WorkspaceChatAreaProps) {
    const shellWorkspaceKey = workspaceIdentity?.trim() || workspacePath;
    const paneRoot = usePaneLayoutStore((state) => state.root);
    const paneBindings = usePaneLayoutStore((state) => state.panes);
    const paneFocusedPaneId = usePaneLayoutStore((state) => effectiveFocusedPaneId(state));
    const splitPaneAction = usePaneLayoutStore((state) => state.splitPane);
    const closePaneAction = usePaneLayoutStore((state) => state.closePane);
    const confirmRestoredPaneSessionAction = usePaneLayoutStore((state) => state.confirmRestoredPaneSession);
    const focusPaneAction = usePaneLayoutStore((state) => state.focusPane);
    const bindPaneSessionAction = usePaneLayoutStore((state) => state.bindPaneSession);
    const setSplitRatioAction = usePaneLayoutStore((state) => state.setSplitRatio);
    const resetPaneLayoutAction = usePaneLayoutStore((state) => state.resetToPrimaryPane);
    const activeGroup = useWorkbenchGroupStore((state) => state.activeGroupId ? (state.groups[state.activeGroupId] ?? null) : null);
    const focusGroupPaneAction = useWorkbenchGroupStore((state) => state.focusPane);
    const closeGroupPaneAction = useWorkbenchGroupStore((state) => state.closePane);
    const confirmRestoredGroupPaneSessionAction = useWorkbenchGroupStore((state) => state.confirmRestoredPaneSession);
    const bindGroupPaneSessionAction = useWorkbenchGroupStore((state) => state.bindPaneSession);
    const setGroupSplitRatioAction = useWorkbenchGroupStore((state) => state.setSplitRatio);
    const splitGroupDraftPaneAction = useWorkbenchGroupStore((state) => state.splitDraftPane);
    const promotePaneLayoutToGroupAction = useWorkbenchGroupStore((state) => state.promotePaneLayoutToGroup);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const root = activeGroup?.root ?? paneRoot;
    const panes = activeGroup?.panes ?? paneBindings;
    const focusedPaneId = activeGroup?.focusedPaneId ?? paneFocusedPaneId;
    const layout = useMemo(() => collectWorkbenchLayout(root), [root]);
    const shellSessionOwnedBySplitPane = useMemo(() => {
        if (activeGroup || !sessionId) {
            return false;
        }
        return Object.values(paneBindings).some((binding) => binding.sessionId === sessionId &&
            paneWorkspaceKey(binding.workspaceScope) === shellWorkspaceKey);
    }, [activeGroup, paneBindings, sessionId, shellWorkspaceKey]);
    const primaryPaneSessionId = shellSessionOwnedBySplitPane ? null : sessionId;
    const containerStyle = useMemo<CSSProperties>(() => {
        const style: Record<string, string> = {};
        for (const divider of layout.dividers) {
            style[`${SPLIT_VAR_PREFIX}${divider.splitId}`] = String(divider.ratio);
        }
        return style as CSSProperties;
    }, [layout]);
    const paneCount = layout.leaves.length;
    const showFocusIndicator = paneCount > 1;
    const canSplit = paneCount < MAX_WORKBENCH_PANES;
    const shellScope = useMemo<PaneWorkspaceScope>(() => ({ workspacePath, ...(workspaceIdentity ? { workspaceIdentity } : {}), ...(remoteSessionId ? { remoteSessionId } : {}), }), [remoteSessionId, workspacePath, workspaceIdentity]);
    const placementShellBinding = useMemo<WorkbenchSessionBinding | null>(() => primaryPaneSessionId ? { workspaceScope: shellScope, sessionId: primaryPaneSessionId } : null, [primaryPaneSessionId, shellScope]);
    const shell = useMemo<WorkbenchShellBinding>(() => ({
        workspacePath,
        ...(workspaceIdentity ? { workspaceIdentity } : {}),
        ...(remoteSessionId ? { remoteSessionId } : {}),
        isDesktop,
        readOnly,
        sessionId: primaryPaneSessionId,
        activeSessionId: sessionId,
        activeSelectionSideChatSessionId,
        provider,
        onSessionCreated,
        onSessionDeleted,
        draftComposerHeader,
        onPrimaryDraftDropTargetControllerChange,
        gitSummary,
        gitDirtyFileCount,
        gitWorktreeReviewSourceId,
        gitWorktreeChangeSummary,
        activeTaskChangeSummary: primaryPaneSessionId ? activeTaskChangeSummary : null,
        summaryPanelVariantOverride,
        onSummaryPanelVariantOverrideChange,
        onRefreshGit,
        onOpenGitReview,
        onOpenBrowserUrl,
        onOpenAutomationsMain,
        onOpenCodeViewer,
        onAutoOpenAssistantPptx,
        onOpenFileLink,
        onOpenSubagentSession,
        onOpenBackgroundBash,
        onOpenSubagentDirectory,
        onSyncSubagentSessionTabs,
        onOpenSelectionSideChat,
        onOpenPlanDetail,
        onOpenWorkflowRun,
        onOpenWorkflowArtifact,
        onOpenWorkflowRunDirectory,
        onOpenWorkflowActorSession,
        onOpenWorkflowWorkspace,
        conversationFindQuery,
        conversationFindActiveIndex,
        conversationFindNavigationRequestId,
        onConversationFindMatchStateChange,
        searchResultHighlightRequest,
        onSearchResultHighlightDone,
    }), [
        workspacePath,
        workspaceIdentity,
        remoteSessionId,
        isDesktop,
        readOnly,
        primaryPaneSessionId,
        activeSelectionSideChatSessionId,
        provider,
        onSessionCreated,
        onSessionDeleted,
        draftComposerHeader,
        onPrimaryDraftDropTargetControllerChange,
        gitSummary,
        gitDirtyFileCount,
        gitWorktreeReviewSourceId,
        gitWorktreeChangeSummary,
        activeTaskChangeSummary,
        summaryPanelVariantOverride,
        onSummaryPanelVariantOverrideChange,
        onRefreshGit,
        onOpenGitReview,
        onOpenBrowserUrl,
        onOpenAutomationsMain,
        onOpenCodeViewer,
        onAutoOpenAssistantPptx,
        onOpenFileLink,
        onOpenSubagentSession,
        onOpenBackgroundBash,
        onOpenSubagentDirectory,
        onSyncSubagentSessionTabs,
        onOpenSelectionSideChat,
        onOpenPlanDetail,
        onOpenWorkflowRun,
        onOpenWorkflowArtifact,
        onOpenWorkflowRunDirectory,
        onOpenWorkflowActorSession,
        onOpenWorkflowWorkspace,
        conversationFindQuery,
        conversationFindActiveIndex,
        conversationFindNavigationRequestId,
        onConversationFindMatchStateChange,
        searchResultHighlightRequest,
        onSearchResultHighlightDone,
    ]);
    const resolvePaneSessionBinding = useMemo(() => (paneId: string): WorkbenchSessionBinding | null => {
        if (activeGroup) {
            return selectWorkbenchGroupPaneBinding(activeGroup, paneId);
        }
        if (paneId === V4_PRIMARY_PANE_ID) {
            return primaryPaneSessionId
                ? { workspaceScope: shellScope, sessionId: primaryPaneSessionId }
                : null;
        }
        const binding = paneBindings[paneId];
        return binding?.sessionId
            ? {
                workspaceScope: binding.workspaceScope,
                sessionId: binding.sessionId,
                ...(binding.readOnly ? { readOnly: true } : {}),
            }
            : null;
    }, [activeGroup, paneBindings, primaryPaneSessionId, shellScope]);
    const syncShellActiveSession = useCallback((binding: WorkbenchSessionBinding | null) => {
        if (!binding || binding.readOnly) {
            return;
        }
        onPaneActiveSessionChange?.(binding.workspaceScope, binding.sessionId);
    }, [onPaneActiveSessionChange]);
    const handleFocusRequest = useMemo(() => (paneId: string) => {
        if (activeGroup) {
            focusGroupPaneAction(activeGroup.id, paneId);
        }
        else {
            focusPaneAction(paneId);
        }
        syncShellActiveSession(resolvePaneSessionBinding(paneId));
    }, [ activeGroup, focusGroupPaneAction, focusPaneAction, resolvePaneSessionBinding, syncShellActiveSession, ]);
    const handleClosePane = useMemo(() => (paneId: string) => {
        if (activeGroup) {
            const nextGroup = closeWorkbenchGroupPane(activeGroup, paneId);
            const nextActiveBinding = activeGroup.focusedPaneId === paneId
                ? nextGroup
                    ? selectWorkbenchGroupActiveBinding(nextGroup)
                    : paneId === V4_PRIMARY_PANE_ID
                        ? null
                        : activeGroup.primaryBinding
                : null;
            closeGroupPaneAction(activeGroup.id, paneId);
            syncShellActiveSession(nextActiveBinding);
        }
        else {
            const nextActiveBinding = focusedPaneId === paneId && primaryPaneSessionId
                ? { workspaceScope: shellScope, sessionId: primaryPaneSessionId }
                : null;
            closePaneAction(paneId);
            syncShellActiveSession(nextActiveBinding);
        }
    }, [
        activeGroup,
        closeGroupPaneAction,
        closePaneAction,
        focusedPaneId,
        primaryPaneSessionId,
        shellScope,
        syncShellActiveSession,
    ]);
    const handleConfirmRestoredSession = useMemo(() => (paneId: string) => {
        if (activeGroup) {
            confirmRestoredGroupPaneSessionAction(activeGroup.id, paneId);
        }
        else {
            confirmRestoredPaneSessionAction(paneId);
        }
    }, [activeGroup, confirmRestoredGroupPaneSessionAction, confirmRestoredPaneSessionAction]);
    const handleCommitSplitRatio = useMemo(() => (splitId: string, ratio: number) => {
        if (activeGroup) {
            setGroupSplitRatioAction(activeGroup.id, splitId, ratio);
        }
        else {
            setSplitRatioAction(splitId, ratio);
        }
    }, [activeGroup, setGroupSplitRatioAction, setSplitRatioAction]);
    const handleBindSession = useMemo(() => (paneId: string, createdSessionId: string) => {
        if (activeGroup) {
            bindGroupPaneSessionAction(activeGroup.id, paneId, createdSessionId);
            return true;
        }
        if (paneId === V4_PRIMARY_PANE_ID) {
            const sourceLayout = usePaneLayoutStore.getState();
            if (Object.keys(sourceLayout.panes).length > 0) {
                const promoted = promotePaneLayoutToGroupAction({ workspaceScope: shellScope, sessionId: createdSessionId }, sourceLayout);
                if (promoted) {
                    resetPaneLayoutAction();
                    logger.info("[v4-workbench] primary draft promoted to session group", { createdSessionId, workspaceKey: paneWorkspaceKey(shellScope), });
                }
            }
            return true;
        }
        bindPaneSessionAction(paneId, createdSessionId);
        if (!sessionId) {
            return false;
        }
        const promoted = promotePaneLayoutToGroupAction({ workspaceScope: shellScope, sessionId }, usePaneLayoutStore.getState());
        if (promoted) {
            resetPaneLayoutAction();
        }
        return promoted;
    }, [
        activeGroup,
        bindGroupPaneSessionAction,
        bindPaneSessionAction,
        promotePaneLayoutToGroupAction,
        resetPaneLayoutAction,
        sessionId,
        shellScope,
    ]);
    const canDropSession = useCallback((payload: WorkbenchSessionDragPayload) => {
        return canPlaceWorkbenchSessionInSplit(placementShellBinding, dragPayloadSessionTarget(payload), { mode: "drag", side: "right" });
    }, [placementShellBinding]);
    const handleDropSession = useCallback((paneId: string, side: PaneSplitSide, payload: WorkbenchSessionDragPayload) => {
        placeWorkbenchSessionInSplit(placementShellBinding, dragPayloadSessionTarget(payload), { anchorPaneId: paneId, mode: "drag", side, });
    }, [placementShellBinding]);
    const handleSplitPane = useCallback((anchorPaneId: string, direction: SplitDirection, scope: PaneWorkspaceScope) => {
        if (activeGroup) {
            splitGroupDraftPaneAction(activeGroup.id, anchorPaneId, direction, scope);
            return;
        }
        splitPaneAction(anchorPaneId, direction, scope);
    }, [activeGroup, splitGroupDraftPaneAction, splitPaneAction]);
    return (<div ref={containerRef} style={containerStyle} className="relative h-full min-h-0 w-full">
      {layout.leaves.map((leaf) => (<WorkbenchLeafPane key={leaf.paneId} paneId={leaf.paneId} rect={leaf.rect} focused={foregroundEnabled && focusedPaneId === leaf.paneId} showFocusIndicator={showFocusIndicator} canSplit={canSplit} shellWorkspaceKey={shellWorkspaceKey} binding={leaf.paneId === V4_PRIMARY_PANE_ID ? null : (panes[leaf.paneId] ?? null)} primaryBinding={leaf.paneId === V4_PRIMARY_PANE_ID ? (activeGroup?.primaryBinding ?? null) : null} shell={shell} onFocusRequest={handleFocusRequest} onSplit={handleSplitPane} onClosePane={handleClosePane} onConfirmRestoredSession={handleConfirmRestoredSession} onBindSession={handleBindSession} onPaneActiveSessionChange={onPaneActiveSessionChange} canDropSession={canDropSession} onDropSession={handleDropSession}/>))}
      {layout.dividers.map((divider) => (<WorkbenchSplitDivider key={divider.splitId} containerRef={containerRef} splitId={divider.splitId} direction={divider.direction} ratio={divider.ratio} regionFraction={divider.regionFraction} style={dividerStyle(divider)} onCommitRatio={handleCommitSplitRatio}/>))}
    </div>);
}
