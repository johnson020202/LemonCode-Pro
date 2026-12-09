import type { SiteGraph, SiteLoc, SiteNode } from "./types.js";
export interface ActorNode { id: string; name?: string; loc?: SiteLoc; family?: string; }
export interface ActorEdge { from: string; to: string; exact: boolean; count: number; types?: string[]; }
export interface ActorGraph { nodes: ActorNode[]; edges: ActorEdge[]; }
const SOURCE = "source";
const SINK = "sink";
const WORKSPACE = "workspace";
export function toActorGraph(graph: SiteGraph): ActorGraph {
  const kindOf = new Map<string, SiteNode["kind"]>(graph.nodes.map((node) => [node.id, node.kind]));
  const actorsOf = new Map<string, string[]>(
    graph.nodes.filter((node) => node.kind === "ask").map((node) => [node.id, node.actors ?? []]),
  );
  const project = (id: string): string[] => {
    if (id === SOURCE || id === SINK) return [id];
    const kind = kindOf.get(id);
    if (kind === "world-read") return [WORKSPACE];
    if (kind === "ask") return actorsOf.get(id) ?? [];
    return [];
  };
  const agg = new Map<string, ActorEdge>();
  const contribute = (from: string, to: string, exact: boolean, type: string | undefined): void => {
    const key = `${from}|${to}`;
    const existing = agg.get(key);
    if (existing === undefined) {
      agg.set(key, { count: 1, exact, from, to, ...(type === undefined ? {} : { types: [type] }) });
      return;
    }
    existing.count += 1;
    existing.exact = existing.exact || exact;
    if (type !== undefined) {
      const types = (existing.types ??= []);
      if (!types.includes(type)) types.push(type);
    }
  };
  for (const edge of graph.edges) {
    if (edge.kind !== "data") continue;
    if (edge.from === SOURCE && kindOf.get(edge.to) === "world-read") continue;
    const fromNodes = project(edge.from);
    const toNodes = project(edge.to);
    if (fromNodes.length === 0 || toNodes.length === 0) continue;
    const exact = edge.exact && fromNodes.length === 1 && toNodes.length === 1;
    for (const from of fromNodes) for (const to of toNodes) contribute(from, to, exact, edge.type);
  }
  const isEndpoint = (id: string): boolean => id === SOURCE || id === SINK || id === WORKSPACE;
  const kept = [...agg.values()].filter((edge) => !(isEndpoint(edge.from) && isEndpoint(edge.to)));
  const incident = new Set<string>();
  for (const edge of kept) {
    incident.add(edge.from);
    incident.add(edge.to);
  }
  const nodes: ActorNode[] = [];
  if (incident.has(SOURCE)) nodes.push({ id: SOURCE });
  if (incident.has(WORKSPACE)) nodes.push({ id: WORKSPACE });
  for (const actor of graph.actors) {
    nodes.push({
      id: actor.id,
      loc: actor.loc,
      ...(actor.name === undefined ? {} : { name: actor.name }),
      ...(actor.within === undefined ? {} : { family: actor.within }),
    });
  }
  if (incident.has(SINK)) nodes.push({ id: SINK });
  const position = new Map(nodes.map((node, index) => [node.id, index]));
  const rank = (id: string): number => position.get(id) ?? Number.MAX_SAFE_INTEGER;
  const edges = kept.sort((a, b) => rank(a.from) - rank(b.from) || rank(a.to) - rank(b.to));
  return { edges, nodes };
}
