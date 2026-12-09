import ts from "typescript";
import { WORKFLOW_FUNCTION_NAME, type ScriptLoc } from "../compiler/compile.js";
export interface TaintOcc { site: string; exact: boolean; port?: number; }
export interface Placeholder { fnId: number; param: number; rest?: boolean; }
export interface AbstractValue {
  occs: Map<string, TaintOcc>;
  phs: Map<string, Placeholder>;
  fields: Map<string, AbstractValue>;
  fns: Set<ts.Node>;
  bound?: AbstractValue[];
  mayAlias?: Set<AbstractValue>;
}
export function emptyValue(): AbstractValue {
  return { fields: new Map(), fns: new Set(), occs: new Map(), phs: new Map() };
}
function occKey(site: string, port: number | undefined): string {
  return `${site}|${port ?? ""}`;
}
export function phKey(ph: Placeholder): string {
  return `${ph.fnId}:${ph.param}`;
}
export function addOcc(target: AbstractValue, occ: TaintOcc): boolean {
  if (occ.port === undefined) return addPortless(target, occ);
  const portless = target.occs.get(occKey(occ.site, undefined));
  if (portless !== undefined) {
    if (occ.exact && !portless.exact) {
      portless.exact = true;
      return true;
    }
    return false;
  }
  return addExact(target, occ);
}
function addPortless(target: AbstractValue, occ: TaintOcc): boolean {
  let exact = occ.exact;
  let changed = false;
  const drop: string[] = [];
  for (const [key, existing] of target.occs) {
    if (existing.site === occ.site && existing.port !== undefined) {
      exact = exact || existing.exact;
      drop.push(key);
    }
  }
  for (const key of drop) {
    target.occs.delete(key);
    changed = true;
  }
  return addExact(target, { exact, site: occ.site }) || changed;
}
function addExact(target: AbstractValue, occ: TaintOcc): boolean {
  const key = occKey(occ.site, occ.port);
  const existing = target.occs.get(key);
  if (existing === undefined) {
    target.occs.set(key, { exact: occ.exact, port: occ.port, site: occ.site });
    return true;
  }
  if (occ.exact && !existing.exact) {
    existing.exact = true;
    return true;
  }
  return false;
}
export function addPlaceholder(target: AbstractValue, ph: Placeholder): boolean {
  const key = phKey(ph);
  const existing = target.phs.get(key);
  if (existing !== undefined) {
    if (ph.rest === true && existing.rest !== true) {
      existing.rest = true;
      return true;
    }
    return false;
  }
  target.phs.set(key, { fnId: ph.fnId, param: ph.param, ...(ph.rest === true ? { rest: true } : {}) });
  return true;
}
export const VALUE_DEPTH_CAP = 8;
export function mergeInto(target: AbstractValue, source: AbstractValue, depth = 0): boolean {
  if (target === source) return false;
  let changed = false;
  for (const occ of source.occs.values()) changed = addOcc(target, occ) || changed;
  for (const ph of source.phs.values()) changed = addPlaceholder(target, ph) || changed;
  for (const fn of source.fns) {
    if (!target.fns.has(fn)) {
      target.fns.add(fn);
      changed = true;
    }
  }
  if (source.bound !== undefined) changed = mergeBound(target, source.bound, depth) || changed;
  if (source.mayAlias !== undefined) {
    const targets = (target.mayAlias ??= new Set());
    for (const m of source.mayAlias) {
      if (!targets.has(m)) {
        targets.add(m);
        changed = true;
      }
    }
  }
  if (depth >= VALUE_DEPTH_CAP) {
    for (const field of source.fields.values()) changed = collapseInto(target, field) || changed;
    return changed;
  }
  for (const [key, field] of source.fields) {
    let slot = target.fields.get(key);
    if (slot === undefined) {
      slot = emptyValue();
      target.fields.set(key, slot);
    }
    changed = mergeInto(slot, field, depth + 1) || changed;
  }
  return changed;
}
export function mergeBound(target: AbstractValue, sourceBound: AbstractValue[], depth: number): boolean {
  let changed = false;
  if (depth >= VALUE_DEPTH_CAP) {
    for (const el of sourceBound) changed = collapseInto(target, el) || changed;
    return changed;
  }
  if (target.bound === undefined) target.bound = [];
  const tb = target.bound;
  for (let i = 0; i < sourceBound.length; i += 1) {
    const el = sourceBound[i] as AbstractValue;
    if (i >= VALUE_DEPTH_CAP) {
      changed = collapseInto(target, el) || changed;
      continue;
    }
    let slot = tb[i];
    if (slot === undefined) {
      slot = emptyValue();
      tb[i] = slot;
      changed = true;
    }
    changed = mergeInto(slot, el, depth + 1) || changed;
  }
  return changed;
}
export function cloneValue(v: AbstractValue): AbstractValue {
  const out = emptyValue();
  mergeInto(out, v);
  return out;
}
export function unionValues(...values: AbstractValue[]): AbstractValue {
  const out = emptyValue();
  for (const v of values) mergeInto(out, v);
  return out;
}
export function singleOcc(site: string, exact: boolean, port?: number): AbstractValue {
  const out = emptyValue();
  addOcc(out, { exact, port, site });
  return out;
}
export function collapse(v: AbstractValue): AbstractValue {
  const out = emptyValue();
  collapseInto(out, v);
  return out;
}
export function collapseInto(out: AbstractValue, v: AbstractValue, seen = new Set<AbstractValue>()): boolean {
  if (seen.has(v)) return false;
  seen.add(v);
  let changed = false;
  for (const occ of v.occs.values()) changed = addOcc(out, occ) || changed;
  for (const ph of v.phs.values()) changed = addPlaceholder(out, ph) || changed;
  for (const fn of v.fns) {
    if (!out.fns.has(fn)) {
      out.fns.add(fn);
      changed = true;
    }
  }
  for (const field of v.fields.values()) changed = collapseInto(out, field, seen) || changed;
  for (const el of v.bound ?? []) changed = collapseInto(out, el, seen) || changed;
  return changed;
}
export function readField(container: AbstractValue, key: string): AbstractValue {
  const field = container.fields.get(key);
  if (field === undefined) return collapse(container);
  const out = cloneValue(field);
  for (const occ of container.occs.values()) {
    if (occ.port === undefined && hasPortedOcc(out, occ.site)) continue;
    addOcc(out, occ);
  }
  for (const ph of container.phs.values()) addPlaceholder(out, ph);
  return out;
}
function hasPortedOcc(v: AbstractValue, site: string): boolean {
  for (const occ of v.occs.values()) {
    if (occ.site === site && occ.port !== undefined) return true;
  }
  return false;
}
export function clearExact(v: AbstractValue): AbstractValue {
  const out = cloneValue(v);
  clearExactInPlace(out);
  return out;
}
function clearExactInPlace(v: AbstractValue, seen = new Set<AbstractValue>()): void {
  if (seen.has(v)) return;
  seen.add(v);
  for (const occ of v.occs.values()) occ.exact = false;
  for (const field of v.fields.values()) clearExactInPlace(field, seen);
  for (const el of v.bound ?? []) clearExactInPlace(el, seen);
}
export { isActorSite } from "./core.js";
export function provisionalFanoutId(order: number): string {
  return `fan-out@${order}`;
}
export const HEAP_MUTATORS = new Set<string>(["push", "unshift", "splice", "set", "add"]);
export const COMPOUND_ASSIGNMENT_OPS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.PlusEqualsToken,
  ts.SyntaxKind.MinusEqualsToken,
  ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.AsteriskAsteriskEqualsToken,
  ts.SyntaxKind.SlashEqualsToken,
  ts.SyntaxKind.PercentEqualsToken,
  ts.SyntaxKind.LessThanLessThanEqualsToken,
  ts.SyntaxKind.GreaterThanGreaterThanEqualsToken,
  ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken,
  ts.SyntaxKind.AmpersandEqualsToken,
  ts.SyntaxKind.BarEqualsToken,
  ts.SyntaxKind.CaretEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
]);
export function findWorkflowBody(scriptFile: ts.SourceFile): ts.Block {
  for (const statement of scriptFile.statements) {
    if (
      ts.isFunctionDeclaration(statement) &&
      statement.name?.text === WORKFLOW_FUNCTION_NAME &&
      statement.body !== undefined
    ) {
      return statement.body;
    }
  }
  throw new Error(`workflow wrapper function ${WORKFLOW_FUNCTION_NAME} not found`);
}
export function isFunctionLike(node: ts.Node): boolean {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node) ||
    ts.isConstructorDeclaration(node)
  );
}
export function isNonArrowFunctionLike(node: ts.Node): boolean {
  return isFunctionLike(node) && !ts.isArrowFunction(node);
}
export function isDirectCallee(callee: ts.Expression): boolean {
  const expr = ts.isParenthesizedExpression(callee) ? callee.expression : callee;
  return (
    ts.isIdentifier(expr) ||
    ts.isPropertyAccessExpression(expr) ||
    ts.isFunctionExpression(expr) ||
    ts.isArrowFunction(expr)
  );
}
export function isJsonStringify(access: ts.PropertyAccessExpression): boolean {
  return (
    ts.isIdentifier(access.expression) && access.expression.text === "JSON" && access.name.text === "stringify"
  );
}
export function staticIndexKey(arg: ts.Expression): string | undefined {
  if (ts.isNumericLiteral(arg)) return arg.text;
  if (ts.isStringLiteralLike(arg)) return arg.text;
  return undefined;
}
export function peelPlace(expr: ts.Expression): ts.Expression {
  let cur = expr;
  while (true) {
    if (ts.isParenthesizedExpression(cur)) cur = cur.expression;
    else if (ts.isNonNullExpression(cur)) cur = cur.expression;
    else if (ts.isAsExpression(cur) || ts.isSatisfiesExpression(cur)) cur = cur.expression;
    else if (ts.isTypeAssertionExpression(cur)) cur = cur.expression;
    else if (ts.isBinaryExpression(cur) && cur.operatorToken.kind === ts.SyntaxKind.CommaToken) cur = cur.right;
    else if (ts.isCommaListExpression(cur) && cur.elements.length > 0) {
      cur = cur.elements[cur.elements.length - 1] as ts.Expression;
    } else return cur;
  }
}
export function liveField(container: AbstractValue, key: string): AbstractValue {
  let field = container.fields.get(key);
  if (field === undefined) {
    field = emptyValue();
    container.fields.set(key, field);
  }
  return field;
}
export function replayMayAliasWrite(container: AbstractValue, key: string, value: AbstractValue): boolean {
  if (container.mayAlias === undefined) return false;
  return replayFieldInto(container.mayAlias, key, clearExact(value), new Set(), 0);
}
function replayFieldInto(
  targets: Set<AbstractValue>,
  key: string,
  write: AbstractValue,
  seen: Set<AbstractValue>,
  depth: number,
): boolean {
  let changed = false;
  for (const target of targets) {
    if (seen.has(target)) continue;
    seen.add(target);
    if (depth >= VALUE_DEPTH_CAP) {
      changed = collapseInto(target, write) || changed;
      continue;
    }
    changed = mergeInto(liveField(target, key), write) || changed;
    if (target.mayAlias !== undefined) changed = replayFieldInto(target.mayAlias, key, write, seen, depth + 1) || changed;
  }
  return changed;
}
export function replayMayAliasMerge(container: AbstractValue, value: AbstractValue): boolean {
  if (container.mayAlias === undefined) return false;
  return replayMergeInto(container.mayAlias, clearExact(collapse(value)), new Set());
}
function replayMergeInto(targets: Set<AbstractValue>, write: AbstractValue, seen: Set<AbstractValue>): boolean {
  let changed = false;
  for (const target of targets) {
    if (seen.has(target)) continue;
    seen.add(target);
    changed = mergeInto(target, write) || changed;
    if (target.mayAlias !== undefined) changed = replayMergeInto(target.mayAlias, write, seen) || changed;
  }
  return changed;
}
export function adoptFields(target: AbstractValue, source: AbstractValue): boolean {
  let changed = false;
  for (const [key, srcField] of source.fields) {
    const existing = target.fields.get(key);
    if (existing === srcField) continue;
    if (existing !== undefined) mergeInto(srcField, existing);
    target.fields.set(key, srcField);
    changed = true;
  }
  return changed;
}
export function bindingPropertyKey(element: ts.BindingElement): string | undefined {
  if (element.propertyName !== undefined) {
    if (
      ts.isIdentifier(element.propertyName) ||
      ts.isStringLiteralLike(element.propertyName) ||
      ts.isNumericLiteral(element.propertyName)
    ) {
      return element.propertyName.text;
    }
    return undefined;
  }
  return ts.isIdentifier(element.name) ? element.name.text : undefined;
}
export interface TaintFacts {
  askData: Map<string, TaintOcc[]>;
  askActor: Map<string, TaintOcc[]>;
  worldReadData: Map<string, TaintOcc[]>;
  joinIn: Map<string, TaintOcc[]>;
  fanoutIn: Map<string, TaintOcc[]>;
  returnData: TaintOcc[];
  promoted: PromotedFanout[];
}
export interface PromotedFanout { order: number; id: string; loc: ScriptLoc; label: string; }
