import ts from "typescript";
import { addPlaceholder, cloneValue, emptyValue, liveField, mergeInto, peelPlace, staticIndexKey, type AbstractValue } from "./domain.js";
import { applyConstructor } from "./promise-ops.js";
import type { EvalContext, Evaluator } from "./taint.js";
export function evalClasses(ev: Evaluator): void {
  const ctx: EvalContext = { onReturn: () => {}, regionStack: ["top"] };
  for (const cls of ev.s.classes) evalClassBody(ev, cls as ts.ClassLikeDeclaration, ctx);
}
function evalClassBody(ev: Evaluator, cls: ts.ClassLikeDeclaration, ctx: EvalContext): void {
  const instance = ev.s.instanceOf(cls);
  for (const clause of cls.heritageClauses ?? []) {
    if (clause.token !== ts.SyntaxKind.ExtendsKeyword) continue;
    for (const type of clause.types) {
      const base = resolveClassNode(ev, type.expression);
      if (base !== undefined && mergeInto(instance, ev.s.instanceOf(base))) ev.s.changed = true;
    }
  }
  for (const member of cls.members) {
    if (ts.isPropertyDeclaration(member)) {
      const key = staticMemberKey(ev, member.name);
      if (key === undefined || member.initializer === undefined) continue;
      mergeInstanceField(ev, instance, key, ev.evalExpr(member.initializer, ctx));
    } else if (ts.isClassStaticBlockDeclaration(member)) {
      for (const stmt of member.body.statements) ev.visit(stmt, ctx);
    } else if (ts.isMethodDeclaration(member)) {
      registerMember(ev, instance, staticMemberKey(ev, member.name), member);
    } else if (ts.isGetAccessorDeclaration(member)) {
      const id = ev.s.fnId.get(member);
      if (id === undefined) continue;
      const key = staticMemberKey(ev, member.name);
      const summary = cloneValue(ev.s.summaryOf(id));
      if (key === undefined) mergeInstanceField(ev, instance, undefined, summary);
      else mergeInstanceField(ev, instance, key, summary);
    } else if (ts.isConstructorDeclaration(member)) {
      applyParameterProperties(ev, instance, member);
    }
  }
}
function staticMemberKey(ev: Evaluator, name: ts.PropertyName): string | undefined {
  if (ts.isComputedPropertyName(name)) return staticIndexKey(name.expression);
  return name.getText(ev.s.scriptFile);
}
function applyParameterProperties(ev: Evaluator, instance: AbstractValue, ctor: ts.ConstructorDeclaration): void {
  const id = ev.s.fnId.get(ctor);
  if (id === undefined) return;
  ctor.parameters.forEach((param, index) => {
    if (!ts.isParameterPropertyDeclaration(param, ctor) || !ts.isIdentifier(param.name)) return;
    const val = emptyValue();
    addPlaceholder(val, { fnId: id, param: index });
    mergeInstanceField(ev, instance, param.name.text, val);
  });
}
function mergeInstanceField(ev: Evaluator, instance: AbstractValue, key: string | undefined, value: AbstractValue): void {
  const field = key === undefined ? instance : liveField(instance, key);
  if (field !== value && mergeInto(field, value)) ev.s.changed = true;
}
function registerMember(ev: Evaluator, instance: AbstractValue, key: string | undefined, fn: ts.Node): void {
  const target = key === undefined ? instance : liveField(instance, key);
  if (!target.fns.has(fn)) {
    target.fns.add(fn);
    ev.s.changed = true;
  }
}
export function resolveClassNode(ev: Evaluator, expr: ts.Expression): ts.Node | undefined {
  const sym = ev.checker.getSymbolAtLocation(expr);
  return sym === undefined ? undefined : classNodeOfSymbol(ev, sym);
}
export function classNodeOfSymbol(ev: Evaluator, sym: ts.Symbol, seen = new Set<ts.Symbol>()): ts.Node | undefined {
  if (seen.has(sym)) return undefined;
  seen.add(sym);
  for (const decl of sym.declarations ?? []) {
    if ((ts.isClassDeclaration(decl) || ts.isClassExpression(decl)) && ev.s.classInstances.has(decl)) return decl;
    const init = ts.isVariableDeclaration(decl) || ts.isPropertyAssignment(decl) ? decl.initializer : undefined;
    if (init !== undefined) {
      const via = classNodeFromExpr(ev, init, seen);
      if (via !== undefined) return via;
    }
  }
  return undefined;
}
function classNodeFromExpr(ev: Evaluator, expr: ts.Expression, seen: Set<ts.Symbol>): ts.Node | undefined {
  const e = peelPlace(expr);
  if (ts.isClassExpression(e) && ev.s.classInstances.has(e)) return e;
  if (ts.isIdentifier(e) || ts.isPropertyAccessExpression(e)) {
    const sym = ev.checker.getSymbolAtLocation(e);
    if (sym !== undefined) return classNodeOfSymbol(ev, sym, seen);
  }
  return undefined;
}
export function classConstructor(
  ev: Evaluator,
  cls: ts.Node,
  seen = new Set<ts.Node>(),
): ts.ConstructorDeclaration | undefined {
  if (seen.has(cls)) return undefined;
  seen.add(cls);
  for (const member of (cls as ts.ClassLikeDeclaration).members) {
    if (ts.isConstructorDeclaration(member) && member.body !== undefined) return member;
  }
  for (const clause of (cls as ts.ClassLikeDeclaration).heritageClauses ?? []) {
    if (clause.token !== ts.SyntaxKind.ExtendsKeyword) continue;
    for (const type of clause.types) {
      const base = resolveClassNode(ev, type.expression);
      if (base !== undefined) {
        const inherited = classConstructor(ev, base, seen);
        if (inherited !== undefined) return inherited;
      }
    }
  }
  return undefined;
}
export function enclosingClassInstance(ev: Evaluator, node: ts.Node): AbstractValue | undefined {
  for (let cur = node.parent; cur !== undefined; cur = cur.parent) {
    if (ts.isClassLike(cur)) return ev.s.instanceOf(cur);
  }
  return undefined;
}
export function enclosingBaseInstance(ev: Evaluator, node: ts.Node): AbstractValue | undefined {
  for (let cur = node.parent; cur !== undefined; cur = cur.parent) {
    if (!ts.isClassLike(cur)) continue;
    for (const clause of cur.heritageClauses ?? []) {
      if (clause.token !== ts.SyntaxKind.ExtendsKeyword) continue;
      for (const type of clause.types) {
        const base = resolveClassNode(ev, type.expression);
        if (base !== undefined) return ev.s.instanceOf(base);
      }
    }
    return undefined;
  }
  return undefined;
}
export function hasUnresolvedHeritage(ev: Evaluator, cls: ts.Node): boolean {
  for (const clause of (cls as ts.ClassLikeDeclaration).heritageClauses ?? []) {
    if (clause.token !== ts.SyntaxKind.ExtendsKeyword) continue;
    for (const type of clause.types) {
      if (resolveClassNode(ev, type.expression) === undefined) return true;
    }
  }
  return false;
}
export function applySuperCall(ev: Evaluator, node: ts.CallExpression, ctx: EvalContext): void {
  for (let cur = node.parent; cur !== undefined; cur = cur.parent) {
    if (!ts.isClassLike(cur)) continue;
    for (const clause of cur.heritageClauses ?? []) {
      if (clause.token !== ts.SyntaxKind.ExtendsKeyword) continue;
      for (const type of clause.types) {
        const base = resolveClassNode(ev, type.expression);
        const ctor = base === undefined ? undefined : classConstructor(ev, base);
        const id = ctor === undefined ? undefined : ev.s.fnId.get(ctor);
        if (id !== undefined) {
          const argVals = node.arguments.map((arg) => ev.evalExpr(arg, ctx));
          const argPlaces = node.arguments.map((arg) => ev.resolvePlace(arg));
          applyConstructor(ev, id, ctx, argVals, argPlaces, node);
        }
      }
    }
    return;
  }
}
