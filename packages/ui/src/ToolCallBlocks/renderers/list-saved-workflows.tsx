import { Library } from "lucide-react";
import { useCallback, useMemo } from "react";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { ToolSnapshotFieldNotice } from "@/ToolCallBlocks/ToolSnapshotFieldNotice.js";
import { FallbackToolCallBlock } from "@/ToolCallBlocks/renderers/fallback.js";
import { readToolResultDisplay } from "@/ToolCallBlocks/toolResultDisplay.js";
import { ToolLayout } from "../ToolLayout.js";
import type { ToolCallBlockRenderContext } from "../shared.js";
const LIST_SAVED_WORKFLOWS_TOOL_ICON = (<Library className="size-4 shrink-0 text-foreground-subtle"/>);
function isPlainRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function readTrimmedString(value: unknown): string | undefined {
    if (typeof value !== "string") {
        return undefined;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
}
interface SavedWorkflowEntry {
    name: string;
    description: string | undefined;
    whenToUse: string | undefined;
    scope: string | undefined;
    path: string | undefined;
    argNames: string[];
}
interface InvalidSavedWorkflowEntry { path: string; reason: string | undefined; }
interface ListSavedWorkflowsResult { workflows: SavedWorkflowEntry[]; invalid: InvalidSavedWorkflowEntry[]; truncated: boolean; }
function parseJsonCandidate(value: unknown): unknown {
    if (typeof value !== "string") {
        return value;
    }
    const trimmed = value.trim();
    if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
        return undefined;
    }
    try {
        return JSON.parse(trimmed) as unknown;
    }
    catch {
        return undefined;
    }
}
function readResultRecord(value: unknown): ListSavedWorkflowsResult | null {
    const normalized = parseJsonCandidate(value);
    if (!isPlainRecord(normalized) || !Array.isArray(normalized.workflows)) {
        return null;
    }
    const workflows: SavedWorkflowEntry[] = [];
    for (const entry of normalized.workflows) {
        if (!isPlainRecord(entry))
            return null;
        const name = readTrimmedString(entry.name);
        if (name === undefined)
            return null;
        workflows.push({
            name,
            description: readTrimmedString(entry.description),
            whenToUse: readTrimmedString(entry.whenToUse),
            scope: readTrimmedString(entry.scope),
            path: readTrimmedString(entry.path),
            argNames: isPlainRecord(entry.args) ? Object.keys(entry.args) : [],
        });
    }
    const invalid: InvalidSavedWorkflowEntry[] = [];
    if (normalized.invalid !== undefined) {
        if (!Array.isArray(normalized.invalid))
            return null;
        for (const entry of normalized.invalid) {
            if (!isPlainRecord(entry))
                return null;
            const path = readTrimmedString(entry.path);
            if (path === undefined)
                return null;
            invalid.push({ path, reason: readTrimmedString(entry.reason) });
        }
    }
    return { workflows, invalid, truncated: normalized.truncated === true };
}
function readListSavedWorkflowsResult(toolCall: ToolCallBlockRenderContext["toolCallNode"]["toolCall"]): ListSavedWorkflowsResult | null {
    const display = readToolResultDisplay(toolCall.raw);
    if (display?.kind === "saved_workflow_list") {
        return {
            workflows: display.workflows.map((entry) => ({
                name: entry.name,
                description: entry.description,
                whenToUse: entry.whenToUse,
                scope: entry.scope,
                path: entry.path,
                argNames: [...entry.argNames],
            })),
            invalid: (display.invalid ?? []).map((entry) => ({ path: entry.path, reason: entry.reason, })),
            truncated: display.truncated === true,
        };
    }
    const raw = isPlainRecord(toolCall.raw) ? toolCall.raw : null;
    for (const candidate of [toolCall.output, raw?.rawOutput, raw?.output, raw?.result]) {
        const result = readResultRecord(candidate);
        if (result) {
            return result;
        }
    }
    return null;
}
export function ListSavedWorkflowsToolCallBlock(context: ToolCallBlockRenderContext) {
    const { intl } = useLCodeIntl();
    const { toolCall } = context.toolCallNode;
    const result = useMemo(() => readListSavedWorkflowsResult(toolCall), [toolCall]);
    const kindLabel = intl.formatMessage({
        id: context.isRunning
            ? "chat.toolCall.workflow.list.listing"
            : toolCall.status === "failed"
                ? "chat.toolCall.workflow.list.failed"
                : "chat.toolCall.workflow.list.listed",
    });
    const scopeProjectLabel = intl.formatMessage({ id: "chat.permission.workflow.saved.scope.project", });
    const scopeGlobalLabel = intl.formatMessage({ id: "chat.toolCall.workflow.scope.global" });
    const emptyLabel = intl.formatMessage({ id: "chat.toolCall.workflow.list.empty" });
    const emptyHint = intl.formatMessage({ id: "chat.toolCall.workflow.list.emptyHint" });
    const truncatedLabel = intl.formatMessage({ id: "chat.toolCall.workflow.list.truncated" });
    const hasResult = !context.isRunning && toolCall.status !== "failed" && toolCall.status !== "stopped";
    const workflowCount = result?.workflows.length ?? 0;
    const invalidCount = result?.invalid.length ?? 0;
    const truncated = result?.truncated === true;
    const isEmpty = hasResult && workflowCount === 0 && invalidCount === 0 && !truncated;
    const countLabel = intl.formatMessage({
        id: truncated
            ? workflowCount === 1
                ? "chat.toolCall.workflow.list.partialCountOne"
                : "chat.toolCall.workflow.list.partialCount"
            : workflowCount === 1
                ? "chat.toolCall.workflow.list.countOne"
                : "chat.toolCall.workflow.list.count",
    }, { count: workflowCount });
    const invalidLabel = intl.formatMessage({ id: invalidCount === 1 ? "chat.toolCall.workflow.list.invalidOne" : "chat.toolCall.workflow.list.invalid", }, { count: invalidCount });
    const primaryText = useMemo(() => (<span className="flex min-w-0 flex-wrap items-center gap-x-2 text-foreground-subtlest">
        <span className="truncate">
          {isEmpty
            ? emptyLabel
            : workflowCount === 0 && invalidCount > 0
                ? invalidLabel
                : countLabel}
        </span>
        {truncated ? <span className="text-ui-xs">{truncatedLabel}</span> : null}
      </span>), [
        countLabel,
        emptyLabel,
        invalidCount,
        invalidLabel,
        isEmpty,
        truncated,
        truncatedLabel,
        workflowCount,
    ]);
    const renderContent = useCallback(() => {
        if (!result || !hasResult) {
            return null;
        }
        return (<div className="mb-2 space-y-2" data-saved-workflow-list="true">
        {result.workflows.map((workflow) => (<div key={workflow.path ?? workflow.name} className="min-w-0 space-y-0.5">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="min-w-0 truncate font-mono text-ui-base text-foreground-subtle" title={workflow.path ?? workflow.name}>
                {workflow.name}
              </span>
              {workflow.scope === "global" ? (<span data-workflow-scope-tag="global" className="shrink-0 rounded-xs border border-border px-1.5 py-0.5 text-ui-xs leading-none text-foreground-subtlest">
                  {scopeGlobalLabel}
                </span>) : (<span className="shrink-0 text-ui-xs text-foreground-subtlest">
                  {workflow.scope === "project" ? scopeProjectLabel : workflow.scope}
                </span>)}
            </div>
            {workflow.description === undefined ? null : (<p className="min-w-0 whitespace-pre-wrap break-words text-ui-sm text-foreground-subtlest">
                {workflow.description}
              </p>)}
            {workflow.argNames.length === 0 ? null : (<div className="flex min-w-0 flex-wrap gap-1 pt-0.5">
                {workflow.argNames.map((argName) => (<span key={argName} className="rounded-xs border border-border px-1.5 py-0.5 font-mono text-ui-xs leading-none text-foreground-subtlest">
                    {argName}
                  </span>))}
              </div>)}
          </div>))}
        {isEmpty ? (<div className="space-y-1 text-ui-sm text-foreground-subtlest">
            <p>{emptyLabel}</p>
            <p>{emptyHint}</p>
          </div>) : null}
        {truncated ? <p className="text-ui-sm text-foreground-subtlest">{truncatedLabel}</p> : null}
        {result.invalid.length === 0 ? null : (<div className="space-y-0.5 rounded-lg border border-warning/40 px-2.5 py-2">
            <p className="text-ui-sm text-warning">{invalidLabel}</p>
            {result.invalid.map((entry) => (<p key={entry.path} className="min-w-0 whitespace-pre-wrap break-all font-mono text-ui-xs text-foreground-subtlest" title={entry.reason ?? entry.path}>
                {entry.path}
                {entry.reason ? ` — ${entry.reason}` : ""}
              </p>))}
          </div>)}
      </div>);
    }, [
        emptyHint,
        emptyLabel,
        hasResult,
        invalidLabel,
        isEmpty,
        result,
        scopeGlobalLabel,
        scopeProjectLabel,
        truncated,
        truncatedLabel,
    ]);
    if (!result || !hasResult) {
        return (<FallbackToolCallBlock {...context} iconOverride={LIST_SAVED_WORKFLOWS_TOOL_ICON} kindLabelOverride={context.kindLabelOverride ?? kindLabel}/>);
    }
    return (<>
      <ToolLayout toolId={toolCall.toolId} icon={LIST_SAVED_WORKFLOWS_TOOL_ICON} showIcon={context.showIcon !== false} canToggle={context.canToggle ?? true} forceOpen={context.forceOpen ?? false} kindLabel={context.kindLabelOverride ?? kindLabel} sourceLabel={context.sourceLabel} primaryText={primaryText} statusLabel={context.statusLabel} statusTooltip={context.errorText} showFailureStatus={toolCall.status === "failed"} isRunning={context.isRunning} title={toolCall.title} renderContent={renderContent}/>
      <ToolSnapshotFieldNotice refs={toolCall.snapshotRefs ?? []} onLoadFullToolCallFields={context.onLoadFullToolCallFields
            ? () => context.onLoadFullToolCallFields?.(toolCall.toolId)
            : undefined}/>
    </>);
}
