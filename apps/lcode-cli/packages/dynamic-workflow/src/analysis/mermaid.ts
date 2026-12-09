import type { ActorEdge, ActorGraph, ActorNode } from "./actor-graph.js";
import { WORKSPACE_LANE, type CausalityGraph, type Lane, type Step } from "./causality-graph.js";
import { FLOW_ABORT, FLOW_ENTRY, FLOW_SINK, type ControlFlowGraph, type FlowEdge, type FlowNode } from "./flow-graph.js";
import type { Handoff, HandoffGraph, HandoffParticipant } from "./handoff-graph.js";
import type { ActorSite, SiteEdge, SiteGraph, SiteNode } from "./types.js";
function safeId(id: string): string {
  return id.replace(/[^A-Za-z0-9_]/g, "_");
}
function escapeLabel(text: string): string {
  return text
    .replace(/`/g, "")
    .replace(/[\r\n]+/g, " ")
    .replace(/"/g, "#quot;");
}
function quote(content: string): string {
  return `"${content}"`;
}
export function siteGraphToMermaid(graph: SiteGraph): string {
  const lines: string[] = ["flowchart TD"];
  const laneAsks = new Map<string, SiteNode[]>();
  const laned = new Set<string>();
  for (const node of graph.nodes) {
    if (node.kind === "ask" && node.actors !== undefined && node.actors.length === 1) {
      const actorId = node.actors[0] as string;
      const list = laneAsks.get(actorId) ?? [];
      list.push(node);
      laneAsks.set(actorId, list);
      laned.add(node.id);
    }
  }
  for (const actor of graph.actors) {
    const asks = laneAsks.get(actor.id);
    if (asks === undefined || asks.length === 0) continue;
    lines.push(`  subgraph ${safeId(actor.id)}[${quote(laneTitle(actor))}]`);
    for (const ask of asks) lines.push(`    ${siteNodeDef(ask, actor.within)}`);
    lines.push("  end");
  }
  for (const node of graph.nodes) {
    if (laned.has(node.id)) continue;
    lines.push(`  ${siteNodeDef(node, undefined)}`);
  }
  for (const edge of graph.edges) lines.push(`  ${siteEdgeLine(edge)}`);
  lines.push(...classDefs(graph));
  return `${lines.join("\n")}\n`;
}
function laneTitle(actor: ActorSite): string {
  const name = escapeLabel(actor.name ?? actor.id);
  const family = actor.within === undefined ? "" : `  ×N per ${actor.within}`;
  return `${name} (${actor.id})${family}`;
}
function siteNodeDef(node: SiteNode, laneFamily: string | undefined): string {
  const id = safeId(node.id);
  if (node.kind === "source" || node.kind === "sink") {
    return `${id}([${quote(escapeLabel(node.label))}])`;
  }
  if (node.kind === "ask") {
    const parts = [escapeLabel(node.label), node.id];
    if (node.within !== undefined && node.within !== laneFamily) parts.push(`per ${node.within}`);
    return `${id}[${quote(parts.join("<br/>"))}]`;
  }
  if (node.kind === "world-read") {
    const parts = [escapeLabel(node.label), node.id];
    if (node.within !== undefined) parts.push(`per ${node.within}`);
    return `${id}[/${quote(parts.join("<br/>"))}/]`;
  }
  const parts = [node.id];
  if (node.kind === "join" && node.within !== undefined) parts.push(`per ${node.within}`);
  return `${id}{{${quote(parts.join("<br/>"))}}}`;
}
function siteEdgeLine(edge: SiteEdge): string {
  const from = safeId(edge.from);
  const to = safeId(edge.to);
  if (edge.kind === "context") return `${from} -. context .- ${to}`;
  const arrow = edge.exact ? "-->" : "-.->";
  const parts: string[] = [];
  if (edge.port !== undefined) parts.push(`port ${edge.port}`);
  if (edge.type !== undefined) parts.push(escapeLabel(edge.type));
  if (parts.length === 0) return `${from} ${arrow} ${to}`;
  return `${from} ${arrow}|${quote(parts.join(" · "))}| ${to}`;
}
function classDefs(graph: SiteGraph): string[] {
  const idsOf = (kinds: SiteNode["kind"][]): string[] =>
    graph.nodes.filter((node) => kinds.includes(node.kind)).map((node) => safeId(node.id));
  const out = [
    "  classDef endpoint fill:#eeeeef,stroke:#9a9aa5,color:#555566;",
    "  classDef world fill:#e8f0fe,stroke:#4285f4;",
    "  classDef relay fill:#fff2cc,stroke:#d6b656;",
  ];
  const endpoint = idsOf(["source", "sink"]);
  const world = idsOf(["world-read"]);
  const relay = idsOf(["join", "fan-out"]);
  if (endpoint.length > 0) out.push(`  class ${endpoint.join(",")} endpoint;`);
  if (world.length > 0) out.push(`  class ${world.join(",")} world;`);
  if (relay.length > 0) out.push(`  class ${relay.join(",")} relay;`);
  return out;
}
export function actorGraphToMermaid(graph: ActorGraph): string {
  const lines: string[] = ["flowchart LR"];
  for (const node of graph.nodes) lines.push(`  ${actorNodeDef(node)}`);
  for (const edge of graph.edges) lines.push(`  ${actorEdgeLine(edge)}`);
  const endpoints = graph.nodes.filter((n) => n.id === "source" || n.id === "sink").map((n) => safeId(n.id));
  if (endpoints.length > 0) {
    lines.push("  classDef endpoint fill:#eeeeef,stroke:#9a9aa5,color:#555566;");
    lines.push(`  class ${endpoints.join(",")} endpoint;`);
  }
  return `${lines.join("\n")}\n`;
}
function actorNodeDef(node: ActorNode): string {
  const id = safeId(node.id);
  if (node.id === "source" || node.id === "sink") return `${id}([${quote(node.id)}])`;
  if (node.id === "workspace") return `${id}[(${quote("workspace")})]`;
  const label = escapeLabel(node.name ?? node.id) + (node.family === undefined ? "" : " ×N");
  return `${id}[${quote(label)}]`;
}
function actorEdgeLine(edge: ActorEdge): string {
  const from = safeId(edge.from);
  const to = safeId(edge.to);
  const arrow = edge.exact ? "-->" : "-.->";
  if (edge.types !== undefined && edge.types.length > 0) {
    const label = edge.types.map(escapeLabel).join(", ") + (edge.count > 1 ? ` ×${edge.count}` : "");
    return `${from} ${arrow}|${quote(label)}| ${to}`;
  }
  if (edge.count > 1) return `${from} ${arrow}|${quote(`×${edge.count}`)}| ${to}`;
  return `${from} ${arrow} ${to}`;
}
export function causalityGraphToMermaid(graph: CausalityGraph): string {
  const lines: string[] = ["flowchart LR"];
  const byLane = new Map<string, Step[]>();
  for (const step of graph.steps) {
    const list = byLane.get(step.lane);
    if (list === undefined) byLane.set(step.lane, [step]);
    else list.push(step);
  }
  for (const lane of graph.lanes) {
    const steps = byLane.get(lane.id) ?? [];
    if (steps.length === 0) continue;
    lines.push(`  subgraph ${safeId(lane.id)}[${quote(causalityLaneTitle(lane))}]`);
    for (const step of steps) lines.push(`    ${stepNodeDef(step)}`);
    lines.push("  end");
  }
  if (graph.sink !== undefined) lines.push(`  sink([${quote("sink")}])`);
  for (const edge of graph.edges) lines.push(`  ${safeId(edge.from)} --> ${safeId(edge.to)}`);
  for (const from of graph.sink?.fedBy ?? []) lines.push(`  ${safeId(from)} --> sink`);
  if (graph.sink !== undefined) {
    lines.push("  classDef endpoint fill:#eeeeef,stroke:#9a9aa5,color:#555566;");
    lines.push("  class sink endpoint;");
  }
  return `${lines.join("\n")}\n`;
}
export function phaseGraphToMermaid(graph: CausalityGraph): string {
  const lines: string[] = ["flowchart LR"];
  const phases = graph.phases ?? [];
  for (const phase of phases) {
    lines.push(`  ${safeId(phase.id)}[${quote(escapeLabel(phase.name ?? phase.id))}]`);
  }
  const phaseOf = new Map(graph.steps.map((step) => [step.id, step.phase]));
  const feeding = new Set(
    (graph.sink?.fedBy ?? []).map((id) => phaseOf.get(id)).filter((id) => id !== undefined),
  );
  if (graph.sink !== undefined) lines.push(`  sink([${quote("sink")}])`);
  for (const edge of graph.phaseEdges ?? []) {
    lines.push(`  ${safeId(edge.from)} --> ${safeId(edge.to)}`);
  }
  for (const phase of phases) {
    if (feeding.has(phase.id)) lines.push(`  ${safeId(phase.id)} --> sink`);
  }
  if (graph.sink !== undefined) {
    lines.push("  classDef endpoint fill:#eeeeef,stroke:#9a9aa5,color:#555566;");
    lines.push("  class sink endpoint;");
  }
  return `${lines.join("\n")}\n`;
}
export function phaseFlowToMermaid(flow: ControlFlowGraph): string {
  const lines: string[] = ["flowchart LR"];
  const phaseEdges = flow.phaseEdges ?? [];
  const terminals = [FLOW_ENTRY, FLOW_SINK, FLOW_ABORT].filter((id) =>
    phaseEdges.some((edge) => edge.from === id || edge.to === id),
  );
  for (const id of terminals) if (id === FLOW_ENTRY) lines.push(`  ${id}([${quote(id)}])`);
  for (const phase of flow.phases ?? []) {
    lines.push(`  ${safeId(phase.id)}[${quote(escapeLabel(phase.name ?? phase.id))}]`);
  }
  for (const id of terminals) if (id !== FLOW_ENTRY) lines.push(`  ${id}([${quote(id)}])`);
  const byPair = new Map<string, { from: string; to: string; labels: string[] }>();
  for (const edge of phaseEdges) {
    const key = `${edge.from}|${edge.to}`;
    const entry = byPair.get(key) ?? { from: edge.from, labels: [], to: edge.to };
    const label = flowEdgeLabel(edge);
    if (!entry.labels.includes(label)) entry.labels.push(label);
    byPair.set(key, entry);
  }
  for (const { from, labels, to } of byPair.values()) {
    const shown = labels.filter((label) => label !== "next");
    const arrow = shown.length === 0 ? "-->" : `-->|${quote(shown.join(", "))}|`;
    lines.push(`  ${safeId(from)} ${arrow} ${safeId(to)}`);
  }
  const rank = new Map((flow.phases ?? []).map((phase, index) => [phase.id, index]));
  const drawn = new Set<string>();
  for (const phase of flow.phases ?? []) {
    for (const other of phase.alongside ?? []) {
      const earlier = (rank.get(phase.id) ?? rank.size) < (rank.get(other) ?? rank.size);
      const from = earlier ? phase.id : other;
      const to = earlier ? other : phase.id;
      if (drawn.has(`${from}|${to}`)) continue;
      drawn.add(`${from}|${to}`);
      lines.push(`  ${safeId(from)} -.->|${quote("alongside")}| ${safeId(to)}`);
    }
  }
  if (terminals.length > 0) {
    lines.push("  classDef endpoint fill:#eeeeef,stroke:#9a9aa5,color:#555566;");
    lines.push(`  class ${terminals.join(",")} endpoint;`);
  }
  return `${lines.join("\n")}\n`;
}
function flowEdgeLabel(edge: FlowEdge): string {
  return edge.via === undefined ? edge.kind : `${edge.kind} (${edge.via})`;
}
const MULTIPLICITY_SYMBOLS = ["N", "M", "K", "P"] as const;
function causalityLaneTitle(lane: Lane): string {
  const name = escapeLabel(lane.name ?? lane.id);
  const head = lane.name === undefined ? name : `${name} (${lane.id})`;
  const families = lane.families ?? [];
  if (families.length === 0) return head;
  const factors = families.map((_, index) => MULTIPLICITY_SYMBOLS[index] ?? "N").join("·");
  return `${head}  ×${factors}`;
}
function stepNodeDef(step: Step): string {
  const parts = [escapeLabel(step.label), step.id];
  if (step.repeat === "stack") parts.push("×N");
  if (step.lanes !== undefined) parts.push(`may: ${step.lanes.join("|")}`);
  const body = quote(parts.join("<br/>"));
  return step.kind === "world-read" ? `${safeId(step.id)}[/${body}/]` : `${safeId(step.id)}[${body}]`;
}
export function controlFlowToMermaid(flow: ControlFlowGraph): string {
  const lines: string[] = ["flowchart TD"];
  const terminals = [FLOW_ENTRY, FLOW_SINK, FLOW_ABORT].filter((id) =>
    flow.edges.some((edge) => edge.from === id || edge.to === id),
  );
  const phaseName = new Map((flow.phases ?? []).map((phase) => [phase.id, phase.name ?? phase.id]));
  const nodeDef = (node: FlowNode): string => {
    const id = safeId(node.id);
    const tail = node.detached ? "<br/>detached" : "";
    if (node.kind === "mark") {
      return `${id}{{${quote(`${escapeLabel(phaseName.get(node.phase) ?? node.phase)}<br/>${node.id}${tail}`)}}}`;
    }
    return `${id}[${quote(`${node.id}${tail}`)}]`;
  };
  if (terminals.includes(FLOW_ENTRY)) lines.push(`  ${FLOW_ENTRY}([${quote(FLOW_ENTRY)}])`);
  if (flow.phases === undefined) {
    for (const node of flow.nodes) lines.push(`  ${nodeDef(node)}`);
  } else {
    for (const phase of flow.phases) {
      const members = flow.nodes.filter((node) => node.phase === phase.id);
      if (members.length === 0) continue;
      lines.push(`  subgraph ${safeId(phase.id)}[${quote(escapeLabel(phase.name ?? phase.id))}]`);
      for (const node of members) lines.push(`    ${nodeDef(node)}`);
      lines.push("  end");
    }
  }
  for (const id of terminals) if (id !== FLOW_ENTRY) lines.push(`  ${id}([${quote(id)}])`);
  for (const edge of flow.edges) {
    const arrow = edge.kind === "next" ? "-->" : `-->|${quote(flowEdgeLabel(edge))}|`;
    lines.push(`  ${safeId(edge.from)} ${arrow} ${safeId(edge.to)}`);
  }
  if (terminals.length > 0) {
    lines.push("  classDef endpoint fill:#eeeeef,stroke:#9a9aa5,color:#555566;");
    lines.push(`  class ${terminals.join(",")} endpoint;`);
  }
  const marks = flow.nodes.filter((node) => node.kind === "mark").map((node) => safeId(node.id));
  if (marks.length > 0) {
    lines.push("  classDef mark fill:#fff2cc,stroke:#d6b656;");
    lines.push(`  class ${marks.join(",")} mark;`);
  }
  const detached = flow.nodes.filter((node) => node.detached).map((node) => safeId(node.id));
  if (detached.length > 0) {
    lines.push("  classDef detached stroke-dasharray:4 3,color:#555566;");
    lines.push(`  class ${detached.join(",")} detached;`);
  }
  return `${lines.join("\n")}\n`;
}
export function handoffGraphToMermaid(
  graph: HandoffGraph,
  names: Pick<CausalityGraph, "lanes" | "phases"> = { lanes: [] },
): string {
  const lines: string[] = ["flowchart LR"];
  const laneName = new Map(names.lanes.map((lane) => [lane.id, lane.name]));
  const phaseName = new Map((names.phases ?? []).map((phase) => [phase.id, phase.name ?? phase.id]));
  const byPhase = new Map<string, HandoffParticipant[]>();
  for (const participant of graph.participants) {
    const list = byPhase.get(participant.phase);
    if (list === undefined) byPhase.set(participant.phase, [participant]);
    else list.push(participant);
  }
  for (const [phase, participants] of byPhase) {
    lines.push(`  subgraph ${safeId(phase)}[${quote(escapeLabel(phaseName.get(phase) ?? phase))}]`);
    for (const participant of participants) {
      lines.push(`    ${participantNodeDef(participant, laneName.get(participant.lane))}`);
    }
    lines.push("  end");
  }
  for (const handoff of graph.handoffs) lines.push(`  ${handoffEdgeLine(handoff)}`);
  const workspace = graph.participants
    .filter((participant) => participant.lane === WORKSPACE_LANE)
    .map((participant) => safeId(participant.id));
  if (workspace.length > 0) {
    lines.push("  classDef world fill:#e8f0fe,stroke:#4285f4;");
    lines.push(`  class ${workspace.join(",")} world;`);
  }
  return `${lines.join("\n")}\n`;
}
function participantNodeDef(participant: HandoffParticipant, name: string | undefined): string {
  const id = safeId(participant.id);
  let head = escapeLabel(name ?? participant.lane);
  if (participant.member !== undefined) head += ` [${participant.member.index + 1}/${participant.member.of}]`;
  if (participant.many) head += " ×N";
  const body = quote(`${head}<br/>${participant.steps.join(", ")}`);
  return participant.lane === WORKSPACE_LANE ? `${id}[(${body})]` : `${id}[${body}]`;
}
function handoffEdgeLine(handoff: Handoff): string {
  const from = safeId(handoff.from);
  const to = safeId(handoff.to);
  const arrow = handoff.back ? "-.->" : "-->";
  if (handoff.types === undefined || handoff.types.length === 0) return `${from} ${arrow} ${to}`;
  return `${from} ${arrow}|${quote(handoff.types.map(escapeLabel).join(", "))}| ${to}`;
}
