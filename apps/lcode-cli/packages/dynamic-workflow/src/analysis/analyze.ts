import { collectDiagnostics, createWorkflowProgram } from "../compiler/compile.js";
import type { CompileDiagnostic, WorkflowProgram } from "../compiler/compile.js";
import { collectSites, type SiteTable } from "./sites.js";
import { collectFacadeMisuse } from "./facade-misuse.js";
import { collectWorldRunCommands } from "./world-run.js";
import { collectArtifactDeclarations, type DeclaredArtifact } from "./artifacts.js";
import { collectPhaseMarkerDiagnostics } from "./phases.js";
import { collectDuplicateActorNames, FANOUT_ACTOR_NAME_CODE } from "./actor-names.js";
import { interpret } from "./interpret.js";
import { projectSiteGraph } from "./graph.js";
import { projectCausalityGraph, type CausalityGraph } from "./causality-graph.js";
import { projectControlFlow, type ControlFlowGraph } from "./flow-graph.js";
import { projectHandoffGraph, type HandoffGraph } from "./handoff-graph.js";
import type { AnalysisCore } from "./core.js";
import type { SiteGraph } from "./types.js";
import { projectOrchestrationAdvice, type WorkflowOrchestrationAdvice } from "./orchestration-advice.js";
export interface AnalyzeResult {
    diagnostics: CompileDiagnostic[];
    ok: boolean;
    orchestrationAdvice?: WorkflowOrchestrationAdvice[];
    core?: AnalysisCore;
    graph?: SiteGraph;
    causality?: CausalityGraph;
    flow?: ControlFlowGraph;
    handoff?: HandoffGraph;
    declaredArtifacts: DeclaredArtifact[];
}
export function analyzeWorkflowScript(scriptText: string): AnalyzeResult {
    const workflow = createWorkflowProgram(scriptText);
    const diagnostics = collectDiagnostics(workflow.program);
    if (diagnostics.length > 0)
        return { declaredArtifacts: [], diagnostics, ok: false };
    const table = collectSites(workflow);
    const misuse = collectFacadeMisuse(workflow, table);
    if (misuse.length > 0)
        return { declaredArtifacts: [], diagnostics: misuse, ok: false };
    const worldRun = collectWorldRunCommands(workflow, table);
    const artifacts = collectArtifactDeclarations(workflow, table);
    const authoring = [
        ...worldRun.diagnostics,
        ...artifacts.diagnostics,
        ...collectPhaseMarkerDiagnostics(workflow, table),
        ...collectDuplicateActorNames(workflow, table),
    ];
    const withholding = authoring.filter((d) => d.code !== FANOUT_ACTOR_NAME_CODE);
    if (withholding.length > 0) {
        return { declaredArtifacts: artifacts.declaredArtifacts, diagnostics: authoring, ok: false };
    }
    const core = interpret(workflow, table);
    const graph = projectSiteGraph(core);
    const causality = projectCausalityGraph(core, graph);
    return {
        causality,
        core,
        declaredArtifacts: artifacts.declaredArtifacts,
        diagnostics: authoring,
        flow: projectControlFlow(core),
        graph,
        handoff: projectHandoffGraph(core, causality, graph),
        ok: authoring.length === 0,
        orchestrationAdvice: authoring.length === 0 ? projectOrchestrationAdvice(core) : [],
    };
}
export function deriveWorkflowCausalityFor(workflow: WorkflowProgram, table: SiteTable): CausalityGraph {
    const core = interpret(workflow, table);
    return projectCausalityGraph(core, projectSiteGraph(core));
}
