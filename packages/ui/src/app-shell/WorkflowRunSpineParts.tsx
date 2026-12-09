import { useId, type CSSProperties } from "react";
import { Repeat2Icon } from "lucide-react";
import { cn } from "@/components/lib/utils.js";
import { STATUS_DOT } from "@/components/workflow-graph/run-status-presentation.js";
import type { StepRunStatus } from "@/components/workflow-graph/types.js";
import type { TimelineInk, TimelinePill, TimelineStation } from "@/components/workflow-timeline/timeline-model.js";
import { LaneGlyph, agentColor } from "@/components/workflow-timeline/WorkflowAgentPill.js";
import { MarchLight } from "@/components/workflow-timeline/WorkflowMarchLight.js";
import type { SpineSection } from "@/app-shell/workflowRunSpine.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
export function WorkflowPillStepCounts({ asks, reads }: { asks: number; reads: number; }) {
    const { intl } = useLCodeIntl();
    const counts: string[] = [];
    if (asks > 0) {
        counts.push(intl.formatMessage({ id: "chat.toolCall.workflow.graph.card.tasks" }, { count: asks }));
    }
    if (reads > 0) {
        counts.push(intl.formatMessage({ id: "chat.toolCall.workflow.graph.card.reads" }, { count: reads }));
    }
    if (counts.length === 0)
        return null;
    return (<span className="shrink-0 font-mono text-ui-xs tabular-nums text-foreground-subtlest">
      {counts.join(" \u00B7 ")}
    </span>);
}
const CLUSTER_MAX = 3;
const TRACK_X = 21;
const TRACK_GAP = 12;
function SpineRail({ from, ink, position, to, track = 0, }: { ink: TimelineInk; position: "above" | "below" | "full"; track?: number; from?: number; to?: number; }) {
    const style: CSSProperties = {};
    if (track > 0)
        style.left = (ink === "march" ? TRACK_X - 0.75 : TRACK_X - 0.5) + TRACK_GAP * track;
    if (from !== undefined)
        style.top = from;
    if (to !== undefined)
        style.bottom = to;
    return (<span aria-hidden className={cn("wf-ink absolute rounded-full", ink === "march" ? "left-[20.25px] w-[1.5px]" : "left-[20.5px] w-px", position === "above" ? "top-0 h-3" : position === "below" ? "bottom-0 top-6" : "inset-y-0", ink !== "march" && "bg-foreground-subtlest", ink === "march" && "wf-spine-march")} data-rail-ink={ink} data-rail-position={position} data-rail-track={track} data-testid="workflow-run-spine-rail" style={Object.keys(style).length === 0 ? undefined : style}/>);
}
function SpineCurve({ at, ink, kind, track, }: { kind: "fork" | "merge"; track: number; ink: TimelineInk; at: "top" | "bottom"; }) {
    const lightId = useId();
    const x = TRACK_X - 0.5 + TRACK_GAP * track;
    const main = TRACK_X - 0.5;
    const path = kind === "fork"
        ? `M${main},0 V1 C${main},8 ${x},5 ${x},13`
        : `M${x},0 C${x},8 ${main},5 ${main},13`;
    const from = kind === "fork" ? { x: main, y: 0 } : { x, y: 0 };
    const to = kind === "fork" ? { x, y: 13 } : { x: main, y: 13 };
    const width = x + 8;
    return (<svg aria-hidden className={cn("absolute left-0", at === "top" ? "top-0" : "bottom-0")} data-curve-ink={ink} data-curve-track={track} data-testid={`workflow-run-spine-${kind}`} height={13} viewBox={`0 0 ${width} 13`} width={width}>
      <path d={path} fill="none" stroke="var(--color-foreground-subtlest)" strokeLinecap="round" strokeWidth={1}/>
      {ink === "march" ? <MarchLight d={path} from={from} id={lightId} to={to}/> : null}
    </svg>);
}
export function SpinePieces({ section }: { section: SpineSection; }) {
    return (<>
      {section.rails.map((rail) => (<SpineRail key={`${rail.track}:${rail.position}`} {...rail}/>))}
      {section.curves.map((curve) => (<SpineCurve key={`${curve.kind}:${curve.track}`} {...curve}/>))}
    </>);
}
export function SpineLamp({ status, track = 0 }: { status: StepRunStatus; track?: number; }) {
    return (<span aria-hidden className={cn("wf-lamp absolute left-4 top-[13px] size-2.5 rounded-full", STATUS_DOT[status], status === "pending" && "bg-background", status === "running" && "wf-lamp-running motion-reduce:animate-none")} data-lamp={status} data-testid="workflow-run-phase-lamp" style={track === 0 ? undefined : { left: 16 + TRACK_GAP * track }}/>);
}
export function AvatarCluster({ pills, nameOf, }: { pills: readonly TimelinePill[]; nameOf: (pill: TimelinePill) => string; }) {
    if (pills.length === 0)
        return null;
    const shown = pills.slice(0, CLUSTER_MAX);
    const more = pills.length - shown.length;
    return (<span className="flex items-center gap-1" data-testid="workflow-run-phase-cluster">
      {shown.map((pill) => {
            const tinted = pill.laneClass === "agent";
            const color = tinted ? agentColor(pill.avatarIndex, nameOf(pill)) : undefined;
            return (<span className={cn("contents", tinted ? "text-[var(--wf-avatar)]" : "text-foreground-subtle")} key={pill.key} style={color === undefined ? undefined : { ["--wf-avatar" as string]: color }} title={nameOf(pill)}>
            <LaneGlyph className="size-4 shrink-0" avatarIndex={pill.avatarIndex} laneClass={pill.laneClass} name={nameOf(pill)} status={pill.status}/>
          </span>);
        })}
      {more > 0 ? (<span className="ml-1 font-mono text-ui-xs tabular-nums text-foreground-subtlest">
          +{more}
        </span>) : null}
    </span>);
}
export function Rounds({ station }: { station: TimelineStation; }) {
    const { intl } = useLCodeIntl();
    if (!station.onLoop || station.rounds === 0)
        return null;
    return (<span className="flex items-center gap-[3px]" data-testid="workflow-run-phase-rounds" title={intl.formatMessage({ id: "chat.toolCall.workflow.timeline.rounds" }, { count: station.rounds })}>
      <Repeat2Icon aria-hidden className="size-[11px]"/>
      <span>{station.rounds}</span>
    </span>);
}
