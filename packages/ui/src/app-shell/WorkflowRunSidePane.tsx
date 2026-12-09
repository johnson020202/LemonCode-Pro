import { memo, useCallback, useEffect, useMemo, useState } from "react";
import type { WorkflowRunArtifactSummary, WorkflowRunPendingQuestion } from "@lcode/shared/lcode-protocol-v4";
import type { WorkflowCausalityGraphData } from "@/components/workflow-graph/types.js";
import { buildWorkflowTimeline } from "@/components/workflow-timeline/timeline-model.js";
import { workflowProjectionDisplay } from "@/components/workflow-timeline/timeline-activity.js";
import { workflowSubagentModelCardLabel } from "@/components/workflow-timeline/subagent-model-label.js";
import { workflowSummaryParts } from "@/components/workflow-timeline/timeline-summary.js";
import { WorkflowRunArtifactsSection } from "@/app-shell/WorkflowRunArtifactsSection.js";
import { WorkflowRunPhaseList } from "@/app-shell/WorkflowRunPhaseList.js";
import { WorkflowRunProvenance } from "@/app-shell/WorkflowRunProvenance.js";
import { WorkflowRunResultSections, WorkflowRunStatusHeader } from "@/app-shell/WorkflowRunSidePaneSections.js";
import { useWorkflowRunPaneSettings, workflowRunTabScope } from "@/app-shell/useWorkflowRunPaneSettings.js";
import { WorkflowRunSettingsPopover } from "@/components/workflow-timeline/WorkflowRunSettingsPopover.js";
import { resolveWorkflowLaunchProvenance } from "@/app-shell/workflowRunLaunchProvenance.js";
import { describeWorkflowRunActionRejection, workflowRunActionRejectionMessageId, type WorkflowRunAction, type WorkflowRunActionRejection } from "@/app-shell/workflowRunActionRejection.js";
import { useWorkflowSubagentModelProviderName } from "@/hooks/useWorkflowSubagentModelProviderName.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import type { OpenScopedWorkflowActorSessionSideTabRequest, OpenScopedWorkflowArtifactSideTabRequest, OpenScopedWorkflowRunSideTabRequest, OpenScopedWorkflowWorkspaceSideTabRequest, WorkflowRunSidePaneTab } from "@/lib/workspaceSidePane.js";
import { logger } from "@/logger.js";
import { isWorkflowRunCancellable, isWorkflowRunResumable, workflowRunResultView, type WorkflowActorInstance } from "@/app-shell/workflowRunPanel.js";
import { useDynamicWorkflowAvailability } from "@/hooks/useDynamicWorkflowAvailability.js";
import { useWorkflowRunArtifacts } from "@/hooks/useWorkflowRunArtifacts.js";
import { createCommandEnvelope } from "@/v4/commandFactory.js";
import { buildWorkflowGraphByToolCallId, resolveWorkflowRunGraph } from "@/v4/workflowRunCardJoin.js";
import type { PaneWorkspaceScope } from "@/v4/paneLayoutStore.js";
import type { SessionLease } from "@/v4/sessionDataLayer.js";
import { useConversationProjection } from "@/v4/useConversationProjection.js";
import { useV4Conversation, V4PaneConversationProvider } from "@/v4/V4ConversationContext.js";
const EMPTY_QUESTIONS: readonly WorkflowRunPendingQuestion[] = [];
const EMPTY_ARTIFACTS: readonly WorkflowRunArtifactSummary[] = [];
const WorkflowRunContent = memo(function WorkflowRunContent({ tab, onOpenWorkflowActorSession, onOpenWorkflowArtifact, onOpenWorkflowRun, onOpenWorkflowWorkspace, }: {
    tab: WorkflowRunSidePaneTab;
    onOpenWorkflowActorSession?: (request: OpenScopedWorkflowActorSessionSideTabRequest) => void;
    onOpenWorkflowArtifact?: (request: OpenScopedWorkflowArtifactSideTabRequest) => void;
    onOpenWorkflowRun?: (request: OpenScopedWorkflowRunSideTabRequest) => void;
    onOpenWorkflowWorkspace?: (request: OpenScopedWorkflowWorkspaceSideTabRequest) => void;
}) {
    const { intl } = useLCodeIntl();
    const { layer, sendCommand } = useV4Conversation();
    const [lease, setLease] = useState<SessionLease | null>(null);
    useEffect(() => {
        const nextLease = layer.acquire(tab.parentSessionId);
        setLease(nextLease);
        return () => nextLease.release();
    }, [layer, tab.parentSessionId]);
    const state = useConversationProjection(lease);
    const snapshot = state.snapshot;
    const { remoteSessionId, workspaceIdentity, workspacePath } = tab;
    const tabScope = useMemo(() => workflowRunTabScope({ remoteSessionId, workspaceIdentity, workspacePath }), [remoteSessionId, workspaceIdentity, workspacePath]);
    const run = useMemo(() => snapshot?.workflowRuns?.runs.find((candidate) => candidate.runId === tab.runId), [snapshot?.workflowRuns, tab.runId]);
    const successor = useMemo(() => {
        const supersededBy = run?.supersededBy;
        if (supersededBy === undefined)
            return undefined;
        const candidate = snapshot?.workflowRuns?.runs.find((item) => item.runId === supersededBy);
        return candidate?.toolCallId === undefined ? undefined : candidate;
    }, [run?.supersededBy, snapshot?.workflowRuns]);
    const handleOpenSuccessor = useCallback(() => {
        if (successor?.toolCallId === undefined)
            return;
        onOpenWorkflowRun?.({
            ...tabScope,
            parentSessionId: tab.parentSessionId,
            toolCallId: successor.toolCallId,
            runId: successor.runId,
            ...(tab.workflowName ? { workflowName: tab.workflowName } : {}),
        });
    }, [onOpenWorkflowRun, successor, tab.parentSessionId, tab.workflowName, tabScope]);
    const graph = useMemo<WorkflowCausalityGraphData | undefined>(() => resolveWorkflowRunGraph(buildWorkflowGraphByToolCallId(snapshot?.rows.window), tab.toolCallId, snapshot?.workflowRuns?.runs), [snapshot?.rows.window, snapshot?.workflowRuns, tab.toolCallId]);
    const provenance = useMemo(() => resolveWorkflowLaunchProvenance(snapshot?.rows.window, tab.toolCallId), [snapshot?.rows.window, tab.toolCallId]);
    const model = useMemo(() => (graph === undefined ? undefined : buildWorkflowTimeline(graph, run, workflowProjectionDisplay({ status: state.status, syncing: state.syncing }))), [graph, run, state.status, state.syncing]);
    const subagentModelProviderName = useWorkflowSubagentModelProviderName(tab.workspacePath, tab.workspaceIdentity);
    const subagentModel = useMemo(() => workflowSubagentModelCardLabel(run?.subagentModel, {
        formatMessage: intl.formatMessage.bind(intl),
        ...(subagentModelProviderName === undefined
            ? {}
            : { providerName: subagentModelProviderName }),
    }), [intl, run?.subagentModel, subagentModelProviderName]);
    const summaryParts = useMemo(() => model === undefined || run === undefined
        ? undefined
        : workflowSummaryParts(intl.formatMessage.bind(intl), model, run, subagentModel === undefined ? {} : { subagentModelName: subagentModel.name }), [intl, model, run, subagentModel]);
    const cancellable = isWorkflowRunCancellable(run);
    const [rejection, setRejection] = useState<WorkflowRunActionRejection | undefined>(undefined);
    const runStatus = run?.status;
    useEffect(() => {
        setRejection(undefined);
    }, [runStatus]);
    const recordAck = useCallback((action: WorkflowRunAction, ack: Parameters<typeof describeWorkflowRunActionRejection>[1]) => {
        const next = describeWorkflowRunActionRejection(action, ack);
        setRejection(next);
        if (next !== undefined) {
            logger.warn(`[workflow-run] ${action} 被拒绝`, { reasonCode: ack.reasonCode, runId: tab.runId, status: ack.status, });
        }
    }, [tab.runId]);
    const rejectionView = useMemo(() => {
        if (rejection === undefined)
            return undefined;
        return {
            text: intl.formatMessage({ id: workflowRunActionRejectionMessageId(rejection) }, { code: rejection.code }),
            ...(rejection.message === undefined ? {} : { detail: rejection.message }),
        };
    }, [intl, rejection]);
    const handleCancel = useCallback(() => {
        void sendCommand(createCommandEnvelope({ type: "cancelBackgroundWork", payload: { workId: tab.runId }, sessionId: tab.parentSessionId, })).then((ack) => recordAck("cancel", ack));
    }, [recordAck, sendCommand, tab.parentSessionId, tab.runId]);
    const { enabled: dynamicWorkflowEnabled } = useDynamicWorkflowAvailability();
    const resumable = isWorkflowRunResumable(run) && dynamicWorkflowEnabled;
    const settings = useWorkflowRunPaneSettings({
        enabled: dynamicWorkflowEnabled,
        run,
        runs: snapshot?.workflowRuns?.runs,
        sendCommand,
        sessionConfig: snapshot?.sessionId === tab.parentSessionId ? snapshot?.config : undefined,
        tab,
        ...(onOpenWorkflowRun === undefined ? {} : { onOpenWorkflowRun }),
    });
    const handleResume = useCallback(() => {
        void sendCommand(createCommandEnvelope({
            type: "resumeWorkflowRun",
            payload: { workId: tab.runId, ...(tab.workflowName?.trim() ? { name: tab.workflowName.trim() } : {}), },
            sessionId: tab.parentSessionId,
        })).then((ack) => {
            recordAck("resume", ack);
        });
    }, [recordAck, sendCommand, tab.parentSessionId, tab.runId, tab.workflowName]);
    const handleOpenActor = useCallback((instance: WorkflowActorInstance) => {
        onOpenWorkflowActorSession?.({
            ...tabScope,
            parentSessionId: tab.parentSessionId,
            runId: tab.runId,
            ...(instance.sessionId ? { actorSessionId: instance.sessionId } : {}),
            siteId: instance.siteId,
            ordinal: instance.ordinal,
            ...(instance.name ? { actorName: instance.name } : {}),
            ...(instance.focusPhaseName ? { focusPhaseName: instance.focusPhaseName } : {}),
        });
    }, [onOpenWorkflowActorSession, tab.parentSessionId, tab.runId, tabScope]);
    const handleOpenWorkspace = useCallback((phaseId: string) => {
        onOpenWorkflowWorkspace?.({
            ...tabScope,
            parentSessionId: tab.parentSessionId,
            toolCallId: tab.toolCallId,
            runId: tab.runId,
            ...(tab.workflowName ? { workflowName: tab.workflowName } : {}),
            phaseId,
        });
    }, [ onOpenWorkflowWorkspace, tab.parentSessionId, tab.runId, tab.toolCallId, tab.workflowName, tabScope, ]);
    const landing = useMemo(() => tab.focusPhaseId === undefined
        ? undefined
        : { key: `${tab.focusPhaseId}@${tab.openedAt ?? 0}`, phaseId: tab.focusPhaseId }, [tab.focusPhaseId, tab.openedAt]);
    const { artifacts } = useWorkflowRunArtifacts({ sessionId: tab.parentSessionId, runId: tab.runId, ...(run === undefined ? {} : { live: run.artifacts ?? EMPTY_ARTIFACTS }), });
    const handleOpenArtifact = useCallback((artifactId: string) => {
        const artifact = artifacts.find((candidate) => candidate.id === artifactId);
        onOpenWorkflowArtifact?.({
            ...tabScope,
            parentSessionId: tab.parentSessionId,
            runId: tab.runId,
            artifactId,
            ...(artifact?.title === undefined ? {} : { title: artifact.title }),
            ...(artifact?.contentType === undefined ? {} : { contentType: artifact.contentType }),
            ...(artifact?.sourcePath === undefined ? {} : { sourcePath: artifact.sourcePath }),
        });
    }, [artifacts, onOpenWorkflowArtifact, tab.parentSessionId, tab.runId, tabScope]);
    const result = workflowRunResultView(run);
    const pendingQuestions = run?.pendingQuestions ?? EMPTY_QUESTIONS;
    const runTitle = tab.workflowName?.trim() || intl.formatMessage({ id: "sidePane.workflowRun" });
    return (<div className="flex h-full min-h-0 flex-col bg-background" data-workflow-run-id={tab.runId} data-workflow-run-status={run?.status ?? "absent"}>
      <WorkflowRunStatusHeader cancellable={cancellable} configureOpen={settings.popover.open} onCancel={handleCancel} {...(settings.configurable ? { onConfigureFrom: settings.popover.toggleFrom } : {})} {...(onOpenWorkflowRun === undefined || successor === undefined
        ? {}
        : { onOpenSuccessor: handleOpenSuccessor })} onResume={handleResume} {...(rejectionView === undefined ? {} : { rejection: rejectionView })} resumable={resumable} run={run} {...(subagentModel === undefined ? {} : { subagentModel })} summaryParts={summaryParts} title={runTitle} usage={run?.usage}/>
      {run === undefined || !settings.configurable ? null : (<WorkflowRunSettingsPopover anchorRef={settings.popover.anchorRef} host={settings.host} onAccepted={settings.onAccepted} onOpenChange={settings.popover.setOpen} open={settings.popover.open} run={run}/>)}
      {provenance === undefined ? null : (<WorkflowRunProvenance meta={provenance.meta} {...(subagentModelProviderName === undefined
            ? {}
            : { providerName: subagentModelProviderName })} {...(provenance.startedAt === undefined ? {} : { startedAt: provenance.startedAt })}/>)}
      <WorkflowRunResultSections result={result}/>
      
      {graph !== undefined && model !== undefined ? (<WorkflowRunPhaseList graph={graph} model={model} pendingQuestions={pendingQuestions} run={run} {...(onOpenWorkflowActorSession === undefined ? {} : { onOpenActor: handleOpenActor })} {...(onOpenWorkflowWorkspace === undefined
            ? {}
            : { onOpenWorkspace: handleOpenWorkspace })} {...(landing === undefined ? {} : { landing })}/>) : (<p className="flex-1 px-4 py-3 text-ui-xs text-foreground-subtle" data-testid="workflow-run-graph-unavailable">
          {intl.formatMessage({ id: "chat.toolCall.workflow.run.graph.unavailable" })}
        </p>)}
      
      {artifacts.length === 0 ? null : (<WorkflowRunArtifactsSection artifacts={artifacts} runId={tab.runId} sessionId={tab.parentSessionId} {...(onOpenWorkflowArtifact === undefined ? {} : { onOpenArtifact: handleOpenArtifact })}/>)}
    </div>);
});
export const WorkflowRunSidePane = memo(function WorkflowRunSidePane({ tab, onOpenWorkflowActorSession, onOpenWorkflowArtifact, onOpenWorkflowRun, onOpenWorkflowWorkspace, }: {
    tab: WorkflowRunSidePaneTab;
    onOpenWorkflowActorSession?: (request: OpenScopedWorkflowActorSessionSideTabRequest) => void;
    onOpenWorkflowArtifact?: (request: OpenScopedWorkflowArtifactSideTabRequest) => void;
    onOpenWorkflowRun?: (request: OpenScopedWorkflowRunSideTabRequest) => void;
    onOpenWorkflowWorkspace?: (request: OpenScopedWorkflowWorkspaceSideTabRequest) => void;
}) {
    const scope = useMemo<PaneWorkspaceScope>(() => ({
        workspacePath: tab.workspacePath,
        ...(tab.workspaceIdentity ? { workspaceIdentity: tab.workspaceIdentity } : {}),
        ...(tab.remoteSessionId ? { remoteSessionId: tab.remoteSessionId } : {}),
    }), [tab.remoteSessionId, tab.workspaceIdentity, tab.workspacePath]);
    return (<V4PaneConversationProvider scope={scope}>
      <WorkflowRunContent tab={tab} {...(onOpenWorkflowActorSession === undefined ? {} : { onOpenWorkflowActorSession })} {...(onOpenWorkflowWorkspace === undefined ? {} : { onOpenWorkflowWorkspace })} {...(onOpenWorkflowArtifact === undefined ? {} : { onOpenWorkflowArtifact })} {...(onOpenWorkflowRun === undefined ? {} : { onOpenWorkflowRun })}/>
    </V4PaneConversationProvider>);
});
