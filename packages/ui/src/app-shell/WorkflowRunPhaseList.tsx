import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRightIcon, CircleHelpIcon } from "lucide-react";
import type { WorkflowRunPendingQuestion, WorkflowRunState } from "@lcode/shared/lcode-protocol-v4";
import { cn } from "@/components/lib/utils.js";
import { laneDisplayName } from "@/components/workflow-graph/lane-name.js";
import { phaseDisplayName } from "@/components/workflow-graph/phase-name.js";
import type { WorkflowCausalityGraphData } from "@/components/workflow-graph/types.js";
import { pillActivity, type TimelinePill, type WorkflowTimelineModel } from "@/components/workflow-timeline/timeline-model.js";
import { ROSTER_PINS_PANE, ROSTER_THRESHOLD, pillInstanceKey, rosterCounts, rosterMore, rosterRoll, stationRoster } from "@/components/workflow-timeline/roster-model.js";
import { WorkflowAgentPill, type WorkflowAgentPillOpen } from "@/components/workflow-timeline/WorkflowAgentPill.js";
import { WorkflowMoreRow } from "@/components/workflow-timeline/WorkflowMoreRow.js";
import { WorkflowRoll } from "@/components/workflow-timeline/WorkflowRoll.js";
import { RosterMeter } from "@/components/workflow-timeline/WorkflowRosterParts.js";
import { WorkflowRunQuestionRow } from "@/app-shell/WorkflowRunQuestionRow.js";
import { WorkflowRunCoverageNotice } from "@/app-shell/WorkflowRunCoverageNotice.js";
import { AvatarCluster, Rounds, SpineLamp, SpinePieces, WorkflowPillStepCounts } from "@/app-shell/WorkflowRunSpineParts.js";
import { spineSections } from "@/app-shell/workflowRunSpine.js";
import type { WorkflowActorInstance } from "@/app-shell/workflowRunPanel.js";
import { useLCodeIntl } from "@/i18n/IntlProvider.js";
import { useNowTicker } from "@/components/workflow-graph/use-now-ticker.js";
import { WorkflowConnectionNotice } from "@/components/workflow-timeline/WorkflowExecutionActivity.js";
import { workflowActivityNeedsClock } from "@/components/workflow-timeline/timeline-activity.js";
const QUESTION_TICK_MS = 30000;
const LANDING_MS = 1200;
function questionKey(question: WorkflowRunPendingQuestion): string | undefined {
    return question.actorSiteId === undefined || question.actorOrdinal === undefined
        ? undefined
        : `${question.actorSiteId}@${question.actorOrdinal}`;
}
const pillKey = pillInstanceKey;
export const WorkflowRunPhaseList = memo(function WorkflowRunPhaseList({ graph, landing, model, onOpenActor, onOpenWorkspace, pendingQuestions, run, }: {
    graph: WorkflowCausalityGraphData;
    model: WorkflowTimelineModel;
    run: WorkflowRunState | undefined;
    pendingQuestions: readonly WorkflowRunPendingQuestion[];
    onOpenActor?: (instance: WorkflowActorInstance) => void;
    onOpenWorkspace?: (phaseId: string) => void;
    landing?: { phaseId: string; key: string; };
}) {
    const { intl } = useLCodeIntl();
    const format = intl.formatMessage.bind(intl);
    const runningKey = model.stations
        .filter((station) => station.status === "running")
        .map((station) => station.id)
        .join("\0");
    const runningIds = useMemo(() => (runningKey === "" ? [] : runningKey.split("\0")), [runningKey]);
    const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(runningIds));
    useEffect(() => {
        setOpen((previous) => runningIds.every((id) => previous.has(id)) ? previous : new Set([...previous, ...runningIds]));
    }, [runningIds]);
    const toggle = useCallback((id: string) => {
        setOpen((previous) => {
            const next = new Set(previous);
            if (next.has(id))
                next.delete(id);
            else
                next.add(id);
            return next;
        });
    }, []);
    const [listed, setListed] = useState<ReadonlySet<string>>(() => new Set());
    const toggleListed = useCallback((id: string) => {
        setListed((previous) => {
            const next = new Set(previous);
            if (next.has(id))
                next.delete(id);
            else
                next.add(id);
            return next;
        });
    }, []);
    const rootRef = useRef<HTMLDivElement>(null);
    const landedOnceRef = useRef<string | undefined>(undefined);
    const [landed, setLanded] = useState<{ phaseId: string; key: string; } | undefined>(undefined);
    useEffect(() => {
        if (landing === undefined || landedOnceRef.current === landing.key)
            return undefined;
        landedOnceRef.current = landing.key;
        const { phaseId } = landing;
        setOpen((previous) => (previous.has(phaseId) ? previous : new Set([...previous, phaseId])));
        setListed((previous) => (previous.has(phaseId) ? previous : new Set([...previous, phaseId])));
        setLanded(landing);
        const timer = setTimeout(() => setLanded((current) => (current?.key === landing.key ? undefined : current)), LANDING_MS);
        return () => clearTimeout(timer);
    }, [landing]);
    useEffect(() => {
        if (landed === undefined)
            return;
        const root = rootRef.current;
        if (root === null)
            return;
        const section = [...root.querySelectorAll<HTMLElement>("[data-phase-id]")].find((candidate) => candidate.getAttribute("data-phase-id") === landed.phaseId);
        const head = section?.querySelector<HTMLElement>("[data-testid=\"workflow-run-phase-toggle\"]");
        if (head === undefined || head === null || typeof head.scrollIntoView !== "function")
            return;
        const reduced = typeof window !== "undefined" &&
            typeof window.matchMedia === "function" &&
            window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        head.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    }, [landed]);
    const hasActivityClock = model.stations.some((station) => station.pills.some((pill) => workflowActivityNeedsClock(pill.activity)));
    const now = useNowTicker(model.connection === undefined && (hasActivityClock || pendingQuestions.length > 0), hasActivityClock ? 1000 : QUESTION_TICK_MS);
    const questionsByInstance = useMemo(() => {
        const byKey = new Map<string, WorkflowRunPendingQuestion[]>();
        for (const question of pendingQuestions) {
            const key = questionKey(question);
            if (key === undefined)
                continue;
            const list = byKey.get(key) ?? [];
            list.push(question);
            byKey.set(key, list);
        }
        return byKey;
    }, [pendingQuestions]);
    const attachedKeys = useMemo(() => {
        const keys = new Set<string>();
        for (const station of model.stations) {
            for (const pill of station.pills) {
                const key = pillKey(pill);
                if (key !== undefined && pill.asking === true)
                    keys.add(key);
            }
        }
        return keys;
    }, [model]);
    const orphanQuestions = pendingQuestions.filter((question) => {
        const key = questionKey(question);
        return key === undefined || !attachedKeys.has(key);
    });
    const sections = spineSections(model);
    const nameOf = (pill: TimelinePill) => pill.runtimeName ?? laneDisplayName(pill.lane, format);
    const phaseNameOf = (phaseId: string) => {
        const station = model.stations.find((candidate) => candidate.id === phaseId);
        return station === undefined ? phaseId : phaseDisplayName(station.naming, format);
    };
    const openActor = (pill: TimelinePill, focusPhaseName?: string) => {
        const slot = pill.slot;
        if (onOpenActor === undefined || slot === undefined)
            return;
        const sessionId = pill.instance?.sessionId;
        onOpenActor({
            ordinal: slot.ordinal,
            ...(sessionId === undefined ? {} : { sessionId }),
            siteId: slot.siteId,
            status: pill.status === "running"
                ? "running"
                : pill.status === "done" || pill.status === "failed" || pill.status === "cancelled"
                    ? "completed"
                    : "waiting",
            ...(pill.runtimeName === undefined ? {} : { name: pill.runtimeName }),
            ...(focusPhaseName === undefined ? {} : { focusPhaseName }),
        });
    };
    const pillProps = (pill: TimelinePill, focusPhaseName?: string) => {
        const label = nameOf(pill);
        const openable = onOpenActor !== undefined && pill.slot !== undefined;
        const workspacePhaseId = onOpenWorkspace === undefined ? undefined : pill.workspace?.phaseId;
        const open: WorkflowAgentPillOpen | undefined = openable
            ? {
                data: {
                    "data-agent-key": pillKey(pill) ?? "",
                    "data-agent-session-id": pill.instance?.sessionId ?? "",
                    "data-agent-status": pill.status ?? "pending",
                },
                label: format({ id: "chat.toolCall.workflow.timeline.openAgent" }, { name: label }),
                onOpen: () => openActor(pill, focusPhaseName),
                testId: "workflow-run-agent-open",
            }
            : workspacePhaseId !== undefined
                ? {
                    data: { "data-phase-id": workspacePhaseId },
                    label: format({ id: "chat.toolCall.workflow.timeline.openScript" }, { phase: phaseNameOf(workspacePhaseId) }),
                    onOpen: () => onOpenWorkspace?.(workspacePhaseId),
                    testId: "workflow-run-workspace-open",
                }
                : undefined;
        return {
            avatarIndex: pill.avatarIndex,
            activityNow: now,
            ...(pill.activity === undefined ? {} : { activity: pill.activity }),
            laneClass: pill.laneClass,
            name: label,
            status: pill.status,
            title: label,
            ...(open === undefined ? {} : { open }),
        };
    };
    const renderPill = (pill: TimelinePill, focusPhaseName?: string) => {
        const activity = pillActivity(graph, run, pill);
        const key = pillKey(pill);
        const questions = key === undefined || pill.asking !== true ? [] : (questionsByInstance.get(key) ?? []);
        return (<div className="flex min-w-0 flex-col" key={pill.key}>
        <WorkflowAgentPill {...pillProps(pill, focusPhaseName)}>
          <WorkflowPillStepCounts asks={activity.asks} reads={activity.reads}/>
        </WorkflowAgentPill>
        
        {questions.map((question) => (<WorkflowRunQuestionRow className="ml-[26px]" key={question.qid} now={now} question={question}/>))}
      </div>);
    };
    return (<div className="wf-motion flex min-h-0 flex-1 flex-col overflow-auto pb-3 pt-2.5" data-testid="workflow-run-phases" ref={rootRef}>
      {model.connection === undefined ? null : (<div className="px-3 pb-2"><WorkflowConnectionNotice connection={model.connection}/></div>)}
      {run?.truncated === true ? <WorkflowRunCoverageNotice /> : null}
      {model.stations.map((station, index) => {
            const expanded = open.has(station.id);
            const name = phaseDisplayName(station.naming, format);
            const status = station.status ?? "pending";
            const pending = status === "pending";
            const spine = sections[index] ?? { curves: [], rails: [] };
            const indent = station.track === 0 ? undefined : { paddingLeft: 39 + 12 * station.track };
            const roster = stationRoster(station.pills, { pins: ROSTER_PINS_PANE });
            return (<section className="relative" data-phase-id={station.id} data-phase-landed={landed?.phaseId === station.id ? "true" : undefined} data-phase-open={expanded ? "true" : "false"} data-phase-status={status} data-phase-track={station.track} data-testid="workflow-run-phase" key={station.id}>
            <SpinePieces section={spine}/>
            <button aria-expanded={expanded} aria-label={intl.formatMessage({
                    id: expanded
                        ? "chat.toolCall.workflow.run.phase.collapse"
                        : "chat.toolCall.workflow.run.phase.expand",
                }, { name })} className={cn("wf-station-open relative flex h-9 w-full items-center gap-2 pl-[39px] pr-3 text-left outline-none transition-colors hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring/40", landed?.phaseId === station.id && "wf-landed")} data-testid="workflow-run-phase-toggle" key={landed?.phaseId === station.id ? landed.key : "head"} onClick={() => toggle(station.id)} style={indent} type="button">
              <SpineLamp status={status} track={station.track}/>
              <span className={cn("min-w-0 flex-1 truncate text-ui-base", pending ? "text-foreground-subtle" : "font-medium text-foreground")}>
                {name}
              </span>
              <span className="flex shrink-0 items-center gap-2.5 font-mono text-ui-xs tabular-nums text-foreground-subtlest">
                {expanded ? null : station.pills.length > ROSTER_THRESHOLD ? (<RosterMeter counts={rosterCounts(station.pills)} mini/>) : (<AvatarCluster nameOf={nameOf} pills={station.pills}/>)}
                {station.fraction === undefined ? null : (<span data-testid="workflow-run-phase-fraction">
                    {station.fraction.settled}/{station.fraction.observed}
                  </span>)}
                <Rounds station={station}/>
                <ChevronRightIcon aria-hidden className={cn("size-3.5 transition-transform", expanded && "rotate-90")}/>
              </span>
            </button>
            {expanded ? (<div className="wf-unfold flex flex-col gap-1.5 pb-3 pl-[39px] pr-3 pt-0.5" style={indent}>
                {roster === undefined ? (station.pills.map((pill) => renderPill(pill, station.naming.name))) : (<>
                    <div className="flex flex-col gap-1.5" data-testid="workflow-roster-pins">
                      {roster.pinned.map((pill) => renderPill(pill, station.naming.name))}
                    </div>
                    <WorkflowMoreRow door={{ open: listed.has(station.id), tally: rosterCounts(roster.rest), }} more={rosterMore(roster)} onOpen={() => toggleListed(station.id)}/>
                    {listed.has(station.id) ? (<WorkflowRoll groups={rosterRoll(roster)} renderRow={(pill, enterDelayMs) => (<WorkflowAgentPill enterDelayMs={enterDelayMs} key={pill.key} size="row" {...pillProps(pill, station.naming.name)}>
                            
                            {pill.asking === true ? (<CircleHelpIcon aria-hidden className="size-3 shrink-0 text-warning" data-testid="workflow-roll-asking"/>) : null}
                          </WorkflowAgentPill>)}/>) : null}
                  </>)}
              </div>) : null}
          </section>);
        })}
      {orphanQuestions.length === 0 ? null : (<div className="flex flex-col gap-1 pl-[39px] pr-3 pt-2" data-testid="workflow-run-orphan-questions">
          <span className="text-ui-xs font-medium text-foreground-subtle">
            {intl.formatMessage({ id: "chat.toolCall.workflow.run.questions.title" })}
          </span>
          {orphanQuestions.map((question) => (<WorkflowRunQuestionRow key={question.qid} now={now} question={question} showAsker/>))}
        </div>)}
    </div>);
});
