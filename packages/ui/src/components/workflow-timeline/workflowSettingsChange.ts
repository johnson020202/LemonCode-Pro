import type { WorkflowSettingsAmendMeta } from "@lcode/shared/lcode-protocol-v4";
import { thoughtLevelLabelId } from "@/chat-input-toolbar/thoughtLevelLabels.js";
import { formatProviderModelLabel } from "@/v4/composer/modelTriggerDisplay.js";
import { describeWorkflowSubagentModel, type WorkflowSubagentModelDeps } from "./subagent-model-label.js";
function modelName(canonical: string, deps: WorkflowSubagentModelDeps): string {
    return describeWorkflowSubagentModel(canonical, deps).name;
}
function selectionLabel(selection: NonNullable<WorkflowSettingsAmendMeta["subagentSelection"]>["to"], deps: WorkflowSubagentModelDeps): string | undefined {
    if (selection === undefined)
        return undefined;
    const options: string[] = [];
    const level = selection.options?.reasoningLevel;
    if (level) {
        const id = thoughtLevelLabelId(level);
        options.push(id ? deps.formatMessage({ id }) : level);
    }
    const speed = selection.options?.speed;
    if (speed)
        options.push(speed === "fast" || speed === "standard"
            ? deps.formatMessage({ id: `chat.toolbar.speed.${speed}` })
            : speed);
    const name = formatProviderModelLabel(selection.providerId, deps.providerName?.(selection.providerId), selection.modelId);
    return [name, ...options].join(" \u00B7 ");
}
export function workflowSettingsChangeSegments(amend: WorkflowSettingsAmendMeta, deps: WorkflowSubagentModelDeps): string[] {
    const { formatMessage } = deps;
    const segments: string[] = [];
    if (amend.subagentModel !== undefined) {
        const to = amend.subagentModel.to;
        const selectedLabel = selectionLabel(amend.subagentSelection?.to, deps);
        segments.push(to === undefined
            ? `${formatMessage({ id: "chat.toolCall.workflow.settingsChange.modelSession" })}${selectedLabel ? ` · ${selectedLabel}` : ""}`
            : formatMessage({ id: "chat.toolCall.workflow.settingsChange.model" }, { model: selectedLabel ?? modelName(to, deps) }));
    }
    if (amend.maxConcurrency !== undefined) {
        const to = amend.maxConcurrency.to;
        const atCeiling = to === undefined || (amend.ceiling !== undefined && to >= amend.ceiling);
        segments.push(atCeiling
            ? formatMessage({ id: "chat.toolCall.workflow.settingsChange.limitCeiling" })
            : formatMessage({ id: "chat.toolCall.workflow.settingsChange.limit" }, { n: to }));
    }
    return segments;
}
export interface WorkflowSettingsProvenanceRow { key: "model" | "limit"; label: string; value: string; }
export function workflowSettingsProvenanceRows(amend: WorkflowSettingsAmendMeta, deps: WorkflowSubagentModelDeps): WorkflowSettingsProvenanceRow[] {
    const { formatMessage } = deps;
    const rows: WorkflowSettingsProvenanceRow[] = [];
    if (amend.subagentModel !== undefined) {
        const end = (canonical: string | undefined, selection: NonNullable<WorkflowSettingsAmendMeta["subagentSelection"]>["to"]) => canonical === undefined
            ? `${formatMessage({ id: "chat.workflowLaunch.settings.sessionModel" })}${selectionLabel(selection, deps) ? ` · ${selectionLabel(selection, deps)}` : ""}`
            : (selectionLabel(selection, deps) ?? modelName(canonical, deps));
        rows.push({
            key: "model",
            label: formatMessage({ id: "chat.workflowLaunch.settings.model" }),
            value: `${end(amend.subagentModel.from, amend.subagentSelection?.from)} → ${end(amend.subagentModel.to, amend.subagentSelection?.to)}`,
        });
    }
    if (amend.maxConcurrency !== undefined) {
        const ceiling = amend.ceiling;
        const end = (bound: number | undefined) => bound !== undefined && (ceiling === undefined || bound < ceiling)
            ? String(bound)
            : ceiling === undefined
                ? formatMessage({ id: "chat.workflowLaunch.settings.machineLimit" })
                : formatMessage({ id: "chat.workflowLaunch.settings.machineLimitValue" }, { n: ceiling });
        rows.push({
            key: "limit",
            label: formatMessage({ id: "chat.workflowLaunch.settings.limit" }),
            value: `${end(amend.maxConcurrency.from)} → ${end(amend.maxConcurrency.to)}`,
        });
    }
    return rows;
}
