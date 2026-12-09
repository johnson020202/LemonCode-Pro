import { createHash } from "node:crypto";
import { buildAskSpecs, collectSites, collectWorldRunCommands, createWorkflowProgram, deriveWorkflowCausalityFor, deriveActorSubmitProfilesFor, lowerWorkflow, synthesizeAskSchemas, type WorkflowProgram } from "@lcode/dynamic-workflow";
import { type CompiledDynamicWorkflowScript } from "./dynamic-workflow-run-launch.js";
export function compileOnce(scriptText: string): CompiledDynamicWorkflowScript {
    return compileProgram(scriptText, createWorkflowProgram(scriptText));
}
export function compileProgram(scriptText: string, workflow: WorkflowProgram): CompiledDynamicWorkflowScript {
    const diagnostics = [ ...workflow.program.getSyntacticDiagnostics(), ...workflow.program.getSemanticDiagnostics(), ];
    if (diagnostics.length > 0) {
        throw new Error(`dynamic workflow submit received a script that does not typecheck (${diagnostics.length} diagnostics); no run was created`);
    }
    const table = collectSites(workflow);
    const { diagnostics: schemaDiagnostics, schemas } = synthesizeAskSchemas(workflow, table);
    if (schemaDiagnostics.length > 0) {
        throw new Error(`dynamic workflow submit received a script with unsupported ask result types: ${schemaDiagnostics
            .map((diagnostic) => `L${diagnostic.line}:C${diagnostic.column} ${diagnostic.message}`)
            .join("; ")}`);
    }
    const worldRun = collectWorldRunCommands(workflow, table);
    if (worldRun.diagnostics.length > 0) {
        throw new Error(`dynamic workflow submit received a script with non-literal world.run commands (${worldRun.diagnostics.length} diagnostics); no run was created`);
    }
    const askSpecs = buildAskSpecs(table, schemas);
    return {
        askSpecs,
        causality: deriveWorkflowCausalityFor(workflow, table),
        actorSubmitProfiles: deriveActorSubmitProfilesFor(workflow, table, askSpecs),
        declaredRunCommands: new Set(worldRun.commands),
        lowered: lowerWorkflow(workflow, table).code,
        scriptHash: createHash("sha256").update(scriptText, "utf8").digest("hex"),
    };
}
