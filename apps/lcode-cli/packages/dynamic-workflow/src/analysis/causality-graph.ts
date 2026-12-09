import type { AnalysisCore } from "./core.js";
import { isStructuralRegionKind, type RegionKind } from "./constants.js";
import type { OrderRegion } from "./causality-order.js";
import { reduceOrdering, type OrderKind } from "./causality-reduce.js";
import { collectPhaseClaims, projectPhaseGraph, type PhaseSourceFact } from "./phase-graph.js";
import type { SiteGraph, SiteLoc, SiteNode } from "./types.js";
import { SINK_ID, UNKNOWN_LANE, WORKSPACE_LANE } from "./causality-graph-types.js";
import type { CausalityGraph, Certainty, Fact, Lane } from "./causality-graph-types.js";
import type { OrderEdge, Region, Step, StepKind } from "./causality-graph-types.js";
import { dedupeFacts, expandMaySetLanes, weakest } from "./causality-graph-lanes.js";
export type { NamePattern } from "./types.js";
export { SINK_ID, UNKNOWN_LANE, WORKSPACE_LANE } from "./causality-graph-types.js";
export type { CausalityGraph, Certainty, Lane, OrderEdge } from "./causality-graph-types.js";
export type { Phase, Region, Step, StepKind } from "./causality-graph-types.js";
export type { OrderKind, RegionKind };
export function projectCausalityGraph(core: AnalysisCore, site: SiteGraph): CausalityGraph {
  const trace = core.trace;
  const regionById = new Map<string, OrderRegion>(trace.regions.map((region) => [region.id, region]));
  const stepNodes = site.nodes.filter(
    (node): node is SiteNode & { loc: SiteLoc } =>
      (node.kind === "ask" || node.kind === "world-read") && node.loc !== undefined,
  );
  const stepIds = new Set(stepNodes.map((node) => node.id));
  const minIssue = new Map<string, number>();
  const maxIssue = new Map<string, number>();
  const innermostRegion = new Map<string, string>();
  const regionsOf = new Map<string, Set<string>>();
  const unconditional = new Set<string>();
  const actorRegions = new Map<string, readonly string[]>();
  const settled = new Map<string, Map<string, boolean>>();
  const settledInside = new Map<string, Set<string>>();
  const facts: Fact[] = [];
  let clock = 0;
  const chainIsCertain = (chain: readonly string[]): boolean =>
    chain.every((id) => {
      const region = regionById.get(id);
      if (region === undefined) return false;
      if (isStructuralRegionKind(region.kind)) return true;
      if (region.kind === "seq" || region.kind === "parallel") return true;
      return region.kind === "loop" && region.entered;
    });
  const homeOf = (chain: readonly string[]): string => {
    for (let i = chain.length - 1; i >= 0; i -= 1) {
      const id = chain[i] as string;
      const kind = regionById.get(id)?.kind;
      if (kind !== undefined && !isStructuralRegionKind(kind)) return id;
    }
    return trace.root;
  };
  const frameOf = (regions: readonly string[]): string => {
    for (let i = regions.length - 1; i >= 0; i -= 1) {
      const id = regions[i] as string;
      if (regionById.get(id)?.strand === true) return id;
    }
    return trace.root;
  };
  const visibleFrames = (regions: readonly string[]): Set<string> => {
    const out = new Set<string>([trace.root]);
    for (const id of regions) if (regionById.get(id)?.strand === true) out.add(id);
    return out;
  };
  const visibleParent = (region: OrderRegion): string | undefined => {
    let parent = region.parent === undefined ? undefined : regionById.get(region.parent);
    while (parent !== undefined && isStructuralRegionKind(parent.kind)) {
      parent = parent.parent === undefined ? undefined : regionById.get(parent.parent);
    }
    return parent?.id;
  };
  const deferredByStep = new Map<string, Map<string, "continue" | "break">>();
  for (const event of trace.events) {
    if (event.at === "mark") continue;
    if (event.at === "jump") {
      if (event.kind !== "continue" && event.kind !== "break") continue;
      let arm: string | undefined;
      for (let i = event.regions.length - 1; i >= 0; i -= 1) {
        const id = event.regions[i] as string;
        if (id === event.target) break;
        if (regionById.get(id)?.kind === "branch") arm = id;
      }
      if (arm === undefined || !event.regions.includes(event.target)) continue;
      for (const [step, regions] of regionsOf) {
        if (!regions.has(arm)) continue;
        const loops = deferredByStep.get(step) ?? new Map<string, "continue" | "break">();
        loops.set(event.target, event.kind);
        deferredByStep.set(step, loops);
      }
      continue;
    }
    if (event.at === "settle") {
      const frame = frameOf(event.regions);
      for (const step of event.steps) {
        const byFrame = settled.get(step) ?? new Map<string, boolean>();
        const prior = byFrame.get(frame);
        if (prior === undefined || (prior && !event.maybe)) byFrame.set(frame, event.maybe);
        settled.set(step, byFrame);
      }
      for (const id of event.regions) {
        const set = settledInside.get(id) ?? new Set<string>();
        for (const step of event.steps) set.add(step);
        settledInside.set(id, set);
      }
      continue;
    }
    if (event.at === "actor") {
      if (!actorRegions.has(event.actor)) actorRegions.set(event.actor, event.regions);
      continue;
    }
    const at = clock;
    clock += 1;
    if (!minIssue.has(event.step)) {
      minIssue.set(event.step, at);
      innermostRegion.set(event.step, homeOf(event.regions));
    }
    maxIssue.set(event.step, at);
    const seen = regionsOf.get(event.step) ?? new Set<string>();
    for (const id of event.regions) seen.add(id);
    regionsOf.set(event.step, seen);
    if (chainIsCertain(event.regions)) unconditional.add(event.step);
    const visible = visibleFrames(event.regions);
    for (const [from, byFrame] of settled) {
      if (from === event.step) continue;
      let mayHaveSettled: boolean | undefined;
      for (const [frame, maybe] of byFrame) {
        if (!visible.has(frame)) continue;
        mayHaveSettled = mayHaveSettled === undefined ? maybe : mayHaveSettled && maybe;
      }
      if (mayHaveSettled === undefined) continue;
      let viaJump = false;
      let unrealizable = false;
      for (const [loop, kind] of deferredByStep.get(from) ?? []) {
        if (!event.regions.includes(loop)) continue;
        if (kind === "break") unrealizable = true;
        else viaJump = true;
      }
      if (unrealizable) continue;
      facts.push({
        certainty: mayHaveSettled ? "maybe" : "always",
        from,
        kind: "seq",
        to: event.step,
        toPhases: new Set([event.phase]),
        ...(viaJump ? { viaJump: true as const } : {}),
      });
    }
  }
  const laneSet = new Map<string, string[]>();
  for (const node of stepNodes) {
    if (node.kind === "world-read") {
      laneSet.set(node.id, [WORKSPACE_LANE]);
      continue;
    }
    const actors = node.actors ?? [];
    laneSet.set(node.id, actors.length > 0 ? [...actors] : [UNKNOWN_LANE]);
  }
  const familiesOf = (actorId: string): string[] =>
    (actorRegions.get(actorId) ?? []).filter((id) => {
      const kind = regionById.get(id)?.kind;
      return kind === "fanout" || kind === "loop";
    });
  const controlled = new Set<string>();
  for (const control of trace.controls) {
    for (const step of stepNodes) {
      if (!(regionsOf.get(step.id)?.has(control.region) ?? false)) continue;
      controlled.add(step.id);
      for (const controller of control.controllers) {
        if (controller === step.id || !stepIds.has(controller)) continue;
        facts.push({ certainty: "always", from: controller, kind: "control", to: step.id });
      }
      for (const controller of control.maybeControllers) {
        if (controller === step.id || !stepIds.has(controller)) continue;
        facts.push({ certainty: "maybe", from: controller, kind: "control", to: step.id });
      }
    }
  }
  const certaintyOf = (step: string): Certainty =>
    unconditional.has(step) && !controlled.has(step) ? "always" : "maybe";
  for (const edge of site.edges) {
    if (edge.kind !== "data" || !stepIds.has(edge.from)) continue;
    if (edge.to !== SINK_ID && !stepIds.has(edge.to)) continue;
    facts.push({ certainty: "always", exact: edge.exact, from: edge.from, kind: "data", to: edge.to });
  }
  const issueOrder = [...stepNodes].sort(
    (a, b) => (minIssue.get(a.id) ?? 0) - (minIssue.get(b.id) ?? 0),
  );
  const realLanes = (step: string): string[] =>
    (laneSet.get(step) ?? []).filter((lane) => lane !== WORKSPACE_LANE && lane !== UNKNOWN_LANE);
  for (let i = 0; i < issueOrder.length; i += 1) {
    for (let j = i + 1; j < issueOrder.length; j += 1) {
      const a = issueOrder[i] as SiteNode;
      const b = issueOrder[j] as SiteNode;
      const lanesA = realLanes(a.id);
      const lanesB = realLanes(b.id);
      if (!lanesA.some((lane) => lanesB.includes(lane))) continue;
      const certainty: Certainty = lanesA.length === 1 && lanesB.length === 1 ? "always" : "maybe";
      facts.push({ certainty, from: a.id, kind: "fifo", to: b.id });
    }
  }
  const repeat = new Map<string, "stack" | "serial">();
  const markRepeat = (step: string, value: "stack" | "serial"): void => {
    if (value === "serial" || !repeat.has(step)) repeat.set(step, value);
  };
  for (const region of trace.regions) {
    if (region.kind !== "loop" && region.kind !== "fanout") continue;
    const inside = issueOrder.filter((node) => regionsOf.get(node.id)?.has(region.id) ?? false);
    if (inside.length === 0) continue;
    const first = inside[0] as SiteNode;
    const settledHere = inside.filter((node) => settledInside.get(region.id)?.has(node.id) ?? false);
    const last = settledHere[settledHere.length - 1];
    if (last !== undefined) {
      facts.push({ certainty: certaintyOf(last.id), from: last.id, kind: "seq", to: first.id });
    }
    for (const node of settledHere) markRepeat(node.id, "serial");
    const awaited = new Set(settledHere.map((node) => node.id));
    for (const node of inside) {
      if (awaited.has(node.id)) continue;
      const lanes = realLanes(node.id);
      const fixedActor = lanes.length === 1 && familiesOf(lanes[0] as string).length === 0;
      if (!fixedActor) {
        markRepeat(node.id, "stack");
        continue;
      }
      facts.push({ certainty: certaintyOf(node.id), from: node.id, kind: "fifo", to: node.id });
      markRepeat(node.id, "serial");
    }
  }
  const deduped = dedupeFacts(facts);
  const positionOf = (id: string): number =>
    id === SINK_ID ? Number.MAX_SAFE_INTEGER : (minIssue.get(id) ?? 0);
  const lastIssueOf = (id: string): number =>
    id === SINK_ID ? Number.MAX_SAFE_INTEGER : (maxIssue.get(id) ?? 0);
  const iterationRegionsOf = (id: string): string[] =>
    [...(regionsOf.get(id) ?? [])].filter((region) => {
      const kind = regionById.get(region)?.kind;
      return kind === "loop" || kind === "fanout";
    });
  const sharesIteration = (a: string, b: string): boolean => {
    const enclosing = new Set(iterationRegionsOf(b));
    return iterationRegionsOf(a).some((region) => enclosing.has(region));
  };
  const realizableCarry = (from: string, to: string): boolean => {
    if (from === to) {
      return iterationRegionsOf(to).length > 0 || lastIssueOf(to) > positionOf(to);
    }
    return sharesIteration(from, to);
  };
  const typed: Fact[] = [];
  for (const fact of deduped) {
    const back =
      fact.viaJump === true || fact.from === fact.to || lastIssueOf(fact.to) <= positionOf(fact.from);
    if (!back) {
      typed.push(fact);
      continue;
    }
    if (!realizableCarry(fact.from, fact.to)) continue;
    const { exact: _exact, kind, ...rest } = fact;
    typed.push({ ...rest, kind: "carry" as const, ...(kind === "carry" ? {} : { carryOf: kind }), });
  }
  const reduced = reduceOrdering(typed);
  const edges: OrderEdge[] = [];
  const fedBy: string[] = [];
  const phaseFacts: PhaseSourceFact[] = [];
  for (const fact of reduced) {
    const certainty = weakest([fact.certainty, certaintyOf(fact.from), certaintyOf(fact.to)]);
    if (fact.to === SINK_ID) {
      fedBy.push(fact.from);
      continue;
    }
    phaseFacts.push({
      certainty,
      from: fact.from,
      kind: fact.kind,
      to: fact.to,
      ...(fact.carryOf === undefined ? {} : { carryOf: fact.carryOf }),
      ...(fact.toPhases === undefined ? {} : { toPhases: fact.toPhases }),
    });
    edges.push({
      certainty,
      from: fact.from,
      kind: fact.kind,
      to: fact.to,
      ...(fact.kind === "data" && fact.exact !== undefined ? { exact: fact.exact } : {}),
    });
  }
  edges.sort(
    (a, b) =>
      positionOf(a.from) - positionOf(b.from) ||
      positionOf(a.to) - positionOf(b.to) ||
      a.kind.localeCompare(b.kind),
  );
  fedBy.sort((a, b) => positionOf(a) - positionOf(b));
  const usedLanes = new Set<string>();
  for (const node of stepNodes) for (const lane of laneSet.get(node.id) ?? []) usedLanes.add(lane);
  const laneOrder: Lane[] = [];
  if (usedLanes.has(WORKSPACE_LANE)) laneOrder.push({ id: WORKSPACE_LANE });
  for (const actor of site.actors) {
    if (!usedLanes.has(actor.id)) continue;
    const families = familiesOf(actor.id);
    laneOrder.push({
      id: actor.id,
      loc: actor.loc,
      ...(actor.name === undefined ? {} : { name: actor.name }),
      ...(actor.namePattern === undefined ? {} : { namePattern: actor.namePattern }),
      ...(families.length > 0 ? { families } : {}),
    });
  }
  if (usedLanes.has(UNKNOWN_LANE)) laneOrder.push({ id: UNKNOWN_LANE });
  const keep = new Set<string>();
  const keepWithAncestors = (id: string | undefined): void => {
    let current = id;
    while (current !== undefined && !keep.has(current)) {
      keep.add(current);
      current = regionById.get(current)?.parent;
    }
  };
  for (const node of stepNodes) keepWithAncestors(innermostRegion.get(node.id) ?? trace.root);
  for (const lane of laneOrder) for (const family of lane.families ?? []) keepWithAncestors(family);
  const rename = new Map<string, string>();
  const counters = new Map<RegionKind, number>();
  const regions: Region[] = [];
  for (const region of trace.regions) {
    if (!keep.has(region.id)) continue;
    if (isStructuralRegionKind(region.kind)) continue;
    const next = (counters.get(region.kind) ?? 0) + 1;
    counters.set(region.kind, next);
    const id = `${region.kind}#${next}`;
    rename.set(region.id, id);
    const visible = visibleParent(region);
    const parent = visible === undefined ? undefined : rename.get(visible);
    regions.push({
      id,
      kind: region.kind,
      ...(parent === undefined ? {} : { parent }),
      ...(region.loc === undefined ? {} : { loc: region.loc }),
      ...(region.bound === undefined ? {} : { bound: region.bound }),
      ...(region.label === undefined ? {} : { label: region.label }),
    });
  }
  const renamed = (id: string): string => rename.get(id) ?? id;
  for (const lane of laneOrder) {
    if (lane.families !== undefined) lane.families = lane.families.map(renamed);
  }
  const steps: Step[] = stepNodes.map((node) => {
    const lanes = laneSet.get(node.id) ?? [UNKNOWN_LANE];
    const repeats = repeat.get(node.id);
    return {
      certainty: certaintyOf(node.id),
      id: node.id,
      kind: node.kind as StepKind,
      label: node.label,
      ...(node.labelPattern === undefined ? {} : { labelPattern: node.labelPattern }),
      lane: lanes[0] as string,
      loc: node.loc,
      region: renamed(innermostRegion.get(node.id) ?? trace.root),
      ...(lanes.length > 1 ? { lanes } : {}),
      ...(repeats === undefined ? {} : { repeat: repeats }),
    };
  });
  const expanded = expandMaySetLanes({ edges, lanes: laneOrder, regions, steps, ...(fedBy.length > 0 ? { sink: { fedBy } } : {}), });
  return projectPhaseGraph(
    expanded,
    trace.phases,
    collectPhaseClaims(trace.events, stepIds, chainIsCertain, controlled),
    phaseFacts,
    sharesIteration,
  );
}
