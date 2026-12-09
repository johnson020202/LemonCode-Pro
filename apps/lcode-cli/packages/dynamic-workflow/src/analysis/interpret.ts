import ts from "typescript";
import type { WorkflowProgram } from "../compiler/compile.js";
import type { SiteTable } from "./sites.js";
import { provisionalFanoutId, type TaintFacts, type TaintOcc } from "./domain.js";
import { computeArtifactTypes, type ArtifactTypes } from "./artifact-types.js";
import { Evaluator } from "./taint.js";
import { traceOrder, type OrderTrace } from "./causality-order.js";
import { literalCardinality } from "./fanout-cardinality.js";
import type { ApplicationVia } from "./state.js";
import type { AnalysisCore, CoreActorSite, CoreAskSite, CoreFacts, CoreFanoutSite, CoreSimpleSite, CoreSites, CoreTypes } from "./core.js";
export function interpret(workflow: WorkflowProgram, table: SiteTable): AnalysisCore {
  const evaluator = new Evaluator(workflow, table);
  evaluator.converge();
  const facts = evaluator.s.emitFacts();
  const oracle = evaluator.s.emitOracle();
  const trace = traceOrder(workflow, table, oracle);
  return mintCore(workflow, table, facts, trace, oracle.applications);
}
function mintCore(
  workflow: WorkflowProgram,
  table: SiteTable,
  facts: TaintFacts,
  trace: OrderTrace,
  applications: ReadonlyMap<ts.Node, ReadonlyMap<ts.Node, ApplicationVia>>,
): AnalysisCore {
  const { scriptFile } = workflow;
  const fanoutId = new Map<string, string>();
  facts.promoted.forEach((fanout, index) => fanoutId.set(fanout.id, `fan-out#${index + 1}`));
  const rename = (site: string): string => fanoutId.get(site) ?? site;
  const spanOf = (node: ts.Node): { start: number; end: number } => ({ end: node.getEnd(), start: node.getStart(scriptFile) });
  const insideSpan = (pos: number, span: { start: number; end: number }): boolean => span.start <= pos && pos < span.end;
  const promotedSpans: Array<{ id: string; start: number; end: number }> = [];
  for (const cand of table.iterations) {
    const id = fanoutId.get(provisionalFanoutId(cand.order));
    if (id === undefined) continue;
    const seedSpans = [spanOf(cand.body)];
    if (cand.call !== undefined) {
      for (const [fn, via] of applications.get(cand.call) ?? []) {
        if (via === "argument") seedSpans.push(spanOf(fn));
      }
    }
    const spans = [...seedSpans];
    const seen = new Set<ts.Node>();
    for (let i = 0; i < spans.length; i += 1) {
      const span = spans[i] as { start: number; end: number };
      for (const [site, fns] of applications) {
        if (!insideSpan(site.getStart(scriptFile), span)) continue;
        for (const fn of fns.keys()) {
          if (seen.has(fn)) continue;
          seen.add(fn);
          spans.push(spanOf(fn));
        }
      }
    }
    for (const span of spans) promotedSpans.push({ id, ...span });
  }
  const within = (pos: number): string | undefined => {
    let best: { id: string; start: number } | undefined;
    for (const span of promotedSpans) {
      if (insideSpan(pos, span) && (best === undefined || span.start > best.start)) {
        best = { id: span.id, start: span.start };
      }
    }
    return best?.id;
  };
  const withinOf = (node: ts.Node): { within?: string } => {
    const enclosing = within(node.getStart(scriptFile));
    return enclosing === undefined ? {} : { within: enclosing };
  };
  const asks: CoreAskSite[] = table.asks.map((site) => ({
    ...(ts.isOptionalChain(site.call) ? { optional: true as const } : {}),
    id: site.id,
    label: site.label,
    ...(site.labelPattern === undefined ? {} : { labelPattern: site.labelPattern }),
    loc: site.loc,
    order: site.order,
    ...withinOf(site.call),
  }));
  const simple = (site: { id: string; order: number; label: string; loc: CoreSimpleSite["loc"]; call: ts.Node }): CoreSimpleSite => ({ id: site.id, label: site.label, loc: site.loc, order: site.order, ...withinOf(site.call), });
  const actors: CoreActorSite[] = table.actors.map((site) => ({
    id: site.id,
    loc: site.loc,
    ...(site.name === undefined ? {} : { name: site.name }),
    ...(site.namePattern === undefined ? {} : { namePattern: site.namePattern }),
    order: site.order,
    ...withinOf(site.call),
  }));
  const candByOrder = new Map(table.iterations.map((cand) => [cand.order, cand]));
  const checker = workflow.program.getTypeChecker();
  const fanouts: CoreFanoutSite[] = facts.promoted.map((fanout) => {
    const cand = candByOrder.get(fanout.order);
    const cardinality = cand === undefined ? undefined : literalCardinality(cand.iterated, checker);
    return {
      id: fanoutId.get(fanout.id) as string,
      label: fanout.label,
      loc: fanout.loc,
      order: fanout.order,
      ...(cand === undefined ? {} : withinOf(cand.iterated)),
      ...(cardinality === undefined ? {} : { cardinality }),
    };
  });
  const sites: CoreSites = { actors, asks, fanouts, joins: table.joins.map(simple), worldReads: table.worldReads.map(simple), };
  return { facts: mintFacts(facts, fanoutId, rename), sites, trace, types: mintTypes(computeArtifactTypes(workflow, table), rename), };
}
function mintFacts(
  facts: TaintFacts,
  fanoutId: Map<string, string>,
  rename: (site: string) => string,
): CoreFacts {
  const renameOccs = (occs: TaintOcc[]): TaintOcc[] =>
    occs.map((occ) => ({ exact: occ.exact, site: rename(occ.site), ...(occ.port === undefined ? {} : { port: occ.port }) }));
  const renameMap = (map: Map<string, TaintOcc[]>): Map<string, TaintOcc[]> => {
    const out = new Map<string, TaintOcc[]>();
    for (const [sink, occs] of map) out.set(sink, renameOccs(occs));
    return out;
  };
  const fanoutIn = new Map<string, TaintOcc[]>();
  for (const [provId, occs] of facts.fanoutIn) {
    const finalId = fanoutId.get(provId);
    if (finalId === undefined) continue;
    fanoutIn.set(finalId, renameOccs(occs));
  }
  return {
    askActor: renameMap(facts.askActor),
    askData: renameMap(facts.askData),
    fanoutIn,
    joinIn: renameMap(facts.joinIn),
    returnData: renameOccs(facts.returnData),
    worldReadData: renameMap(facts.worldReadData),
  };
}
function mintTypes(types: ArtifactTypes, rename: (site: string) => string): CoreTypes {
  const siteType = new Map<string, string>();
  for (const [id, type] of types.siteType) siteType.set(rename(id), type);
  return { joinPortTypes: types.joinPortTypes, siteType };
}
