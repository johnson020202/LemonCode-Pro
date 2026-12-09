import type { CompileDiagnostic } from "@lcode/dynamic-workflow";
const RESUME_DIAGNOSTICS_MAX_CHARS = 2000;
export function boundedResumeDiagnostics(runId: string, diagnostics: CompileDiagnostic[]): string {
    const body = [
        `The stored script of run ${runId} no longer compiles against the current workflow facade:`,
        ...diagnostics.map((diagnostic) => `L${diagnostic.line}:C${diagnostic.column} ${diagnostic.message}`),
    ].join("\n");
    return body.length > RESUME_DIAGNOSTICS_MAX_CHARS
        ? `${body.slice(0, RESUME_DIAGNOSTICS_MAX_CHARS - 1)}…`
        : body;
}
