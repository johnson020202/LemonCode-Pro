import ts from "typescript";
import type { ScriptLoc } from "../compiler/compile.js";
import { isGlobalLibValue } from "./callbacks.js";
import { boundIdentifiers } from "./causality-order-functions.js";
import type { TraceState } from "./causality-order-state.js";
export interface Frame { readonly region: string; readonly settled: Set<string>; }
export interface StrandRecord {
  readonly region: string;
  readonly at: number;
  readonly issued: Set<string>;
  summary: ReadonlySet<string>;
  closed: boolean;
}
export interface AwaitedOperand { mark: number; operand: ts.Expression; loc?: ScriptLoc; ask?: string; join?: string; }
export function currentFrame(state: TraceState): Frame {
  return state.frames[state.frames.length - 1] as Frame;
}
export function isVisiblySettled(state: TraceState, step: string): boolean {
  return state.frames.some((frame) => frame.settled.has(step));
}
export function innermostOpenStrand(state: TraceState): StrandRecord | undefined {
  for (let i = state.strands.length - 1; i >= 0; i -= 1) {
    const record = state.strands[i] as StrandRecord;
    if (!record.closed) return record;
  }
  return undefined;
}
export function openStrand(state: TraceState, region: string): StrandRecord {
  const record: StrandRecord = { at: state.strands.length, closed: false, issued: new Set<string>(), region, summary: new Set<string>(), };
  state.strands.push(record);
  state.frames.push({ region, settled: new Set<string>() });
  return record;
}
export function closeStrand(state: TraceState, record: StrandRecord): void {
  const frame = state.frames.pop();
  record.summary = frame?.settled ?? new Set<string>();
  record.closed = true;
}
export function strandMark(state: TraceState): number {
  return state.strands.length;
}
export function strandsSince(state: TraceState, mark: number): string[] {
  return state.strands.filter((record) => record.at >= mark).map((record) => record.region);
}
export function bindStrands(
  state: TraceState,
  name: ts.BindingName,
  regions: readonly string[],
): void {
  if (regions.length === 0) return;
  for (const identifier of boundIdentifiers(name)) {
    const symbol = state.checker.getSymbolAtLocation(identifier);
    if (symbol === undefined) continue;
    const set = state.strandsBySymbol.get(symbol) ?? new Set<string>();
    for (const region of regions) set.add(region);
    state.strandsBySymbol.set(symbol, set);
  }
}
export function isAsyncFunction(decl: ts.Node): boolean {
  const { modifiers } = decl as { modifiers?: ts.NodeArray<ts.ModifierLike> };
  return modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword) ?? false;
}
const COMBINATORS: ReadonlySet<string> = new Set(["all", "allSettled", "race", "any"]);
function isPromiseCombinator(state: TraceState, node: ts.CallExpression): boolean {
  const callee = node.expression;
  if (!ts.isPropertyAccessExpression(callee) || !COMBINATORS.has(callee.name.text)) return false;
  return isGlobalLibValue(callee.expression, "Promise", state.checker, state.program);
}
function awaitedIdentifiers(state: TraceState, operand: ts.Expression): ts.Identifier[] {
  const out: ts.Identifier[] = [];
  const scan = (node: ts.Expression): void => {
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isSpreadElement(node)
    ) {
      scan(node.expression);
      return;
    }
    if (ts.isIdentifier(node)) {
      out.push(node);
      return;
    }
    if (ts.isArrayLiteralExpression(node)) {
      for (const element of node.elements) scan(element);
      return;
    }
    if (ts.isCallExpression(node) && isPromiseCombinator(state, node)) {
      for (const argument of node.arguments) scan(argument);
    }
  };
  scan(operand);
  return out;
}
export function joinStrands(
  state: TraceState,
  certain: readonly string[],
  maybe: readonly string[],
  awaited: AwaitedOperand | undefined,
): { certain: string[]; maybe: string[] } {
  const joins: { certain: string[]; maybe: string[] } = { certain: [], maybe: [] };
  const take = (region: string, side: string[]): void => {
    if (state.joined.has(region)) return;
    state.joined.add(region);
    side.push(region);
  };
  if (awaited !== undefined) {
    for (const region of strandsSince(state, awaited.mark)) take(region, joins.certain);
    for (const identifier of awaitedIdentifiers(state, awaited.operand)) {
      const symbol = state.checker.getSymbolAtLocation(identifier);
      const bound = symbol === undefined ? undefined : state.strandsBySymbol.get(symbol);
      for (const region of bound ?? []) take(region, joins.certain);
    }
  }
  for (const record of state.strands) {
    if (!record.closed || state.joined.has(record.region)) continue;
    if (certain.some((step) => record.issued.has(step))) take(record.region, joins.certain);
    else if (maybe.some((step) => record.issued.has(step))) take(record.region, joins.maybe);
  }
  return joins;
}
