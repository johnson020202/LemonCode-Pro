import { SessionEventType, type ModelNetworkStatusEvent, type ModelRequestAdmission, type SessionEvent, type SessionId } from "@lcode/contracts";
import type { AgentRuntime } from "@lcode/core";
import type { AskActivity, AskLastTool, AskProgress, AskWaitInfo, InstanceRef, RunStallInfo } from "@lcode/dynamic-workflow";
import { createActorToolActivity, type ActorToolCounts } from "./workflow-driver-tool-activity.js";
import { activitySourceTime, createActivityScope } from "./workflow-driver-activity-scope.js";
import { activityRequestChain, createAskActivitySummary } from "./workflow-driver-activity-summary.js";
import { workflowConcurrencyKey, type WorkflowConcurrencyPort } from "./workflow-concurrency-governor.js";
const NON_FAILURE_RETRY_REASONS: ReadonlySet<string> = new Set([ "reasoning_signature_repair", "auth_refresh", ]);
interface ActorModelActivityHandlers {
  onActivity?(instance: InstanceRef, activity: AskActivity): void;
  onWaiting(info: AskWaitInfo): void;
  onExecuting(): void;
  onRequestCompleted?(): void;
  onRetryScheduled?(reason: string): void;
  onMutating?(instance: InstanceRef): void;
}
export interface ActorModelActivity {
  readonly admission: ModelRequestAdmission | undefined;
  reset(): void;
  beginTurn(queryId: string): void;
  endTurn(): void;
  flush(): void;
  suspend(): void;
  toolCounts(): ActorToolCounts;
  lastTool(): AskLastTool | undefined;
  noteTurnResolved(): AskProgress;
  observe(runtime: AgentRuntime, sessionId: SessionId): void;
  unsubscribe(): void;
}
type ChainPhase = "queued" | "executing" | "backoff";
interface Chain { phase: ChainPhase; wait?: AskWaitInfo; waitSeq: number; }
export function createActorModelActivity(input: {
  port: WorkflowConcurrencyPort | undefined;
  runId: string;
  live?: () => InstanceRef | undefined;
  clock?: WorkflowClock;
  handlers: ActorModelActivityHandlers;
}): ActorModelActivity {
  const chains = new Map<string, Chain>();
  let executing = false;
  let reportedWait: AskWaitInfo | undefined;
  let turnsResolved = 0;
  let waitSeq = 0;
  let unsubscribeEvents: (() => void) | undefined;
  const { handlers, live, port, runId } = input;
  const scope = createActivityScope(() => live?.());
  const summary = createAskActivitySummary({
    live: () => live?.(),
    instance: scope.instance,
    clock: input.clock,
    toolCalls: () => toolActivity.counts().toolCalls,
    emit: (instance, activity) => handlers.onActivity?.(instance, activity),
  });
  const toolActivity = createActorToolActivity({
    onMutating: () => {
      const instance = scope.instance();
      if (instance !== undefined) handlers.onMutating?.(instance);
    },
    onActivity: (activity) => summary.tool(activity),
  });
  const anyExecuting = (): boolean => {
    for (const chain of chains.values()) if (chain.phase === "executing") return true;
    return false;
  };
  const reportWaiting = (info: AskWaitInfo): void => {
    if (anyExecuting()) return;
    executing = false;
    if (reportedWait !== undefined && sameWait(reportedWait, info)) return;
    reportedWait = info;
    handlers.onWaiting(info);
  };
  const reportExecuting = (): void => {
    reportedWait = undefined;
    if (executing) return;
    executing = true;
    handlers.onExecuting();
  };
  const setWaiting = (key: string, phase: "queued" | "backoff", wait: AskWaitInfo): void => {
    waitSeq += 1;
    chains.set(key, { phase, wait, waitSeq });
    reportWaiting(wait);
  };
  const endChain = (key: string): void => {
    if (!chains.delete(key) || anyExecuting()) return;
    let latest: Chain | undefined;
    for (const chain of chains.values()) {
      if (chain.wait !== undefined && (latest === undefined || chain.waitSeq > latest.waitSeq))
        latest = chain;
    }
    if (latest?.wait !== undefined) reportWaiting(latest.wait);
  };
  const admission: ModelRequestAdmission | undefined =
    port === undefined
      ? undefined
      : {
          tryAcquire: ({ model }) => port.tryAdmit(runId, workflowConcurrencyKey(model)),
          acquire: async ({ model, signal }) => {
            const key = workflowConcurrencyKey(model);
            return (
              port.tryAdmit(runId, key) ??
              (await port.admit(runId, key, signal ?? new AbortController().signal))
            );
          },
        };
  return {
    admission,
    reset: () => {
      chains.clear();
      executing = false;
      reportedWait = undefined;
      turnsResolved = 0;
      toolActivity.reset();
      scope.reset();
      summary.reset();
    },
    beginTurn: (queryId) => {
      chains.clear();
      executing = false;
      reportedWait = undefined;
      scope.beginTurn(queryId);
      summary.beginTurn();
    },
    endTurn: () => {
      scope.endTurn();
      summary.endTurn();
    },
    flush: () => summary.flush(),
    suspend: () => {
      scope.endTurn();
      summary.suspend();
    },
    toolCounts: () => toolActivity.counts(),
    lastTool: () => toolActivity.lastTool(),
    noteTurnResolved: () => {
      turnsResolved++;
      const lastTool = toolActivity.lastTool();
      return { turn: turnsResolved, toolCalls: toolActivity.counts().toolCalls, ...(lastTool === undefined ? {} : { lastTool }), };
    },
    observe: (runtime, sessionId) => {
      if (typeof (runtime as Partial<AgentRuntime>).subscribeEvents !== "function") return;
      unsubscribeEvents = runtime.subscribeEvents({
        onSessionEvent: (event: SessionEvent) => {
          if (event.sessionId !== sessionId || !scope.accepts(event)) return;
          toolActivity.consume(event);
          if (event.type === SessionEventType.ModelStreaming) {
            summary.stream(event);
            return;
          }
          if (
            event.type === SessionEventType.TurnComplete ||
            event.type === SessionEventType.TurnError
          ) {
            summary.finish(activitySourceTime(event.timestamp));
            scope.endTurn();
            return;
          }
          if (event.type !== SessionEventType.ModelNetworkStatus) return;
          const status = event.payload as ModelNetworkStatusEvent;
          const observed = summary.network(status);
          if (observed === undefined) return;
          if (observed.completed) handlers.onRequestCompleted?.();
          if (!observed.current) return;
          const key = activityRequestChain(status);
          switch (status.type) {
            case "model_request_queued":
              setWaiting(key, "queued", { cause: "slot" });
              return;
            case "model_request_admitted":
            case "model_request_started":
              chains.set(key, { phase: "executing", waitSeq: chains.get(key)?.waitSeq ?? 0 });
              reportExecuting();
              return;
            case "model_retry_scheduled": {
              if (NON_FAILURE_RETRY_REASONS.has(status.reason)) return;
              handlers.onRetryScheduled?.(status.reason);
              setWaiting(key, "backoff", {
                cause: "backoff",
                reason: status.reason,
                attempt: status.nextAttempt,
                delayMs: status.delayMs,
                ...(status.retryAfterMs === undefined ? {} : { retryAfterMs: status.retryAfterMs }),
              });
              return;
            }
            case "model_request_completed":
              endChain(key);
              return;
            case "model_request_failed":
              if (!status.retryable) endChain(key);
              return;
            default:
              return;
          }
        },
      });
    },
    unsubscribe: () => {
      scope.endTurn();
      summary.suspend();
      toolActivity.unsubscribe();
      unsubscribeEvents?.();
      unsubscribeEvents = undefined;
    },
  };
}
function sameWait(a: AskWaitInfo, b: AskWaitInfo): boolean {
  return (
    a.cause === b.cause &&
    a.reason === b.reason &&
    a.attempt === b.attempt &&
    a.delayMs === b.delayMs &&
    a.retryAfterMs === b.retryAfterMs
  );
}
const WORKFLOW_STALL_NOTIFY_AFTER_MS = 20 * 60_000;
export interface WorkflowClock { now?: () => number; schedule?: (callback: () => void, delayMs: number) => () => void; }
interface RunStallClockOptions extends WorkflowClock { afterMs?: number; onStalled: (info: RunStallInfo) => void; }
export interface RunStallClock { noteSuccess(): void; noteRetryScheduled(reason: string): void; noteCap(cap: number): void; dispose(): void; }
export function createRunStallClock(options: RunStallClockOptions): RunStallClock {
  const now = options.now ?? Date.now;
  const schedule = options.schedule ?? defaultSchedule;
  const afterMs = options.afterMs ?? WORKFLOW_STALL_NOTIFY_AFTER_MS;
  let lastSuccessAt = now();
  let notified = false;
  let cancelTimer: (() => void) | undefined;
  let cap: number | undefined;
  const reasons = new Map<string, number>();
  let disposed = false;
  const dominantReason = (): string | undefined => {
    let best: string | undefined;
    let bestCount = 0;
    for (const [reason, count] of reasons) {
      if (count > bestCount) {
        best = reason;
        bestCount = count;
      }
    }
    return best;
  };
  const fire = (): void => {
    cancelTimer = undefined;
    if (disposed || notified) return;
    const sinceMs = now() - lastSuccessAt;
    if (sinceMs < afterMs) {
      cancelTimer = schedule(fire, afterMs - sinceMs);
      return;
    }
    if (reasons.size === 0) return;
    notified = true;
    const reason = dominantReason();
    options.onStalled({ sinceMs, ...(reason === undefined ? {} : { reason }), ...(cap === undefined ? {} : { cap }), });
  };
  return {
    noteSuccess: () => {
      if (disposed) return;
      lastSuccessAt = now();
      notified = false;
      reasons.clear();
      cancelTimer?.();
      cancelTimer = undefined;
    },
    noteRetryScheduled: (reason) => {
      if (disposed || notified) return;
      reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
      if (cancelTimer !== undefined) return;
      cancelTimer = schedule(fire, Math.max(0, afterMs - (now() - lastSuccessAt)));
    },
    noteCap: (next) => {
      cap = next;
    },
    dispose: () => {
      disposed = true;
      cancelTimer?.();
      cancelTimer = undefined;
    },
  };
}
const defaultSchedule = (callback: () => void, delayMs: number): (() => void) => {
  const timer = setTimeout(callback, delayMs);
  if (typeof timer === "object" && timer !== null && "unref" in timer) timer.unref();
  return () => clearTimeout(timer);
};
