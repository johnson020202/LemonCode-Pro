import ts from "typescript";
import { adoptFields, collapse, emptyValue, mergeInto, replayMayAliasMerge, type AbstractValue } from "./domain.js";
import { mergeIntoRootIdentifier } from "./assign.js";
import type { EvalContext, Evaluator } from "./taint.js";
export function isObjectAssign(access: ts.PropertyAccessExpression): boolean {
  return ts.isIdentifier(access.expression) && access.expression.text === "Object" && access.name.text === "assign";
}
export function handleHeapMutator(
  ev: Evaluator,
  node: ts.CallExpression,
  access: ts.PropertyAccessExpression,
  ctx: EvalContext,
): AbstractValue {
  const container = ev.resolvePlace(access.expression, true);
  if (container === undefined) ev.evalExpr(access.expression, ctx);
  for (const arg of node.arguments) {
    const argVal = collapse(ev.evalExpr(arg, ctx));
    if (container !== undefined) {
      if (mergeInto(container, argVal)) ev.s.changed = true;
      if (replayMayAliasMerge(container, argVal)) ev.s.changed = true;
    } else {
      mergeIntoRootIdentifier(ev, access.expression, argVal);
    }
  }
  return emptyValue();
}
export function handleObjectAssign(ev: Evaluator, node: ts.CallExpression, ctx: EvalContext): AbstractValue {
  const [targetArg, ...sources] = node.arguments;
  if (targetArg === undefined) return emptyValue();
  const targetLive = ev.resolvePlace(targetArg, true);
  const result = ev.evalExpr(targetArg, ctx);
  for (const src of sources) {
    const srcPlace = ev.resolvePlace(src);
    const srcVal = srcPlace ?? ev.evalExpr(src, ctx);
    if (targetLive !== undefined) {
      if (srcPlace !== undefined && adoptFields(targetLive, srcPlace)) ev.s.changed = true;
      if (mergeInto(targetLive, srcVal)) ev.s.changed = true;
    }
    mergeInto(result, srcVal);
  }
  return result;
}
