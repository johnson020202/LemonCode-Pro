import { KIND_RANK } from "./causality-reduce.js";
import { UNKNOWN_LANE, WORKSPACE_LANE, type CausalityGraph, type Certainty, type Fact, type OrderEdge, type Step } from "./causality-graph-types.js";
const MAY_SET_LANE_CAP = 4;
const COPY_SEPARATOR = "~";
export function expandMaySetLanes(graph: CausalityGraph): CausalityGraph {
  const copiesOf = new Map<string, Step[]>();
  for (const step of graph.steps) {
    const lanes = step.lanes ?? [];
    if (lanes.length < 2 || lanes.length > MAY_SET_LANE_CAP) continue;
    if (lanes.some((lane) => lane === WORKSPACE_LANE || lane === UNKNOWN_LANE)) continue;
    copiesOf.set(
      step.id,
      lanes.map((lane) => ({ ...step, certainty: "maybe" as const, id: `${step.id}${COPY_SEPARATOR}${lane}`, lane, source: step.id, })),
    );
  }
  if (copiesOf.size === 0) return graph;
  const stepById = new Map(graph.steps.map((step) => [step.id, step]));
  const endpointsOf = (id: string): { certainty?: Certainty; id: string; lane?: string }[] => {
    const copies = copiesOf.get(id);
    if (copies !== undefined) {
      return copies.map((copy) => ({ certainty: copy.certainty, id: copy.id, lane: copy.lane }));
    }
    const step = stepById.get(id);
    return [{ certainty: step?.certainty, id, lane: step?.lane }];
  };
  const edges: OrderEdge[] = [];
  for (const edge of graph.edges) {
    if (!copiesOf.has(edge.from) && !copiesOf.has(edge.to)) {
      edges.push(edge);
      continue;
    }
    for (const tail of endpointsOf(edge.from)) {
      for (const head of endpointsOf(edge.to)) {
        if (edge.kind === "fifo" && tail.lane !== head.lane) continue;
        edges.push({
          ...edge,
          certainty: weakest([ edge.certainty, tail.certainty ?? edge.certainty, head.certainty ?? edge.certainty, ]),
          from: tail.id,
          to: head.id,
        });
      }
    }
  }
  const steps = graph.steps.flatMap((step) => copiesOf.get(step.id) ?? [step]);
  const sink = graph.sink;
  return {
    edges,
    lanes: graph.lanes,
    regions: graph.regions,
    steps,
    ...(sink === undefined
      ? {}
      : { sink: { fedBy: sink.fedBy.flatMap((id) => endpointsOf(id).map((end) => end.id)) } }),
  };
}
export function dedupeFacts(facts: readonly Fact[]): Fact[] {
  const byPair = new Map<string, Fact>();
  for (const fact of facts) {
    const key = `${fact.from}|${fact.to}`;
    const existing = byPair.get(key);
    if (existing === undefined) {
      byPair.set(key, { ...fact, ...(fact.toPhases === undefined ? {} : { toPhases: new Set(fact.toPhases) }), });
      continue;
    }
    if (KIND_RANK[fact.kind] > KIND_RANK[existing.kind]) existing.kind = fact.kind;
    if (fact.exact !== undefined && existing.exact === undefined) existing.exact = fact.exact;
    else if (fact.exact === true) existing.exact = true;
    if (fact.certainty === "maybe") existing.certainty = "maybe";
    if (fact.viaJump !== true) delete existing.viaJump;
    if (fact.toPhases === undefined) delete existing.toPhases;
    else if (existing.toPhases !== undefined) {
      for (const phase of fact.toPhases) existing.toPhases.add(phase);
    }
  }
  return [...byPair.values()];
}
export function weakest(values: readonly Certainty[]): Certainty {
  return values.includes("maybe") ? "maybe" : "always";
}
