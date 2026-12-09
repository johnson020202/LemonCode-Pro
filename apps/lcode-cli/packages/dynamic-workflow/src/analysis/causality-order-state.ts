import ts from "typescript";
import type { ScriptLoc, WorkflowProgram } from "../compiler/compile.js";
import { findWorkflowBody, type IterationCandidate, type PhaseMarkerSite, type SiteTable } from "./sites.js";
import type { ApplicationVia } from "./state.js";
import { UNPHASED_ID, type JumpKind, type TraceRegionKind } from "./constants.js";
import type { ControlFact, OrderEvent, OrderOracle, OrderRegion, PhaseInfo } from "./causality-order-types.js";
import { asScriptFunction, collectRecursiveFunctions, type ScriptFunction } from "./causality-order-functions.js";
import { innermostOpenStrand, type Frame, type StrandRecord } from "./causality-order-strands.js";
export interface TraceState {
    readonly scriptFile: ts.SourceFile;
    readonly program: ts.Program;
    readonly checker: ts.TypeChecker;
    readonly toScriptLoc: WorkflowProgram["toScriptLoc"];
    readonly oracle: OrderOracle;
    readonly body: ts.Block;
    readonly askByCall: ReadonlyMap<ts.Node, string>;
    readonly readByCall: ReadonlyMap<ts.Node, string>;
    readonly actorByCall: ReadonlyMap<ts.Node, string>;
    readonly fullJoinByCall: ReadonlyMap<ts.Node, string>;
    readonly candByCall: ReadonlyMap<ts.Node, IterationCandidate>;
    readonly candByCallback: ReadonlyMap<ts.Node, IterationCandidate>;
    readonly eachCallbackFns: ReadonlySet<ts.Node>;
    readonly recursive: ReadonlySet<ts.Node>;
    readonly realSteps: ReadonlySet<string>;
    readonly callByStep: ReadonlyMap<string, ts.Node>;
    readonly iterationAncestorCache: Map<ts.Node, Set<ts.Node>>;
    readonly events: OrderEvent[];
    readonly regions: OrderRegion[];
    readonly controls: ControlFact[];
    readonly counters: Map<TraceRegionKind, number>;
    readonly issued: Set<string>;
    readonly frames: Frame[];
    readonly strands: StrandRecord[];
    readonly joined: Set<string>;
    readonly strandsBySymbol: Map<ts.Symbol, Set<string>>;
    readonly returnTargets: string[];
    readonly throwTargets: string[];
    readonly regionByStatement: Map<ts.Node, string>;
    readonly sccLoopByDecl: Map<ts.Node, string>;
    readonly stepsBySymbol: Map<ts.Symbol, Set<string>>;
    readonly walkedFns: Set<ts.Node>;
    readonly fnStack: ts.Node[];
    readonly markerByStatement: ReadonlyMap<ts.Node, PhaseMarkerSite>;
    readonly phases: PhaseInfo[];
    readonly phaseIdByName: Map<string, string>;
    currentPhase: string;
    readonly root: string;
    readonly walk: (node: ts.Node, chain: readonly string[]) => void;
}
export function applicationsAt(state: Pick<TraceState, "oracle" | "scriptFile">, node: ts.Node, via: ApplicationVia): ScriptFunction[] {
    const out: ScriptFunction[] = [];
    for (const [fn, how] of state.oracle.applications.get(node) ?? []) {
        if (how !== via)
            continue;
        const decl = asScriptFunction(fn, state.scriptFile);
        if (decl !== undefined)
            out.push(decl);
    }
    return out;
}
export function openRegion(state: Pick<TraceState, "counters" | "regions">, kind: TraceRegionKind, parent: string | undefined, extra: {
    entered: boolean;
    loc?: ScriptLoc;
    bound?: number;
    label?: string;
    exhaustive?: boolean;
    fallthrough?: boolean;
    detached?: boolean;
    recursive?: boolean;
    strand?: true;
}): string {
    const next = (state.counters.get(kind) ?? 0) + 1;
    state.counters.set(kind, next);
    const id = `${kind}#${next}`;
    state.regions.push({ id, kind, ...(parent === undefined ? {} : { parent }), ...extra });
    return id;
}
export function createTraceState(workflow: WorkflowProgram, table: SiteTable, oracle: OrderOracle, walk: (state: TraceState, node: ts.Node, chain: readonly string[]) => void): TraceState {
    const { program, scriptFile, toScriptLoc } = workflow;
    const checker = program.getTypeChecker();
    const body = findWorkflowBody(scriptFile);
    const askByCall = new Map<ts.Node, string>(table.asks.map((site) => [site.call, site.id]));
    const readByCall = new Map<ts.Node, string>(table.worldReads.map((site) => [site.call, site.id]));
    const actorByCall = new Map<ts.Node, string>(table.actors.map((site) => [site.call, site.id]));
    const candByCall = new Map<ts.Node, IterationCandidate>();
    const candByCallback = new Map<ts.Node, IterationCandidate>();
    for (const cand of table.iterations) {
        if (cand.call !== undefined)
            candByCall.set(cand.call, cand);
        if (cand.callback !== undefined)
            candByCallback.set(cand.callback, cand);
    }
    const eachCallbackFns = new Set<ts.Node>();
    for (const call of candByCall.keys()) {
        for (const fn of applicationsAt({ oracle, scriptFile }, call, "argument"))
            eachCallbackFns.add(fn);
    }
    const recursive = collectRecursiveFunctions(scriptFile, checker, oracle.applications);
    const realSteps = new Set<string>([ ...table.asks.map((site) => site.id), ...table.worldReads.map((site) => site.id), ]);
    const callByStep = new Map<string, ts.Node>([ ...table.asks.map((site) => [site.id, site.call] as const), ...table.worldReads.map((site) => [site.id, site.call] as const), ]);
    const markerByStatement = new Map<ts.Node, PhaseMarkerSite>();
    for (const marker of table.phases) {
        if (ts.isExpressionStatement(marker.call.parent))
            markerByStatement.set(marker.call.parent, marker);
    }
    const regions: OrderRegion[] = [];
    const counters = new Map<TraceRegionKind, number>();
    const root = openRegion({ counters, regions }, "seq", undefined, { entered: true });
    const state: TraceState = {
        actorByCall,
        askByCall,
        body,
        callByStep,
        candByCall,
        candByCallback,
        checker,
        controls: [],
        counters,
        currentPhase: UNPHASED_ID,
        eachCallbackFns,
        events: [],
        fnStack: [],
        frames: [{ region: root, settled: new Set<string>() }],
        fullJoinByCall: new Map(table.joins.filter((site) => site.method === "all").map((site) => [site.call, site.id])),
        issued: new Set<string>(),
        iterationAncestorCache: new Map<ts.Node, Set<ts.Node>>(),
        joined: new Set<string>(),
        markerByStatement,
        oracle,
        phaseIdByName: new Map<string, string>(),
        phases: [],
        program,
        readByCall,
        realSteps,
        recursive,
        regionByStatement: new Map<ts.Node, string>(),
        regions,
        returnTargets: [],
        root,
        sccLoopByDecl: new Map<ts.Node, string>(),
        scriptFile,
        stepsBySymbol: new Map<ts.Symbol, Set<string>>(),
        strands: [],
        strandsBySymbol: new Map<ts.Symbol, Set<string>>(),
        throwTargets: [],
        toScriptLoc,
        walk: (node, chain) => walk(state, node, chain),
        walkedFns: new Set<ts.Node>(),
    };
    return state;
}
export function locOf(state: TraceState, node: ts.Node): ScriptLoc {
    return state.toScriptLoc(node.getStart(state.scriptFile));
}
export function innermost(state: TraceState, chain: readonly string[]): string {
    return chain[chain.length - 1] ?? state.root;
}
export function issue(state: TraceState, step: string, chain: readonly string[]): void {
    state.issued.add(step);
    innermostOpenStrand(state)?.issued.add(step);
    state.events.push({ at: "issue", phase: state.currentPhase, regions: chain, step });
}
export function jump(state: TraceState, kind: JumpKind, target: string, chain: readonly string[]): void {
    state.events.push({ at: "jump", kind, phase: state.currentPhase, regions: chain, target });
}
export function issuesSince(state: TraceState, mark: number): string[] {
    const out: string[] = [];
    for (let i = mark; i < state.events.length; i += 1) {
        const event = state.events[i] as OrderEvent;
        if (event.at === "issue" && !out.includes(event.step))
            out.push(event.step);
    }
    return out;
}
export function phaseIdOf(state: TraceState, marker: PhaseMarkerSite): string | undefined {
    const name = marker.name?.trim();
    if (name === undefined || name === "")
        return undefined;
    const existing = state.phaseIdByName.get(name);
    if (existing !== undefined)
        return existing;
    const id = `phase#${state.phases.length + 1}`;
    state.phaseIdByName.set(name, id);
    state.phases.push({ id, loc: marker.loc, name });
    return id;
}
