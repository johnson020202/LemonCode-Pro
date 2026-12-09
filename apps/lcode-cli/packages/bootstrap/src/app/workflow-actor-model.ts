import type { ActorModelProvenance, WorkflowRunModelProvenance } from "@lcode/dynamic-workflow";
import { modelSelectionSchema, type ModelSelection } from "@lcode/shared/model-selection";
import { parseProviderQualifiedModelSelection } from "./provider-registry-selection.js";
interface WorkflowActorModelHost {
  runSelection?: ModelSelection | undefined;
  runProvenance?: WorkflowRunModelProvenance | undefined;
  scriptSelection?: ModelSelection | undefined;
  approvedSelection?: ModelSelection | undefined;
}
export type WorkflowActorModelProvenance = ActorModelProvenance;
export interface WorkflowActorModelBinding { resolvedModel: string; modelProvenance?: ActorModelProvenance; }
export interface WorkflowActorExecutionFailoverScope { backgroundWorkId: string; foregroundExecutionId: string; }
interface WorkflowActorModelPolicy { configOverrides: { modelSelection?: ModelSelection; }; provenance: WorkflowActorModelProvenance; }
export class WorkflowActorPinnedModelError extends Error {
  readonly pinnedModel: string;
  constructor(pinnedModel: string, cause?: unknown) {
    super(`Cannot construct the model pinned for this subagent: ${pinnedModel}`);
    this.name = "WorkflowActorPinnedModelError";
    this.pinnedModel = pinnedModel;
    if (cause !== undefined) (this as { cause?: unknown }).cause = cause;
  }
}
export function workflowActorModelPolicy(
  host: WorkflowActorModelHost,
  persistedBinding?: WorkflowActorModelBinding,
  inheritedSeedBinding?: WorkflowActorModelBinding,
): WorkflowActorModelPolicy {
  if (host.approvedSelection !== undefined) {
    return { configOverrides: { modelSelection: host.approvedSelection }, provenance: "approvedActorOverride", };
  }
  if (host.scriptSelection !== undefined) {
    return { configOverrides: { modelSelection: host.scriptSelection }, provenance: "scriptActorModel", };
  }
  if (host.runSelection !== undefined) {
    return { configOverrides: { modelSelection: host.runSelection }, provenance: "runModel" };
  }
  if (persistedBinding !== undefined) {
    const selection = parseRecordedModel(persistedBinding.resolvedModel);
    const provenance = persistedBinding.modelProvenance ?? "sessionInherited";
    return { configOverrides: { modelSelection: selection }, provenance };
  }
  if (host.runProvenance === "sessionInherited") {
    return { configOverrides: {}, provenance: "sessionInherited" };
  }
  if (inheritedSeedBinding !== undefined) {
    const provenance = inheritedSeedBinding.modelProvenance ?? "sessionInherited";
    if (provenance === "sessionInherited") {
      return { configOverrides: {}, provenance };
    }
    return { configOverrides: { modelSelection: parseRecordedModel(inheritedSeedBinding.resolvedModel), }, provenance, };
  }
  return { configOverrides: {}, provenance: "sessionInherited" };
}
export function workflowActorExecutionFailoverScope(input: { childSessionId: string; foregroundExecutionId?: string; provenance: WorkflowActorModelProvenance; }): WorkflowActorExecutionFailoverScope | undefined {
  if (input.provenance !== "sessionInherited" || input.foregroundExecutionId === undefined) {
    return undefined;
  }
  return { backgroundWorkId: input.childSessionId, foregroundExecutionId: input.foregroundExecutionId, };
}
function parseRecordedModel(recordedModel: string): ModelSelection {
  if (recordedModel.startsWith("selection:")) {
    try {
      const parsed = modelSelectionSchema.safeParse(
        JSON.parse(recordedModel.slice("selection:".length)),
      );
      if (parsed.success) return parsed.data;
    } catch {
    }
    throw new WorkflowActorPinnedModelError(recordedModel);
  }
  const parsed = parseProviderQualifiedModelSelection(recordedModel);
  if (parsed === undefined) throw new WorkflowActorPinnedModelError(recordedModel);
  return parsed;
}
