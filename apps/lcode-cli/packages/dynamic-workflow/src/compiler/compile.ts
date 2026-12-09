import ts from "typescript";
import { FACADE_DTS, FACADE_FILE_NAME } from "../facade/dts.js";
import { TS_LIBS } from "./libs.generated.js";
export interface CompileDiagnostic { code: number; column: number; line: number; message: string; }
export interface CompileResult { diagnostics: CompileDiagnostic[]; ok: boolean; }
export const SCRIPT_FILE_NAME = "workflow-script.ts";
export const WORKFLOW_FUNCTION_NAME = "__workflowScript__";
const SCRIPT_PRELUDE = `async function ${WORKFLOW_FUNCTION_NAME}() {\n`;
const SCRIPT_EPILOGUE = "\n}\nexport {};\n";
const PRELUDE_LINES = 1;
const COMPILER_OPTIONS: ts.CompilerOptions = {
    allowJs: false,
    lib: ["lib.es2022.d.ts"],
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    noEmit: true,
    skipLibCheck: true,
    strict: true,
    target: ts.ScriptTarget.ES2022,
    types: [],
};
export interface ScriptLoc { line: number; column: number; }
export interface WorkflowProgram { program: ts.Program; scriptFile: ts.SourceFile; toScriptLoc(pos: number): ScriptLoc; }
export interface CreateWorkflowProgramOptions { facadeDts?: string; }
export function createWorkflowProgram(scriptText: string, options?: CreateWorkflowProgramOptions): WorkflowProgram {
    const wrapped = `${SCRIPT_PRELUDE}${scriptText}${SCRIPT_EPILOGUE}`;
    const host = createVirtualHost(wrapped, options?.facadeDts ?? FACADE_DTS);
    const program = ts.createProgram({ host, options: COMPILER_OPTIONS, rootNames: [SCRIPT_FILE_NAME, FACADE_FILE_NAME], });
    const scriptFile = program.getSourceFile(SCRIPT_FILE_NAME);
    if (scriptFile === undefined) {
        throw new Error("workflow script source file missing from program");
    }
    const toScriptLoc = (pos: number): ScriptLoc => {
        const { character, line } = scriptFile.getLineAndCharacterOfPosition(pos);
        return { column: character + 1, line: Math.max(1, line - PRELUDE_LINES + 1) };
    };
    return { program, scriptFile, toScriptLoc };
}
export function collectDiagnostics(program: ts.Program): CompileDiagnostic[] {
    return [...program.getSyntacticDiagnostics(), ...program.getSemanticDiagnostics()].map(toCompileDiagnostic);
}
export function compileWorkflowScript(scriptText: string): CompileResult {
    const { program } = createWorkflowProgram(scriptText);
    const diagnostics = collectDiagnostics(program);
    return { diagnostics, ok: diagnostics.length === 0 };
}
function createVirtualHost(wrappedScript: string, facadeDts: string): ts.CompilerHost {
    const virtualFiles = new Map<string, string>([ [SCRIPT_FILE_NAME, wrappedScript], [FACADE_FILE_NAME, facadeDts], ...Object.entries(TS_LIBS), ]);
    const sourceFileCache = new Map<string, ts.SourceFile>();
    return {
        getSourceFile: (fileName, languageVersionOrOptions) => {
            const cached = sourceFileCache.get(fileName);
            if (cached !== undefined)
                return cached;
            const text = virtualFiles.get(fileName);
            if (text === undefined)
                return undefined;
            const sourceFile = ts.createSourceFile(fileName, text, languageVersionOrOptions, true);
            sourceFileCache.set(fileName, sourceFile);
            return sourceFile;
        },
        getDefaultLibFileName: (options) => ts.getDefaultLibFileName(options),
        writeFile: () => {
            throw new Error("workflow compile is noEmit; nothing may write output");
        },
        getCurrentDirectory: () => "/",
        getCanonicalFileName: (fileName) => fileName,
        useCaseSensitiveFileNames: () => true,
        getNewLine: () => "\n",
        fileExists: (fileName) => virtualFiles.has(fileName),
        readFile: (fileName) => virtualFiles.get(fileName),
    };
}
const AMBIENT_MODIFIER_MESSAGES = new Map<string, string>([
    [
        "declare",
        "The `declare` modifier is not allowed in a workflow script: the script is compiled inside a function body, where ambient declarations are illegal. Remove `declare` and write a plain declaration (e.g. `interface Foo { ... }`).",
    ],
    [
        "export",
        "`export` is not allowed in a workflow script: the script is compiled inside a function body. Remove `export` \u2014 the workflow's output is its final `return` value.",
    ],
]);
const MISPLACED_MODIFIER_CODE = 1184;
function toCompileDiagnostic(diagnostic: ts.Diagnostic): CompileDiagnostic {
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
    if (diagnostic.file === undefined || diagnostic.start === undefined) {
        return { code: diagnostic.code, column: 1, line: 1, message };
    }
    const { character, line } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
    const scriptLine = diagnostic.file.fileName === SCRIPT_FILE_NAME ? line - PRELUDE_LINES : line;
    return {
        code: diagnostic.code,
        column: character + 1,
        line: Math.max(1, scriptLine + 1),
        message: rewriteAmbientModifierMessage(diagnostic) ?? message,
    };
}
function rewriteAmbientModifierMessage(diagnostic: ts.Diagnostic): string | undefined {
    if (diagnostic.code !== MISPLACED_MODIFIER_CODE ||
        diagnostic.file?.fileName !== SCRIPT_FILE_NAME ||
        diagnostic.start === undefined ||
        diagnostic.length === undefined) {
        return undefined;
    }
    const span = diagnostic.file.text.slice(diagnostic.start, diagnostic.start + diagnostic.length);
    return AMBIENT_MODIFIER_MESSAGES.get(span);
}
