import type { WorkflowRunState } from "@lcode/shared/lcode-protocol-v4";
import { phaseBinder } from "./instance-phases.js";
import { workflowRunNodeIndex } from "./run-node-index.js";
import { aggregateRunStatuses, statusOfRunNode } from "./run-status.js";
import { IMPLICIT_PHASE_ID, type StepRunStatus, type StepStatusTable, type WorkflowCausalityGraphData, type WorkflowHandoffData, type WorkflowParticipantData, type WorkflowPhaseData } from "./types.js";
export { IMPLICIT_PHASE_ID };
export function hasPhaseVocabulary(graph: WorkflowCausalityGraphData): boolean {
    return graph.phases !== undefined && graph.phases.length > 0;
}
export function withImplicitPhase(graph: WorkflowCausalityGraphData): WorkflowCausalityGraphData {
    if (hasPhaseVocabulary(graph))
        return graph;
    return {
        ...graph,
        exits: graph.sink !== undefined && graph.sink.length > 0 ? [IMPLICIT_PHASE_ID] : [],
        participants: graph.participants.map((participant) => ({ ...participant, phase: IMPLICIT_PHASE_ID, })),
        phaseEdges: [],
        phases: [{ id: IMPLICIT_PHASE_ID }],
        steps: graph.steps.map((step) => ({ ...step, phase: IMPLICIT_PHASE_ID })),
    };
}
export function participantsOfPhase(graph: WorkflowCausalityGraphData, phaseId: string): WorkflowParticipantData[] {
    return graph.participants.filter((participant) => participant.phase === phaseId);
}
export function participantById(graph: WorkflowCausalityGraphData, id: string): WorkflowParticipantData | undefined {
    return graph.participants.find((participant) => participant.id === id);
}
export function handoffsWithin(graph: WorkflowCausalityGraphData, ids: ReadonlySet<string>): WorkflowHandoffData[] {
    return graph.handoffs.filter((edge) => ids.has(edge.from) && ids.has(edge.to));
}
export function handoffsAround(graph: WorkflowCausalityGraphData, id: string): { incoming: WorkflowHandoffData[]; outgoing: WorkflowHandoffData[]; } {
    return { incoming: graph.handoffs.filter((edge) => edge.to === id), outgoing: graph.handoffs.filter((edge) => edge.from === id), };
}
export interface ParticipantCounts { asks: number; reads: number; }
export function participantCounts(graph: WorkflowCausalityGraphData, participant: WorkflowParticipantData): ParticipantCounts {
    const kinds = new Map(graph.steps.map((step) => [step.id, step.kind]));
    let asks = 0;
    let reads = 0;
    for (const id of participant.steps) {
        if (kinds.get(id) === "world-read")
            reads += 1;
        else
            asks += 1;
    }
    return { asks, reads };
}
export function participantRepeats(graph: WorkflowCausalityGraphData, participant: WorkflowParticipantData): boolean {
    const repeating = new Set(graph.steps.filter((step) => step.repeat !== undefined).map((step) => step.id));
    return participant.steps.some((id) => repeating.has(id));
}
export function collapseStatuses(stepIds: readonly string[], statuses: StepStatusTable | undefined): StepRunStatus | undefined {
    if (statuses === undefined)
        return undefined;
    const values: StepRunStatus[] = [];
    for (const id of stepIds) {
        const status = statuses[id];
        if (status !== undefined)
            values.push(status);
    }
    return aggregateRunStatuses(values);
}
export function participantStatus(participant: WorkflowParticipantData, statuses: StepStatusTable | undefined, participantStatuses?: Record<string, StepRunStatus>): StepRunStatus | undefined {
    return participantStatuses?.[participant.id] ?? collapseStatuses(participant.steps, statuses);
}
export function participantAlsoIn(graph: WorkflowCausalityGraphData, participant: WorkflowParticipantData): WorkflowPhaseData[] {
    const phases = new Set(graph.participants
        .filter((other) => other.lane === participant.lane && other.phase !== participant.phase)
        .map((other) => other.phase));
    return (graph.phases ?? []).filter((phase) => phases.has(phase.id));
}
export function instanceCardId(participantId: string, ordinal: number): string {
    return `${participantId}@${ordinal}`;
}
export interface ParticipantInstance { participant: string; ordinal: number; name?: string; bound?: true; }
export interface LiveParticipantView {
    graph: WorkflowCausalityGraphData;
    participantStatuses: Record<string, StepRunStatus>;
    instances: Record<string, ParticipantInstance>;
}
export function liveParticipantView(graph: WorkflowCausalityGraphData, run: WorkflowRunState | undefined): LiveParticipantView {
    if (run === undefined)
        return { graph, instances: {}, participantStatuses: {} };
    const siteOf = new Map(graph.steps.map((step) => [step.id, step.source ?? step.id]));
    const binder = phaseBinder(graph, run);
    const participantSites = new Map<string, ReadonlySet<string>>();
    const sitesOf = (participant: WorkflowParticipantData): ReadonlySet<string> => {
        let sites = participantSites.get(participant.id);
        if (sites === undefined) {
            sites = new Set(participant.steps.map((id) => siteOf.get(id) ?? id));
            participantSites.set(participant.id, sites);
        }
        return sites;
    };
    const nodeIndex = workflowRunNodeIndex(run.nodes);
    const actorsByLane = new Map<string, WorkflowRunState["actors"]>();
    for (const actor of run.actors) {
        let bucket = actorsByLane.get(actor.siteId);
        if (bucket === undefined) {
            bucket = [];
            actorsByLane.set(actor.siteId, bucket);
        }
        bucket.push(actor);
    }
    const nodesFor = nodeIndex.forLane;
    const instancesOfCard = (participant: WorkflowParticipantData) => {
        const sites = sitesOf(participant);
        const seen = new Set<number>();
        const here = new Set<number>();
        for (const site of sites) {
            for (const node of nodesFor(site, participant.lane)) {
                if (node.actorOrdinal === undefined)
                    continue;
                seen.add(node.actorOrdinal);
                if (binder.has(participant.phase, node.phaseName))
                    here.add(node.actorOrdinal);
            }
        }
        return (actorsByLane.get(participant.lane) ?? [])
            .filter((actor) => here.has(actor.ordinal) ||
            (!seen.has(actor.ordinal) && binder.has(participant.phase, actor.phaseName)))
            .sort((a, b) => a.ordinal - b.ordinal);
    };
    const statusFor = (participant: WorkflowParticipantData, ordinal: number): StepRunStatus => {
        const sites = sitesOf(participant);
        const values: StepRunStatus[] = [];
        for (const site of sites) {
            for (const node of nodeIndex.forActor(site, participant.lane, ordinal)) {
                if (binder.has(participant.phase, node.phaseName)) {
                    values.push(statusOfRunNode(node));
                }
            }
        }
        return aggregateRunStatuses(values) ?? "pending";
    };
    const participants: WorkflowParticipantData[] = [];
    const replacements = new Map<string, string[]>();
    const participantStatuses: Record<string, StepRunStatus> = {};
    const instances: Record<string, ParticipantInstance> = {};
    let changed = false;
    for (const participant of graph.participants) {
        const actors = instancesOfCard(participant);
        if (participant.member !== undefined) {
            const actor = actors[participant.member.index];
            participantStatuses[participant.id] =
                actor === undefined ? "pending" : statusFor(participant, actor.ordinal);
            if (actor !== undefined)
                instances[participant.id] = boundInstance(participant.id, actor);
            participants.push(participant);
            continue;
        }
        if (participant.many !== true && actors.length === 1) {
            instances[participant.id] = boundInstance(participant.id, actors[0]!);
            participants.push(participant);
            continue;
        }
        if (participant.many === true || actors.length > 1) {
            if (actors.length === 0) {
                participants.push(participant);
                continue;
            }
            changed = true;
            const ids: string[] = [];
            for (const actor of actors) {
                const id = instanceCardId(participant.id, actor.ordinal);
                const { many: _many, ...rest } = participant;
                participants.push({ ...rest, id });
                participantStatuses[id] = statusFor(participant, actor.ordinal);
                instances[id] = {
                    ordinal: actor.ordinal,
                    participant: participant.id,
                    ...(actor.name === undefined ? {} : { name: actor.name }),
                };
                ids.push(id);
            }
            replacements.set(participant.id, ids);
            continue;
        }
        participants.push(participant);
    }
    if (!changed)
        return { graph, instances, participantStatuses };
    const handoffs: WorkflowHandoffData[] = [];
    for (const edge of graph.handoffs) {
        const froms = replacements.get(edge.from) ?? [edge.from];
        const tos = replacements.get(edge.to) ?? [edge.to];
        for (const from of froms)
            for (const to of tos)
                handoffs.push({ ...edge, from, to });
    }
    return { graph: { ...graph, handoffs, participants }, instances, participantStatuses };
}
function boundInstance(participantId: string, actor: WorkflowRunState["actors"][number]): ParticipantInstance {
    return {
        bound: true,
        ordinal: actor.ordinal,
        participant: participantId,
        ...(actor.name === undefined ? {} : { name: actor.name }),
    };
}
