import type { ActorEdge, ActorGraph, ActorNode } from "./actor-graph.js";
import type { CausalityGraph, Lane, NamePattern, OrderEdge, Phase, Region, Step } from "./causality-graph.js";
import type { ControlFlowGraph, FlowEdge } from "./flow-graph.js";
import type { HandoffGraph } from "./handoff-graph.js";
import type { ActorSite, SiteEdge, SiteGraph, SiteNode } from "./types.js";
function quoteType(type: string): string {
  return `"${type.replace(/"/g, '\\"')}"`;
}
export function serializeGraph(graph: SiteGraph): string {
  const source = graph.nodes.filter((node) => node.kind === "source");
  const sink = graph.nodes.filter((node) => node.kind === "sink");
  const middle = graph.nodes.filter((node) => node.kind !== "source" && node.kind !== "sink");
  const ordered = [...source, ...middle, ...sink];
  const position = new Map<string, number>(ordered.map((node, index) => [node.id, index]));
  const edges = [...graph.edges].sort((a, b) => compareEdges(a, b, position));
  const lines = [ ...ordered.map(renderNode), ...graph.actors.map(renderActor), ...edges.map(renderEdge), ];
  return `${lines.join("\n")}\n`;
}
function renderNode(node: SiteNode): string {
  if (node.loc === undefined) return `node ${node.id}`;
  let line = `node ${node.id} "${node.label}" @${node.loc.line}:${node.loc.column}`;
  if (node.actors !== undefined && node.actors.length > 0) line += ` actors=${node.actors.join(",")}`;
  if (node.within !== undefined) line += ` within=${node.within}`;
  if (node.artifactType !== undefined) line += ` type=${quoteType(node.artifactType)}`;
  return line;
}
function renderActor(actor: ActorSite): string {
  const name = actor.name === undefined ? "" : ` "${actor.name}"`;
  let line = `actor ${actor.id}${name} @${actor.loc.line}:${actor.loc.column}`;
  if (actor.within !== undefined) line += ` within=${actor.within}`;
  return line;
}
function renderEdge(edge: SiteEdge): string {
  const exact = edge.exact ? "exact" : "inexact";
  const port = edge.port === undefined ? "" : ` port=${edge.port}`;
  const type = edge.type === undefined ? "" : ` type=${quoteType(edge.type)}`;
  return `edge ${edge.from} -> ${edge.to} ${edge.kind} ${exact}${port}${type}`;
}
function compareEdges(a: SiteEdge, b: SiteEdge, position: Map<string, number>): number {
  const rank = (id: string): number => position.get(id) ?? Number.MAX_SAFE_INTEGER;
  return (
    rank(a.from) - rank(b.from) ||
    rank(a.to) - rank(b.to) ||
    a.kind.localeCompare(b.kind) ||
    (a.port ?? -1) - (b.port ?? -1)
  );
}
export function serializeActorGraph(graph: ActorGraph): string {
  const position = new Map<string, number>(graph.nodes.map((node, index) => [node.id, index]));
  const rank = (id: string): number => position.get(id) ?? Number.MAX_SAFE_INTEGER;
  const edges = [...graph.edges].sort((a, b) => rank(a.from) - rank(b.from) || rank(a.to) - rank(b.to));
  const lines = [...graph.nodes.map(renderActorNode), ...edges.map(renderActorEdge)];
  return `${lines.join("\n")}\n`;
}
function renderActorNode(node: ActorNode): string {
  let line = `actor-node ${node.id}`;
  if (node.name !== undefined) line += ` "${node.name}"`;
  if (node.loc !== undefined) line += ` @${node.loc.line}:${node.loc.column}`;
  if (node.family !== undefined) line += ` family=${node.family}`;
  return line;
}
function renderActorEdge(edge: ActorEdge): string {
  let line = `actor-edge ${edge.from} -> ${edge.to} ${edge.exact ? "exact" : "inexact"} count=${edge.count}`;
  if (edge.types !== undefined && edge.types.length > 0) {
    line += ` types=${edge.types.map(quoteType).join(",")}`;
  }
  return line;
}
export function serializeCausalityGraph(graph: CausalityGraph): string {
  const lines = [
    ...(graph.phases ?? []).map(renderPhase),
    ...graph.lanes.map(renderLane),
    ...graph.regions.map(renderRegion),
    ...graph.steps.map(renderStep),
    ...graph.edges.map(renderOrderEdge),
    ...(graph.phaseEdges ?? []).map(renderPhaseEdge),
    ...(graph.sink === undefined ? [] : [`sink ${graph.sink.fedBy.join(",")}`]),
  ];
  return `${lines.join("\n")}\n`;
}
function renderPhase(phase: Phase): string {
  let line = `phase ${phase.id}`;
  if (phase.name !== undefined) line += ` "${phase.name}"`;
  if (phase.loc !== undefined) line += ` @${phase.loc.line}:${phase.loc.column}`;
  return line;
}
function renderPhaseEdge(edge: OrderEdge): string {
  return `phase-edge ${edge.from} -> ${edge.to} ${edge.kind} ${edge.certainty}`;
}
function renderLane(lane: Lane): string {
  let line = `lane ${lane.id}`;
  if (lane.name !== undefined) line += ` "${lane.name}"`;
  line += renderNamePattern("name", lane.namePattern);
  if (lane.loc !== undefined) line += ` @${lane.loc.line}:${lane.loc.column}`;
  if (lane.families !== undefined && lane.families.length > 0) {
    line += ` families=${lane.families.join(",")}`;
  }
  return line;
}
function renderNamePattern(field: "name" | "label", pattern: NamePattern | undefined): string {
  if (pattern === undefined) return "";
  let out = "";
  if (pattern.head !== undefined) out += ` ${field}-head=${quoteType(pattern.head)}`;
  if (pattern.tail !== undefined) out += ` ${field}-tail=${quoteType(pattern.tail)}`;
  return out;
}
function renderRegion(region: Region): string {
  let line = `region ${region.id} ${region.kind}`;
  if (region.parent !== undefined) line += ` parent=${region.parent}`;
  if (region.loc !== undefined) line += ` @${region.loc.line}:${region.loc.column}`;
  if (region.bound !== undefined) line += ` bound=${region.bound}`;
  if (region.label !== undefined) line += ` label=${quoteType(region.label)}`;
  return line;
}
function renderStep(step: Step): string {
  let line = `step ${step.id} ${step.kind} "${step.label}"`;
  line += renderNamePattern("label", step.labelPattern);
  line += ` @${step.loc.line}:${step.loc.column}`;
  line += ` lane=${step.lane}`;
  if (step.lanes !== undefined) line += ` lanes=${step.lanes.join(",")}`;
  if (step.source !== undefined) line += ` source=${step.source}`;
  if (step.phase !== undefined) line += ` phase=${step.phase}`;
  line += ` region=${step.region} ${step.certainty}`;
  if (step.repeat !== undefined) line += ` ${step.repeat}`;
  return line;
}
function renderOrderEdge(edge: OrderEdge): string {
  let line = `edge ${edge.from} -> ${edge.to} ${edge.kind} ${edge.certainty}`;
  if (edge.exact !== undefined) line += edge.exact ? " exact" : " inexact";
  return line;
}
export function serializeControlFlow(flow: ControlFlowGraph): string {
  const edgeLine = (head: string, edge: FlowEdge): string =>
    `${head} ${edge.from} -> ${edge.to} ${edge.kind}${edge.via === undefined ? "" : ` via=${edge.via}`}`;
  const lines = [
    ...(flow.phases ?? []).map(
      (phase) =>
        `phase ${phase.id}${phase.name === undefined ? "" : ` ${quoteType(phase.name)}`}` +
        (phase.alongside === undefined ? "" : ` alongside=${phase.alongside.join(",")}`),
    ),
    ...flow.nodes.map(
      (node) =>
        `node ${node.id} ${node.kind}` +
        (node.site === undefined ? "" : ` site=${node.site}`) +
        ` phase=${node.phase}` +
        (node.alongside === undefined ? "" : ` alongside=${node.alongside.join(",")}`) +
        (node.detached ? " detached" : ""),
    ),
    ...flow.edges.map((edge) => edgeLine("edge", edge)),
    ...(flow.phaseEdges ?? []).map((edge) => edgeLine("phase-edge", edge)),
  ];
  return `${lines.join("\n")}\n`;
}
export function serializeHandoffGraph(graph: HandoffGraph, lanes: readonly Lane[]): string {
  const nameOf = new Map(lanes.map((lane) => [lane.id, lane.name]));
  const lines: string[] = [];
  let phase: string | undefined;
  for (const participant of graph.participants) {
    if (participant.phase !== phase) {
      phase = participant.phase;
      lines.push(`phase ${phase}`);
    }
    let line = `participant ${participant.id}`;
    const name = nameOf.get(participant.lane);
    if (name !== undefined) line += ` ${quoteType(name)}`;
    if (participant.member !== undefined) line += ` member=${participant.member.index}/${participant.member.of}`;
    if (participant.many) line += " many";
    line += ` steps=${participant.steps.join(",")}`;
    lines.push(line);
  }
  for (const edge of graph.handoffs) {
    let line = `handoff ${edge.from} -> ${edge.to}`;
    if (edge.back) line += " back";
    if (edge.types !== undefined) line += ` types=${quoteType(edge.types.join(","))}`;
    lines.push(line);
  }
  return `${lines.join("\n")}\n`;
}
