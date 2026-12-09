import type { AskActivity, InstanceRef } from "@lcode/dynamic-workflow";
import type { WorkflowClock } from "./workflow-driver-concurrency.js";
import { defaultSchedule, sameAskAttempt } from "./workflow-driver-helpers.js";
const ACTIVITY_UPDATE_INTERVAL_MS = 1_000;
export function createActivityEmitter(input: { live: () => InstanceRef | undefined; clock?: WorkflowClock; emit: (instance: InstanceRef, activity: AskActivity) => void; }) {
  const now = input.clock?.now ?? Date.now;
  const schedule = input.clock?.schedule ?? defaultSchedule;
  let lastSentAt = -Infinity;
  let pending: { instance: InstanceRef; activity: AskActivity } | undefined;
  let cancelTimer: (() => void) | undefined;
  let generation = 0;
  const clear = () => {
    generation++;
    cancelTimer?.();
    cancelTimer = undefined;
    pending = undefined;
  };
  const send = (instance: InstanceRef, activity: AskActivity) => {
    if (!sameAskAttempt(input.live(), instance)) return;
    lastSentAt = now();
    input.emit(instance, activity);
  };
  return {
    offer(instance: InstanceRef, activity: AskActivity, immediate: boolean) {
      if (!sameAskAttempt(input.live(), instance)) {
        clear();
        return;
      }
      if (immediate || now() - lastSentAt >= ACTIVITY_UPDATE_INTERVAL_MS) {
        clear();
        send(instance, activity);
        return;
      }
      pending = { instance, activity };
      if (cancelTimer !== undefined) return;
      const original = { ...instance };
      const scheduledGeneration = generation;
      cancelTimer = schedule(
        () => {
          if (scheduledGeneration !== generation) return;
          const latest = pending;
          clear();
          if (latest !== undefined && sameAskAttempt(latest.instance, original)) {
            send(original, latest.activity);
          }
        },
        Math.max(0, ACTIVITY_UPDATE_INTERVAL_MS - (now() - lastSentAt)),
      );
    },
    flush() {
      const latest = pending;
      clear();
      if (latest !== undefined) send(latest.instance, latest.activity);
    },
    clear,
    reset() {
      clear();
      lastSentAt = -Infinity;
    },
  };
}
