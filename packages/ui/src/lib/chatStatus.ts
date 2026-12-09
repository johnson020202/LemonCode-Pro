import type { LCodeTaskRuntimeStatus } from "@lcode/shared";
export function isChatTaskRunning(taskStatus: LCodeTaskRuntimeStatus) {
  return taskStatus === "creating" || taskStatus === "restoring" || taskStatus === "streaming";
}
