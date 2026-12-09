import ts from "typescript";
import { addOcc, addPlaceholder, bindingPropertyKey, collapse, emptyValue, mergeInto, readField, type AbstractValue } from "./domain.js";
import type { EvalContext, Evaluator } from "./taint.js";
export function bindPattern(ev: Evaluator, name: ts.BindingName, value: AbstractValue, ctx: EvalContext, sourcePlace?: AbstractValue): void {
    if (ts.isIdentifier(name)) {
        const sym = ev.checker.getSymbolAtLocation(name);
        if (sym !== undefined)
            ev.s.bindSymbol(sym, value);
        return;
    }
    if (ts.isObjectBindingPattern(name)) {
        for (const element of name.elements) {
            if (element.dotDotDotToken !== undefined) {
                bindPattern(ev, element.name, collapse(value), ctx);
                continue;
            }
            const key = bindingPropertyKey(element);
            if (sourcePlace !== undefined && key !== undefined) {
                bindPatternElement(ev, element.name, extractField(ev, sourcePlace, key), element.initializer, ctx);
            }
            else {
                bindPattern(ev, element.name, key === undefined ? collapse(value) : selectField(value, key), ctx);
            }
        }
        return;
    }
    let index = 0;
    for (const element of name.elements) {
        if (ts.isOmittedExpression(element)) {
            index += 1;
            continue;
        }
        if (element.dotDotDotToken !== undefined) {
            bindPattern(ev, element.name, collapse(value), ctx);
            continue;
        }
        if (sourcePlace !== undefined) {
            bindPatternElement(ev, element.name, extractField(ev, sourcePlace, String(index)), element.initializer, ctx);
        }
        else {
            bindPattern(ev, element.name, selectField(value, String(index)), ctx);
        }
        index += 1;
    }
}
function bindPatternElement(ev: Evaluator, name: ts.BindingName, field: AbstractValue, initializer: ts.Expression | undefined, ctx: EvalContext): void {
    if (initializer !== undefined && mergeInto(field, ev.evalExpr(initializer, ctx)))
        ev.s.changed = true;
    bindPattern(ev, name, field, ctx, field);
}
export function extractField(ev: Evaluator, container: AbstractValue, key: string): AbstractValue {
    const existing = container.fields.get(key);
    if (existing !== undefined)
        return existing;
    const field = emptyValue();
    for (const occ of container.occs.values())
        addOcc(field, occ);
    for (const ph of container.phs.values())
        addPlaceholder(field, ph);
    container.fields.set(key, field);
    ev.s.changed = true;
    return field;
}
export function selectField(value: AbstractValue, key: string): AbstractValue {
    return readField(value, key);
}
