import ts from "typescript";
import { addOcc, addPlaceholder, clearExact, cloneValue, collapse, collapseInto, emptyValue, HEAP_MUTATORS, isDirectCallee, isJsonStringify, mergeBound, mergeInto, phKey, singleOcc, VALUE_DEPTH_CAP, type AbstractValue } from "./domain.js";
import type { EvalContext, Evaluator } from "./taint.js";
import type { ApplicationVia } from "./state.js";
import { applySuperCall } from "./classes.js";
import { handleArrayMethod } from "./array-methods.js";
import { handlePromiseReject, isPromiseReject } from "./promise-ops.js";
import { callbackSemanticsOf, isForeignMember } from "./callbacks.js";
import { handleHeapMutator, handleObjectAssign, isObjectAssign } from "./heap-ops.js";
import { handleAsk, handleJoin, handleWorldRead } from "./relays.js";
export function evalCall(ev: Evaluator, node: ts.CallExpression, ctx: EvalContext): AbstractValue {
    const actorId = ev.s.actorByCall.get(node);
    if (actorId !== undefined)
        return singleOcc(actorId, true);
    if (node.expression.kind === ts.SyntaxKind.SuperKeyword) {
        applySuperCall(ev, node, ctx);
        return emptyValue();
    }
    const askId = ev.s.askByCall.get(node);
    if (askId !== undefined)
        return handleAsk(ev, node, askId, ctx);
    const world = ev.s.worldByCall.get(node);
    if (world !== undefined)
        return handleWorldRead(ev, world.id, world.args, ctx);
    const join = ev.s.joinByCall.get(node);
    if (join !== undefined)
        return handleJoin(ev, node, join.id, join.arg, ctx);
    if (ts.isPropertyAccessExpression(node.expression)) {
        const cand = ev.s.candByCall.get(node);
        if (cand !== undefined)
            return handleArrayMethod(ev, node, cand, ctx);
        if (isJsonStringify(node.expression)) {
            return node.arguments[0] === undefined ? emptyValue() : collapse(ev.evalExpr(node.arguments[0], ctx));
        }
        if (isPromiseReject(node.expression))
            return handlePromiseReject(ev, node, ctx);
        if (isObjectAssign(node.expression))
            return handleObjectAssign(ev, node, ctx);
        if (HEAP_MUTATORS.has(node.expression.name.text)) {
            const smear = handleHeapMutator(ev, node, node.expression, ctx);
            const memberVal = ev.evalExpr(node.expression, ctx);
            const hasTrackedFns = [...memberVal.fns].some((fn) => ev.s.fnId.has(fn));
            return hasTrackedFns ? handleGenericCall(ev, node, ctx) : smear;
        }
        const forwarded = handleInvocationForwarding(ev, node, node.expression, ctx);
        if (forwarded !== undefined)
            return forwarded;
        if (callbackSemanticsOf(node, ev.checker, ev.s.program)?.deferred === true) {
            const receiver = node.expression.expression;
            ev.s.mergeSink(ev.s.awaitVal, node.expression.name.getStart(ev.s.scriptFile), collapse(ev.evalExpr(receiver, ctx)));
        }
    }
    return handleGenericCall(ev, node, ctx);
}
function handleGenericCall(ev: Evaluator, node: ts.CallExpression, ctx: EvalContext): AbstractValue {
    const { explicit, places, tail } = buildActuals(ev, node.arguments, ctx);
    return applyCall(ev, node.expression, explicit, ctx, places, tail, node);
}
function buildActuals(ev: Evaluator, argsNodes: readonly ts.Expression[], ctx: EvalContext): { explicit: AbstractValue[]; places: (AbstractValue | undefined)[]; tail: AbstractValue | undefined; } {
    const spreadIndex = argsNodes.findIndex((a) => ts.isSpreadElement(a));
    if (spreadIndex < 0) {
        const explicit = argsNodes.map((a) => ev.evalExpr(a, ctx));
        return {
            explicit,
            places: argsNodes.map((a, i) => ev.argWriteBackPlace(a, explicit[i] as AbstractValue)),
            tail: undefined,
        };
    }
    const explicit = argsNodes.slice(0, spreadIndex).map((a) => ev.evalExpr(a, ctx));
    const places = argsNodes.slice(0, spreadIndex).map((a, i) => ev.argWriteBackPlace(a, explicit[i] as AbstractValue));
    const tail = emptyValue();
    for (const arg of argsNodes.slice(spreadIndex))
        collapseInto(tail, ev.evalExpr(arg, ctx));
    return { explicit, places, tail: clearExact(tail) };
}
function handleInvocationForwarding(ev: Evaluator, node: ts.CallExpression, access: ts.PropertyAccessExpression, ctx: EvalContext): AbstractValue | undefined {
    const method = access.name.text;
    if (method !== "call" && method !== "apply" && method !== "bind")
        return undefined;
    const receiverVal = ev.evalExpr(access.expression, ctx);
    const fns = [...receiverVal.fns].filter((fn) => ev.s.fnId.has(fn));
    if (fns.length === 0)
        return undefined;
    const exact = fns.length === 1 && isDirectCallee(access.expression);
    if (method === "call") {
        const { explicit, places, tail } = buildActuals(ev, node.arguments.slice(1), ctx);
        return applyToFns(ev, fns, exact, explicit, ctx, places, tail, receiverVal.bound, node);
    }
    if (method === "apply") {
        const argsArray = node.arguments[1];
        const tail = argsArray === undefined ? emptyValue() : clearExact(collapse(ev.evalExpr(argsArray, ctx)));
        return applyToFns(ev, fns, false, [], ctx, undefined, tail, receiverVal.bound, node);
    }
    const prefixArgs = node.arguments.slice(1).map((arg) => ev.evalExpr(arg, ctx));
    const out = emptyValue();
    for (const fn of receiverVal.fns)
        out.fns.add(fn);
    out.bound = [...(receiverVal.bound ?? []), ...prefixArgs];
    return out;
}
export function applyCall(ev: Evaluator, calleeExpr: ts.Expression, argVals: AbstractValue[], ctx: EvalContext, argPlaces?: (AbstractValue | undefined)[], tail?: AbstractValue, site?: ts.Node): AbstractValue {
    const calleeVal = ev.evalExpr(calleeExpr, ctx);
    const foreign = ts.isPropertyAccessExpression(calleeExpr) && isForeignMember(calleeExpr.name, ev.checker, ev.s.scriptFile);
    const fns = foreign ? [] : [...calleeVal.fns].filter((fn) => ev.s.fnId.has(fn));
    if (fns.length === 0)
        return handleUnknownCall(ev, calleeExpr, calleeVal, argVals, ctx, tail, site);
    const exact = fns.length === 1 && isDirectCallee(calleeExpr);
    return applyToFns(ev, fns, exact, argVals, ctx, argPlaces, tail, calleeVal.bound, site);
}
function applyToFns(ev: Evaluator, fns: ts.Node[], exact: boolean, explicit: AbstractValue[], ctx: EvalContext, argPlaces?: (AbstractValue | undefined)[], tail?: AbstractValue, bound?: AbstractValue[], site?: ts.Node): AbstractValue {
    const result = emptyValue();
    const hasBound = bound !== undefined && bound.length > 0;
    applyAligned(ev, fns, hasBound ? false : exact, explicit, ctx, argPlaces, tail, result, site);
    if (hasBound) {
        const prefixed = [...(bound as AbstractValue[]), ...explicit];
        const prefixedPlaces = [...(bound as AbstractValue[]).map(() => undefined), ...(argPlaces ?? [])];
        applyAligned(ev, fns, false, prefixed, ctx, prefixedPlaces, tail, result, site);
    }
    return result;
}
function applyAligned(ev: Evaluator, fns: ts.Node[], exact: boolean, explicit: AbstractValue[], ctx: EvalContext, argPlaces: (AbstractValue | undefined)[] | undefined, tail: AbstractValue | undefined, result: AbstractValue, site?: ts.Node): void {
    const clear = !exact;
    for (const fn of fns) {
        const id = ev.s.fnId.get(fn);
        if (id === undefined)
            continue;
        const paramCount = (ev.s.fnParamSymbols.get(id) ?? []).length;
        const len = tail !== undefined ? Math.max(explicit.length, paramCount) : explicit.length;
        const args: AbstractValue[] = [];
        const places: (AbstractValue | undefined)[] = [];
        for (let i = 0; i < len; i += 1) {
            const explicitVal = i < explicit.length ? explicit[i] : undefined;
            args.push(explicitVal ?? (tail as AbstractValue));
            places.push(explicitVal !== undefined ? argPlaces?.[i] : undefined);
        }
        const recorded = clear ? args.map((a) => clearExact(a)) : args;
        recordCall(ev, id, ctx.regionStack, recorded, places, site === undefined ? undefined : { site, via: "callee" });
        mergeInto(result, substitute(ev.s.summaryOf(id), id, args, clear));
    }
}
function handleUnknownCall(ev: Evaluator, calleeExpr: ts.Expression, calleeVal: AbstractValue, argVals: AbstractValue[], ctx: EvalContext, tail?: AbstractValue, site?: ts.Node): AbstractValue {
    const applied = emptyValue();
    if (ts.isPropertyAccessExpression(calleeExpr))
        collapseInto(applied, ev.evalExpr(calleeExpr.expression, ctx));
    for (const arg of argVals)
        collapseInto(applied, arg);
    if (tail !== undefined)
        collapseInto(applied, tail);
    const out = cloneValue(applied);
    const actual = clearExact(applied);
    actual.fns.clear();
    for (const arg of argVals)
        applyPessimistically(ev, arg, actual, ctx, out, site);
    if (tail !== undefined)
        applyPessimistically(ev, tail, actual, ctx, out, site);
    for (const arg of argVals)
        recordPhCallActuals(ev, arg, actual);
    if (tail !== undefined)
        recordPhCallActuals(ev, tail, actual);
    if (calleeVal.phs.size > 0) {
        const argPot = emptyValue();
        for (const arg of argVals)
            collapseInto(argPot, arg);
        if (tail !== undefined)
            collapseInto(argPot, tail);
        recordPhCallActuals(ev, calleeVal, argPot);
    }
    return out;
}
export function applyPessimistically(ev: Evaluator, source: AbstractValue, pot: AbstractValue, ctx: EvalContext, out: AbstractValue, site?: ts.Node): void {
    for (const fn of source.fns) {
        const id = ev.s.fnId.get(fn);
        if (id === undefined)
            continue;
        const actuals = (ev.s.fnParamSymbols.get(id) ?? []).map(() => pot);
        recordCall(ev, id, ctx.regionStack, actuals, undefined, site === undefined ? undefined : { site, via: "argument" });
        mergeInto(out, substitute(ev.s.summaryOf(id), id, actuals, true));
    }
}
export function applyCallbackFns(ev: Evaluator, fns: readonly ts.Node[], actuals: AbstractValue[], regionStack: string[], site: ts.Node): AbstractValue {
    const out = emptyValue();
    for (const fn of fns) {
        const id = ev.s.fnId.get(fn);
        if (id === undefined)
            continue;
        recordCall(ev, id, regionStack, actuals, undefined, { site, via: "argument" });
        mergeInto(out, substitute(ev.s.summaryOf(id), id, actuals, true));
    }
    return out;
}
function recordPhCallActuals(ev: Evaluator, source: AbstractValue, value: AbstractValue): void {
    for (const ph of source.phs.values())
        ev.s.recordPhCall(phKey(ph), value);
}
export function recordCall(ev: Evaluator, id: number, regionStack: string[], argVals: AbstractValue[], argPlaces?: (AbstractValue | undefined)[], application?: { site: ts.Node; via: ApplicationVia; }): void {
    ev.s.markCalled(regionStack, id);
    if (application !== undefined) {
        const fn = ev.s.functions[id];
        if (fn !== undefined)
            ev.s.recordApplication(application.site, fn, application.via);
    }
    const params = ev.s.fnParamSymbols.get(id) ?? [];
    argVals.forEach((argVal, param) => {
        ev.s.addParamActual(id, param, argVal);
        const psym = params[param];
        if (psym !== undefined && argVal.fns.size > 0) {
            const fnsOnly = emptyValue();
            for (const fn of argVal.fns)
                fnsOnly.fns.add(fn);
            ev.s.bindSymbol(psym, fnsOnly);
        }
        const actualLive = argPlaces?.[param];
        if (psym !== undefined && actualLive !== undefined) {
            const paramSlot = ev.s.env.get(psym);
            if (paramSlot !== undefined && paramSlot !== actualLive && mergeHeapEffects(actualLive, paramSlot, id, param, argVals)) {
                ev.s.changed = true;
            }
        }
    });
}
function mergeHeapEffects(target: AbstractValue, source: AbstractValue, fnId: number, selfParam: number, argVals: AbstractValue[]): boolean {
    let changed = false;
    for (const occ of source.occs.values())
        changed = addOcc(target, occ) || changed;
    for (const ph of source.phs.values()) {
        if (ph.fnId !== fnId) {
            changed = addPlaceholder(target, ph) || changed;
            continue;
        }
        if (ph.param === selfParam)
            continue;
        if (ph.rest === true) {
            for (let i = ph.param; i < argVals.length; i += 1) {
                const restActual = argVals[i];
                if (restActual !== undefined)
                    changed = mergeInto(target, collapse(restActual)) || changed;
            }
            continue;
        }
        const actual = argVals[ph.param];
        if (actual !== undefined)
            changed = mergeInto(target, collapse(actual)) || changed;
    }
    for (const fn of source.fns) {
        if (!target.fns.has(fn)) {
            target.fns.add(fn);
            changed = true;
        }
    }
    for (const [key, field] of source.fields) {
        let slot = target.fields.get(key);
        if (slot === undefined) {
            slot = emptyValue();
            target.fields.set(key, slot);
        }
        changed = mergeInto(slot, field) || changed;
    }
    if (source.bound !== undefined)
        changed = mergeBound(target, source.bound, 0) || changed;
    return changed;
}
function substitute(summary: AbstractValue, fnId: number, argVals: AbstractValue[], clear: boolean, depth = 0): AbstractValue {
    const out = emptyValue();
    for (const occ of summary.occs.values()) {
        addOcc(out, { exact: clear ? false : occ.exact, port: occ.port, site: occ.site });
    }
    for (const ph of summary.phs.values()) {
        if (ph.fnId !== fnId) {
            addPlaceholder(out, ph);
            continue;
        }
        if (ph.rest === true) {
            for (let i = ph.param; i < argVals.length; i += 1) {
                const restActual = argVals[i];
                if (restActual !== undefined)
                    mergeInto(out, clear ? clearExact(restActual) : restActual);
            }
            continue;
        }
        const actual = argVals[ph.param];
        if (actual !== undefined)
            mergeInto(out, clear ? clearExact(actual) : actual);
    }
    for (const fn of summary.fns)
        out.fns.add(fn);
    if (depth >= VALUE_DEPTH_CAP) {
        for (const field of summary.fields.values())
            collapseInto(out, field);
        for (const el of summary.bound ?? [])
            collapseInto(out, el);
        return out;
    }
    if (summary.bound !== undefined) {
        out.bound = summary.bound.map((el) => substitute(el, fnId, argVals, clear, depth + 1));
    }
    for (const [key, field] of summary.fields)
        out.fields.set(key, substitute(field, fnId, argVals, clear, depth + 1));
    return out;
}
