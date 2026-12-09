import ts from "typescript";
import type { WorkflowProgram } from "../compiler/compile.js";
import type { SiteTable } from "./sites.js";
import { addPlaceholder, clearExact, cloneValue, collapse, collapseInto, COMPOUND_ASSIGNMENT_OPS, emptyValue, isNonArrowFunctionLike, liveField, mergeInto, peelPlace, readField, staticIndexKey, unionValues, type AbstractValue } from "./domain.js";
import { applyCall, evalCall } from "./calls.js";
import { applyConstructor, applyMixinConstructor, evalAwait, handleNewUnknown } from "./promise-ops.js";
import { classConstructor, classNodeOfSymbol, enclosingBaseInstance, enclosingClassInstance, evalClasses, hasUnresolvedHeritage, resolveClassNode } from "./classes.js";
import { handleAssignment, handleCompoundAssignment } from "./assign.js";
import { handleForIn, handleForOf, visitForStatement } from "./control-flow.js";
import { evalArrayLiteral, evalObjectLiteral } from "./literals.js";
import { bindPattern, extractField, selectField } from "./patterns.js";
import { TaintState } from "./state.js";
const ITERATION_CAP = 100;
export interface EvalContext { regionStack: string[]; onReturn: (value: AbstractValue) => void; }
export class Evaluator {
  readonly s: TaintState;
  readonly checker: ts.TypeChecker;
  constructor(workflow: WorkflowProgram, table: SiteTable) {
    this.s = new TaintState(workflow, table);
    this.checker = this.s.checker;
  }
  converge(): void {
    let iterations = 0;
    do {
      this.s.changed = false;
      iterations += 1;
      if (iterations > ITERATION_CAP) {
        throw new Error(`taint analysis failed to converge after ${ITERATION_CAP} iterations`);
      }
      this.iterate();
      this.s.propagateReachability();
      this.s.recomputePromotion();
    } while (this.s.changed);
  }
  private iterate(): void {
    for (const fn of this.s.functions) {
      if (ts.isFunctionDeclaration(fn) && fn.name !== undefined) {
        const sym = this.checker.getSymbolAtLocation(fn.name);
        if (sym !== undefined) {
          const val = emptyValue();
          val.fns.add(fn);
          this.s.bindSymbol(sym, val);
        }
      }
    }
    const topCtx: EvalContext = { onReturn: (value) => this.s.mergeReturn(collapse(value)), regionStack: ["top"], };
    for (const stmt of this.s.body.statements) this.visit(stmt, topCtx);
    evalClasses(this);
    for (const fn of this.s.functions) this.evalFunction(fn);
  }
  private evalFunction(fn: ts.Node): void {
    const id = this.s.fnId.get(fn);
    if (id === undefined) return;
    this.s.bindPlaceholderParams(fn, id);
    const ctx: EvalContext = { onReturn: (value) => { if (mergeInto(this.s.summaryOf(id), value)) this.s.changed = true; }, regionStack: [`fn@${id}`], };
    (fn as ts.SignatureDeclaration).parameters.forEach((param, index) => {
      if (ts.isIdentifier(param.name)) return;
      const val = emptyValue();
      const rest = param.dotDotDotToken !== undefined;
      addPlaceholder(val, { fnId: id, param: index, ...(rest ? { rest: true } : {}) });
      this.bindPattern(param.name, val, ctx);
    });
    for (const param of (fn as ts.SignatureDeclaration).parameters) {
      if (param.initializer === undefined) continue;
      this.bindPattern(param.name, this.evalExpr(param.initializer, ctx), ctx);
    }
    const bodyNode = (fn as ts.SignatureDeclaration & { body?: ts.Node }).body;
    if (bodyNode === undefined) return;
    if (ts.isBlock(bodyNode)) {
      for (const stmt of bodyNode.statements) this.visit(stmt, ctx);
    } else {
      ctx.onReturn(this.evalExpr(bodyNode as ts.Expression, ctx));
    }
  }
  recordGuard(node: ts.Expression, value: AbstractValue): void {
    this.s.mergeSink(this.s.guardVal, node.getStart(this.s.scriptFile), value);
  }
  visit(node: ts.Node, ctx: EvalContext): void {
    if (ts.isVariableStatement(node)) {
      for (const decl of node.declarationList.declarations) this.handleDeclaration(decl, ctx);
    } else if (ts.isExpressionStatement(node)) {
      this.evalExpr(node.expression, ctx);
    } else if (ts.isReturnStatement(node)) {
      ctx.onReturn(node.expression === undefined ? emptyValue() : this.evalExpr(node.expression, ctx));
    } else if (ts.isForOfStatement(node)) {
      handleForOf(this, node, ctx);
    } else if (ts.isIfStatement(node)) {
      this.recordGuard(node.expression, this.evalExpr(node.expression, ctx));
      this.visit(node.thenStatement, ctx);
      if (node.elseStatement !== undefined) this.visit(node.elseStatement, ctx);
    } else if (ts.isBlock(node)) {
      for (const stmt of node.statements) this.visit(stmt, ctx);
    } else if (ts.isForStatement(node)) {
      visitForStatement(this, node, ctx);
    } else if (ts.isForInStatement(node)) {
      handleForIn(this, node, ctx);
    } else if (ts.isWhileStatement(node)) {
      this.recordGuard(node.expression, this.evalExpr(node.expression, ctx));
      this.visit(node.statement, ctx);
    } else if (ts.isDoStatement(node)) {
      this.evalExpr(node.expression, ctx);
      this.visit(node.statement, ctx);
    } else if (ts.isSwitchStatement(node)) {
      this.recordGuard(node.expression, this.evalExpr(node.expression, ctx));
      for (const clause of node.caseBlock.clauses) {
        if (ts.isCaseClause(clause)) this.evalExpr(clause.expression, ctx);
        for (const stmt of clause.statements) this.visit(stmt, ctx);
      }
    } else if (ts.isTryStatement(node)) {
      this.visit(node.tryBlock, ctx);
      if (node.catchClause !== undefined) {
        const vd = node.catchClause.variableDeclaration;
        if (vd !== undefined) this.bindPattern(vd.name, cloneValue(this.s.thrownVal), ctx);
        this.visit(node.catchClause.block, ctx);
      }
      if (node.finallyBlock !== undefined) this.visit(node.finallyBlock, ctx);
    } else if (ts.isThrowStatement(node)) {
      this.s.mergeThrown(collapse(this.evalExpr(node.expression, ctx)));
    } else if (ts.isLabeledStatement(node)) {
      this.visit(node.statement, ctx);
    }
  }
  handleDeclaration(decl: ts.VariableDeclaration, ctx: EvalContext): void {
    if (decl.initializer === undefined) return;
    const place = this.resolvePlace(decl.initializer);
    if (ts.isIdentifier(decl.name)) {
      if (place !== undefined) {
        const sym = this.checker.getSymbolAtLocation(decl.name);
        if (sym !== undefined) {
          this.evalExpr(decl.initializer, ctx);
          this.s.bindSymbol(sym, place);
          return;
        }
      }
      this.bindPattern(decl.name, this.evalExpr(decl.initializer, ctx), ctx);
      return;
    }
    if (place !== undefined) {
      this.evalExpr(decl.initializer, ctx);
      this.bindPattern(decl.name, place, ctx, place);
      return;
    }
    this.bindPattern(decl.name, this.evalExpr(decl.initializer, ctx), ctx);
  }
  resolvePlace(expr: ts.Expression, create = false): AbstractValue | undefined {
    const e = peelPlace(expr);
    if (ts.isAwaitExpression(e)) {
      const inner = this.resolvePlace(e.expression, create);
      if (inner === undefined) return undefined;
      const thenField = inner.fields.get("then");
      return thenField !== undefined && thenField.fns.size > 0 ? undefined : inner;
    }
    if (e.kind === ts.SyntaxKind.ThisKeyword) {
      return enclosingClassInstance(this, e);
    }
    if (e.kind === ts.SyntaxKind.SuperKeyword) {
      return enclosingBaseInstance(this, e);
    }
    if (ts.isIdentifier(e)) {
      const sym = this.checker.getSymbolAtLocation(e);
      if (sym === undefined) return undefined;
      const cls = classNodeOfSymbol(this, sym);
      if (cls !== undefined) return this.s.instanceOf(cls);
      return this.s.envSlot(sym);
    }
    if (ts.isPropertyAccessExpression(e)) {
      const base = this.resolvePlace(e.expression, create);
      return base === undefined ? undefined : this.placeField(base, e.name.text, create);
    }
    if (ts.isElementAccessExpression(e)) {
      const key = staticIndexKey(e.argumentExpression);
      if (key === undefined) return undefined;
      const base = this.resolvePlace(e.expression, create);
      return base === undefined ? undefined : this.placeField(base, key, create);
    }
    if (ts.isConditionalExpression(e)) {
      const whenTrue = this.resolvePlace(e.whenTrue, create);
      const whenFalse = this.resolvePlace(e.whenFalse, create);
      if (whenTrue === undefined || whenFalse === undefined) return undefined;
      const out = this.s.condPlaceOf(e);
      const targets = (out.mayAlias ??= new Set());
      for (const arm of [whenTrue, whenFalse]) {
        if (!targets.has(arm)) {
          targets.add(arm);
          this.s.changed = true;
        }
        if (mergeInto(out, arm)) this.s.changed = true;
      }
      return out;
    }
    if (ts.isCallExpression(e)) {
      return this.s.joinResults.get(e);
    }
    return undefined;
  }
  private placeField(container: AbstractValue, key: string, create: boolean): AbstractValue | undefined {
    const field = container.fields.get(key);
    if (field !== undefined) return field;
    return create ? liveField(container, key) : undefined;
  }
  argWriteBackPlace(arg: ts.Expression, value: AbstractValue): AbstractValue | undefined {
    const place = this.resolvePlace(arg);
    if (place !== undefined) return place;
    const peeled = peelPlace(arg);
    return ts.isObjectLiteralExpression(peeled) || ts.isArrayLiteralExpression(peeled) ? value : undefined;
  }
  bindPattern(name: ts.BindingName, value: AbstractValue, ctx: EvalContext, sourcePlace?: AbstractValue): void {
    bindPattern(this, name, value, ctx, sourcePlace);
  }
  extractField(container: AbstractValue, key: string): AbstractValue {
    return extractField(this, container, key);
  }
  selectField(value: AbstractValue, key: string): AbstractValue {
    return selectField(value, key);
  }
  evalExpr(node: ts.Expression, ctx: EvalContext): AbstractValue {
    switch (node.kind) {
      case ts.SyntaxKind.Identifier:
        return this.evalIdentifier(node as ts.Identifier);
      case ts.SyntaxKind.ParenthesizedExpression:
        return this.evalExpr((node as ts.ParenthesizedExpression).expression, ctx);
      case ts.SyntaxKind.AwaitExpression:
        return evalAwait(this, node as ts.AwaitExpression, ctx);
      case ts.SyntaxKind.AsExpression:
      case ts.SyntaxKind.SatisfiesExpression:
        return this.evalExpr((node as ts.AsExpression).expression, ctx);
      case ts.SyntaxKind.NonNullExpression:
        return this.evalExpr((node as ts.NonNullExpression).expression, ctx);
      case ts.SyntaxKind.TypeAssertionExpression:
        return this.evalExpr((node as ts.TypeAssertion).expression, ctx);
      case ts.SyntaxKind.FunctionExpression:
      case ts.SyntaxKind.ArrowFunction: {
        const out = emptyValue();
        out.fns.add(node);
        return out;
      }
      case ts.SyntaxKind.ThisKeyword: {
        const instance = enclosingClassInstance(this, node);
        return instance === undefined ? emptyValue() : cloneValue(instance);
      }
      case ts.SyntaxKind.SuperKeyword: {
        const base = enclosingBaseInstance(this, node);
        return base === undefined ? emptyValue() : cloneValue(base);
      }
      default:
        break;
    }
    if (ts.isCallExpression(node)) return evalCall(this, node, ctx);
    if (ts.isPropertyAccessExpression(node)) return this.evalPropertyAccess(node, ctx);
    if (ts.isElementAccessExpression(node)) return this.evalElementAccess(node, ctx);
    if (ts.isBinaryExpression(node)) return this.evalBinary(node, ctx);
    if (ts.isTemplateExpression(node)) {
      const out = emptyValue();
      for (const span of node.templateSpans) collapseInto(out, this.evalExpr(span.expression, ctx));
      return out;
    }
    if (ts.isTaggedTemplateExpression(node)) {
      const argVals: AbstractValue[] = [emptyValue()];
      if (ts.isTemplateExpression(node.template)) {
        for (const span of node.template.templateSpans) argVals.push(this.evalExpr(span.expression, ctx));
      }
      return applyCall(this, node.tag, argVals, ctx, undefined, undefined, node);
    }
    if (ts.isYieldExpression(node)) {
      if (node.expression !== undefined) ctx.onReturn(this.evalExpr(node.expression, ctx));
      return emptyValue();
    }
    if (ts.isConditionalExpression(node)) {
      this.recordGuard(node.condition, this.evalExpr(node.condition, ctx));
      return unionValues(this.evalExpr(node.whenTrue, ctx), this.evalExpr(node.whenFalse, ctx));
    }
    if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
      return collapse(this.evalExpr(node.operand, ctx));
    }
    if (ts.isTypeOfExpression(node)) return collapse(this.evalExpr(node.expression, ctx));
    if (ts.isVoidExpression(node) || ts.isDeleteExpression(node)) {
      this.evalExpr(node.expression, ctx);
      return emptyValue();
    }
    if (ts.isArrayLiteralExpression(node)) return this.s.literalPlaceOf(node, evalArrayLiteral(this, node, ctx));
    if (ts.isObjectLiteralExpression(node)) return this.s.literalPlaceOf(node, evalObjectLiteral(this, node, ctx));
    if (ts.isNewExpression(node)) {
      const cls = resolveClassNode(this, node.expression);
      if (cls !== undefined) {
        const ctor = classConstructor(this, cls);
        const ctorId = ctor === undefined ? undefined : this.s.fnId.get(ctor);
        const args = node.arguments ?? [];
        const argVals = args.map((arg) => this.evalExpr(arg, ctx));
        if (ctorId !== undefined) {
          const argPlaces = args.map((arg, i) => this.argWriteBackPlace(arg, argVals[i] as AbstractValue));
          applyConstructor(this, ctorId, ctx, argVals, argPlaces, node);
        } else if (hasUnresolvedHeritage(this, cls)) {
          applyMixinConstructor(this, ctx, this.s.instanceOf(cls), argVals);
        }
        return this.s.instanceOf(cls);
      }
      return handleNewUnknown(this, node, ctx);
    }
    if (ts.isSpreadElement(node)) return collapse(this.evalExpr(node.expression, ctx));
    return emptyValue();
  }
  private evalIdentifier(node: ts.Identifier): AbstractValue {
    const sym = this.checker.getSymbolAtLocation(node);
    if (sym === undefined) return this.argumentsValue(node) ?? emptyValue();
    const cls = classNodeOfSymbol(this, sym);
    if (cls !== undefined) return cloneValue(this.s.instanceOf(cls));
    const slot = this.s.env.get(sym);
    if (slot !== undefined) return cloneValue(slot);
    return this.argumentsValue(node) ?? emptyValue();
  }
  private argumentsValue(node: ts.Identifier): AbstractValue | undefined {
    if (node.text !== "arguments") return undefined;
    const fn = ts.findAncestor(node, (a) => isNonArrowFunctionLike(a));
    const id = fn === undefined ? undefined : this.s.fnId.get(fn);
    if (id === undefined) return undefined;
    const val = emptyValue();
    addPlaceholder(val, { fnId: id, param: 0, rest: true });
    return val;
  }
  private evalBinary(node: ts.BinaryExpression, ctx: EvalContext): AbstractValue {
    const op = node.operatorToken.kind;
    if (op === ts.SyntaxKind.EqualsToken) return handleAssignment(this, node, ctx);
    if (COMPOUND_ASSIGNMENT_OPS.has(op)) return handleCompoundAssignment(this, node, ctx);
    if (op === ts.SyntaxKind.CommaToken) {
      this.evalExpr(node.left, ctx);
      return this.evalExpr(node.right, ctx);
    }
    if (
      op === ts.SyntaxKind.AmpersandAmpersandToken ||
      op === ts.SyntaxKind.BarBarToken ||
      op === ts.SyntaxKind.QuestionQuestionToken
    ) {
      const left = this.evalExpr(node.left, ctx);
      this.recordGuard(node.left, left);
      return unionValues(left, this.evalExpr(node.right, ctx));
    }
    return unionValues(collapse(this.evalExpr(node.left, ctx)), collapse(this.evalExpr(node.right, ctx)));
  }
  private evalPropertyAccess(node: ts.PropertyAccessExpression, ctx: EvalContext): AbstractValue {
    const receiver = this.evalExpr(node.expression, ctx);
    return readField(receiver, node.name.text);
  }
  private evalElementAccess(node: ts.ElementAccessExpression, ctx: EvalContext): AbstractValue {
    const receiver = this.evalExpr(node.expression, ctx);
    const literalKey = staticIndexKey(node.argumentExpression);
    if (literalKey !== undefined) return readField(receiver, literalKey);
    this.evalExpr(node.argumentExpression, ctx);
    return clearExact(collapse(receiver));
  }
  receiverSymbol(expr: ts.Expression): ts.Symbol | undefined {
    return ts.isIdentifier(expr) ? this.checker.getSymbolAtLocation(expr) : undefined;
  }
}
