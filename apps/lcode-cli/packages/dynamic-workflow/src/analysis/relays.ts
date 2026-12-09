import ts from "typescript";
import { addOcc, collapse, liveField, mergeInto, singleOcc, type AbstractValue } from "./domain.js";
import type { EvalContext, Evaluator } from "./taint.js";
export function handleAsk(ev: Evaluator, node: ts.CallExpression, askId: string, ctx: EvalContext): AbstractValue {
    ev.s.markFacade(ctx.regionStack);
    const site = ev.s.askSites.get(askId);
    if (site !== undefined) {
        ev.s.mergeSink(ev.s.askRecv, askId, collapse(ev.evalExpr(site.receiver, ctx)));
        if (site.instructions !== undefined) {
            ev.s.mergeSink(ev.s.askInstr, askId, collapse(ev.evalExpr(site.instructions, ctx)));
        }
    }
    node.arguments.forEach((arg, index) => {
        if (index !== 0)
            ev.evalExpr(arg, ctx);
    });
    return singleOcc(askId, true);
}
export function handleWorldRead(ev: Evaluator, id: string, args: readonly ts.Expression[], ctx: EvalContext): AbstractValue {
    ev.s.markFacade(ctx.regionStack);
    for (const arg of args)
        ev.s.mergeSink(ev.s.worldRead, id, collapse(ev.evalExpr(arg, ctx)));
    return singleOcc(id, true);
}
export function handleJoin(ev: Evaluator, node: ts.CallExpression, id: string, arg: ts.Expression | undefined, ctx: EvalContext): AbstractValue {
    ev.s.markFacade(ctx.regionStack);
    const result = ev.s.joinResultOf(node);
    if (arg !== undefined && ts.isArrayLiteralExpression(arg) && !arg.elements.some(ts.isSpreadElement)) {
        arg.elements.forEach((el, port) => {
            const elemValue = ev.evalExpr(el, ctx);
            ev.s.mergeJoinIn(id, port, collapse(elemValue));
            const field = liveField(result, String(port));
            if (mergeInto(field, elemValue))
                ev.s.changed = true;
            if (addOcc(field, { exact: true, port, site: id }))
                ev.s.changed = true;
            const elemPlace = ev.resolvePlace(el);
            if (elemPlace !== undefined) {
                const targets = (field.mayAlias ??= new Set());
                if (!targets.has(elemPlace)) {
                    targets.add(elemPlace);
                    ev.s.changed = true;
                }
            }
        });
        if (addOcc(result, { exact: true, site: id }))
            ev.s.changed = true;
        return result;
    }
    if (arg !== undefined) {
        const argCollapsed = collapse(ev.evalExpr(arg, ctx));
        ev.s.mergeJoinIn(id, -1, argCollapsed);
        if (mergeInto(result, argCollapsed))
            ev.s.changed = true;
    }
    if (addOcc(result, { exact: true, site: id }))
        ev.s.changed = true;
    return result;
}
