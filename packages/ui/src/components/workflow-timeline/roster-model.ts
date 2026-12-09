import type { StepRunStatus } from "@/components/workflow-graph/types.js";
import type { TimelinePill } from "./timeline-model.js";
export const ROSTER_THRESHOLD = 6;
export const ROSTER_PINS_CARD = 5;
export const ROSTER_PINS_PANE = 5;
export const STRAGGLER_LIMIT = 3;
export const ROSTER_DECK = 3;
export type RosterCounts = Record<StepRunStatus, number>;
export interface StationRoster { pinned: TimelinePill[]; rest: TimelinePill[]; counts: RosterCounts; total: number; }
export function pillStatusOf(pill: Pick<TimelinePill, "status">): StepRunStatus {
  return pill.status ?? "pending";
}
export function pillInstanceKey(pill: Pick<TimelinePill, "instance">): string | undefined {
  return pill.instance === undefined
    ? undefined
    : `${pill.instance.siteId}@${pill.instance.ordinal}`;
}
export function rosterCounts(pills: readonly TimelinePill[]): RosterCounts {
  const counts: RosterCounts = { cancelled: 0, done: 0, failed: 0, pending: 0, running: 0 };
  for (const pill of pills) counts[pillStatusOf(pill)] += 1;
  return counts;
}
export const ATTENTION_ORDER: readonly StepRunStatus[] = [ "failed", "running", "cancelled", "pending", "done", ];
const ATTENTION_RANK: Record<StepRunStatus, number> = { failed: 0, running: 1, cancelled: 2, pending: 3, done: 4, };
function byAttention(pills: readonly TimelinePill[]): TimelinePill[] {
  return pills
    .map((pill, index) => ({ index, pill }))
    .sort(
      (left, right) =>
        ATTENTION_RANK[pillStatusOf(left.pill)] - ATTENTION_RANK[pillStatusOf(right.pill)] ||
        left.index - right.index,
    )
    .map((entry) => entry.pill);
}
export function stationRoster(
  pills: readonly TimelinePill[],
  options: { pins: number },
): StationRoster | undefined {
  if (pills.length <= ROSTER_THRESHOLD) return undefined;
  const counts = rosterCounts(pills);
  const pinned: TimelinePill[] = [];
  const pin = (pill: TimelinePill) => {
    if (pinned.length < options.pins && !pinned.includes(pill)) pinned.push(pill);
  };
  for (const pill of pills) if (pillStatusOf(pill) === "failed") pin(pill);
  for (const pill of pills) if (pill.asking === true) pin(pill);
  if (counts.running <= STRAGGLER_LIMIT) {
    for (const pill of pills) if (pillStatusOf(pill) === "running") pin(pill);
  }
  for (const pill of pills) pin(pill);
  const rest = pills.filter((pill) => !pinned.includes(pill));
  return { counts, pinned, rest, total: pills.length };
}
export interface RosterMore { count: number; deck: TimelinePill[]; failed: number; }
export function rosterMore(roster: StationRoster, deck: number = ROSTER_DECK): RosterMore {
  const pinnedFailed = roster.pinned.filter((pill) => pillStatusOf(pill) === "failed").length;
  return { count: roster.rest.length, deck: byAttention(roster.rest).slice(0, deck), failed: roster.counts.failed - pinnedFailed, };
}
export interface RollGroup { status: StepRunStatus; pills: TimelinePill[]; }
export function rosterRoll(roster: StationRoster): RollGroup[] {
  return ATTENTION_ORDER.map((status) => ({ pills: roster.rest.filter((pill) => pillStatusOf(pill) === status), status, })).filter((group) => group.pills.length > 0);
}
