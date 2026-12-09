import ts from "typescript";
import { callbackSemanticsOf, DEFAULT_CALLBACK_SEMANTICS } from "./callbacks.js";
import { functionName, resolveCallDeclaration, type ScriptFunction } from "./causality-order-functions.js";
import { applicationsAt, innermost, issue, issuesSince, jump, locOf, openRegion, type TraceState } from "./causality-order-state.js";
import { barrier, settlesAt } from "./causality-order-settle.js";
import { closeStrand, isAsyncFunction, openStrand, type StrandRecord } from "./causality-order-strands.js";
export function walkCall(state: TraceState, node: ts.CallExpression, chain: readonly string[]): void {
    const { walk } = state;
    const receiverMark = state.events.length;
    walk(node.expression, chain);
    const receiverIssues = issuesSince(state, receiverMark);
    for (const argument of node.arguments)
        walk(argument, chain);
    const handled = new Set<ts.Node>();
    const cand = state.candByCall.get(node);
    if (cand !== undefined) {
        const strand = cand.callback !== undefined && isAsyncFunction(cand.callback);
        const id = openRegion(state, "fanout", innermost(state, chain), { entered: false, label: cand.method, loc: cand.loc, ...(strand ? { strand: true as const } : {}), });
        const inside = [...chain, id];
        if (cand.callback !== undefined) {
            const record = strand ? openStrand(state, id) : undefined;
            state.returnTargets.push(id);
            walk(cand.body, inside);
            state.returnTargets.pop();
            if (record !== undefined)
                closeStrand(state, record);
        }
        else {
            for (const fn of applicationsAt(state, node, "argument")) {
                handled.add(fn);
                inlineBody(state, fn, inside, node);
            }
        }
    }
    const ask = state.askByCall.get(node);
    if (ask !== undefined) {
        issue(state, ask, chain);
        return;
    }
    const read = state.readByCall.get(node);
    if (read !== undefined) {
        issue(state, read, chain);
        return;
    }
    const actor = state.actorByCall.get(node);
    if (actor !== undefined) {
        state.events.push({ actor, at: "actor", regions: chain });
        return;
    }
    applyAt(state, node, chain, handled, receiverIssues);
}
export function applyAt(state: TraceState, node: ts.CallExpression | ts.NewExpression | ts.TaggedTemplateExpression, chain: readonly string[], handled: ReadonlySet<ts.Node> = new Set(), receiverIssues: readonly string[] = []): void {
    const { checker, program, scriptFile } = state;
    const callees = applicationsAt(state, node, "callee").filter((fn) => !handled.has(fn));
    if (callees.length === 0 && ts.isCallExpression(node)) {
        const decl = resolveCallDeclaration(node, checker, scriptFile);
        if (decl !== undefined)
            callees.push(decl);
    }
    if (callees.length === 1) {
        inlineBody(state, callees[0] as ScriptFunction, chain, node);
    }
    else if (callees.length > 1) {
        const choice = openRegion(state, "choice", innermost(state, chain), { entered: true, exhaustive: true, loc: locOf(state, node), });
        for (const fn of callees) {
            const arm = openRegion(state, "branch", choice, { entered: false, loc: locOf(state, fn) });
            inlineBody(state, fn, [...chain, choice, arm], node);
        }
    }
    const callbacks = applicationsAt(state, node, "argument").filter((fn) => !handled.has(fn));
    if (callbacks.length === 0)
        return;
    const semantics = ts.isTaggedTemplateExpression(node)
        ? undefined
        : callbackSemanticsOf(node, checker, program);
    const entered = semantics?.entered ?? DEFAULT_CALLBACK_SEMANTICS.entered;
    const access = semantics?.deferred === true &&
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression)
        ? node.expression
        : undefined;
    const prologue = access === undefined
        ? undefined
        : (inside: readonly string[]): void => {
            const claim = settlesAt(state, node, access.name.getStart(scriptFile));
            barrier(state, [...receiverIssues, ...claim.certain], claim.maybe, inside);
        };
    const options = { label: semantics?.label, prologue, ...(semantics?.deferred === true ? { strand: true as const } : {}), };
    for (const fn of callbacks) {
        if (entered) {
            inlineBody(state, fn, chain, node, options);
            continue;
        }
        const choice = openRegion(state, "choice", innermost(state, chain), { entered: true, loc: locOf(state, node), });
        const arm = openRegion(state, "branch", choice, { entered: false, loc: locOf(state, fn) });
        inlineBody(state, fn, [...chain, choice, arm], node, options);
    }
}
interface InlineOptions { label?: string; strand?: true; prologue?: (inside: readonly string[]) => void; }
function inlineBody(state: TraceState, decl: ScriptFunction, chain: readonly string[], site: ts.Node, options: InlineOptions = {}): void {
    const { fnStack, sccLoopByDecl } = state;
    const { label, prologue } = options;
    if (fnStack.includes(decl)) {
        const loop = sccLoopByDecl.get(decl);
        if (loop !== undefined)
            jump(state, "recur", loop, chain);
        return;
    }
    const name = functionName(decl) ?? label;
    const strand = options.strand === true || isAsyncFunction(decl);
    let inside = chain;
    let sccLoop: string | undefined;
    if (state.recursive.has(decl)) {
        sccLoop = openRegion(state, "loop", innermost(state, chain), {
            entered: true,
            loc: locOf(state, decl),
            recursive: true,
            ...(name === undefined ? {} : { label: name }),
        });
        inside = [...inside, sccLoop];
    }
    const call = openRegion(state, "call", innermost(state, inside), {
        entered: true,
        loc: locOf(state, site),
        ...(name === undefined ? {} : { label: name }),
        ...(strand ? { strand: true as const } : {}),
    });
    inside = [...inside, call];
    const record: StrandRecord | undefined = strand ? openStrand(state, call) : undefined;
    if (prologue !== undefined)
        prologue(inside);
    fnStack.push(decl);
    state.walkedFns.add(decl);
    const outerSccLoop = sccLoopByDecl.get(decl);
    if (sccLoop !== undefined)
        sccLoopByDecl.set(decl, sccLoop);
    state.returnTargets.push(call);
    state.walk(decl.body as ts.Node, inside);
    state.returnTargets.pop();
    if (outerSccLoop === undefined)
        sccLoopByDecl.delete(decl);
    else
        sccLoopByDecl.set(decl, outerSccLoop);
    fnStack.pop();
    if (record !== undefined)
        closeStrand(state, record);
}
