import { WORKFLOW_RUN_SETTINGS_REJECTED_FAULT_PREFIX, workflowRunSettingsRejectionReasonSchema, type AmendWorkflowRunSettingsPayload, type CommandAck, type WorkflowRunState } from "@lcode/shared/lcode-protocol-v4";
import type { ModelSelection } from "@lcode/shared/model-selection";
import { formatModelPickerValue, parseModelPickerValue } from "@/lib/lcodeSessionProjection.js";
export function workflowSessionModelOf(
  config: { modelSelection?: ModelSelection; provider: string; model: string } | null | undefined,
): ModelSelection | undefined {
  if (config === null || config === undefined) return undefined;
  const selection = config.modelSelection;
  if (selection !== undefined) return selection;
  const providerId = config.provider.trim();
  const modelId = config.model.trim();
  return providerId && modelId ? { providerId, modelId } : undefined;
}
export type WorkflowRunSettingsModel = | { kind: "session" } | { kind: "model"; selection: ModelSelection };
export interface WorkflowRunSettingsDraft { model: WorkflowRunSettingsModel; bound: number | null; }
export type WorkflowRunSettingsChange = Omit<AmendWorkflowRunSettingsPayload, "workId">;
export function isWorkflowRunConfigurable(run: WorkflowRunState | undefined): boolean {
  if (run === undefined) return false;
  switch (run.status) {
    case "pending":
    case "running":
    case "errored":
      return true;
    case "stopped":
      return run.supersededBy === undefined && run.stopReason !== "superseded";
    case "completed":
      return false;
  }
}
export function workflowRunSettingsCeiling(run: WorkflowRunState): number | undefined {
  return run.concurrencyCeiling ?? run.concurrency?.ceiling;
}
export function workflowRunSettingsModelOf(
  canonical: string | undefined,
  selection?: ModelSelection,
): WorkflowRunSettingsModel {
  const text = canonical?.trim();
  if (!text) return { kind: "session" };
  try {
    return { kind: "model", selection: selection ?? parseModelPickerValue(text) };
  } catch {
    return { kind: "model", selection: { providerId: "", modelId: text } };
  }
}
export function workflowRunSettingsModelCanonical(
  model: WorkflowRunSettingsModel,
): string | undefined {
  if (model.kind === "session") return undefined;
  if (model.selection.providerId === "") return model.selection.modelId;
  return formatModelPickerValue(model.selection);
}
export function initialWorkflowRunSettingsDraft(run: WorkflowRunState): WorkflowRunSettingsDraft {
  const limit = run.concurrency?.limit;
  return { model: workflowRunSettingsModelOf(run.subagentModel, run.subagentSelection), bound: limit ?? workflowRunSettingsCeiling(run) ?? null, };
}
function normalizedBound(bound: number | null, ceiling: number | undefined): number | null {
  if (bound === null) return null;
  return ceiling !== undefined && bound >= ceiling ? null : bound;
}
export function workflowRunSettingsChange(
  initial: WorkflowRunSettingsDraft,
  draft: WorkflowRunSettingsDraft,
  ceiling: number | undefined,
): WorkflowRunSettingsChange | undefined {
  const change: WorkflowRunSettingsChange = {};
  const fromModel = workflowRunSettingsModelCanonical(initial.model);
  const toModel = workflowRunSettingsModelCanonical(draft.model);
  if (fromModel !== toModel || JSON.stringify(initial.model) !== JSON.stringify(draft.model)) {
    change.subagentSelection = draft.model.kind === "session" ? null : draft.model.selection;
  }
  const fromBound = normalizedBound(initial.bound, ceiling);
  const toBound = normalizedBound(draft.bound, ceiling);
  if (fromBound !== toBound) change.maxConcurrency = toBound;
  return Object.keys(change).length === 0 ? undefined : change;
}
export function clampWorkflowRunSettingsBound(value: number, ceiling: number | undefined): number {
  const floor = Math.max(1, Math.floor(value));
  return ceiling === undefined ? floor : Math.min(floor, ceiling);
}
export function workflowRunSettingsConsequenceId(status: WorkflowRunState["status"]): string {
  switch (status) {
    case "pending":
      return "chat.toolCall.workflow.run.settings.consequence.pending";
    case "stopped":
      return "chat.toolCall.workflow.run.settings.consequence.stopped";
    case "errored":
      return "chat.toolCall.workflow.run.settings.consequence.errored";
    default:
      return "chat.toolCall.workflow.run.settings.consequence.running";
  }
}
const CAPABILITY_UNSUPPORTED_FAULT = "fault.command.capabilityUnsupported";
const KNOWN_REASONS: ReadonlySet<string> = new Set(
  workflowRunSettingsRejectionReasonSchema.options,
);
export interface WorkflowRunSettingsRejection { reason: string; code: string; message?: string; }
export function describeWorkflowRunSettingsRejection(
  ack: Pick<CommandAck, "status" | "reasonCode" | "message">,
): WorkflowRunSettingsRejection | undefined {
  if (ack.status === "accepted" || ack.status === "noop") return undefined;
  const code = ack.reasonCode ?? ack.status;
  let reason = "generic";
  if (ack.reasonCode === CAPABILITY_UNSUPPORTED_FAULT) reason = "unsupported";
  else if (ack.reasonCode?.startsWith(WORKFLOW_RUN_SETTINGS_REJECTED_FAULT_PREFIX)) {
    const suffix = ack.reasonCode.slice(WORKFLOW_RUN_SETTINGS_REJECTED_FAULT_PREFIX.length);
    if (KNOWN_REASONS.has(suffix)) reason = suffix;
  }
  return { reason, code, ...(ack.message ? { message: ack.message } : {}) };
}
export function workflowRunSettingsRejectionMessageId(
  rejection: WorkflowRunSettingsRejection,
): string {
  return `chat.toolCall.workflow.run.settings.rejection.${rejection.reason}`;
}
export function workflowRunSettingsRejectionDetail(
  rejection: WorkflowRunSettingsRejection,
): string | undefined {
  return rejection.reason === "start_failed" ? undefined : rejection.message;
}
