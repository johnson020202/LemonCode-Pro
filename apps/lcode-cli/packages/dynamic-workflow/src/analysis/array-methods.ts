import ts from "typescript";
import type { IterationCandidate } from "./sites.js";
import { addOcc, cloneValue, collapse, emptyValue, mergeInto, provisionalFanoutId, unionValues, type AbstractValue } from "./domain.js";
import { applyCallbackFns } from "./calls.js";
import type { EvalContext, Evaluator } from "./taint.js";
export function handleArrayMethod(
  ev: Evaluator,
  node: ts.CallExpression,
  cand: IterationCandidate,
  ctx: EvalContext,
): AbstractValue {
  const semantics = cand.semantics;
  const iterated = collapse(ev.evalExpr(cand.iterated, ctx));
  const fanoutId = provisionalFanoutId(cand.order);
  const promoted = ev.s.promotedOrders.has(cand.order);
  if (promoted) ev.s.mergeSink(ev.s.fanoutInVal, fanoutId, iterated);
  const element = cloneValue(iterated);
  if (promoted) addOcc(element, { exact: true, site: fanoutId });
  const regionStack = [...ctx.regionStack, `cand@${cand.order}`];
  const isReduce = semantics?.accumulatorParam !== undefined;
  const elementParams = semantics?.elementParams ?? [0];
  const wholeParams = semantics?.wholeParams ?? [2];
  const seedArg = node.arguments[1];
  const accumulator = (): { place?: AbstractValue; value: AbstractValue } => {
    const chain = ev.s.reduceAccOf(cand.order);
    const seedPlace = seedArg === undefined ? undefined : ev.resolvePlace(seedArg);
    if (seedPlace !== undefined) {
      if (mergeInto(seedPlace, chain)) ev.s.changed = true;
      return { place: seedPlace, value: seedPlace };
    }
    const initial = seedArg === undefined ? element : ev.evalExpr(seedArg, ctx);
    return { value: unionValues(initial, chain) };
  };
  const callbackReturn = emptyValue();
  const cb = cand.callback;
  if (cb !== undefined) {
    const cbCtx: EvalContext = { onReturn: (value) => void mergeInto(callbackReturn, value), regionStack, };
    if (isReduce) bindCallbackParam(ev, cb, semantics?.accumulatorParam ?? 0, accumulator().value, cbCtx);
    elementParams.forEach((index, i) => bindCallbackParam(ev, cb, index, i === 0 ? element : cloneValue(element), cbCtx));
    for (const index of wholeParams) bindCallbackParam(ev, cb, index, cloneValue(element), cbCtx);
    if (ts.isBlock(cb.body)) {
      for (const stmt of cb.body.statements) ev.visit(stmt, cbCtx);
    } else {
      mergeInto(callbackReturn, ev.evalExpr(cb.body, cbCtx));
    }
  } else if (cand.callbackExpr !== undefined) {
    const fns = [...ev.evalExpr(cand.callbackExpr, ctx).fns].filter((fn) => ev.s.fnId.has(fn));
    if (fns.length > 0) {
      const slots = Math.max(-1, ...elementParams, ...wholeParams, semantics?.accumulatorParam ?? -1) + 1;
      const actuals: AbstractValue[] = Array.from({ length: slots }, () => emptyValue());
      if (isReduce) actuals[semantics?.accumulatorParam ?? 0] = accumulator().value;
      for (const index of elementParams) actuals[index] = cloneValue(element);
      for (const index of wholeParams) actuals[index] = cloneValue(element);
      mergeInto(callbackReturn, applyCallbackFns(ev, fns, actuals, regionStack, node));
    }
  }
  const collectionPlace = ev.resolvePlace(cand.iterated);
  if (collectionPlace !== undefined) {
    for (const field of element.fields.values()) {
      if (mergeInto(collectionPlace, collapse(field))) ev.s.changed = true;
    }
  }
  if (isReduce) ev.s.mergeReduceAcc(cand.order, callbackReturn);
  return unionValues(callbackReturn, element);
}
function bindCallbackParam(
  ev: Evaluator,
  cb: ts.FunctionExpression | ts.ArrowFunction,
  index: number,
  value: AbstractValue,
  ctx: EvalContext,
): void {
  const param = cb.parameters[index];
  if (param === undefined) return;
  ev.bindPattern(param.name, value, ctx);
}
