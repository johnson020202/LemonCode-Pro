import ts from "typescript";
import { isFunctionLike } from "./sites.js";
import { applyAt, walkCall } from "./causality-order-calls.js";
import { walkLoop } from "./causality-order-loops.js";
import { innermost, issuesSince, jump, locOf, openRegion, phaseIdOf, type TraceState } from "./causality-order-state.js";
import { barrier, bindSteps, recordControl, settlesAt } from "./causality-order-settle.js";
import { bindStrands, strandMark, strandsSince } from "./causality-order-strands.js";
function guarded(state: TraceState, guard: ts.Expression | undefined, node: ts.Node, chain: readonly string[]): readonly string[] {
    const id = openRegion(state, "branch", innermost(state, chain), { entered: false, loc: locOf(state, node), });
    if (guard !== undefined)
        recordControl(state, guard, id);
    return [...chain, id];
}
function jumpTargetOf(state: TraceState, node: ts.BreakOrContinueStatement): string | undefined {
    const { regionByStatement } = state;
    const isBreak = ts.isBreakStatement(node);
    for (let cur = node.parent; cur !== undefined && !isFunctionLike(cur); cur = cur.parent) {
        if (node.label !== undefined) {
            if (ts.isLabeledStatement(cur) && cur.label.text === node.label.text) {
                return regionByStatement.get(cur.statement);
            }
            continue;
        }
        if (ts.isIterationStatement(cur, false))
            return regionByStatement.get(cur);
        if (isBreak && ts.isSwitchStatement(cur))
            return regionByStatement.get(cur);
    }
    return undefined;
}
export function walkStatements(state: TraceState, statements: readonly ts.Statement[], chain: readonly string[]): void {
    const outer = state.currentPhase;
    for (const statement of statements) {
        const marker = state.markerByStatement.get(statement);
        if (marker !== undefined) {
            const id = phaseIdOf(state, marker);
            if (id !== undefined) {
                state.currentPhase = id;
                state.events.push({ at: "mark", phase: id, regions: chain });
            }
        }
        state.walk(statement, chain);
    }
    state.currentPhase = outer;
}
export function walkNode(state: TraceState, node: ts.Node, chain: readonly string[]): void {
    const { events, regionByStatement, returnTargets, root, scriptFile, throwTargets, walk } = state;
    if (isFunctionLike(node)) {
        const { name } = node as ts.NamedDeclaration;
        if (name !== undefined && ts.isComputedPropertyName(name))
            walk(name.expression, chain);
        return;
    }
    if (ts.isBlock(node)) {
        walkStatements(state, node.statements, chain);
        return;
    }
    if (ts.isAwaitExpression(node)) {
        const mark = events.length;
        const spawned = strandMark(state);
        walk(node.expression, chain);
        const claim = settlesAt(state, node, node.getStart(scriptFile));
        const directAsk = (expression: ts.Node): string | undefined => ts.isCallExpression(expression) && !ts.isOptionalChain(expression)
            ? state.askByCall.get(expression)
            : undefined;
        const ask = directAsk(node.expression);
        const join = state.fullJoinByCall.get(node.expression);
        const tuple = ts.isCallExpression(node.expression) ? node.expression.arguments[0] : undefined;
        const directJoin = join !== undefined && tuple !== undefined && ts.isArrayLiteralExpression(tuple) &&
            tuple.elements.every((element) => directAsk(element) !== undefined);
        barrier(state, [...issuesSince(state, mark), ...claim.certain], claim.maybe, chain, {
            mark: spawned,
            operand: node.expression,
            loc: locOf(state, node),
            ...(ask === undefined ? {} : { ask }),
            ...(directJoin ? { join } : {}),
        });
        return;
    }
    if (ts.isCallExpression(node)) {
        walkCall(state, node, chain);
        return;
    }
    if (ts.isNewExpression(node)) {
        walk(node.expression, chain);
        for (const argument of node.arguments ?? [])
            walk(argument, chain);
        applyAt(state, node, chain);
        return;
    }
    if (ts.isTaggedTemplateExpression(node)) {
        walk(node.tag, chain);
        walk(node.template, chain);
        applyAt(state, node, chain);
        return;
    }
    if (ts.isVariableDeclaration(node)) {
        if (node.initializer !== undefined) {
            const mark = events.length;
            const spawned = strandMark(state);
            walk(node.initializer, chain);
            bindSteps(state, node.name, issuesSince(state, mark));
            bindStrands(state, node.name, strandsSince(state, spawned));
        }
        return;
    }
    if (ts.isBinaryExpression(node)) {
        const operator = node.operatorToken.kind;
        if (operator === ts.SyntaxKind.AmpersandAmpersandToken ||
            operator === ts.SyntaxKind.BarBarToken ||
            operator === ts.SyntaxKind.QuestionQuestionToken) {
            walk(node.left, chain);
            const choice = [
                ...chain,
                openRegion(state, "choice", innermost(state, chain), { entered: true, loc: locOf(state, node), }),
            ];
            walk(node.right, guarded(state, node.left, node.right, choice));
            return;
        }
        if (operator === ts.SyntaxKind.EqualsToken) {
            const mark = events.length;
            const spawned = strandMark(state);
            walk(node.right, chain);
            if (ts.isIdentifier(node.left)) {
                bindSteps(state, node.left, issuesSince(state, mark));
                bindStrands(state, node.left, strandsSince(state, spawned));
            }
            walk(node.left, chain);
            return;
        }
        walk(node.left, chain);
        walk(node.right, chain);
        return;
    }
    if (ts.isConditionalExpression(node)) {
        walk(node.condition, chain);
        const choice = [
            ...chain,
            openRegion(state, "choice", innermost(state, chain), { entered: true, exhaustive: true, loc: locOf(state, node), }),
        ];
        walk(node.whenTrue, guarded(state, node.condition, node.whenTrue, choice));
        walk(node.whenFalse, guarded(state, node.condition, node.whenFalse, choice));
        return;
    }
    if (ts.isIfStatement(node)) {
        walk(node.expression, chain);
        const choice = [
            ...chain,
            openRegion(state, "choice", innermost(state, chain), {
                entered: true,
                loc: locOf(state, node),
                ...(node.elseStatement === undefined ? {} : { exhaustive: true }),
            }),
        ];
        walk(node.thenStatement, guarded(state, node.expression, node.thenStatement, choice));
        if (node.elseStatement !== undefined) {
            walk(node.elseStatement, guarded(state, node.expression, node.elseStatement, choice));
        }
        return;
    }
    if (ts.isSwitchStatement(node)) {
        walk(node.expression, chain);
        const clauses = node.caseBlock.clauses;
        const id = openRegion(state, "choice", innermost(state, chain), {
            entered: true,
            fallthrough: true,
            loc: locOf(state, node),
            ...(clauses.some((clause) => ts.isDefaultClause(clause)) ? { exhaustive: true } : {}),
        });
        const choice = [...chain, id];
        regionByStatement.set(node, id);
        for (const clause of clauses) {
            if (ts.isCaseClause(clause))
                walk(clause.expression, choice);
            const inside = guarded(state, node.expression, clause, choice);
            walkStatements(state, clause.statements, inside);
        }
        regionByStatement.delete(node);
        return;
    }
    if (ts.isReturnStatement(node)) {
        if (node.expression !== undefined)
            walk(node.expression, chain);
        jump(state, "return", returnTargets[returnTargets.length - 1] ?? root, chain);
        return;
    }
    if (ts.isThrowStatement(node)) {
        walk(node.expression, chain);
        jump(state, "throw", throwTargets[throwTargets.length - 1] ?? root, chain);
        return;
    }
    if (ts.isBreakOrContinueStatement(node)) {
        const target = jumpTargetOf(state, node);
        if (target !== undefined)
            jump(state, ts.isBreakStatement(node) ? "break" : "continue", target, chain);
        return;
    }
    if (ts.isTryStatement(node)) {
        const group = openRegion(state, "try", innermost(state, chain), { entered: true, loc: locOf(state, node), });
        const inGroup = [...chain, group];
        const attempt = openRegion(state, "attempt", group, { entered: true, loc: locOf(state, node.tryBlock), });
        throwTargets.push(attempt);
        walk(node.tryBlock, [...inGroup, attempt]);
        throwTargets.pop();
        if (node.catchClause !== undefined) {
            const id = openRegion(state, "catch", group, { entered: false, loc: locOf(state, node.catchClause), });
            walk(node.catchClause.block, [...inGroup, id]);
        }
        if (node.finallyBlock !== undefined) {
            const id = openRegion(state, "finally", group, { entered: true, loc: locOf(state, node.finallyBlock), });
            walk(node.finallyBlock, [...inGroup, id]);
        }
        return;
    }
    if (walkLoop(state, node, chain))
        return;
    ts.forEachChild(node, (child) => walk(child, chain));
}
