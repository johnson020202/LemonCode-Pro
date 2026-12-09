import ts from "typescript";
import { FACADE_FILE_NAME } from "../facade/dts.js";
import { facadeContainerOf, isSiteProducing, SITE_MEMBER_NAMES } from "../facade/registry.js";
import type { CompileDiagnostic, WorkflowProgram } from "../compiler/compile.js";
import { findWorkflowBody } from "./domain.js";
import { isFacadeDeclared, resolveSymbol, type SiteTable } from "./sites.js";
const FACADE_SITING_CODE = 9001;
const FACADE_SITE_DEPTH = 4;
const VALUE_ASSIGNMENT_OPS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.EqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
  ts.SyntaxKind.AmpersandAmpersandEqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
]);
export function collectFacadeMisuse(
  workflow: WorkflowProgram,
  table: SiteTable,
): CompileDiagnostic[] {
  const { program, scriptFile, toScriptLoc } = workflow;
  const checker = program.getTypeChecker();
  const body = findWorkflowBody(scriptFile);
  const diagnostics: CompileDiagnostic[] = [];
  const flag = (at: ts.Node, name: string): void => {
    const loc = toScriptLoc(at.getStart(scriptFile));
    diagnostics.push({
      code: FACADE_SITING_CODE,
      column: loc.column,
      line: loc.line,
      message:
        `facade function '${name}' may only be called directly; ` +
        `taking a reference to it defeats site identity (journal and replay key off call sites)`,
    });
  };
  const flagExtractedMember = (nameNode: ts.Node, containerType: ts.Type): void => {
    if (!ts.isIdentifier(nameNode) && !ts.isStringLiteralLike(nameNode)) return;
    const property = checker.getPropertyOfType(containerType, nameNode.text);
    if (isFacadeCallable(property)) flag(nameNode, nameNode.text);
  };
  const scanRefs = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node)) {
      const symbol = resolveSymbol(node.name, checker);
      if (isFacadeCallable(symbol) && !isDirectCallee(node)) flag(node.name, symbol!.name);
    } else if (ts.isIdentifier(node) && !isPropertyAccessName(node)) {
      const symbol = resolveSymbol(node, checker);
      if (isFacadeCallable(symbol) && !isDirectCallee(node)) flag(node, symbol!.name);
    } else if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
      flagExtractedMember(node.propertyName ?? node.name, checker.getTypeAtLocation(node.parent));
    } else if (
      ts.isShorthandPropertyAssignment(node) &&
      ts.isBinaryExpression(node.parent.parent)
    ) {
      const assign = node.parent.parent;
      if (assign.left === node.parent && assign.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        flagExtractedMember(node.name, checker.getTypeAtLocation(assign.right));
      }
    }
    ts.forEachChild(node, scanRefs);
  };
  const sited = new Set<ts.CallExpression>([
    ...table.asks.map((site) => site.call),
    ...table.actors.map((site) => site.call),
    ...table.worldReads.map((site) => site.call),
    ...table.reports.map((site) => site.call),
    ...table.artifacts.map((site) => site.call),
    ...table.joins.map((site) => site.call),
  ]);
  const scanCalls = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && !sited.has(node)) {
      const callee = facadeCallee(node, checker);
      if (callee !== undefined && isSiteProducing(callee.container, callee.member)) {
        flag(node.expression, callee.member);
      }
    }
    ts.forEachChild(node, scanCalls);
  };
  const flagRetype = (at: ts.Node, name: string): void => {
    const loc = toScriptLoc(at.getStart(scriptFile));
    diagnostics.push({
      code: FACADE_SITING_CODE,
      column: loc.column,
      line: loc.line,
      message:
        `facade function '${name}' may only be called directly; retyping a facade value to a ` +
        `structurally-compatible non-facade type escapes site identity ` +
        `(the disguised '.${name}(...)' resolves to the local type and runs unsited)`,
    });
  };
  const checkConversion = (valueExpr: ts.Expression, destType: ts.Type | undefined): void => {
    if (destType === undefined) return;
    const laundered = facadeSiteMember(checker.getTypeAtLocation(valueExpr), checker);
    if (laundered === undefined) return;
    if (facadeSiteMember(destType, checker) !== undefined) return;
    const viaDest = [...SITE_MEMBER_NAMES].find((name) => destType.getProperty(name) !== undefined);
    flagRetype(valueExpr, viaDest ?? laundered);
  };
  const scanRetyping = (node: ts.Node): void => {
    if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) {
      checkConversion(node.expression, checker.getTypeFromTypeNode(node.type));
    } else if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      for (const arg of node.arguments ?? []) checkConversion(arg, checker.getContextualType(arg));
    } else if (ts.isReturnStatement(node) && node.expression !== undefined) {
      checkConversion(node.expression, checker.getContextualType(node.expression));
    } else if (ts.isArrowFunction(node) && !ts.isBlock(node.body)) {
      checkConversion(node.body, checker.getContextualType(node.body));
    } else if (
      ts.isVariableDeclaration(node) &&
      node.type !== undefined &&
      node.initializer !== undefined
    ) {
      checkConversion(node.initializer, checker.getTypeFromTypeNode(node.type));
    } else if (
      ts.isBinaryExpression(node) &&
      VALUE_ASSIGNMENT_OPS.has(node.operatorToken.kind) &&
      (ts.isIdentifier(node.left) ||
        ts.isPropertyAccessExpression(node.left) ||
        ts.isElementAccessExpression(node.left))
    ) {
      const destType = checker.getTypeAtLocation(node.left);
      if (!isEvolvingAny(node.left, destType, checker)) checkConversion(node.right, destType);
    }
    ts.forEachChild(node, scanRetyping);
  };
  for (const statement of body.statements) scanRefs(statement);
  for (const statement of body.statements) scanCalls(statement);
  for (const statement of body.statements) scanRetyping(statement);
  const seen = new Set<string>();
  return diagnostics.filter((diagnostic) => {
    const key = `${diagnostic.line}:${diagnostic.column}:${diagnostic.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function isFacadeCallable(symbol: ts.Symbol | undefined): boolean {
  return (
    isFacadeDeclared(symbol) &&
    symbol !== undefined &&
    (symbol.flags & (ts.SymbolFlags.Function | ts.SymbolFlags.Method)) !== 0
  );
}
function facadeSiteMember(
  type: ts.Type,
  checker: ts.TypeChecker,
  seen: Set<ts.Type> = new Set(),
  depth = 0,
): string | undefined {
  if (depth > FACADE_SITE_DEPTH || seen.has(type)) return undefined;
  seen.add(type);
  for (const name of SITE_MEMBER_NAMES) {
    if (isFacadeDeclared(type.getProperty(name))) return name;
  }
  if (type.isUnionOrIntersection()) {
    for (const constituent of type.types) {
      const found = facadeSiteMember(constituent, checker, seen, depth + 1);
      if (found !== undefined) return found;
    }
  }
  for (const arg of typeArguments(type, checker)) {
    const found = facadeSiteMember(arg, checker, seen, depth + 1);
    if (found !== undefined) return found;
  }
  for (const property of type.getProperties()) {
    if (property.valueDeclaration === undefined) continue;
    const propType = checker.getTypeOfSymbolAtLocation(property, property.valueDeclaration);
    const found = facadeSiteMember(propType, checker, seen, depth + 1);
    if (found !== undefined) return found;
  }
  return undefined;
}
function typeArguments(type: ts.Type, checker: ts.TypeChecker): readonly ts.Type[] {
  if ((type.flags & ts.TypeFlags.Object) === 0) return [];
  if (((type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) === 0) return [];
  return checker.getTypeArguments(type as ts.TypeReference);
}
function isEvolvingAny(left: ts.Expression, leftType: ts.Type, checker: ts.TypeChecker): boolean {
  if ((leftType.flags & ts.TypeFlags.Any) === 0 || !ts.isIdentifier(left)) return false;
  const declaration = checker.getSymbolAtLocation(left)?.valueDeclaration;
  return (
    declaration !== undefined &&
    ts.isVariableDeclaration(declaration) &&
    declaration.type === undefined
  );
}
function facadeCallee(
  call: ts.CallExpression,
  checker: ts.TypeChecker,
): { container: string | undefined; member: string } | undefined {
  const declaration = checker.getResolvedSignature(call)?.declaration;
  if (declaration === undefined || declaration.getSourceFile().fileName !== FACADE_FILE_NAME) {
    return undefined;
  }
  const name = (declaration as ts.FunctionDeclaration | ts.MethodSignature).name;
  if (name === undefined || !ts.isIdentifier(name)) return undefined;
  return { container: facadeContainerOf(declaration), member: name.text };
}
function isPropertyAccessName(node: ts.Identifier): boolean {
  return ts.isPropertyAccessExpression(node.parent) && node.parent.name === node;
}
function isDirectCallee(node: ts.Expression): boolean {
  const parent = node.parent;
  return ts.isCallExpression(parent) && parent.expression === node;
}
