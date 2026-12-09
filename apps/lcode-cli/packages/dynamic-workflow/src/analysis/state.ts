import ts from "typescript";
import type { WorkflowProgram } from "../compiler/compile.js";
import type { IterationCandidate, SiteTable } from "./sites.js";
import { addOcc, addPlaceholder, collapse, emptyValue, isActorSite, isFunctionLike, mergeInto, phKey, provisionalFanoutId, type AbstractValue, type Placeholder, type PromotedFanout, type TaintFacts, type TaintOcc } from "./domain.js";
import { findWorkflowBody } from "./domain.js";
export type ApplicationVia = "callee" | "argument";
export class TaintState {
  readonly checker: ts.TypeChecker;
  readonly program: ts.Program;
  readonly scriptFile: ts.SourceFile;
  readonly body: ts.Block;
  readonly askByCall = new Map<ts.CallExpression, string>();
  readonly askSites = new Map<string, { receiver: ts.Expression; instructions: ts.Expression | undefined }>();
  readonly worldByCall = new Map<ts.CallExpression, { id: string; args: readonly ts.Expression[] }>();
  readonly joinByCall = new Map<ts.CallExpression, { id: string; arg: ts.Expression | undefined }>();
  readonly actorByCall = new Map<ts.CallExpression, string>();
  readonly candByCall = new Map<ts.CallExpression, IterationCandidate>();
  readonly candByForOf = new Map<ts.Node, IterationCandidate>();
  readonly applications = new Map<ts.Node, Map<ts.Node, ApplicationVia>>();
  readonly joinResults = new Map<ts.CallExpression, AbstractValue>();
  readonly condPlaces = new Map<ts.ConditionalExpression, AbstractValue>();
  readonly literalPlaces = new Map<ts.ObjectLiteralExpression | ts.ArrayLiteralExpression, AbstractValue>();
  readonly fnId = new Map<ts.Node, number>();
  readonly fnParamSymbols = new Map<number, (ts.Symbol | undefined)[]>();
  readonly functions: ts.Node[] = [];
  readonly callbackNodes = new Set<ts.Node>();
  readonly settersByProp = new Map<string, number[]>();
  readonly classInstances = new Map<ts.Node, AbstractValue>();
  readonly classes: ts.Node[] = [];
  readonly env = new Map<ts.Symbol, AbstractValue>();
  readonly summaries = new Map<number, AbstractValue>();
  readonly paramActuals = new Map<string, AbstractValue>();
  readonly phCallActuals = new Map<string, AbstractValue>();
  readonly reachSet = new Set<string>();
  readonly calledFns = new Map<string, Set<number>>();
  readonly promotedOrders = new Set<number>();
  readonly reduceAcc = new Map<number, AbstractValue>();
  readonly askInstr = new Map<string, AbstractValue>();
  readonly askRecv = new Map<string, AbstractValue>();
  readonly worldRead = new Map<string, AbstractValue>();
  readonly joinInByPort = new Map<string, Map<number, AbstractValue>>();
  readonly fanoutInVal = new Map<string, AbstractValue>();
  readonly awaitVal = new Map<number, AbstractValue>();
  readonly guardVal = new Map<number, AbstractValue>();
  readonly returnVal = emptyValue();
  readonly thrownVal = emptyValue();
  changed = false;
  constructor(
    workflow: WorkflowProgram,
    readonly table: SiteTable,
  ) {
    this.checker = workflow.program.getTypeChecker();
    this.program = workflow.program;
    this.scriptFile = workflow.scriptFile;
    this.body = findWorkflowBody(workflow.scriptFile);
    this.buildLookups();
    this.collectFunctions();
  }
  private buildLookups(): void {
    for (const site of this.table.asks) {
      this.askByCall.set(site.call, site.id);
      this.askSites.set(site.id, { instructions: site.instructions, receiver: site.receiver });
    }
    for (const site of this.table.worldReads) this.worldByCall.set(site.call, { args: site.args, id: site.id });
    for (const site of this.table.joins) this.joinByCall.set(site.call, { arg: site.arg, id: site.id });
    for (const site of this.table.actors) this.actorByCall.set(site.call, site.id);
    for (const cand of this.table.iterations) {
      if (cand.form === "array-method" && cand.call !== undefined) {
        this.candByCall.set(cand.call, cand);
        if (cand.callback !== undefined) this.callbackNodes.add(cand.callback);
      } else if (cand.form === "for-of") {
        this.candByForOf.set(cand.body.parent, cand);
      }
    }
  }
  private collectFunctions(): void {
    const visit = (node: ts.Node): void => {
      if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
        this.classInstances.set(node, emptyValue());
        this.classes.push(node);
      }
      if (isFunctionLike(node) && !this.callbackNodes.has(node)) {
        const id = this.functions.length;
        this.fnId.set(node, id);
        this.functions.push(node);
        const decl = node as ts.SignatureDeclaration;
        this.fnParamSymbols.set(
          id,
          decl.parameters.map((p) =>
            ts.isIdentifier(p.name) ? this.checker.getSymbolAtLocation(p.name) : undefined,
          ),
        );
        if (ts.isSetAccessorDeclaration(node) && !ts.isComputedPropertyName(node.name)) {
          const name = node.name.getText(this.scriptFile);
          const list = this.settersByProp.get(name);
          if (list === undefined) this.settersByProp.set(name, [id]);
          else list.push(id);
        }
      }
      ts.forEachChild(node, visit);
    };
    for (const stmt of this.body.statements) visit(stmt);
  }
  bindSymbol(sym: ts.Symbol, value: AbstractValue): void {
    const existing = this.env.get(sym);
    if (existing === undefined) {
      this.env.set(sym, value);
      this.changed = true;
      return;
    }
    if (existing !== value && mergeInto(existing, value)) this.changed = true;
  }
  envSlot(sym: ts.Symbol): AbstractValue {
    let slot = this.env.get(sym);
    if (slot === undefined) {
      slot = emptyValue();
      this.env.set(sym, slot);
    }
    return slot;
  }
  summaryOf(id: number): AbstractValue {
    let slot = this.summaries.get(id);
    if (slot === undefined) {
      slot = emptyValue();
      this.summaries.set(id, slot);
    }
    return slot;
  }
  instanceOf(cls: ts.Node): AbstractValue {
    let inst = this.classInstances.get(cls);
    if (inst === undefined) {
      inst = emptyValue();
      this.classInstances.set(cls, inst);
    }
    return inst;
  }
  joinResultOf(call: ts.CallExpression): AbstractValue {
    let result = this.joinResults.get(call);
    if (result === undefined) {
      result = emptyValue();
      this.joinResults.set(call, result);
    }
    return result;
  }
  condPlaceOf(node: ts.ConditionalExpression): AbstractValue {
    let place = this.condPlaces.get(node);
    if (place === undefined) {
      place = emptyValue();
      this.condPlaces.set(node, place);
    }
    return place;
  }
  literalPlaceOf(node: ts.ObjectLiteralExpression | ts.ArrayLiteralExpression, fresh: AbstractValue): AbstractValue {
    const place = this.literalPlaces.get(node);
    if (place === undefined) {
      this.literalPlaces.set(node, fresh);
      return fresh;
    }
    if (mergeInto(place, fresh)) this.changed = true;
    return place;
  }
  mergeReturn(value: AbstractValue): void {
    if (mergeInto(this.returnVal, value)) this.changed = true;
  }
  mergeThrown(value: AbstractValue): void {
    if (mergeInto(this.thrownVal, value)) this.changed = true;
  }
  mergeSink<K>(map: Map<K, AbstractValue>, id: K, value: AbstractValue): void {
    let slot = map.get(id);
    if (slot === undefined) {
      slot = emptyValue();
      map.set(id, slot);
    }
    if (mergeInto(slot, value)) this.changed = true;
  }
  mergeJoinIn(id: string, port: number, value: AbstractValue): void {
    let ports = this.joinInByPort.get(id);
    if (ports === undefined) {
      ports = new Map();
      this.joinInByPort.set(id, ports);
    }
    let slot = ports.get(port);
    if (slot === undefined) {
      slot = emptyValue();
      ports.set(port, slot);
    }
    if (mergeInto(slot, value)) this.changed = true;
  }
  addParamActual(id: number, param: number, value: AbstractValue): void {
    const key = `${id}:${param}`;
    let slot = this.paramActuals.get(key);
    if (slot === undefined) {
      slot = emptyValue();
      this.paramActuals.set(key, slot);
    }
    if (mergeInto(slot, value)) this.changed = true;
  }
  recordPhCall(key: string, value: AbstractValue): void {
    let slot = this.phCallActuals.get(key);
    if (slot === undefined) {
      slot = emptyValue();
      this.phCallActuals.set(key, slot);
    }
    if (mergeInto(slot, value)) this.changed = true;
  }
  phCallActualsOf(id: number, param: number): AbstractValue | undefined {
    return this.phCallActuals.get(`${id}:${param}`);
  }
  reduceAccOf(order: number): AbstractValue {
    let slot = this.reduceAcc.get(order);
    if (slot === undefined) {
      slot = emptyValue();
      this.reduceAcc.set(order, slot);
    }
    return slot;
  }
  mergeReduceAcc(order: number, value: AbstractValue): void {
    if (mergeInto(this.reduceAccOf(order), value)) this.changed = true;
  }
  markCalled(regionStack: string[], id: number): void {
    for (const region of regionStack) {
      let called = this.calledFns.get(region);
      if (called === undefined) {
        called = new Set();
        this.calledFns.set(region, called);
      }
      if (!called.has(id)) {
        called.add(id);
        this.changed = true;
      }
    }
  }
  recordApplication(site: ts.Node, fn: ts.Node, via: ApplicationVia): void {
    let applied = this.applications.get(site);
    if (applied === undefined) {
      applied = new Map();
      this.applications.set(site, applied);
    }
    if (applied.get(fn) !== "callee") applied.set(fn, via);
  }
  markFacade(regionStack: string[]): void {
    for (const region of regionStack) {
      if (!this.reachSet.has(region)) {
        this.reachSet.add(region);
        this.changed = true;
      }
    }
  }
  propagateReachability(): void {
    let grew = true;
    while (grew) {
      grew = false;
      for (const [region, fns] of this.calledFns) {
        if (this.reachSet.has(region)) continue;
        for (const id of fns) {
          if (this.reachSet.has(`fn@${id}`)) {
            this.reachSet.add(region);
            this.changed = true;
            grew = true;
            break;
          }
        }
      }
    }
  }
  recomputePromotion(): void {
    for (const cand of this.table.iterations) {
      if (this.promotedOrders.has(cand.order)) continue;
      if (this.reachSet.has(`cand@${cand.order}`)) {
        this.promotedOrders.add(cand.order);
        this.changed = true;
      }
    }
  }
  emitFacts(): TaintFacts {
    const askData = new Map<string, TaintOcc[]>();
    const askActor = new Map<string, TaintOcc[]>();
    const worldReadData = new Map<string, TaintOcc[]>();
    const joinIn = new Map<string, TaintOcc[]>();
    const fanoutIn = new Map<string, TaintOcc[]>();
    for (const [id, value] of this.askInstr) askData.set(id, this.resolveArtifact(value));
    for (const [id, value] of this.askRecv) askActor.set(id, this.resolveActor(value));
    for (const [id, value] of this.worldRead) worldReadData.set(id, this.resolveArtifact(value));
    for (const [id, ports] of this.joinInByPort) {
      const occs: TaintOcc[] = [];
      for (const [port, value] of ports) {
        for (const occ of this.resolveArtifact(value)) {
          occs.push({ exact: occ.exact, site: occ.site, ...(port >= 0 ? { port } : {}) });
        }
      }
      joinIn.set(id, occs);
    }
    for (const [id, value] of this.fanoutInVal) fanoutIn.set(id, this.resolveArtifact(value));
    const promoted: PromotedFanout[] = this.table.iterations
      .filter((cand) => this.promotedOrders.has(cand.order))
      .sort((a, b) => a.order - b.order)
      .map((cand) => ({ id: provisionalFanoutId(cand.order), label: "fan-out", loc: cand.loc, order: cand.order }));
    return {
      askActor,
      askData,
      fanoutIn,
      joinIn,
      promoted,
      returnData: this.resolveArtifact(this.returnVal),
      worldReadData,
    };
  }
  emitOracle(): {
    awaitSettles: Map<number, TaintOcc[]>;
    guardReads: Map<number, TaintOcc[]>;
    applications: ReadonlyMap<ts.Node, ReadonlyMap<ts.Node, ApplicationVia>>;
  } {
    const awaitSettles = new Map<number, TaintOcc[]>();
    for (const [pos, value] of this.awaitVal) awaitSettles.set(pos, this.resolveArtifact(value));
    const guardReads = new Map<number, TaintOcc[]>();
    for (const [pos, value] of this.guardVal) guardReads.set(pos, this.resolveArtifact(value));
    return { applications: this.applications, awaitSettles, guardReads };
  }
  private resolveArtifact(value: AbstractValue): TaintOcc[] {
    return this.resolveOccs(value).filter((occ) => !isActorSite(occ.site));
  }
  private resolveActor(value: AbstractValue): TaintOcc[] {
    return this.resolveOccs(value).filter((occ) => isActorSite(occ.site));
  }
  private resolveOccs(value: AbstractValue): TaintOcc[] {
    return [...collapse(this.resolvePlaceholders(value, new Set())).occs.values()];
  }
  private resolvePlaceholders(
    value: AbstractValue,
    visiting: Set<string>,
    seen = new Set<AbstractValue>(),
  ): AbstractValue {
    if (seen.has(value)) return emptyValue();
    seen.add(value);
    const out = emptyValue();
    for (const occ of value.occs.values()) addOcc(out, occ);
    for (const ph of value.phs.values()) this.resolvePlaceholder(out, ph, visiting);
    for (const [key, field] of value.fields) out.fields.set(key, this.resolvePlaceholders(field, visiting, seen));
    for (const el of value.bound ?? []) mergeInto(out, this.resolvePlaceholders(el, visiting, seen));
    return out;
  }
  private resolvePlaceholder(out: AbstractValue, ph: Placeholder, visiting: Set<string>): void {
    if (ph.rest === true) {
      for (const [key, actual] of this.paramActuals) {
        const sep = key.indexOf(":");
        if (Number(key.slice(0, sep)) !== ph.fnId || Number(key.slice(sep + 1)) < ph.param) continue;
        if (visiting.has(key)) continue;
        visiting.add(key);
        mergeInto(out, this.resolvePlaceholders(actual, visiting));
        visiting.delete(key);
      }
      return;
    }
    const key = phKey(ph);
    if (visiting.has(key)) return;
    const actual = this.paramActuals.get(key);
    if (actual === undefined) return;
    visiting.add(key);
    mergeInto(out, this.resolvePlaceholders(actual, visiting));
    visiting.delete(key);
  }
  bindPlaceholderParams(fn: ts.Node, id: number): void {
    const params = (fn as ts.SignatureDeclaration).parameters;
    (this.fnParamSymbols.get(id) ?? []).forEach((sym, param) => {
      if (sym === undefined) return;
      const val = emptyValue();
      const rest = params[param]?.dotDotDotToken !== undefined;
      addPlaceholder(val, { fnId: id, param, ...(rest ? { rest: true } : {}) });
      this.bindSymbol(sym, val);
    });
  }
}
