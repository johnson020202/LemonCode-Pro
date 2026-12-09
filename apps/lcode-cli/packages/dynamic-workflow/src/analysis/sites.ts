import ts from "typescript";
import { artifactRowOfSymbol, markerFunctionOfSymbol, worldReadOpOfSymbol, siteProducingFunctionOfSymbol, type ArtifactOp, type WorldReadOp } from "../facade/registry.js";
import { WORKFLOW_FUNCTION_NAME, type ScriptLoc, type WorkflowProgram } from "../compiler/compile.js";
import type { NamePattern } from "./types.js";
import { callbackSemanticsOf, isGlobalLibValue, type CallbackSemantics } from "./callbacks.js";
import { actorName, actorNamePattern, askLabel, askLabelPattern, Counter, eachCandidate, forOfCandidate, isFacadeDeclared, literalText, resolveSymbol, worldReadLabel } from "./sites-labels.js";
export { isFacadeDeclared, resolveSymbol } from "./sites-labels.js";
export interface AskSite {
    id: string;
    order: number;
    label: string;
    labelPattern?: NamePattern;
    loc: ScriptLoc;
    call: ts.CallExpression;
    receiver: ts.Expression;
    instructions: ts.Expression | undefined;
}
export interface ActorSite {
    id: string;
    order: number;
    name: string | undefined;
    namePattern?: NamePattern;
    loc: ScriptLoc;
    call: ts.CallExpression;
}
export interface ReportSite {
    id: string;
    order: number;
    loc: ScriptLoc;
    call: ts.CallExpression;
    item: ts.Expression | undefined;
    artifactId?: string;
    artifactIdExpr: ts.Expression | undefined;
}
export interface ArtifactSite {
    id: string;
    order: number;
    op: ArtifactOp;
    loc: ScriptLoc;
    call: ts.CallExpression;
    artifactId?: string;
    artifactIdExpr: ts.Expression | undefined;
}
export interface PhaseMarkerSite { name?: string; loc: ScriptLoc; call: ts.CallExpression; nameExpr: ts.Expression | undefined; }
export interface WorldReadSite {
    id: string;
    order: number;
    op: WorldReadOp;
    label: string;
    loc: ScriptLoc;
    call: ts.CallExpression;
    args: readonly ts.Expression[];
}
export interface JoinSite {
    id: string;
    order: number;
    method: "all" | "allSettled";
    label: string;
    loc: ScriptLoc;
    call: ts.CallExpression;
    arg: ts.Expression | undefined;
}
export interface IterationCandidate {
    order: number;
    form: "array-method" | "for-of";
    loc: ScriptLoc;
    method?: string;
    call?: ts.CallExpression;
    semantics?: CallbackSemantics;
    callback?: ts.FunctionExpression | ts.ArrowFunction;
    callbackExpr?: ts.Expression;
    body: ts.Node;
    element: ts.BindingName | undefined;
    iterated: ts.Expression;
}
export interface TopLevelReturn { loc: ScriptLoc; expression: ts.Expression | undefined; }
export interface SiteTable {
    asks: AskSite[];
    actors: ActorSite[];
    worldReads: WorldReadSite[];
    reports: ReportSite[];
    artifacts: ArtifactSite[];
    phases: PhaseMarkerSite[];
    joins: JoinSite[];
    iterations: IterationCandidate[];
    topLevelReturns: TopLevelReturn[];
}
export function collectSites(workflow: WorkflowProgram): SiteTable {
    const { program, scriptFile, toScriptLoc } = workflow;
    const checker = program.getTypeChecker();
    const body = findWorkflowBody(scriptFile);
    const table: SiteTable = {
        actors: [],
        artifacts: [],
        asks: [],
        iterations: [],
        joins: [],
        phases: [],
        reports: [],
        topLevelReturns: [],
        worldReads: [],
    };
    let order = 0;
    const askCounter = new Counter();
    const actorCounter = new Counter();
    const worldReadCounter = new Counter();
    const joinCounter = new Counter();
    const reportCounter = new Counter();
    const artifactCounter = new Counter();
    const locOf = (node: ts.Node): ScriptLoc => toScriptLoc(node.getStart(scriptFile));
    const classify = (node: ts.Node, funcDepth: number): void => {
        if (ts.isReturnStatement(node)) {
            if (funcDepth === 0) {
                table.topLevelReturns.push({ expression: node.expression, loc: locOf(node) });
            }
            return;
        }
        if (ts.isForOfStatement(node)) {
            table.iterations.push(forOfCandidate(node, order++, locOf(node)));
            return;
        }
        if (!ts.isCallExpression(node))
            return;
        if (ts.isPropertyAccessExpression(node.expression)) {
            const access = node.expression;
            const propSymbol = checker.getSymbolAtLocation(access.name);
            if (isFacadeDeclared(propSymbol)) {
                const name = access.name.text;
                if (name === "ask") {
                    const labelPattern = askLabelPattern(access.expression, checker);
                    table.asks.push({
                        call: node,
                        id: `ask#${askCounter.next()}`,
                        instructions: node.arguments[0],
                        label: askLabel(access.expression, checker),
                        ...(labelPattern === undefined ? {} : { labelPattern }),
                        loc: toScriptLoc(access.name.getStart(scriptFile)),
                        order: order++,
                        receiver: access.expression,
                    });
                    return;
                }
                const artifact = artifactRowOfSymbol(propSymbol);
                if (artifact !== undefined) {
                    const idExpr = node.arguments[0];
                    const id = literalText(idExpr);
                    table.artifacts.push({
                        artifactIdExpr: idExpr,
                        ...(id === undefined ? {} : { artifactId: id }),
                        call: node,
                        id: `artifact#${artifactCounter.next()}`,
                        loc: toScriptLoc(access.name.getStart(scriptFile)),
                        op: artifact.op,
                        order: order++,
                    });
                    return;
                }
                const op = worldReadOpOfSymbol(propSymbol);
                if (op !== undefined) {
                    table.worldReads.push({
                        args: node.arguments,
                        call: node,
                        id: `world-read#${worldReadCounter.next()}`,
                        label: worldReadLabel(op, node.arguments[0]),
                        loc: toScriptLoc(access.name.getStart(scriptFile)),
                        op,
                        order: order++,
                    });
                }
                return;
            }
            const method = access.name.text;
            if ((method === "all" || method === "allSettled") &&
                isGlobalLibValue(access.expression, "Promise", checker, program)) {
                table.joins.push({
                    arg: node.arguments[0],
                    call: node,
                    id: `join#${joinCounter.next()}`,
                    label: "join",
                    loc: toScriptLoc(access.name.getStart(scriptFile)),
                    method,
                    order: order++,
                });
                return;
            }
            const semantics = callbackSemanticsOf(node, checker, program);
            if (semantics?.multiplicity === "each") {
                const candidate = eachCandidate(node, semantics, order, locOf(node));
                if (candidate !== undefined) {
                    order++;
                    table.iterations.push(candidate);
                }
            }
            return;
        }
        const calleeSymbol = resolveSymbol(node.expression, checker);
        const fn = siteProducingFunctionOfSymbol(calleeSymbol);
        if (fn === "agent") {
            const name = actorName(node);
            const namePattern = name === undefined ? actorNamePattern(node) : undefined;
            table.actors.push({
                call: node,
                id: `actor#${actorCounter.next()}`,
                loc: locOf(node),
                name,
                ...(namePattern === undefined ? {} : { namePattern }),
                order: order++,
            });
            return;
        }
        if (fn === "report") {
            const tagExpr = node.arguments[1];
            const tag = literalText(tagExpr);
            table.reports.push({
                artifactIdExpr: tagExpr,
                ...(tag === undefined ? {} : { artifactId: tag }),
                call: node,
                id: `report#${reportCounter.next()}`,
                item: node.arguments[0],
                loc: locOf(node),
                order: order++,
            });
            return;
        }
        if (markerFunctionOfSymbol(calleeSymbol) === "phase") {
            const nameExpr = node.arguments[0];
            const name = literalText(nameExpr);
            table.phases.push({ call: node, loc: locOf(node), ...(name === undefined ? {} : { name }), nameExpr, });
        }
    };
    const walk = (node: ts.Node, funcDepth: number): void => {
        classify(node, funcDepth);
        const childDepth = funcDepth + (isFunctionLike(node) ? 1 : 0);
        ts.forEachChild(node, (child) => walk(child, childDepth));
    };
    for (const statement of body.statements)
        walk(statement, 0);
    return table;
}
export function findWorkflowBody(scriptFile: ts.SourceFile): ts.Block {
    for (const statement of scriptFile.statements) {
        if (ts.isFunctionDeclaration(statement) &&
            statement.name?.text === WORKFLOW_FUNCTION_NAME &&
            statement.body !== undefined) {
            return statement.body;
        }
    }
    throw new Error(`workflow wrapper function ${WORKFLOW_FUNCTION_NAME} not found`);
}
export function isFunctionLike(node: ts.Node): boolean {
    return (ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isArrowFunction(node) ||
        ts.isMethodDeclaration(node) ||
        ts.isGetAccessorDeclaration(node) ||
        ts.isSetAccessorDeclaration(node) ||
        ts.isConstructorDeclaration(node));
}
