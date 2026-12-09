import type { CSSProperties, ReactNode } from "react";
import { ArrowUpRightIcon, CircleCheckIcon, CircleHelpIcon, CircleSlashIcon, CircleXIcon, LoaderCircleIcon, TerminalIcon } from "lucide-react";
import { cn } from "@/components/lib/utils.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import type { LaneClass, StepRunStatus } from "@/components/workflow-graph/types.js";
import { WorkflowAgentFace, agentColor } from "@/components/workflow-timeline/WorkflowAgentFace.js";
import type { WorkflowPillActivity } from "./timeline-activity.js";
import { WorkflowExecutionActivity, workflowActivityText } from "./WorkflowExecutionActivity.js";
export { agentColor, avatarColor } from "@/components/workflow-timeline/WorkflowAgentFace.js";
export function LaneGlyph({ laneClass, className, avatarIndex, name, status, }: { laneClass: LaneClass; className?: string; name: string; avatarIndex?: number | undefined; status?: StepRunStatus | undefined; }) {
    if (laneClass === "agent") {
        return (<WorkflowAgentFace avatarIndex={avatarIndex} className={className} name={name} status={status}/>);
    }
    const Glyph = laneClass === "workspace" ? TerminalIcon : CircleHelpIcon;
    return <Glyph aria-hidden className={className}/>;
}
export function PillStatusMark({ status }: { status: StepRunStatus | undefined; }) {
    const { intl } = useLCodeIntl();
    if (status === undefined || status === "pending")
        return null;
    const label = intl.formatMessage({ id: `chat.toolCall.workflow.graph.status.${status}` });
    return (<span aria-label={label} className={cn("wf-mark flex size-3.5 shrink-0 items-center justify-center", status === "running" && "text-foreground-subtle", status === "done" && "text-foreground-subtle", status === "cancelled" && "text-foreground-subtle", status === "failed" && "text-destructive")} data-testid="workflow-pill-status" key={status} role="img" title={label}>
      {status === "running" ? (<LoaderCircleIcon aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none"/>) : status === "done" ? (<CircleCheckIcon aria-hidden className="size-3.5"/>) : status === "cancelled" ? (<CircleSlashIcon aria-hidden className="size-3.5"/>) : (<CircleXIcon aria-hidden className="size-3.5"/>)}
    </span>);
}
export interface WorkflowAgentPillOpen { onOpen: () => void; label: string; testId?: string; data?: Record<`data-${string}`, string>; }
export function WorkflowAgentPill({ children, activity, activityNow = 0, avatarIndex, className, enterDelayMs, inertTitle, laneClass, name, open, size = "md", status, title, trailing, }: {
    avatarIndex?: number | undefined;
    activity?: WorkflowPillActivity;
    activityNow?: number;
    enterDelayMs?: number;
    name: string;
    laneClass: LaneClass;
    status: StepRunStatus | undefined;
    title?: string;
    className?: string;
    open?: WorkflowAgentPillOpen;
    inertTitle?: string;
    children?: ReactNode;
    trailing?: ReactNode;
    size?: "md" | "row";
}) {
    const { intl } = useLCodeIntl();
    const activityText = activity === undefined
        ? undefined
        : workflowActivityText(activity, intl.formatMessage.bind(intl), activityNow, true);
    const tinted = laneClass === "agent";
    const style = {
        ...(tinted ? { "--wf-avatar": agentColor(avatarIndex, name) } : {}),
        ...(enterDelayMs === undefined || enterDelayMs <= 0
            ? {}
            : { animationDelay: `${enterDelayMs}ms`, animationFillMode: "backwards" as const }),
    } as CSSProperties;
    const settled = status !== undefined && status !== "pending";
    const hasMark = settled;
    const hasTail = hasMark || open !== undefined;
    const Root = open === undefined ? "span" : "button";
    const body = (<>
      <LaneGlyph laneClass={laneClass} name={name} avatarIndex={avatarIndex} status={status} className={cn("shrink-0", tinted ? (size === "row" ? "size-6" : "size-8") : size === "row" ? "size-3.5" : "size-4", tinted ? "text-[var(--wf-avatar)]" : "text-foreground-subtle")}/>
      <span className={cn("wf-pill-name min-w-0 flex-1", activityText === undefined ? "truncate" : "flex flex-col justify-center leading-none", activityText !== undefined && size !== "row" && "gap-0.5", settled ? "text-foreground" : "text-foreground-subtle")}>
        <span className="truncate">{name}</span>
        {activityText === undefined ? null : (<span className="truncate text-ui-xs leading-none text-foreground-subtle" data-testid="workflow-activity-summary">
            {activityText}
          </span>)}
      </span>
      {children}
      {hasTail ? (<span className="wf-pill-tail grid size-3.5 shrink-0 place-items-center [&>*]:col-start-1 [&>*]:row-start-1" data-testid="workflow-pill-tail">
          <PillStatusMark status={status}/>
          {open === undefined ? null : (<span aria-hidden className="wf-pill-go flex size-3.5 items-center justify-center text-foreground-subtlest" data-testid={open.testId ?? "workflow-pill-open"} {...open.data}>
              <ArrowUpRightIcon className="size-3.5"/>
            </span>)}
        </span>) : null}
      {trailing}
    </>);
    const pill = (<Root aria-label={open?.label} className={cn("wf-pill wf-agent-pill wf-arrive flex rounded-full min-w-0 items-center", size === "row" ? "h-6 pr-1.5 text-ui-sm" : "h-8 bg-surface pr-2.5 text-ui-sm", tinted
            ? size === "row"
                ? "gap-1 pl-0"
                : "gap-1 pl-0.5"
            : size === "row"
                ? "gap-1.5 pl-1"
                : "gap-2 pl-2", open !== undefined &&
            "wf-pill-open cursor-pointer text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/40", activity !== undefined && "flex-1", className)} data-agent-open={open === undefined ? undefined : "true"} data-agent-status={status ?? "pending"} data-pill-size={size} data-testid="workflow-agent-pill" onClick={open?.onOpen} style={style} title={activityText === undefined
            ? (open === undefined ? (inertTitle ?? title ?? name) : (title ?? name))
            : `${title ?? name} · ${activityText}`} {...(open === undefined ? {} : { type: "button" as const })}>
      {body}
    </Root>);
    if (activity === undefined)
        return pill;
    return (<span className="flex min-w-0 items-center gap-0.5" data-testid="workflow-activity-pill" data-activity-kind={activity.kind}>
      {pill}
      <WorkflowExecutionActivity activity={activity} name={name} now={activityNow}/>
    </span>);
}
