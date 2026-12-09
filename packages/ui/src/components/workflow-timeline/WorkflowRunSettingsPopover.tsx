import { useCallback, useMemo, useRef, useState, type RefObject } from "react";
import type { ModelSelection } from "@lcode/shared/model-selection";
import { completeNewModelSelection } from "@lcode/provider";
import { LCODE_AGENT_PROVIDER } from "@lcode/shared";
import type { CommandAck, WorkflowRunState } from "@lcode/shared/lcode-protocol-v4";
import { Button } from "@/components/ui/button.js";
import { Popover, PopoverAnchor, PopoverContent, PopoverTitle } from "@/components/ui/popover.js";
import { Spinner } from "@/components/ui/spinner.js";
import { useModelSelectionView } from "@/hooks/useModelSelectionView.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { buildRegistryModelSelectGroups } from "@/lib/modelSelectionGroups.js";
import { resolveModelThoughtOption } from "@/lib/modelThoughtOption.js";
import { thoughtLevelLabelId } from "@/chat-input-toolbar/thoughtLevelLabels.js";
import { encodeCustomModelValue } from "@/lib/lcodeCustomModelValue.js";
import { parseModelPickerValue } from "@/lib/lcodeSessionProjection.js";
import { logger } from "@/logger.js";
import { formatProviderModelLabel } from "@/v4/composer/modelTriggerDisplay.js";
import { describeWorkflowSubagentModel } from "./subagent-model-label.js";
import { WorkflowRunSettingsBoundField, WorkflowRunSettingsModelField } from "./WorkflowRunSettingsFields.js";
import { describeWorkflowRunSettingsRejection, initialWorkflowRunSettingsDraft, workflowRunSettingsCeiling, workflowRunSettingsChange, workflowRunSettingsConsequenceId, workflowRunSettingsModelCanonical, workflowRunSettingsRejectionDetail, workflowRunSettingsRejectionMessageId, type WorkflowRunSettingsChange, type WorkflowRunSettingsDraft, type WorkflowRunSettingsRejection } from "./workflowRunSettings.js";
const SESSION_MODEL_VALUE = "workflow-settings:session-model";
export interface WorkflowRunSettingsHost {
    workspacePath: string;
    workspaceIdentity?: string;
    remoteSessionId?: string;
    sessionModel?: ModelSelection;
    apply: (change: WorkflowRunSettingsChange) => Promise<CommandAck>;
}
export interface WorkflowRunSettingsAccepted { runId: string; toolCallId: string; }
export function useWorkflowRunSettingsPopoverState() {
    const anchorRef = useRef<HTMLElement | null>(null);
    const [open, setOpen] = useState(false);
    const toggleFrom = useCallback((element: HTMLElement) => {
        if (open && anchorRef.current === element) {
            setOpen(false);
            return;
        }
        anchorRef.current = element;
        setOpen(true);
    }, [open]);
    return { anchorRef, open, setOpen, toggleFrom };
}
export function WorkflowRunSettingsPopover({ anchorRef, host, onAccepted, onOpenChange, open, run, }: {
    anchorRef: RefObject<HTMLElement | null>;
    host: WorkflowRunSettingsHost;
    onAccepted?: (accepted: WorkflowRunSettingsAccepted) => void;
    onOpenChange: (open: boolean) => void;
    open: boolean;
    run: WorkflowRunState;
}) {
    return (<Popover open={open} onOpenChange={onOpenChange}>
      <PopoverAnchor virtualRef={anchorRef as RefObject<HTMLElement>}/>
      <PopoverContent align="end" className="gap-2.5" data-testid="workflow-run-settings-popover" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ")
                event.stopPropagation();
        }} onInteractOutside={(event) => {
            const target = event.target;
            if (target instanceof Node && anchorRef.current?.contains(target))
                event.preventDefault();
        }}>
        <WorkflowRunSettingsForm host={host} onClose={() => onOpenChange(false)} run={run} {...(onAccepted === undefined ? {} : { onAccepted })}/>
      </PopoverContent>
    </Popover>);
}
function WorkflowRunSettingsForm({ host, onAccepted, onClose, run, }: { host: WorkflowRunSettingsHost; onAccepted?: (accepted: WorkflowRunSettingsAccepted) => void; onClose: () => void; run: WorkflowRunState; }) {
    const { intl } = useLCodeIntl();
    const format = useCallback((id: string, values?: Record<string, string | number>) => intl.formatMessage({ id }, values), [intl]);
    const modelRead = useModelSelectionView(host.workspacePath, host.remoteSessionId, host.workspaceIdentity);
    const view = modelRead.state.status === "ready" ? modelRead.state.view : null;
    const groups = useMemo(() => view === null
        ? []
        : buildRegistryModelSelectGroups(LCODE_AGENT_PROVIDER, view, {
            apiKeyLabel: format("settings.modelProvider.apiKey"),
            apiKeyBadgeLabel: format("settings.modelProvider.connectionMode.apiKeyBadge"),
            codingPlanLabel: format("settings.modelProvider.connectionMode.codingPlan"),
            codingPlanBadgeLabel: format("settings.modelProvider.connectionMode.codingPlanBadge"),
            startPlanLabel: format("settings.modelProvider.connectionMode.startPlan"),
            startPlanBadgeLabel: format("settings.modelProvider.connectionMode.startPlanBadge"),
            teamPlanBadgeLabel: format("settings.modelProvider.connectionMode.teamPlanBadge"),
            teamPlanFallbackLabel: format("settings.modelProvider.connectionMode.teamPlan"),
        }), [format, view]);
    const providerName = useCallback((providerId: string) => view?.providers.find((provider) => provider.providerId === providerId)?.providerName ??
        undefined, [view]);
    const [initial] = useState(() => initialWorkflowRunSettingsDraft(run));
    const [draft, setDraft] = useState<WorkflowRunSettingsDraft>(initial);
    const [pending, setPending] = useState(false);
    const [rejection, setRejection] = useState<WorkflowRunSettingsRejection | undefined>(undefined);
    const ceiling = workflowRunSettingsCeiling(run);
    const change = workflowRunSettingsChange(initial, draft, ceiling);
    const updateDraft = (next: WorkflowRunSettingsDraft) => {
        setDraft(next);
        setRejection(undefined);
    };
    const inheritedSelection = run.sessionSelection ?? (run.subagentModel === undefined ? run.subagentSelection : undefined);
    const sessionModelName = inheritedSelection === undefined
        ? format("chat.toolCall.workflow.run.settings.model.unrecorded")
        : formatProviderModelLabel(inheritedSelection.providerId, providerName(inheritedSelection.providerId), inheritedSelection.modelId);
    const sessionBadge = format("chat.toolCall.workflow.run.settings.model.session");
    const inheritedLevel = inheritedSelection?.options?.reasoningLevel;
    const inheritedSpeed = inheritedSelection?.options?.speed;
    const inheritedLevelId = inheritedLevel ? thoughtLevelLabelId(inheritedLevel) : undefined;
    const inheritedLabel = draft.model.kind === "session" && inheritedSelection !== undefined
        ? [
            sessionBadge,
            ...(inheritedLevel ? [inheritedLevelId ? format(inheritedLevelId) : inheritedLevel] : []),
            ...(inheritedSpeed
                ? [
                    inheritedSpeed === "fast"
                        ? format("chat.toolbar.speed.fast")
                        : inheritedSpeed === "standard"
                            ? format("chat.toolbar.speed.standard")
                            : inheritedSpeed,
                ]
                : []),
        ].join(" \u00B7 ")
        : undefined;
    const sessionModelItem = useMemo(() => ({ key: "workflow-settings:session-model", value: SESSION_MODEL_VALUE, name: sessionModelName, badgeLabel: sessionBadge, }), [sessionModelName, sessionBadge]);
    const draftModel = draft.model;
    const modelValue = draftModel.kind === "session"
        ? SESSION_MODEL_VALUE
        : encodeCustomModelValue(draftModel.selection.providerId, draftModel.selection.modelId);
    const listed = groups.some((group) => group.items.some((item) => item.value === modelValue));
    const unavailable = draftModel.kind === "model" && view !== null && groups.length > 0 && !listed;
    const canonical = workflowRunSettingsModelCanonical(draftModel);
    const triggerLabel = draftModel.kind === "session" || canonical === undefined
        ? sessionModelName
        : describeWorkflowSubagentModel(canonical, { formatMessage: intl.formatMessage.bind(intl), providerName, }).name;
    const effectiveSelection = draftModel.kind === "session" ? inheritedSelection : draftModel.selection;
    const thoughtOption = effectiveSelection !== undefined && view !== null && !unavailable
        ? resolveModelThoughtOption({
            modelSelectionView: view,
            providerId: effectiveSelection.providerId,
            modelId: effectiveSelection.modelId,
            ...(effectiveSelection.options?.reasoningLevel === undefined
                ? {}
                : { currentValue: effectiveSelection.options.reasoningLevel }),
        })
        : null;
    const speeds = effectiveSelection === undefined || view === null
        ? []
        : (view.providers
            .find((provider) => provider.providerId === effectiveSelection.providerId)
            ?.models.find((model) => model.modelId === effectiveSelection.modelId)?.config.optionSpecs
            .speed?.values ?? []);
    const changeOption = (key: "reasoningLevel" | "speed", value: string) => {
        if (effectiveSelection === undefined)
            return;
        const selection = { ...effectiveSelection, options: { ...effectiveSelection.options, [key]: value }, };
        updateDraft({ ...draft, model: { kind: "model", selection } });
    };
    const handleModelChange = (value: string) => {
        if (value === SESSION_MODEL_VALUE) {
            updateDraft({ ...draft, model: { kind: "session" } });
            return;
        }
        const picked = parseModelPickerValue(value);
        const same = draftModel.kind === "model" &&
            draftModel.selection.providerId === picked.providerId &&
            draftModel.selection.modelId === picked.modelId;
        const selection = same
            ? draftModel.selection
            : view === null
                ? undefined
                : completeNewModelSelection(view, picked, { speed: "highest" });
        if (selection === undefined)
            return;
        updateDraft({ ...draft, model: { kind: "model", selection }, });
    };
    const handleApply = () => {
        if (change === undefined)
            return;
        setPending(true);
        setRejection(undefined);
        host.apply(change).then((ack) => {
            const next = describeWorkflowRunSettingsRejection(ack);
            if (next !== undefined) {
                logger.warn("[workflow-run] \u8C03\u6574\u8BBE\u7F6E\u88AB\u62D2\u7EDD", { reasonCode: ack.reasonCode, runId: run.runId, status: ack.status, });
                setRejection(next);
                setPending(false);
                return;
            }
            const result = ack.result;
            if (result?.type === "amendWorkflowRunSettings") {
                onAccepted?.({ runId: result.runId, toolCallId: result.toolCallId });
            }
            onClose();
        }, (error: unknown) => {
            logger.warn("[workflow-run] \u8C03\u6574\u8BBE\u7F6E\u547D\u4EE4\u5931\u8D25", { runId: run.runId, error: String(error) });
            setRejection({ reason: "generic", code: error instanceof Error ? error.message : String(error), });
            setPending(false);
        });
    };
    const rejectionDetail = rejection === undefined ? undefined : workflowRunSettingsRejectionDetail(rejection);
    return (<>
      <PopoverTitle>{format("chat.toolCall.workflow.run.settings.title")}</PopoverTitle>
      <WorkflowRunSettingsModelField disabled={pending || view === null} groups={groups} inheritedLabel={inheritedLabel} leadingItem={sessionModelItem} noCatalog={view !== null && groups.length === 0} onLevelChange={(level) => changeOption("reasoningLevel", level)} onSpeedChange={(speed) => changeOption("speed", speed)} onValueChange={handleModelChange} thoughtOption={thoughtOption} speeds={speeds} speed={effectiveSelection?.options?.speed ?? ""} triggerLabel={triggerLabel} value={modelValue} {...(draftModel.kind === "session"
        ? { badge: { text: sessionBadge, tone: "subtle" as const } }
        : unavailable
            ? {
                badge: { text: format("chat.toolCall.workflow.run.settings.model.unavailable"), tone: "warning" as const, },
            }
            : {})}/>
      <WorkflowRunSettingsBoundField bound={draft.bound} ceiling={ceiling} disabled={pending} onChange={(bound) => updateDraft({ ...draft, bound })}/>
      <p className="text-ui-sm text-foreground-subtle" data-testid="workflow-run-settings-consequence">
        {format(workflowRunSettingsConsequenceId(run.status))}
      </p>
      {rejection === undefined ? null : (<div className="text-ui-xs text-warning" data-testid="workflow-run-settings-rejection" role="status">
          <span>
            {format(workflowRunSettingsRejectionMessageId(rejection), { code: rejection.code, message: rejection.message ?? rejection.code, })}
          </span>
          {rejectionDetail === undefined ? null : (<pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap font-mono text-ui-xs text-foreground-subtle">
              {rejectionDetail}
            </pre>)}
        </div>)}
      <div className="flex justify-end">
        <Button data-testid="workflow-run-settings-apply" disabled={change === undefined ||
            pending ||
            unavailable ||
            (draftModel.kind === "session" &&
                run.subagentModel !== undefined &&
                inheritedSelection === undefined)} onClick={handleApply} size="default" type="button" variant="default">
          {pending ? <Spinner className="size-3.5"/> : null}
          {format(pending
            ? "chat.toolCall.workflow.run.settings.applying"
            : "chat.toolCall.workflow.run.settings.apply")}
        </Button>
      </div>
    </>);
}
