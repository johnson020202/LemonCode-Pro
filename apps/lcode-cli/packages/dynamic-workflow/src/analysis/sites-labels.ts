import ts from "typescript";
import { FACADE_FILE_NAME } from "../facade/dts.js";
import type { WorldReadOp } from "../facade/registry.js";
import type { ScriptLoc } from "../compiler/compile.js";
import type { NamePattern } from "./types.js";
import type { CallbackSemantics } from "./callbacks.js";
import type { IterationCandidate } from "./sites.js";
export function resolveSymbol(node: ts.Node, checker: ts.TypeChecker): ts.Symbol | undefined {
    const symbol = checker.getSymbolAtLocation(node);
    if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0) {
        return checker.getAliasedSymbol(symbol);
    }
    return symbol;
}
export function isFacadeDeclared(symbol: ts.Symbol | undefined): boolean {
    return (symbol?.declarations?.some((declaration) => declaration.getSourceFile().fileName === FACADE_FILE_NAME) ?? false);
}
export function literalText(expr: ts.Expression | undefined): string | undefined {
    return expr !== undefined && ts.isStringLiteralLike(expr) ? expr.text : undefined;
}
export class Counter {
    private value = 0;
    next(): number {
        this.value += 1;
        return this.value;
    }
}
export function askLabel(receiver: ts.Expression, checker: ts.TypeChecker): string {
    if (ts.isCallExpression(receiver) && isActorCall(receiver, checker)) {
        const first = receiver.arguments[0];
        if (first !== undefined && ts.isStringLiteralLike(first))
            return first.text;
    }
    if (ts.isIdentifier(receiver))
        return receiver.text;
    return "ask";
}
export function askLabelPattern(receiver: ts.Expression, checker: ts.TypeChecker): NamePattern | undefined {
    if (!ts.isCallExpression(receiver) || !isActorCall(receiver, checker))
        return undefined;
    return templateAffixes(receiver.arguments[0]);
}
function isActorCall(call: ts.CallExpression, checker: ts.TypeChecker): boolean {
    if (ts.isPropertyAccessExpression(call.expression))
        return false;
    const symbol = resolveSymbol(call.expression, checker);
    return isFacadeDeclared(symbol) && symbol?.name === "agent";
}
export function actorName(call: ts.CallExpression): string | undefined {
    const first = call.arguments[0];
    if (first !== undefined && ts.isStringLiteralLike(first))
        return first.text;
    const parent = call.parent;
    if (ts.isVariableDeclaration(parent) &&
        parent.initializer === call &&
        ts.isIdentifier(parent.name)) {
        return parent.name.text;
    }
    return undefined;
}
export function actorNamePattern(call: ts.CallExpression): NamePattern | undefined {
    return templateAffixes(call.arguments[0]);
}
function templateAffixes(arg: ts.Expression | undefined): NamePattern | undefined {
    if (arg === undefined || !ts.isTemplateExpression(arg))
        return undefined;
    const head = meaningfulAffix(arg.head.text);
    const tail = meaningfulAffix(arg.templateSpans.at(-1)?.literal.text);
    if (head === undefined && tail === undefined)
        return undefined;
    return { ...(head === undefined ? {} : { head }), ...(tail === undefined ? {} : { tail }), };
}
function meaningfulAffix(text: string | undefined): string | undefined {
    const trimmed = text?.trim();
    if (trimmed === undefined || trimmed === "")
        return undefined;
    return /[\p{L}\p{N}]/u.test(trimmed) ? trimmed : undefined;
}
export function worldReadLabel(op: WorldReadOp, arg: ts.Expression | undefined): string {
    if (arg !== undefined && ts.isStringLiteralLike(arg))
        return `${op} ${arg.text}`;
    return op;
}
export function eachCandidate(call: ts.CallExpression, semantics: CallbackSemantics, order: number, loc: ScriptLoc): IterationCandidate | undefined {
    const index = semantics.callbacks[0];
    const argument = index === undefined ? undefined : call.arguments[index];
    const iterated = semantics.iterated;
    if (argument === undefined || iterated === undefined)
        return undefined;
    const literal = ts.isArrowFunction(argument) || ts.isFunctionExpression(argument);
    return {
        body: literal ? argument.body : argument,
        ...(literal ? { callback: argument } : { callbackExpr: argument }),
        call,
        element: literal ? argument.parameters[semantics.elementParams?.[0] ?? 0]?.name : undefined,
        form: "array-method",
        iterated,
        loc,
        method: semantics.label,
        order,
        semantics,
    };
}
export function forOfCandidate(statement: ts.ForOfStatement, order: number, loc: ScriptLoc): IterationCandidate {
    let element: ts.BindingName | undefined;
    if (ts.isVariableDeclarationList(statement.initializer)) {
        element = statement.initializer.declarations[0]?.name;
    }
    return { body: statement.statement, element, form: "for-of", iterated: statement.expression, loc, order, };
}
