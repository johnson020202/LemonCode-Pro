import type { ScriptLoc } from "../compiler/compile.js";
import type { JumpKind, OrderRegion } from "./causality-order.js";
import type { AnalysisCore } from "./core.js";
import { collectFlowPhases, quotientFlow } from "./flow-phase.js";
import { createStrandPark } from "./flow-strands.js";
import { buildTree, type LeafNode, type RegionNode, type TreeNode } from "./flow-tree.js";
export type FlowNodeKind = "issue" | "mark";
export interface FlowNode { id: string; kind: FlowNodeKind; site?: string; phase: string; alongside?: string[]; detached?: true; }
export type FlowEdgeKind = | "next" | "branch" | "loop" | "exit" | "fork" | "join" | "jump" | "throw" | "may-throw";
export type FlowVia = "continue" | "break" | "return" | "recur";
export interface FlowEdge { from: string; to: string; kind: FlowEdgeKind; via?: FlowVia; }
export interface FlowPhase { id: string; name?: string; loc?: ScriptLoc; alongside?: string[]; }
export const FLOW_ENTRY = "entry";
export const FLOW_SINK = "sink";
export const FLOW_ABORT = "abort";
export interface ControlFlowGraph { nodes: FlowNode[]; edges: FlowEdge[]; phaseEdges?: FlowEdge[]; phases?: FlowPhase[]; }
export interface Src { from: string; kind: FlowEdgeKind; via?: FlowVia; }
interface Pending { target: string; kind: JumpKind; srcs: Src[]; }
const RANK: Readonly<Record<FlowEdgeKind, number>> = { next: 0, branch: 1, fork: 1, exit: 2, join: 2, jump: 2, loop: 3, throw: 4, "may-throw": 4, };
function retype(srcs: readonly Src[], kind: FlowEdgeKind, via?: FlowVia): Src[] {
  return srcs.map((src) =>
    RANK[kind] > RANK[src.kind] ? { from: src.from, kind, ...(via === undefined ? {} : { via }) } : src,
  );
}
function settle(srcs: readonly Src[], kind: FlowEdgeKind, via?: FlowVia): Src[] {
  return srcs.map((src) => ({ from: src.from, kind, ...(via === undefined ? {} : { via }) }));
}
function dedupeSrcs(srcs: readonly Src[]): Src[] {
  const seen = new Set<string>();
  return srcs.filter((src) => {
    const key = `${src.from}|${src.kind}|${src.via ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function jumpEdge(kind: JumpKind): { kind: FlowEdgeKind; via?: FlowVia } {
  switch (kind) {
    case "continue":
      return { kind: "loop", via: "continue" };
    case "recur":
      return { kind: "loop", via: "recur" };
    case "break":
      return { kind: "exit", via: "break" };
    case "return":
      return { kind: "jump", via: "return" };
    case "throw":
      return { kind: "throw" };
  }
}
export function projectControlFlow(core: AnalysisCore): ControlFlowGraph {
  const trace = core.trace;
  const { byId, root } = buildTree(trace);
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  const edgeKeys = new Set<string>();
  const pending: Pending[] = [];
  const occurrences = new Map<string, number>();
  const park = createStrandPark(trace.phases);
  let placeholders = 0;
  const emit = (from: string, to: string, kind: FlowEdgeKind, via?: FlowVia): void => {
    const key = `${from}|${to}|${kind}|${via ?? ""}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ from, kind, to, ...(via === undefined ? {} : { via }) });
  };
  const connect = (srcs: readonly Src[], to: string): void => {
    for (const src of srcs) emit(src.from, to, src.kind, src.via);
  };
  const take = (target: string, kinds: readonly JumpKind[]): Src[] => {
    const out: Src[] = [];
    for (let i = pending.length - 1; i >= 0; i -= 1) {
      const entry = pending[i] as Pending;
      if (entry.target !== target || !kinds.includes(entry.kind)) continue;
      out.unshift(...entry.srcs);
      pending.splice(i, 1);
    }
    return out;
  };
  const enclosingAttempt = (region: OrderRegion): string | undefined => {
    let parent = region.parent === undefined ? undefined : byId.get(region.parent)?.region;
    while (parent !== undefined) {
      if (parent.kind === "attempt") return parent.id;
      parent = parent.parent === undefined ? undefined : byId.get(parent.parent)?.region;
    }
    return undefined;
  };
  const raiseOutward = (from: OrderRegion, srcs: readonly Src[]): void => {
    if (srcs.length === 0) return;
    const attempt = enclosingAttempt(from);
    if (attempt === undefined) connect(srcs, FLOW_ABORT);
    else pending.push({ kind: "throw", srcs: [...srcs], target: attempt });
  };
  const subtreeIds = (node: RegionNode, into = new Set<string>()): Set<string> => {
    into.add(node.region.id);
    for (const child of node.children) if (child.type === "region") subtreeIds(child, into);
    return into;
  };
  const leaf = (node: LeafNode, incoming: readonly Src[]): Src[] => {
    const { event } = node;
    if (event.at === "actor") return [...incoming];
    if (event.at === "settle") return [...incoming, ...park.join(event.joins ?? [])];
    if (event.at === "jump") {
      const { kind, via } = jumpEdge(event.kind);
      pending.push({ kind: event.kind, srcs: retype(incoming, kind, via), target: event.target });
      return [];
    }
    const key = event.at === "issue" ? event.step : event.phase;
    const k = (occurrences.get(key) ?? 0) + 1;
    occurrences.set(key, k);
    const id = `${key}@${k}`;
    const alongside = event.at === "mark" ? park.alongside(event.phase, event.regions) : [];
    nodes.push({
      id,
      kind: event.at,
      ...(event.at === "issue" ? { site: event.step } : {}),
      phase: event.phase,
      ...(alongside.length === 0 ? {} : { alongside }),
    });
    connect(incoming, id);
    return [{ from: id, kind: "next" }];
  };
  const sequence = (children: readonly TreeNode[], incoming: readonly Src[]): Src[] => {
    let cur = [...incoming];
    for (const child of children) cur = flow(child, cur);
    return cur;
  };
  const withEntries = (
    children: readonly TreeNode[],
    incoming: readonly Src[],
  ): { entries: string[]; exits: Src[]; passed: Src[] } => {
    placeholders += 1;
    const ph = `$entry${placeholders}`;
    const pendingMark = pending.length;
    const exits = sequence(children, [{ from: ph, kind: "next" }]);
    const entries: string[] = [];
    for (let i = edges.length - 1; i >= 0; i -= 1) {
      const edge = edges[i] as FlowEdge;
      if (edge.from !== ph) continue;
      edges.splice(i, 1);
      edgeKeys.delete(`${edge.from}|${edge.to}|${edge.kind}|${edge.via ?? ""}`);
      if (!entries.includes(edge.to)) entries.unshift(edge.to);
      connect(retype(incoming, edge.kind, edge.via), edge.to);
    }
    for (const entry of pending.slice(pendingMark)) {
      entry.srcs = entry.srcs.flatMap((src) =>
        src.from === ph ? incoming.map((real) => ({ ...src, from: real.from })) : [src],
      );
    }
    return { entries, exits: exits.filter((src) => src.from !== ph), passed: exits.some((src) => src.from === ph) ? [...incoming] : [], };
  };
  const choice = (node: RegionNode, incoming: readonly Src[]): Src[] => {
    const { region } = node;
    let cur = [...incoming];
    const exits: Src[] = [];
    let carried: Src[] = [];
    let sawArm = false;
    for (const child of node.children) {
      if (child.type !== "region" || child.region.kind !== "branch") {
        cur = flow(child, cur);
        continue;
      }
      sawArm = true;
      const armExits = sequence(child.children, [...retype(cur, "branch"), ...carried]);
      if (region.fallthrough) carried = armExits;
      else exits.push(...armExits);
    }
    if (region.fallthrough) exits.push(...carried);
    if (!region.exhaustive || !sawArm) exits.push(...retype(cur, "branch"));
    exits.push(...settle(take(region.id, ["break"]), "branch"));
    return exits;
  };
  const loop = (node: RegionNode, incoming: readonly Src[]): Src[] => {
    const { region } = node;
    const { entries, exits: bodyExits, passed } = withEntries(node.children, incoming);
    const breaks = take(region.id, ["break"]);
    const jumpsBack = take(region.id, ["continue", "recur"]);
    if (region.recursive) {
      for (const src of jumpsBack) for (const entry of entries) emit(src.from, entry, src.kind, src.via);
      return [...bodyExits, ...passed, ...breaks];
    }
    const back = [...retype(bodyExits, "loop"), ...jumpsBack];
    for (const src of back) for (const entry of entries) emit(src.from, entry, src.kind, src.via);
    if (entries.length === 0) {
      return dedupeSrcs([...bodyExits, ...passed, ...breaks, ...(region.entered ? [] : incoming)]);
    }
    const exits = [...retype(bodyExits, "exit"), ...retype(passed, "exit"), ...breaks];
    if (!region.entered) exits.push(...retype(incoming, "exit"));
    return dedupeSrcs(exits);
  };
  const fanout = (node: RegionNode, incoming: readonly Src[]): Src[] => {
    const { entries, exits: bodyExits, passed } = withEntries(node.children, retype(incoming, "fork"));
    const returns = settle(take(node.region.id, ["return"]), "join", "return");
    if (entries.length === 0) return dedupeSrcs([...bodyExits, ...passed, ...returns]);
    return dedupeSrcs([...retype(bodyExits, "join"), ...retype(passed, "join"), ...returns]);
  };
  const strandRegion = (node: RegionNode, incoming: readonly Src[]): Src[] => {
    const nodeMark = nodes.length;
    const spawner = new Set(incoming.map((src) => src.from));
    const { exits: bodyExits } = withEntries(node.children, retype(incoming, "fork"));
    const returns = settle(take(node.region.id, ["return"]), "join", "return");
    const all = dedupeSrcs([...retype(bodyExits, "join"), ...returns]);
    const exits = all.filter((src) => !spawner.has(src.from));
    const phases = new Set(nodes.slice(nodeMark).map((inner) => inner.phase));
    if (exits.length > 0 || phases.size > 0) park.park(node.region.id, exits, [...phases]);
    return [...incoming];
  };
  const call = (node: RegionNode, incoming: readonly Src[]): Src[] => [ ...sequence(node.children, incoming), ...settle(take(node.region.id, ["return"]), "next"), ];
  const tryGroup = (node: RegionNode, incoming: readonly Src[]): Src[] => {
    const part = (kind: OrderRegion["kind"]): RegionNode | undefined =>
      node.children.find((child): child is RegionNode => child.type === "region" && child.region.kind === kind);
    const attempt = part("attempt");
    const handler = part("catch");
    const finalizer = part("finally");
    if (attempt === undefined) return sequence(node.children, incoming);
    const inside = subtreeIds(node);
    const pendingMark = pending.length;
    const nodeMark = nodes.length;
    let normal = sequence(attempt.children, incoming);
    let raised: Src[] = [
      ...nodes.slice(nodeMark).filter((n) => n.kind === "issue").map((n): Src => ({ from: n.id, kind: "may-throw" })),
      ...take(attempt.region.id, ["throw"]),
    ];
    if (handler !== undefined) {
      normal = [...normal, ...sequence(handler.children, raised)];
      raised = [];
    }
    if (finalizer === undefined) {
      raiseOutward(node.region, raised);
      return normal;
    }
    const escaping: Pending[] = [];
    for (let i = pending.length - 1; i >= pendingMark; i -= 1) {
      const entry = pending[i] as Pending;
      if (inside.has(entry.target)) continue;
      escaping.unshift(entry);
      pending.splice(i, 1);
    }
    const finallyExits = sequence(finalizer.children, [ ...normal, ...raised, ...escaping.flatMap((entry) => entry.srcs), ]);
    for (const entry of escaping) {
      const { kind, via } = jumpEdge(entry.kind);
      pending.push({ kind: entry.kind, srcs: retype(finallyExits, kind, via), target: entry.target });
    }
    if (raised.length > 0) raiseOutward(node.region, retype(finallyExits, "throw"));
    return normal.length > 0 ? finallyExits : [];
  };
  const flow = (node: TreeNode, incoming: readonly Src[]): Src[] => dedupeSrcs(flowRaw(node, incoming));
  const flowRaw = (node: TreeNode, incoming: readonly Src[]): Src[] => {
    if (node.type === "leaf") return leaf(node, incoming);
    if (node.region.strand === true) return strandRegion(node, incoming);
    switch (node.region.kind) {
      case "choice":
        return choice(node, incoming);
      case "loop":
        return loop(node, incoming);
      case "fanout":
        return fanout(node, incoming);
      case "call":
        return call(node, incoming);
      case "try":
        return tryGroup(node, incoming);
      default:
        return sequence(node.children, incoming);
    }
  };
  const detached = root.children.filter(
    (child): child is RegionNode => child.type === "region" && child.region.detached === true,
  );
  const main = root.children.filter((child) => !detached.includes(child as RegionNode));
  const exits = sequence(main, [{ from: FLOW_ENTRY, kind: "next" }]);
  connect(exits, FLOW_SINK);
  connect(take(trace.root, ["return"]), FLOW_SINK);
  connect(take(trace.root, ["throw"]), FLOW_ABORT);
  connect(park.drain(), FLOW_SINK);
  for (const body of detached) {
    const pendingMark = pending.length;
    const nodeMark = nodes.length;
    sequence(body.children, []);
    for (const node of nodes.slice(nodeMark)) node.detached = true;
    pending.splice(pendingMark);
    park.discard();
  }
  sortEdges(nodes, edges);
  const phases = collectFlowPhases(trace, nodes);
  return { edges, nodes, ...(trace.phases.length === 0 ? {} : { phaseEdges: quotientFlow(nodes, edges, phases), phases }), };
}
function sortEdges(nodes: readonly FlowNode[], edges: FlowEdge[]): void {
  const rank = new Map<string, number>(nodes.map((node, index) => [node.id, index]));
  rank.set(FLOW_ENTRY, -1);
  rank.set(FLOW_SINK, nodes.length);
  rank.set(FLOW_ABORT, nodes.length + 1);
  const at = (id: string): number => rank.get(id) ?? nodes.length + 2;
  edges.sort(
    (a, b) =>
      at(a.from) - at(b.from) ||
      at(a.to) - at(b.to) ||
      a.kind.localeCompare(b.kind) ||
      (a.via ?? "").localeCompare(b.via ?? ""),
  );
}
