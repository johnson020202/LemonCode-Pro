import ts from "typescript";
export type CallbackMultiplicity = "each" | "once";
export interface CallbackSemantics {
  multiplicity: CallbackMultiplicity;
  entered: boolean;
  callbacks: readonly number[];
  label: string;
  deferred?: true;
  iterated?: ts.Expression;
  elementParams?: readonly number[];
  wholeParams?: readonly number[];
  accumulatorParam?: number;
}
export const DEFAULT_CALLBACK_SEMANTICS: Pick<CallbackSemantics, "multiplicity" | "entered"> = { entered: false, multiplicity: "once", };
const EACH_METHODS: ReadonlyMap<string, { element: readonly number[]; whole: readonly number[]; accumulator?: number }> =
  new Map([
    ["map", { element: [0], whole: [2] }],
    ["flatMap", { element: [0], whole: [2] }],
    ["forEach", { element: [0], whole: [2] }],
    ["filter", { element: [0], whole: [2] }],
    ["some", { element: [0], whole: [2] }],
    ["every", { element: [0], whole: [2] }],
    ["find", { element: [0], whole: [2] }],
    ["findIndex", { element: [0], whole: [2] }],
    ["findLast", { element: [0], whole: [2] }],
    ["findLastIndex", { element: [0], whole: [2] }],
    ["reduce", { accumulator: 0, element: [1], whole: [3] }],
    ["reduceRight", { accumulator: 0, element: [1], whole: [3] }],
    ["sort", { element: [0, 1], whole: [] }],
  ]);
const ONCE_METHODS: ReadonlyMap<string, { callbacks: readonly number[]; entered: boolean; deferred: true }> = new Map([
  ["then", { callbacks: [0, 1], deferred: true, entered: false }],
  ["catch", { callbacks: [0], deferred: true, entered: false }],
  ["finally", { callbacks: [0], deferred: true, entered: true }],
]);
const ONCE_GLOBALS: ReadonlySet<string> = new Set(["setTimeout", "setInterval", "setImmediate", "queueMicrotask"]);
export function callbackSemanticsOf(
  node: ts.CallExpression | ts.NewExpression,
  checker: ts.TypeChecker,
  program: ts.Program,
): CallbackSemantics | undefined {
  const args = node.arguments ?? [];
  if (ts.isNewExpression(node)) {
    if (isGlobalLibValue(node.expression, "Promise", checker, program) && args.length > 0) {
      return { callbacks: [0], entered: true, label: "Promise", multiplicity: "once" };
    }
    return undefined;
  }
  const callee = node.expression;
  if (ts.isPropertyAccessExpression(callee)) {
    if (isScriptDeclared(callee.name, checker, program)) return undefined;
    const method = callee.name.text;
    if (method === "from" && isGlobalLibValue(callee.expression, "Array", checker, program)) {
      const iterated = args[0];
      if (iterated === undefined || args.length < 2) return undefined;
      return { callbacks: [1], elementParams: [0], entered: false, iterated, label: "from", multiplicity: "each", wholeParams: [] };
    }
    const each = EACH_METHODS.get(method);
    if (each !== undefined) {
      return {
        callbacks: [0],
        elementParams: each.element,
        entered: false,
        iterated: callee.expression,
        label: method,
        multiplicity: "each",
        wholeParams: each.whole,
        ...(each.accumulator === undefined ? {} : { accumulatorParam: each.accumulator }),
      };
    }
    const once = ONCE_METHODS.get(method);
    if (once !== undefined) return { ...once, label: method, multiplicity: "once" };
    return undefined;
  }
  if (ts.isIdentifier(callee) && ONCE_GLOBALS.has(callee.text) && isGlobalLibValue(callee, callee.text, checker, program)) {
    return { callbacks: [0], deferred: true, entered: false, label: callee.text, multiplicity: "once" };
  }
  return undefined;
}
export function isGlobalLibValue(
  expr: ts.Expression,
  name: string,
  checker: ts.TypeChecker,
  program: ts.Program,
): boolean {
  let symbol = checker.getSymbolAtLocation(expr);
  if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0) symbol = checker.getAliasedSymbol(symbol);
  if (symbol?.name !== name) return false;
  return symbol.declarations?.some((declaration) => isLibDeclaration(declaration, program)) ?? false;
}
export function isForeignMember(name: ts.MemberName, checker: ts.TypeChecker, scriptFile: ts.SourceFile): boolean {
  const declarations = checker.getSymbolAtLocation(name)?.declarations;
  if (declarations === undefined || declarations.length === 0) return false;
  return declarations.every((declaration) => declaration.getSourceFile() !== scriptFile);
}
function isScriptDeclared(name: ts.MemberName, checker: ts.TypeChecker, program: ts.Program): boolean {
  const symbol = checker.getSymbolAtLocation(name);
  return (
    symbol?.declarations?.some((declaration) => {
      const file = declaration.getSourceFile();
      return !isLibDeclaration(declaration, program) && !file.isDeclarationFile;
    }) ?? false
  );
}
function isLibDeclaration(declaration: ts.Declaration, program: ts.Program): boolean {
  const file = declaration.getSourceFile();
  return program.isSourceFileDefaultLibrary(file) || /^lib\..+\.d\.ts$/.test(file.fileName);
}
