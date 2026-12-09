import type { WorkflowRunState } from "@lcode/shared/lcode-protocol-v4";
import { workflowPillActivity, type WorkflowPillActivity, type WorkflowTimelineDisplay } from "./timeline-activity.js";
import { laneRefsById, type LaneRef } from "@/components/workflow-graph/lane-name.js";
import { collapseStatuses, liveParticipantView, participantStatus, participantsOfPhase, withImplicitPhase } from "@/components/workflow-graph/participant-model.js";
import { phaseBinder } from "@/components/workflow-graph/instance-phases.js";
import { workflowRunNodeIndex } from "@/components/workflow-graph/run-node-index.js";
import type { PhaseNaming } from "@/components/workflow-graph/phase-name.js";
import { phaseMembers } from "@/components/workflow-graph/phase-model.js";
import { workflowRunOverlay } from "@/components/workflow-graph/run-status.js";
import { laneClassOf, type LaneClass, type StepRunStatus, type WorkflowCausalityGraphData } from "@/components/workflow-graph/types.js";
import { assignAirLanes, bandOf, foldPhaseBands, foldPhaseEdges, trackOf, type RailSpec, type TimelineRailKind } from "./timeline-bands.js";
import { isCurrentPhase, nodesBySiteOf, observePhase, phaseEntryFor, siteIdsOf } from "./timeline-observation.js";
export type TimelineInk = "faint" | "strong" | "march";
export type { TimelineRailKind } from "./timeline-bands.js";
export { arcLaneCount, assignArcLanes } from "./timeline-bands.js";
export interface TimelinePill {
    key: string;
    lane: LaneRef;
    laneClass: LaneClass;
    runtimeName?: string;
    avatarIndex?: number;
    status: StepRunStatus | undefined;
    instance?: { siteId: string; ordinal: number; sessionId?: string; };
    slot?: { siteId: string; ordinal: number; };
    workspace?: { phaseId: string; };
    stepIds: string[];
    asking?: true;
    activity?: WorkflowPillActivity;
}
export interface TimelineStation {
    id: string;
    naming: PhaseNaming;
    pills: TimelinePill[];
    status: StepRunStatus | undefined;
    visited: boolean;
    rounds: number;
    onLoop: boolean;
    track: number;
    fraction?: { settled: number; observed: number; };
    typing?: true;
}
export interface TimelineRail { from: number; to: number; ink: TimelineInk; kind?: TimelineRailKind; }
export interface TimelineArc { from: number; to: number; lane: number; ink: TimelineInk; air: number; }
export interface TimelineTrack { stations: number[]; entry: TimelineInk; exit: TimelineInk; }
export interface TimelineBand { from: number; to: number; pred?: number; join?: number; tracks: TimelineTrack[]; }
export interface WorkflowTimelineModel {
    stations: TimelineStation[];
    rails: TimelineRail[];
    arcs: TimelineArc[];
    bands: TimelineBand[];
    runningIndex: number | undefined;
    live: boolean;
    draft?: { agents: number; };
    connection?: "syncing" | "stale";
}
function stationStatus(run: WorkflowRunState | undefined, nodeStatus: StepRunStatus | undefined, current: boolean, entered: boolean): StepRunStatus | undefined {
    if (run === undefined)
        return undefined;
    if (nodeStatus === "running" || nodeStatus === "failed" || nodeStatus === "cancelled") {
        return nodeStatus;
    }
    const live = run.status === "running" || run.status === "pending";
    if (current && live)
        return "running";
    if (current) {
        if (run.status === "completed")
            return "done";
        return run.status === "stopped" ? "cancelled" : "failed";
    }
    if (nodeStatus !== undefined)
        return nodeStatus;
    return entered ? "done" : "pending";
}
export function buildWorkflowTimeline(input: WorkflowCausalityGraphData, run: WorkflowRunState | undefined, display: WorkflowTimelineDisplay = {}): WorkflowTimelineModel {
    const graph = withImplicitPhase(input);
    const phases = graph.phases ?? [];
    const index = new Map(phases.map((phase, i) => [phase.id, i]));
    const members = phaseMembers(graph);
    const overlay = workflowRunOverlay(run, graph);
    const live = liveParticipantView(graph, run);
    const binder = phaseBinder(graph, run);
    const nodeIndex = workflowRunNodeIndex(run?.nodes);
    const nodesBySite = nodesBySiteOf(run);
    const laneRefs = laneRefsById(graph.lanes);
    const siteByStep = new Map(graph.steps.map((step) => [step.id, step.source ?? step.id]));
    const sessionByInstance = new Map((run?.actors ?? []).map((actor) => [`${actor.siteId}@${actor.ordinal}`, actor.sessionId]));
    const askingInstances = new Set((run?.pendingQuestions ?? [])
        .filter((question) => question.actorSiteId !== undefined && question.actorOrdinal !== undefined)
        .map((question) => `${question.actorSiteId}@${question.actorOrdinal}`));
    const edges: { from: number; to: number; }[] = [];
    const seen = new Set<string>();
    for (const edge of graph.phaseEdges ?? []) {
        const from = index.get(edge.from);
        const to = index.get(edge.to);
        if (from === undefined || to === undefined || from === to)
            continue;
        const key = `${from}>${to}`;
        if (seen.has(key))
            continue;
        seen.add(key);
        edges.push({ from, to });
    }
    const folded = foldPhaseBands(phases.length, phases.map((phase) => (phase.alongside ?? []).flatMap((id) => {
        const at = index.get(id);
        return at === undefined ? [] : [at];
    })));
    const fold = foldPhaseEdges(phases.length, folded, edges);
    const arcPairs = [...fold.arcs].sort((left, right) => Math.abs(left.from - left.to) - Math.abs(right.from - right.to));
    const onLoop = new Set<number>();
    for (const arc of arcPairs) {
        if (arc.to >= arc.from)
            continue;
        for (const end of [arc.from, arc.to]) {
            const band = bandOf(folded, end);
            if (band === undefined)
                onLoop.add(end);
            else
                for (let i = band.from; i <= band.to; i += 1)
                    onLoop.add(i);
        }
    }
    const avatarIndexes = new Map<string, number>();
    const stations: TimelineStation[] = phases.map((phase, i) => {
        const memberSteps = members.get(phase.id) ?? [];
        const observed = observePhase(nodesBySite, siteIdsOf(memberSteps), phaseEntryFor(run, phase.name), (node) => binder.has(phase.id, node.phaseName));
        const pills: TimelinePill[] = participantsOfPhase(live.graph, phase.id).map((participant) => {
            const instance = live.instances[participant.id];
            const lane = laneRefs.get(participant.lane) ?? { id: participant.lane, laneClass: laneClassOf(participant.lane), };
            const status = run === undefined
                ? undefined
                : (participantStatus(participant, overlay.statuses, live.participantStatuses) ??
                    "pending");
            const sessionId = instance === undefined
                ? undefined
                : sessionByInstance.get(`${participant.lane}@${instance.ordinal}`);
            const slot = run !== undefined && lane.laneClass === "agent"
                ? { ordinal: instance?.ordinal ?? (participant.member?.index ?? 0) + 1, siteId: participant.lane, }
                : undefined;
            const avatarKey = `${participant.lane}@${instance?.ordinal ?? (participant.member?.index ?? 0) + 1}`;
            if (lane.laneClass === "agent" && !avatarIndexes.has(avatarKey)) {
                avatarIndexes.set(avatarKey, avatarIndexes.size);
            }
            const sites = new Set(participant.steps.map((id) => siteByStep.get(id) ?? id));
            const nodes = [...sites].flatMap((site) => (lane.laneClass === "agent"
                ? nodeIndex.forActor(site, participant.lane, slot?.ordinal)
                : (nodesBySite.get(site) ?? [])).filter((node) => binder.has(phase.id, node.phaseName)));
            const asking = instance !== undefined &&
                askingInstances.has(`${participant.lane}@${instance.ordinal}`) &&
                nodes.some((node) => node.phase !== "settled" && node.phase !== "paused");
            const activity = run === undefined || lane.laneClass !== "agent"
                ? undefined
                : workflowPillActivity(nodes, run, instance !== undefined, asking, display);
            return {
                ...(lane.laneClass === "agent" ? { avatarIndex: avatarIndexes.get(avatarKey)! } : {}),
                key: participant.id,
                lane,
                laneClass: lane.laneClass,
                ...(instance?.name === undefined ? {} : { runtimeName: instance.name }),
                status,
                ...(instance === undefined
                    ? {}
                    : {
                        instance: {
                            ordinal: instance.ordinal,
                            siteId: participant.lane,
                            ...(sessionId === undefined ? {} : { sessionId }),
                        },
                    }),
                ...(slot === undefined ? {} : { slot }),
                ...(run !== undefined && lane.laneClass === "workspace"
                    ? { workspace: { phaseId: phase.id } }
                    : {}),
                stepIds: [...participant.steps],
                ...(asking ? { asking: true as const } : {}),
                ...(activity === undefined ? {} : { activity }),
            };
        });
        return {
            id: phase.id,
            naming: { id: phase.id, ...(phase.name === undefined ? {} : { name: phase.name }) },
            pills,
            status: stationStatus(run, collapseStatuses(memberSteps.map((step) => step.id), overlay.statuses), isCurrentPhase(run, phase.name), observed.entered),
            visited: observed.visited,
            rounds: observed.rounds,
            onLoop: onLoop.has(i),
            track: trackOf(folded, i),
            ...(observed.observed === 0
                ? {}
                : { fraction: { observed: observed.observed, settled: observed.settled } }),
        };
    });
    const visited = (i: number): boolean => stations[i]?.visited === true;
    let runningIndex: number | undefined;
    for (let i = stations.length - 1; i >= 0; i -= 1) {
        if (stations[i]?.status === "running") {
            runningIndex = i;
            break;
        }
    }
    const rails: TimelineRail[] = fold.rails.map((rail: RailSpec) => ({
        from: rail.from,
        ink: visited(rail.from) && visited(rail.to) ? ("strong" as TimelineInk) : "faint",
        ...(rail.kind === undefined ? {} : { kind: rail.kind }),
        to: rail.to,
    }));
    const lanes = assignAirLanes(arcPairs);
    const arcs: TimelineArc[] = arcPairs.map((arc, at) => {
        const back = arc.to < arc.from;
        const strong = back
            ? visited(arc.from) && (stations[arc.to]?.rounds ?? 0) >= 2
            : visited(arc.from) && visited(arc.to);
        return {
            air: arc.air,
            from: arc.from,
            ink: strong ? "strong" : "faint",
            lane: lanes[at] ?? 0,
            to: arc.to,
        };
    });
    for (let r = 0; r < stations.length; r += 1) {
        if (stations[r]?.status !== "running")
            continue;
        const entry = bandOf(folded, r)?.from ?? r;
        const reentry = arcs.find((arc) => arc.to === entry && arc.from > arc.to && visited(arc.from) && stations[r]!.rounds >= 2);
        if (reentry !== undefined) {
            reentry.ink = "march";
            continue;
        }
        const inbound = rails.filter((rail) => rail.to === r && rail.kind !== "twin" && visited(rail.from));
        if (inbound.length > 0) {
            for (const rail of inbound)
                rail.ink = "march";
            continue;
        }
        const landing = arcs.find((arc) => arc.to === r && visited(arc.from));
        if (landing !== undefined)
            landing.ink = "march";
    }
    const railInk = (from: number, to: number): TimelineInk => rails.find((rail) => rail.from === from && rail.to === to && rail.kind !== "twin")?.ink ??
        "faint";
    const bands: TimelineBand[] = fold.bands.map((band) => ({
        from: band.from,
        ...(band.join === undefined ? {} : { join: band.join }),
        ...(band.pred === undefined ? {} : { pred: band.pred }),
        to: band.to,
        tracks: band.tracks.map((members) => {
            const head = members[0]!;
            const tail = members[members.length - 1]!;
            return {
                entry: band.pred === undefined
                    ? ((visited(head) ? "strong" : "faint") as TimelineInk)
                    : railInk(band.pred, head),
                exit: band.join === undefined
                    ? ((visited(tail) ? "strong" : "faint") as TimelineInk)
                    : railInk(tail, band.join),
                stations: [...members],
            };
        }),
    }));
    const connection = display.syncing ? "syncing" : display.stale ? "stale" : undefined;
    return {
        arcs,
        bands,
        live: run !== undefined,
        rails,
        runningIndex,
        stations,
        ...(connection === undefined ? {} : { connection }),
    };
}
export function pillActivity(graph: WorkflowCausalityGraphData, run: WorkflowRunState | undefined, pill: TimelinePill): { label: string; asks: number; reads: number; activity?: WorkflowPillActivity; } {
    const stepsById = new Map(graph.steps.map((step) => [step.id, step]));
    const statuses = run === undefined ? {} : workflowRunOverlay(run, graph).statuses;
    let asks = 0;
    let reads = 0;
    let running: string | undefined;
    let done: string | undefined;
    let first: string | undefined;
    for (const id of pill.stepIds) {
        const step = stepsById.get(id);
        if (step === undefined)
            continue;
        if (step.kind === "world-read")
            reads += 1;
        else
            asks += 1;
        first ??= step.label;
        const status = statuses[id];
        if (status === "running")
            running ??= step.label;
        else if (status === "done" || status === "failed" || status === "cancelled")
            done = step.label;
    }
    return { asks, label: running ?? done ?? first ?? "", reads, ...(pill.activity === undefined ? {} : { activity: pill.activity }), };
}
