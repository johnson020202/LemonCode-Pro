import ts from "typescript";
import { clearExact, cloneValue, collapse, collapseInto, emptyValue, mergeInto, type AbstractValue } from "./domain.js";
import type { EvalContext, Evaluator } from "./taint.js";
import { applyPessimistically, recordCall } from "./calls.js";
function appliedCallbackTaint(ev: Evaluator, fn: ts.Node): AbstractValue {
    const out = emptyValue();
    const id = ev.s.fnId.get(fn);
    if (id === undefined)
        return out;
    const paramCount = (ev.s.fnParamSymbols.get(id) ?? []).length;
    for (let param = 0; param < paramCount; param += 1) {
        const captured = ev.s.phCallActualsOf(id, param);
        if (captured !== undefined)
            mergeInto(out, captured);
    }
    return out;
}
export function handleNewUnknown(ev: Evaluator, node: ts.NewExpression, ctx: EvalContext): AbstractValue {
    const out = emptyValue();
    const argVals = (node.arguments ?? []).map((arg) => ev.evalExpr(arg, ctx));
    for (const argVal of argVals)
        collapseInto(out, argVal);
    const pot = clearExact(out);
    pot.fns.clear();
    for (const argVal of argVals) {
        applyPessimistically(ev, argVal, pot, ctx, out, node);
        for (const fn of argVal.fns)
            mergeInto(out, appliedCallbackTaint(ev, fn));
    }
    return out;
}
export function evalAwait(ev: Evaluator, node: ts.AwaitExpression, ctx: EvalContext): AbstractValue {
    const at = node.getStart(ev.s.scriptFile);
    const inner = ev.evalExpr(node.expression, ctx);
    const thenField = inner.fields.get("then");
    if (thenField === undefined || thenField.fns.size === 0) {
        ev.s.mergeSink(ev.s.awaitVal, at, inner);
        return inner;
    }
    const out = cloneValue(inner);
    for (const fn of thenField.fns) {
        const id = ev.s.fnId.get(fn);
        if (id !== undefined)
            ev.s.markCalled(ctx.regionStack, id);
        mergeInto(out, appliedCallbackTaint(ev, fn));
    }
    ev.s.mergeSink(ev.s.awaitVal, at, out);
    return out;
}
export function handlePromiseReject(ev: Evaluator, node: ts.CallExpression, ctx: EvalContext): AbstractValue {
    const arg = node.arguments[0];
    const val = arg === undefined ? emptyValue() : collapse(ev.evalExpr(arg, ctx));
    ev.s.mergeThrown(val);
    return val;
}
export function isPromiseReject(access: ts.PropertyAccessExpression): boolean {
    return ts.isIdentifier(access.expression) && access.expression.text === "Promise" && access.name.text === "reject";
}
export function applyConstructor(ev: Evaluator, id: number, ctx: EvalContext, argVals: AbstractValue[], argPlaces?: (AbstractValue | undefined)[], site?: ts.Node): void {
    recordCall(ev, id, ctx.regionStack, argVals, argPlaces, site === undefined ? undefined : { site, via: "callee" });
}
export function applyMixinConstructor(ev: Evaluator, ctx: EvalContext, instance: AbstractValue, argVals: AbstractValue[]): void {
    const pot = emptyValue();
    for (const arg of argVals)
        collapseInto(pot, arg);
    const inexact = clearExact(pot);
    if (mergeInto(instance, inexact))
        ev.s.changed = true;
    for (const arg of argVals)
        applyPessimistically(ev, arg, inexact, ctx, instance);
}
