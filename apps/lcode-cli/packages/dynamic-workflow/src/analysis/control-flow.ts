import ts from "typescript";
import { addOcc, cloneValue, collapse, mergeInto, provisionalFanoutId, type AbstractValue } from "./domain.js";
import { bindForInitializer } from "./assign.js";
import type { EvalContext, Evaluator } from "./taint.js";
export function visitForStatement(ev: Evaluator, node: ts.ForStatement, ctx: EvalContext): void {
  if (node.initializer !== undefined) {
    if (ts.isVariableDeclarationList(node.initializer)) {
      for (const decl of node.initializer.declarations) ev.handleDeclaration(decl, ctx);
    } else {
      ev.evalExpr(node.initializer, ctx);
    }
  }
  if (node.condition !== undefined) ev.recordGuard(node.condition, ev.evalExpr(node.condition, ctx));
  if (node.incrementor !== undefined) ev.evalExpr(node.incrementor, ctx);
  ev.visit(node.statement, ctx);
}
export function handleForOf(ev: Evaluator, node: ts.ForOfStatement, ctx: EvalContext): void {
  const cand = ev.s.candByForOf.get(node);
  const iterated = collapse(ev.evalExpr(node.expression, ctx));
  if (node.awaitModifier !== undefined) {
    ev.s.mergeSink(ev.s.awaitVal, node.expression.getStart(ev.s.scriptFile), iterated);
  }
  const element = cloneValue(iterated);
  let regionStack = ctx.regionStack;
  if (cand !== undefined) {
    const fanoutId = provisionalFanoutId(cand.order);
    if (ev.s.promotedOrders.has(cand.order)) {
      ev.s.mergeSink(ev.s.fanoutInVal, fanoutId, iterated);
      addOcc(element, { exact: true, site: fanoutId });
    }
    regionStack = [...ctx.regionStack, `cand@${cand.order}`];
  }
  bindForInitializer(ev, node.initializer, element, ctx);
  ev.visit(node.statement, { onReturn: ctx.onReturn, regionStack });
  const collectionPlace = ev.resolvePlace(node.expression);
  if (collectionPlace !== undefined) {
    const writeBackFields = (holder: AbstractValue): void => {
      for (const field of holder.fields.values()) {
        if (mergeInto(collectionPlace, collapse(field))) ev.s.changed = true;
      }
    };
    writeBackFields(element);
    for (const sym of boundSymbolsOfForInitializer(ev, node.initializer)) {
      const slot = ev.s.env.get(sym);
      if (slot !== undefined && slot !== collectionPlace) writeBackFields(slot);
    }
  }
}
function boundSymbolsOfForInitializer(ev: Evaluator, initializer: ts.ForInitializer): ts.Symbol[] {
  const out: ts.Symbol[] = [];
  const addName = (name: ts.BindingName): void => {
    if (ts.isIdentifier(name)) {
      const sym = ev.checker.getSymbolAtLocation(name);
      if (sym !== undefined) out.push(sym);
      return;
    }
    for (const el of name.elements) {
      if (ts.isBindingElement(el)) addName(el.name);
    }
  };
  if (ts.isVariableDeclarationList(initializer)) {
    const decl = initializer.declarations[0];
    if (decl !== undefined) addName(decl.name);
    return out;
  }
  if (ts.isIdentifier(initializer)) {
    const sym = ev.checker.getSymbolAtLocation(initializer);
    if (sym !== undefined) out.push(sym);
  }
  return out;
}
export function handleForIn(ev: Evaluator, node: ts.ForInStatement, ctx: EvalContext): void {
  bindForInitializer(ev, node.initializer, collapse(ev.evalExpr(node.expression, ctx)), ctx);
  ev.visit(node.statement, ctx);
}
