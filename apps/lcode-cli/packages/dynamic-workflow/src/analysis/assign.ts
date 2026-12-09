import ts from "typescript";
import { collapse, liveField, mergeInto, replayMayAliasWrite, staticIndexKey, unionValues, type AbstractValue } from "./domain.js";
import { type EvalContext, type Evaluator } from "./taint.js";
export function handleAssignment(ev: Evaluator, node: ts.BinaryExpression, ctx: EvalContext): AbstractValue {
  const value = ev.evalExpr(node.right, ctx);
  const rhsPlace = ev.resolvePlace(node.right);
  const target = peelParens(node.left);
  if (ts.isArrayLiteralExpression(target) || ts.isObjectLiteralExpression(target)) {
    bindAssignmentPattern(ev, target, value, ctx, rhsPlace);
    return value;
  }
  writeTarget(ev, target, value, ctx, rhsPlace);
  return value;
}
export function handleCompoundAssignment(ev: Evaluator, node: ts.BinaryExpression, ctx: EvalContext): AbstractValue {
  const rhs = ev.evalExpr(node.right, ctx);
  const prior = ev.evalExpr(node.left, ctx);
  writeTarget(ev, peelParens(node.left), rhs, ctx);
  return unionValues(prior, rhs);
}
function writeTarget(ev: Evaluator, target: ts.Expression, value: AbstractValue, ctx: EvalContext, rhsPlace?: AbstractValue): void {
  if (ts.isIdentifier(target)) {
    const sym = ev.checker.getSymbolAtLocation(target);
    if (sym !== undefined) ev.s.bindSymbol(sym, rhsPlace ?? value);
  } else if (ts.isPropertyAccessExpression(target)) {
    const recv = ev.resolvePlace(target.expression, true);
    if (recv !== undefined) writeField(ev, recv, target.name.text, value, rhsPlace);
    else mergeIntoRootIdentifier(ev, target.expression, value);
    recordSetterWrite(ev, target.name.text, value);
  } else if (ts.isElementAccessExpression(target)) {
    const key = staticIndexKey(target.argumentExpression);
    const recv = ev.resolvePlace(target.expression, true);
    if (key !== undefined) {
      if (recv !== undefined) writeField(ev, recv, key, value, rhsPlace);
      else mergeIntoRootIdentifier(ev, target.expression, value);
      return;
    }
    const keyTaint = collapse(ev.evalExpr(target.argumentExpression, ctx));
    if (recv !== undefined) {
      if (mergeInto(recv, keyTaint)) ev.s.changed = true;
      if (mergeInto(recv, collapse(value))) ev.s.changed = true;
    } else {
      mergeIntoRootIdentifier(ev, target.expression, keyTaint);
      mergeIntoRootIdentifier(ev, target.expression, value);
    }
  }
}
function writeField(ev: Evaluator, container: AbstractValue, key: string, value: AbstractValue, rhsPlace?: AbstractValue): void {
  if (rhsPlace !== undefined && !container.fields.has(key)) {
    container.fields.set(key, rhsPlace);
    ev.s.changed = true;
    return;
  }
  const field = liveField(container, key);
  if (field !== (rhsPlace ?? value) && mergeInto(field, rhsPlace ?? value)) ev.s.changed = true;
  if (rhsPlace !== undefined && field !== rhsPlace && mergeInto(rhsPlace, field)) ev.s.changed = true;
  if (replayMayAliasWrite(container, key, rhsPlace ?? value)) ev.s.changed = true;
}
function recordSetterWrite(ev: Evaluator, name: string, value: AbstractValue): void {
  const setters = ev.s.settersByProp.get(name);
  if (setters === undefined) return;
  const actual = collapse(value);
  for (const id of setters) ev.s.addParamActual(id, 0, actual);
}
function bindAssignmentPattern(
  ev: Evaluator,
  target: ts.Expression,
  value: AbstractValue,
  ctx: EvalContext,
  sourcePlace?: AbstractValue,
): void {
  if (ts.isArrayLiteralExpression(target)) {
    let index = 0;
    for (const element of target.elements) {
      if (ts.isOmittedExpression(element)) {
        index += 1;
        continue;
      }
      if (ts.isSpreadElement(element)) {
        bindAssignmentTarget(ev, element.expression, collapse(value), ctx);
        continue;
      }
      if (sourcePlace !== undefined) {
        const field = ev.extractField(sourcePlace, String(index));
        bindAssignmentTarget(ev, element, field, ctx, field);
      } else {
        bindAssignmentTarget(ev, element, ev.selectField(value, String(index)), ctx);
      }
      index += 1;
    }
    return;
  }
  if (!ts.isObjectLiteralExpression(target)) return;
  for (const prop of target.properties) {
    if (ts.isSpreadAssignment(prop)) {
      bindAssignmentTarget(ev, prop.expression, collapse(value), ctx);
    } else if (ts.isShorthandPropertyAssignment(prop)) {
      if (sourcePlace !== undefined) {
        const field = ev.extractField(sourcePlace, prop.name.text);
        if (prop.objectAssignmentInitializer !== undefined) {
          if (mergeInto(field, ev.evalExpr(prop.objectAssignmentInitializer, ctx))) ev.s.changed = true;
        }
        writeTarget(ev, prop.name, field, ctx, field);
      } else {
        let elemValue = ev.selectField(value, prop.name.text);
        if (prop.objectAssignmentInitializer !== undefined) {
          elemValue = unionValues(elemValue, ev.evalExpr(prop.objectAssignmentInitializer, ctx));
        }
        writeTarget(ev, prop.name, elemValue, ctx);
      }
    } else if (ts.isPropertyAssignment(prop) && !ts.isComputedPropertyName(prop.name)) {
      const key = prop.name.getText(ev.s.scriptFile);
      if (sourcePlace !== undefined) {
        const field = ev.extractField(sourcePlace, key);
        bindAssignmentTarget(ev, prop.initializer, field, ctx, field);
      } else {
        bindAssignmentTarget(ev, prop.initializer, ev.selectField(value, key), ctx);
      }
    } else if (ts.isPropertyAssignment(prop)) {
      bindAssignmentTarget(ev, prop.initializer, collapse(value), ctx);
    }
  }
}
export function bindForInitializer(
  ev: Evaluator,
  initializer: ts.ForInitializer,
  value: AbstractValue,
  ctx: EvalContext,
): void {
  if (!ts.isVariableDeclarationList(initializer)) {
    bindAssignmentTarget(ev, initializer, value, ctx);
    return;
  }
  const decl = initializer.declarations[0];
  if (decl !== undefined) ev.bindPattern(decl.name, value, ctx);
}
function bindAssignmentTarget(
  ev: Evaluator,
  target: ts.Expression,
  value: AbstractValue,
  ctx: EvalContext,
  sourcePlace?: AbstractValue,
): void {
  let t = peelParens(target);
  if (ts.isBinaryExpression(t) && t.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    if (sourcePlace !== undefined) {
      if (mergeInto(value, ev.evalExpr(t.right, ctx))) ev.s.changed = true;
    } else {
      value = unionValues(value, ev.evalExpr(t.right, ctx));
    }
    t = peelParens(t.left);
  }
  if (ts.isArrayLiteralExpression(t) || ts.isObjectLiteralExpression(t)) {
    bindAssignmentPattern(ev, t, value, ctx, sourcePlace);
    return;
  }
  writeTarget(ev, t, value, ctx, sourcePlace);
}
export function mergeIntoRootIdentifier(ev: Evaluator, expr: ts.Expression, value: AbstractValue): void {
  let cur: ts.Expression = expr;
  while (true) {
    if (ts.isParenthesizedExpression(cur)) cur = cur.expression;
    else if (ts.isPropertyAccessExpression(cur)) cur = cur.expression;
    else if (ts.isElementAccessExpression(cur)) cur = cur.expression;
    else if (ts.isNonNullExpression(cur)) cur = cur.expression;
    else if (ts.isAsExpression(cur) || ts.isSatisfiesExpression(cur)) cur = cur.expression;
    else if (ts.isTypeAssertionExpression(cur)) cur = cur.expression;
    else break;
  }
  if (!ts.isIdentifier(cur)) return;
  const sym = ev.checker.getSymbolAtLocation(cur);
  if (sym !== undefined && mergeInto(ev.s.envSlot(sym), collapse(value))) ev.s.changed = true;
}
function peelParens(expr: ts.Expression): ts.Expression {
  let cur = expr;
  while (ts.isParenthesizedExpression(cur)) cur = cur.expression;
  return cur;
}
