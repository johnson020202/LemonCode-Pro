import ts from "typescript";
import { adoptFields, cloneValue, collapseInto, emptyValue, mergeInto, type AbstractValue } from "./domain.js";
import type { EvalContext, Evaluator } from "./taint.js";
export function evalArrayLiteral(ev: Evaluator, node: ts.ArrayLiteralExpression, ctx: EvalContext): AbstractValue {
  const out = emptyValue();
  if (node.elements.some((el) => ts.isSpreadElement(el))) {
    const sole = node.elements[0];
    if (node.elements.length === 1 && sole !== undefined && ts.isSpreadElement(sole) && spreadShare(ev, out, sole.expression)) {
      return out;
    }
    for (const el of node.elements) collapseInto(out, ev.evalExpr(el, ctx));
    return out;
  }
  node.elements.forEach((el, index) => out.fields.set(String(index), fieldValue(ev, el, ctx)));
  return out;
}
export function evalObjectLiteral(ev: Evaluator, node: ts.ObjectLiteralExpression, ctx: EvalContext): AbstractValue {
  const out = emptyValue();
  for (const prop of node.properties) {
    if (ts.isPropertyAssignment(prop) && !ts.isComputedPropertyName(prop.name)) {
      out.fields.set(prop.name.getText(ev.s.scriptFile), fieldValue(ev, prop.initializer, ctx));
    } else if (ts.isShorthandPropertyAssignment(prop)) {
      const sym = ev.checker.getShorthandAssignmentValueSymbol(prop);
      out.fields.set(prop.name.text, sym === undefined ? emptyValue() : ev.s.envSlot(sym));
    } else if (ts.isSpreadAssignment(prop)) {
      if (!spreadShare(ev, out, prop.expression)) mergeInto(out, ev.evalExpr(prop.expression, ctx));
    } else if (ts.isMethodDeclaration(prop) && !ts.isComputedPropertyName(prop.name)) {
      const fnVal = emptyValue();
      fnVal.fns.add(prop);
      out.fields.set(prop.name.getText(ev.s.scriptFile), fnVal);
    } else if (ts.isGetAccessorDeclaration(prop) && !ts.isComputedPropertyName(prop.name)) {
      const id = ev.s.fnId.get(prop);
      out.fields.set(prop.name.getText(ev.s.scriptFile), id === undefined ? emptyValue() : cloneValue(ev.s.summaryOf(id)));
    } else if (ts.isPropertyAssignment(prop)) {
      if (ts.isComputedPropertyName(prop.name)) collapseInto(out, ev.evalExpr(prop.name.expression, ctx));
      collapseInto(out, ev.evalExpr(prop.initializer, ctx));
    } else if (
      (ts.isMethodDeclaration(prop) || ts.isGetAccessorDeclaration(prop) || ts.isSetAccessorDeclaration(prop)) &&
      ts.isComputedPropertyName(prop.name)
    ) {
      collapseInto(out, ev.evalExpr(prop.name.expression, ctx));
    }
  }
  return out;
}
function fieldValue(ev: Evaluator, expr: ts.Expression, ctx: EvalContext): AbstractValue {
  return ev.resolvePlace(expr) ?? ev.evalExpr(expr, ctx);
}
function spreadShare(ev: Evaluator, out: AbstractValue, expr: ts.Expression): boolean {
  const place = ev.resolvePlace(expr);
  if (place === undefined) return false;
  adoptFields(out, place);
  mergeInto(out, place);
  return true;
}
