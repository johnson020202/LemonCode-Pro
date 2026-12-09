import { ChevronRightIcon } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";
import type { LCodePermissionRequest } from "@lcode/shared";
import { CodeBlock } from "@/components/ai-elements/code-block.js";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible.js";
import { cn } from "@/components/lib/utils.js";
import { buildWorkflowTimeline } from "@/components/workflow-timeline/timeline-model.js";
import { workflowPhasesDetail } from "@/components/workflow-timeline/timeline-summary.js";
import { WorkflowCardHeader } from "@/components/workflow-timeline/WorkflowCardChrome.js";
import { WorkflowTimeline } from "@/components/workflow-timeline/WorkflowTimeline.js";
import { WorkflowOrchestrationAdvice } from "@/components/workflow-timeline/WorkflowOrchestrationAdvice.js";
import { formatWorkflowArgValue, isWorkflowAmendPredecessorLive, readWorkflowAmendPredecessor, readWorkflowAmendScriptInherited, readWorkflowAmendTarget, readWorkflowMaxConcurrency, readWorkflowName, readWorkflowSaved, readWorkflowScript, readWorkflowSubagentModel, type WorkflowSavedSource } from "@/ToolCallBlocks/renderers/createWorkflowInput.js";
import { describeWorkflowSubagentModel, workflowSubagentModelText, workflowSubagentModelTooltip } from "@/components/workflow-timeline/subagent-model-label.js";
import { useWorkflowSubagentModelProviderName } from "@/hooks/useWorkflowSubagentModelProviderName.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { isAmendWorkflowToolCall } from "@/lib/workflowToolNames.js";
import { WorkflowActorModelOverridesEditor, type WorkflowActorLane } from "@/WorkflowActorModelOverridesEditor.js";
function WorkflowSavedSourceBadge({ saved }: { saved: WorkflowSavedSource; }) {
    const { intl } = useLCodeIntl();
    const savedLabel = intl.formatMessage({ id: "chat.permission.workflow.saved.badge" });
    const scopeLabel = saved.scope === "project"
        ? intl.formatMessage({ id: "chat.permission.workflow.saved.scope.project" })
        : saved.scope;
    const argsLabel = intl.formatMessage({ id: "chat.permission.workflow.saved.args" });
    const argEntries = Object.entries(saved.args);
    return (<div className="space-y-1.5 rounded-lg border border-border bg-surface px-2.5 py-2" data-workflow-saved-source="true">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="shrink-0 text-ui-sm font-medium text-foreground-subtle">
          {scopeLabel === undefined ? savedLabel : `${savedLabel} · ${scopeLabel}`}
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-ui-sm text-foreground-subtlest" data-workflow-saved-name="true" title={saved.path ?? saved.name}>
          {saved.name}
        </span>
      </div>
      {saved.path === undefined ? null : (<p className="min-w-0 truncate font-mono text-ui-xs text-foreground-subtlest" data-workflow-saved-path="true" title={saved.path}>
          {saved.path}
        </p>)}
      {argEntries.length === 0 ? null : (<dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5 pt-0.5" data-workflow-saved-args="true" aria-label={argsLabel}>
          {argEntries.map(([key, value]) => (<Fragment key={key}>
              <dt className="font-mono text-ui-sm text-foreground-subtlest">{key}</dt>
              <dd className="min-w-0 break-words font-mono text-ui-sm text-foreground-subtle">
                {formatWorkflowArgValue(value)}
              </dd>
            </Fragment>))}
        </dl>)}
    </div>);
}
export function WorkflowPermissionBlock({ onModifiedInputChange, request, workspacePath, }: { request: LCodePermissionRequest; onModifiedInputChange?: (input: unknown) => void; workspacePath?: string; }) {
    const { intl } = useLCodeIntl();
    const scriptText = readWorkflowScript(request.raw);
    const workflowName = readWorkflowName(request.raw);
    const saved = readWorkflowSaved(request.raw);
    const amend = isAmendWorkflowToolCall(request);
    const amendTarget = amend ? readWorkflowAmendTarget(request.raw) : undefined;
    const predecessor = amend ? readWorkflowAmendPredecessor(request.raw) : undefined;
    const scriptInherited = amend && readWorkflowAmendScriptInherited(request.raw);
    const maxConcurrency = readWorkflowMaxConcurrency(request.raw);
    const subagentModel = readWorkflowSubagentModel(request.raw);
    const subagentModelProviderName = useWorkflowSubagentModelProviderName(workspacePath);
    const describedSubagentModel = useMemo(() => subagentModel === undefined
        ? undefined
        : describeWorkflowSubagentModel(subagentModel, {
            formatMessage: intl.formatMessage.bind(intl),
            ...(subagentModelProviderName === undefined
                ? {}
                : { providerName: subagentModelProviderName }),
        }), [intl, subagentModel, subagentModelProviderName]);
    const display = request.display?.kind === "create_workflow" ? request.display : null;
    const causalityGraph = display?.causalityGraph !== undefined && display.causalityGraph.steps.length > 0
        ? display.causalityGraph
        : undefined;
    const hasGraph = causalityGraph !== undefined;
    const actorLanes = useMemo<WorkflowActorLane[]>(() => {
        if (causalityGraph === undefined)
            return [];
        const askLaneIds = new Set(causalityGraph.steps.flatMap((step) => step.kind !== "ask" ? [] : (step.lanes ?? [step.lane])));
        return causalityGraph.lanes.flatMap((lane) => {
            if (!askLaneIds.has(lane.id))
                return [];
            const pattern = lane.namePattern;
            const patternLabel = pattern === undefined ? undefined : `${pattern.head ?? ""}…${pattern.tail ?? ""}`;
            return [
                {
                    id: lane.id,
                    label: lane.name ??
                        patternLabel ??
                        intl.formatMessage({ id: "chat.permission.workflow.actorModels.unnamed" }),
                },
            ];
        });
    }, [causalityGraph, intl]);
    const model = useMemo(() => causalityGraph === undefined ? undefined : buildWorkflowTimeline(causalityGraph, undefined), [causalityGraph]);
    const [scriptOpen, setScriptOpen] = useState(!hasGraph);
    useEffect(() => {
        setScriptOpen(!hasGraph);
    }, [hasGraph, request.requestId]);
    const fallbackName = intl.formatMessage({ id: "chat.toolCall.workflow.fallbackName" });
    const title = intl.formatMessage({ id: amend ? "chat.permission.workflow.amend.title" : "chat.permission.workflow.title", });
    const amendsLabel = intl.formatMessage({ id: "chat.permission.workflow.amends" });
    const stillRunningLabel = intl.formatMessage({ id: "chat.permission.workflow.amends.running" });
    const scriptUnchangedLabel = intl.formatMessage({ id: "chat.permission.workflow.amends.scriptUnchanged", });
    const scriptToggleLabel = intl.formatMessage({ id: scriptOpen ? "chat.permission.workflow.hideScript" : "chat.permission.workflow.showScript", });
    const detail = model === undefined
        ? undefined
        : workflowPhasesDetail(intl.formatMessage.bind(intl), model, causalityGraph);
    return (<div className="space-y-3" data-workflow-permission-block="true">
      
      <WorkflowCardHeader detail={detail} expanded kind={title} name={workflowName ?? fallbackName}/>
      
      {amendTarget === undefined ? null : (<div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5" data-workflow-amends="true" {...(isWorkflowAmendPredecessorLive(predecessor)
            ? { "data-workflow-amends-live": "true" }
            : {})} {...(scriptInherited ? { "data-workflow-amends-script-inherited": "true" } : {})}>
          <span className="shrink-0 text-ui-xs text-foreground-subtlest">{amendsLabel}</span>
          <span className="min-w-0 truncate font-mono text-ui-xs text-foreground-subtlest" title={amendTarget}>
            {amendTarget}
          </span>
          {scriptInherited ? (<span className="shrink-0 text-ui-xs text-foreground-subtlest">
              · {scriptUnchangedLabel}
            </span>) : null}
          {isWorkflowAmendPredecessorLive(predecessor) ? (<span className="shrink-0 text-ui-xs text-warning">· {stillRunningLabel}</span>) : null}
        </div>)}
      
      {maxConcurrency === undefined ? null : (<p className="min-w-0 text-ui-xs text-foreground-subtlest" data-testid="workflow-permission-max-concurrency">
          {intl.formatMessage({ id: "chat.permission.workflow.maxConcurrency" }, { count: String(maxConcurrency) })}
        </p>)}
      
      {describedSubagentModel === undefined ? null : (<p className="min-w-0 text-ui-xs text-foreground-subtlest" data-testid="workflow-permission-subagent-model" title={workflowSubagentModelTooltip(intl.formatMessage.bind(intl), describedSubagentModel)}>
          {intl.formatMessage({ id: "chat.permission.workflow.subagentModel" }, { model: workflowSubagentModelText(intl.formatMessage.bind(intl), describedSubagentModel), })}
        </p>)}
      {saved ? <WorkflowSavedSourceBadge saved={saved}/> : null}
      {onModifiedInputChange === undefined ? null : (<WorkflowActorModelOverridesEditor lanes={actorLanes} onModifiedInputChange={onModifiedInputChange} raw={request.raw} requestId={request.requestId} workspacePath={workspacePath}/>)}
      {model === undefined ? null : <WorkflowTimeline className="py-1" model={model}/>}
      <WorkflowOrchestrationAdvice raw={request.raw}/>
      {scriptText ? (<Collapsible open={scriptOpen} onOpenChange={setScriptOpen}>
          <CollapsibleTrigger className="flex min-w-0 items-center gap-1 rounded-md py-0.5 text-left text-ui-xs font-medium text-foreground-subtlest transition-colors hover:text-foreground-subtle">
            <ChevronRightIcon className={cn("size-3.5 shrink-0 transition-transform", scriptOpen && "rotate-90")}/>
            <span className="min-w-0 truncate">{scriptToggleLabel}</span>
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-1.5">
            
            <div className="max-h-72 overflow-auto" data-testid="workflow-script-scroll">
              <CodeBlock code={scriptText} language="typescript" renderMermaid={false} showLineNumbers/>
            </div>
          </CollapsibleContent>
        </Collapsible>) : null}
    </div>);
}
