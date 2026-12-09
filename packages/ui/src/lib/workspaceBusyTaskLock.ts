import type { LCodeProvider, LCodeTaskRuntimeStatus } from "@lcode/shared";
function isBusyTaskRuntimeStatus(status: LCodeTaskRuntimeStatus): boolean {
  return status === "creating" || status === "restoring" || status === "streaming";
}
function buildTaskProviderByTaskId(
  optimisticTaskMetaByTaskId: Record<string, { provider?: LCodeProvider }>,
  taskListCache?: Array<{ taskId: string; provider?: LCodeProvider }> | null,
): Record<string, LCodeProvider | undefined> {
  const providerByTaskId: Record<string, LCodeProvider | undefined> = {};
  for (const task of taskListCache ?? []) {
    if (!task.provider) {
      continue;
    }
    providerByTaskId[task.taskId] = task.provider;
  }
  for (const [taskId, meta] of Object.entries(optimisticTaskMetaByTaskId)) {
    if (!meta.provider) {
      continue;
    }
    providerByTaskId[taskId] = meta.provider;
  }
  return providerByTaskId;
}
export function hasBusyTaskInWorkspaceProvider(
  selectedProvider: LCodeProvider,
  taskRuntimeByTaskId: Record<string, { status: LCodeTaskRuntimeStatus; provider?: LCodeProvider }>,
  optimisticTaskMetaByTaskId: Record<string, { provider?: LCodeProvider }>,
  taskListCache?: Array<{ taskId: string; provider?: LCodeProvider }> | null,
  activeTaskId?: string | null,
): boolean {
  const providerByTaskId = buildTaskProviderByTaskId(optimisticTaskMetaByTaskId, taskListCache);
  const normalizedActiveTaskId = activeTaskId?.trim() ?? "";
  for (const [taskId, runtimeState] of Object.entries(taskRuntimeByTaskId)) {
    if (!isBusyTaskRuntimeStatus(runtimeState.status)) {
      continue;
    }
    const taskProvider = runtimeState.provider ?? providerByTaskId[taskId];
    if (!taskProvider) {
      if (normalizedActiveTaskId.length > 0 && normalizedActiveTaskId === taskId) {
        return true;
      }
      continue;
    }
    if (taskProvider === selectedProvider) {
      return true;
    }
  }
  return false;
}
