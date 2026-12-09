import type { RuntimeEnvironmentBindingReference, WorktreeExecutionBinding } from "@lcode/shared";
export interface WorktreeHostActions {
  upgradeRuntimeEnvironment(params: { bindingId: string; requestId: string; expectedEnvironmentRef: RuntimeEnvironmentBindingReference; cancel?: boolean; }): Promise<WorktreeExecutionBinding>;
}
